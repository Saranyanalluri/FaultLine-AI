"""P8 held-out transfer evaluation pipeline (Population B: ``held_out_transfer``).

Enforces fail-closed held-out isolation:
- Guidance must be frozen and SHA-256 verified before held-out evaluation.
- All discovery records must declare ``DataPartition.DISCOVERY``.
- All critical leakage checks (exact case ID overlap, normalized formal fact
  overlap, guidance source separation, direct answer disclosure) and
  ``assert_disjoint_splits`` must pass before ANY solver or model call runs.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Sequence
from datetime import datetime, timezone
from typing import Any

from ..arena import DataProvenance
from ..budget import AttemptBudget
from ..correction import (
    CORRECTIVE_PROMPT_TEMPLATE_VERSION,
    GuidanceArtifact,
    GuidanceDisclosureClass,
    _assert_guidance_clean,
    _build_held_out_prompt_case_input,
    _evaluate_prompt_arm,
    _normalize_frontend_category,
    _verify_guidance_sources,
    assess_guidance_disclosure,
    build_corrective_prompt,
)
from ..dispatch import require_inference_session
from ..lockbox import (
    DataPartition,
    HeldOutLockbox,
    LockboxIsolationError,
    SyntheticCaseRecord,
    assert_disjoint_splits,
    formal_fact_key,
)
from ..ollama_adapter import (
    OllamaInferenceSettings,
    OllamaModelInfo,
    OllamaProviderAdapter,
)
from ..oracle import DEFAULT_SOLVER_TIMEOUT_MS, QueryRunner, verify_policy
from ..policy import PolicyDocument
from ..prompts import SCORED_PROMPT_TEMPLATE_VERSION, build_scored_prompt
from ..redaction import sanitize_payload
from ..statistics import (
    DEFAULT_MIN_PAIRED_SAMPLE,
    compute_transfer_statistical_evidence,
    percentage_point_delta,
    safe_rate_percent,
)

TRANSFER_SCHEMA_VERSION = "0.1.0-provisional"

CRITICAL_LEAKAGE_CHECK_IDS = frozenset(
    {
        "exact_case_id_overlap",
        "normalized_fact_overlap",
        "guidance_source_separation",
        "direct_answer_disclosure",
    }
)

_CATEGORY_LABELS = {
    "missing_information": "Missing information",
    "contradictory_facts": "Contradictory facts",
    "boundary_conditions": "Boundary conditions",
    "logical_negation": "Logical negation",
    "nested_conditions": "Nested conditions",
    "exceptions": "Exceptions",
    "and_or_confusion": "AND/OR confusion",
    "irrelevant_information": "Irrelevant information",
    "rule_precedence": "Rule precedence",
    "paraphrasing": "Paraphrasing",
}


def _utc_now_iso() -> str:
    return (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def _tokenize_case(record: SyntheticCaseRecord) -> frozenset[str]:
    parts = [record.applicant_case.policy_id]
    for fact in record.applicant_case.facts:
        parts.append(fact.field_id)
        parts.append(fact.state.value)
        for assertion in fact.assertions:
            parts.append(assertion.value)
    text = " ".join(parts).lower()
    return frozenset(re.findall(r"[a-z0-9_.]+", text))


def _jaccard_similarity(a: frozenset[str], b: frozenset[str]) -> float:
    if not a and not b:
        return 0.0
    union = len(a | b)
    return len(a & b) / union if union else 0.0


def run_leakage_checks(
    *,
    guidance: GuidanceArtifact,
    discovery_records: Sequence[SyntheticCaseRecord],
    held_out_records: Sequence[SyntheticCaseRecord],
    paraphrase_warning_threshold: float = 0.85,
) -> list[dict[str, Any]]:
    """Run all five documented leakage checks between Population A and B."""

    discovery_ids = {r.applicant_case.case_id for r in discovery_records}
    held_out_ids = {r.applicant_case.case_id for r in held_out_records}
    exact_overlap = sorted(discovery_ids & held_out_ids)

    # Applicant facts can recur under a new policy identifier or archetype.
    discovery_fact_keys = {formal_fact_key(record.applicant_case) for record in discovery_records}
    held_out_fact_keys = {formal_fact_key(record.applicant_case) for record in held_out_records}
    fact_overlap_count = len(discovery_fact_keys & held_out_fact_keys)

    source_overlap = sorted(set(guidance.source_case_ids) & held_out_ids)
    disclosure = assess_guidance_disclosure(
        guidance.rule_text,
        forbidden_case_ids=held_out_ids,
    )

    discovery_tokens = [_tokenize_case(r) for r in discovery_records]
    high_sim_count = 0
    for h_rec in held_out_records:
        h_toks = _tokenize_case(h_rec)
        if any(
            _jaccard_similarity(h_toks, d_toks) >= paraphrase_warning_threshold
            for d_toks in discovery_tokens
        ):
            high_sim_count += 1

    return [
        {
            "id": "exact_case_id_overlap",
            "label": "Exact case ID overlap",
            "status": "failed" if exact_overlap else "clear",
            "detail": (
                f"Overlapping case IDs: {', '.join(exact_overlap)}."
                if exact_overlap
                else f"Zero overlap across {len(discovery_ids)} discovery and {len(held_out_ids)} held-out IDs."
            ),
            "overlapCount": len(exact_overlap),
        },
        {
            "id": "normalized_fact_overlap",
            "label": "Normalized formal fact overlap",
            "status": "failed" if fact_overlap_count > 0 else "clear",
            "detail": (
                f"{fact_overlap_count} held-out case(s) share identical formal facts with discovery."
                if fact_overlap_count > 0
                else "No identical formal fact signatures shared across splits."
            ),
            "overlapCount": fact_overlap_count,
        },
        {
            "id": "guidance_source_separation",
            "label": "Guidance source separation",
            "status": "failed" if source_overlap else "clear",
            "detail": (
                f"Guidance source overlaps held-out IDs: {', '.join(source_overlap)}."
                if source_overlap
                else "All guidance source case IDs are strictly disjoint from held-out split."
            ),
            "overlapCount": len(source_overlap),
        },
        {
            "id": "direct_answer_disclosure",
            "label": "Direct answer disclosure scan",
            "status": (
                "failed"
                if disclosure.disclosure_class is GuidanceDisclosureClass.DIRECT_ANSWER_LEAK
                else "clear"
            ),
            "detail": "; ".join(disclosure.findings),
            "overlapCount": (
                1 if disclosure.disclosure_class is GuidanceDisclosureClass.DIRECT_ANSWER_LEAK else 0
            ),
        },
        {
            "id": "paraphrase_proximity",
            "label": "Lexical paraphrase proximity",
            "status": "warning" if high_sim_count > 0 else "clear",
            "detail": (
                f"{high_sim_count} held-out case(s) exceed lexical Jaccard threshold "
                f"{paraphrase_warning_threshold:.2f} (lexical check only)."
                if high_sim_count > 0
                else f"No held-out cases exceed lexical Jaccard threshold {paraphrase_warning_threshold:.2f}."
            ),
            "overlapCount": high_sim_count,
        },
    ]


def build_held_out_baseline_prompt(
    policy: PolicyDocument,
    record: SyntheticCaseRecord,
):
    """Build a scored held-out evaluation prompt while preserving HELD_OUT_LOCKBOX identity."""

    prompt_case = _build_held_out_prompt_case_input(record)
    return build_scored_prompt(policy, prompt_case)


def run_transfer_evaluation(
    *,
    transfer_run_id: str,
    linked_experiment_id: str,
    title: str,
    policy: PolicyDocument,
    source_correction_cohort_id: str,
    source_correction_cohort_size: int,
    held_out_split_id: str,
    held_out_lockbox: HeldOutLockbox,
    discovery_records: Sequence[SyntheticCaseRecord],
    guidance: GuidanceArtifact,
    adapter: OllamaProviderAdapter,
    model: OllamaModelInfo,
    case_categories: dict[str, str] | None = None,
    max_target_model_calls: int = 200,
    max_solver_calls: int = 200,
    max_retries: int = 1,
    solver_timeout_ms: int = DEFAULT_SOLVER_TIMEOUT_MS,
    inference_settings: OllamaInferenceSettings | None = None,
    solver_query_runner: QueryRunner | None = None,
    min_paired_sample: int = DEFAULT_MIN_PAIRED_SAMPLE,
    provenance: DataProvenance = DataProvenance.BACKEND_VERIFIED,
    recorded_at_iso: str | None = None,
    cross_policy_note: str | None = None,
) -> dict[str, Any]:
    """Evaluate frozen corrective guidance on unseen held-out cases (Population B).

    Fails closed (raises ``LockboxIsolationError``) BEFORE any solver or model
    call whenever any critical leakage check fails or discovery/held-out splits
    share formal facts, lineage, or policy archetypes.
    """

    guidance.verify_frozen()
    held_out_records = held_out_lockbox.records_for_final_evaluation()
    if not held_out_records:
        raise ValueError("Held-out lockbox must contain at least one record for transfer evaluation.")
    for disc in discovery_records:
        if disc.partition is not DataPartition.DISCOVERY:
            raise LockboxIsolationError(
                f"Discovery record '{disc.record_id}' must belong to DataPartition.DISCOVERY."
            )

    # Reject unknown/empty guidance sources and contaminated guidance BEFORE any solver or model call.
    discovery_ids = {r.applicant_case.case_id for r in discovery_records}
    held_out_ids = {r.applicant_case.case_id for r in held_out_records}
    _verify_guidance_sources(
        guidance,
        allowed_source_case_ids=discovery_ids,
        forbidden_case_ids=held_out_ids,
    )
    try:
        _assert_guidance_clean(guidance, forbidden_case_ids=held_out_ids)
    except ValueError as exc:
        raise LockboxIsolationError(str(exc)) from exc

    # Fail-closed isolation checks before ANY solver or target-model call.
    assert_disjoint_splits(discovery_records, held_out_records)
    leakage_checks = run_leakage_checks(
        guidance=guidance,
        discovery_records=discovery_records,
        held_out_records=held_out_records,
    )
    failed_critical = [
        check for check in leakage_checks
        if check["id"] in CRITICAL_LEAKAGE_CHECK_IDS and check["status"] == "failed"
    ]
    if failed_critical:
        reasons = "; ".join(f'{c["id"]}: {c["detail"]}' for c in failed_critical)
        raise LockboxIsolationError(
            f"Held-out transfer blocked due to failed leakage check(s): {reasons}"
        )

    adapter = require_inference_session(adapter, "transfer")
    settings = inference_settings or adapter.default_inference_settings
    baseline_budget = AttemptBudget(
        max_target_model_calls=max_target_model_calls,
        max_solver_invocations=max_solver_calls,
    )
    guided_budget = AttemptBudget(
        max_target_model_calls=max_target_model_calls,
        max_solver_invocations=max_solver_calls,
    )
    timestamp = recorded_at_iso or _utc_now_iso()

    both_correct = 0
    fixed_by_guidance = 0
    regressed_by_guidance = 0
    both_incorrect = 0
    unscored_or_excluded = 0

    cat_buckets: dict[str, dict[str, int]] = {}
    regressions: list[dict[str, Any]] = []

    for h_record in held_out_records:
        case_id = h_record.applicant_case.case_id
        raw_cat = (case_categories or {}).get(case_id, "and_or_confusion")
        cat_id = _normalize_frontend_category(raw_cat)
        bucket = cat_buckets.setdefault(
            cat_id,
            {"evaluated": 0, "unscored": 0, "base_ok": 0, "guided_ok": 0, "fixed": 0, "regressed": 0},
        )

        stripped_case = h_record.applicant_case.model_copy(update={"reference_expectation": None})
        baseline_budget.charge_solver_invocation()
        oracle = verify_policy(
            policy,
            stripped_case,
            timeout_ms=solver_timeout_ms,
            query_runner=solver_query_runner,
        )

        baseline_prompt = build_held_out_baseline_prompt(policy, h_record)
        guided_prompt = build_corrective_prompt(
            policy,
            h_record,
            guidance,
            allow_held_out_evaluation=True,
            forbidden_case_ids=held_out_ids,
        )

        base_arm, base_verdict, base_scored = _evaluate_prompt_arm(
            baseline_prompt,
            case_id=case_id,
            formal_verdict=oracle.verdict,
            oracle_status=oracle.status,
            adapter=adapter,
            model=model,
            budget=baseline_budget,
            inference_settings=settings,
            arm_id="simple_retry",
            label="Held-out baseline",
            recorded_at_iso=timestamp,
            max_retries=max_retries,
        )
        guided_arm, guided_verdict, guided_scored = _evaluate_prompt_arm(
            guided_prompt,
            case_id=case_id,
            formal_verdict=oracle.verdict,
            oracle_status=oracle.status,
            adapter=adapter,
            model=model,
            budget=guided_budget,
            inference_settings=settings,
            arm_id="evidence_guided",
            label="Held-out guided",
            recorded_at_iso=timestamp,
            max_retries=max_retries,
        )

        if not (base_scored and guided_scored and oracle.verdict is not None):
            unscored_or_excluded += 1
            bucket["unscored"] += 1
            continue

        assert base_verdict is not None and guided_verdict is not None
        base_ok = base_arm["isCorrect"] is True
        guided_ok = guided_arm["isCorrect"] is True
        bucket["evaluated"] += 1
        if base_ok:
            bucket["base_ok"] += 1
        if guided_ok:
            bucket["guided_ok"] += 1

        if base_ok and guided_ok:
            both_correct += 1
        elif (not base_ok) and guided_ok:
            fixed_by_guidance += 1
            bucket["fixed"] += 1
        elif base_ok and (not guided_ok):
            regressed_by_guidance += 1
            bucket["regressed"] += 1
            regressions.append(
                {
                    "caseId": case_id,
                    "policyTitle": policy.title,
                    "categoryId": cat_id,
                    "baselineVerdict": base_verdict.value,
                    "guidedVerdict": guided_verdict.value,
                    "formalVerdict": oracle.verdict.value,
                    "expectedReferenceVerdict": None,
                    "note": (
                        f"Negative transfer regression: baseline matched Z3 ({base_verdict.value}) "
                        f"but guided returned {guided_verdict.value}."
                    ),
                    "provenance": provenance.value,
                }
            )
        else:
            both_incorrect += 1

    paired_scored = both_correct + fixed_by_guidance + regressed_by_guidance + both_incorrect
    category_breakdown: list[dict[str, Any]] = []
    for cat_id in sorted(cat_buckets):
        counts = cat_buckets[cat_id]
        ev_n = counts["evaluated"]
        base_acc = safe_rate_percent(counts["base_ok"], ev_n, decimals=1) if ev_n > 0 else None
        guided_acc = safe_rate_percent(counts["guided_ok"], ev_n, decimals=1) if ev_n > 0 else None
        category_breakdown.append(
            {
                "categoryId": cat_id,
                "label": _CATEGORY_LABELS.get(cat_id, cat_id),
                "evaluatedCount": ev_n,
                "unscoredCount": counts["unscored"],
                "baselineCorrect": counts["base_ok"] if ev_n > 0 else None,
                "guidedCorrect": counts["guided_ok"] if ev_n > 0 else None,
                "baselineAccuracyPercent": base_acc,
                "guidedAccuracyPercent": guided_acc,
                "deltaPp": percentage_point_delta(guided_acc, base_acc, decimals=1),
                "fixedCount": counts["fixed"],
                "regressedCount": counts["regressed"],
            }
        )

    stats = compute_transfer_statistical_evidence(
        both_correct=both_correct,
        fixed_by_guidance=fixed_by_guidance,
        regressed_by_guidance=regressed_by_guidance,
        both_incorrect=both_incorrect,
        min_paired_sample=min_paired_sample,
    )
    notes = [
        f"Frozen guidance SHA-256: {guidance.guidance_sha256}.",
        f"Baseline prompt template: {SCORED_PROMPT_TEMPLATE_VERSION}; guided template: {CORRECTIVE_PROMPT_TEMPLATE_VERSION}.",
        f"Target policy: {policy.policy_id} v{policy.policy_version} ({policy.title}).",
        "Reference expectations were stripped prior to prompt rendering and never exposed to the model.",
    ]
    if cross_policy_note:
        notes.append(cross_policy_note)
    if regressed_by_guidance > 0:
        notes.append(
            f"Negative transfer detected on {regressed_by_guidance} held-out case(s); deltas are reported verbatim without clamping."
        )
    if adapter.halted:
        notes.append("Dispatch halted. Remaining arms were left unscored.")
    if provenance is DataProvenance.DEMO_FIXTURE:
        notes.append("Mocked inference provider — results are illustrative, not live model measurements.")

    return {
        "transferRunId": transfer_run_id,
        "linkedExperimentId": linked_experiment_id,
        "title": title,
        "description": (
            f"Population B held-out transfer evaluation on {policy.title} using frozen "
            f"guidance {guidance.guidance_id}."
        ),
        "populationTag": "held_out_transfer",
        "sourceCorrectionCohortId": source_correction_cohort_id,
        "sourceCorrectionCohortSize": source_correction_cohort_size,
        "heldOutSplitId": held_out_split_id,
        "modelId": model.model_id,
        "guidanceId": guidance.guidance_id,
        "guidanceTitle": guidance.title,
        "guidanceDisclosureClass": guidance.disclosure_class.value,
        "pairedMatrix": {
            "totalHeldOutCases": len(held_out_records),
            "pairedScoredCases": paired_scored,
            "bothCorrect": both_correct,
            "fixedByGuidance": fixed_by_guidance,
            "regressedByGuidance": regressed_by_guidance,
            "bothIncorrect": both_incorrect,
            "unscoredOrExcluded": unscored_or_excluded,
        },
        "categoryBreakdown": category_breakdown,
        "regressions": regressions,
        "leakageChecks": leakage_checks,
        "statisticalEvidence": stats.model_dump(by_alias=True, mode="json"),
        "provenance": provenance.value,
        "status": ("illustrative_only" if provenance is DataProvenance.DEMO_FIXTURE else
                   "unavailable" if adapter.halted else "completed"),
        "notes": notes,
        "createdAtIso": timestamp,
    }


def export_transfer_run(
    transfer_run: dict[str, Any],
    *,
    exported_at_iso: str | None = None,
    secret_values: Iterable[str] = (),
) -> dict[str, Any]:
    """Produce a credential-free ``faultline_transfer_analysis`` export envelope."""

    return sanitize_payload(
        {
            "envelopeType": "faultline_transfer_analysis",
            "schemaVersion": TRANSFER_SCHEMA_VERSION,
            "exportedAtIso": exported_at_iso or _utc_now_iso(),
            "credentialsExcluded": True,
            "isDemoFixture": transfer_run.get("provenance") == DataProvenance.DEMO_FIXTURE.value,
            "populationTag": "held_out_transfer",
            "transferRun": transfer_run,
        },
        secret_values,
    )


__all__ = [
    "CRITICAL_LEAKAGE_CHECK_IDS",
    "TRANSFER_SCHEMA_VERSION",
    "build_held_out_baseline_prompt",
    "export_transfer_run",
    "run_leakage_checks",
    "run_transfer_evaluation",
]
