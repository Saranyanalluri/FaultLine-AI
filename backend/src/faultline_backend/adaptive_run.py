"""Prepare and execute a separately approved P6 comparison."""

from __future__ import annotations

import hashlib
import json
import platform
import random
from collections import defaultdict
from collections.abc import Callable, Iterable
from itertools import cycle
from pathlib import Path

from pydantic import ConfigDict, Field

from .adaptive import (
    DEFAULT_MUTATION_CATEGORIES, P6_SCHEMA_VERSION, AdaptiveApprovalRequiredError,
    AdaptiveComparisonProtocol, AdaptiveComparisonResult, AdaptiveDecisionRecord,
    AdaptiveMutationSelector, RandomMutationSelector, derive_adaptive_metrics,
    reasoning_signature, _utc_now_iso,
)
from .adaptive_journal import (
    ComparisonJournal, canonical_bytes, read_comparison_journal, unmatched_reservations,
)
from .budget import AttemptBudget
from .dataset import GeneratedCaseRecord, GenerationConfig, MutationCategoryConfig, generate_dataset
from .evidence import EvidenceStore, RawEvidenceRecord
from .evaluation import evaluate_case
from .lockbox import DataPartition, SyntheticCaseRecord, formal_fact_key
from .mutations import MutationCategory
from .ollama_adapter import OllamaCallResult, OllamaModelInfo, OllamaProviderAdapter
from .oracle import DEFAULT_SOLVER_TIMEOUT_MS, z3_version
from .pilot import ResourceSampler, SystemResourceProbe, summarize_resources
from .policy import FaultLineModel
from .presentation import VARIANT_VERSION, scored_prompt
from .templates import SCHOLARSHIP_BASIC_TEMPLATE

POLICY = SCHOLARSHIP_BASIC_TEMPLATE
PRESENTATIONS = {"paraphrasing", "fact_ordering", "unit_conversion"}
MAX_USED_RAM = 12_000_000_000
MIN_AVAILABLE_RAM = 3_000_000_000
RETRY_HTTP_STATUSES = frozenset({429, 503})


class ComparisonApproval(FaultLineModel):
    """Operator approval of the exact manifest digest, supplied separately."""

    model_config = ConfigDict(frozen=True)
    manifest_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    reference: str = Field(pattern=r"\S")


def _sha(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def _execution_contract() -> dict:
    package = Path(__file__).resolve().parent
    return {
        "sourceHashes": {path.name: _sha(path.read_bytes()) for path in sorted(package.glob("*.py"))},
        "python": platform.python_version(),
        "z3": z3_version(),
        "presentationVersion": VARIANT_VERSION,
        "solverTimeoutMs": DEFAULT_SOLVER_TIMEOUT_MS,
        "maxUsedRamBytes": MAX_USED_RAM,
        "minAvailableRamBytes": MIN_AVAILABLE_RAM,
        "retryHttpStatuses": sorted(RETRY_HTTP_STATUSES),
        "retryConnectionNotEstablished": True,
    }


def build_case_pool(
    *,
    requested_case_count: int = 360,
    generation_seed: int = 2,
    categories: tuple[MutationCategory, ...] = DEFAULT_MUTATION_CATEGORIES,
) -> tuple[list[GeneratedCaseRecord], str]:
    """Build a verified discovery-only pool and retain its source manifest hash."""
    config = GenerationConfig(
        dataset_id="p6-comparison-case-pool",
        partition=DataPartition.DISCOVERY,
        generation_seed=generation_seed,
        requested_case_count=requested_case_count,
        mutations=[MutationCategoryConfig(category_id=item.value, weight=1.0) for item in categories],
        duplicate_handling="skip_duplicates",
        solver_timeout_ms=DEFAULT_SOLVER_TIMEOUT_MS,
        max_attempts=requested_case_count * 2,
    )
    result = generate_dataset(POLICY, config)
    return result.verified_cases, result.manifest.manifest_sha256


def _candidate_record(case: GeneratedCaseRecord) -> SyntheticCaseRecord:
    if case.disposition != "verified" or case.applicant_case is None:
        raise ValueError("A P6 candidate must be a verified discovery case.")
    return SyntheticCaseRecord(
        record_id=f"rec-{case.case_id}", partition=DataPartition.DISCOVERY,
        applicant_case=case.applicant_case, lineage_root_id=case.lineage.root_case_id,
    )


def _presentation_args(case: GeneratedCaseRecord) -> dict:
    category = case.mutation_category.value
    return {
        "presentation": category if category in PRESENTATIONS else None,
        "unit_field_id": case.lineage.target_fields[0] if category == "unit_conversion" else None,
        "display_case_id": case.lineage.counterfactual_pair_id if category == "demographic_counterfactuals" else None,
    }


def _candidate_entry(case: GeneratedCaseRecord) -> dict:
    record = _candidate_record(case)
    prompt = scored_prompt(POLICY, record, case.distractors, **_presentation_args(case))
    # Exclude only the standardized case identifier so renaming cannot buy another slot.
    display_id = case.lineage.counterfactual_pair_id or case.case_id
    case_header = f'"{display_id}" for policy '
    if prompt.user_text.count(case_header) != 1:
        raise ValueError("Candidate has an ambiguous case header.")
    content = prompt.user_text.replace(case_header, '"[case]" for policy ', 1)
    return {
        # Witness and core selection can vary between solver invocations.
        # Bind the query, statuses and label here and journal the live proof.
        "case": case.model_dump(mode="json", by_alias=True, exclude={"witnesses", "unsat_core"}),
        "promptSha256": prompt.prompt_sha256,
        "contentSha256": _sha(content.encode("utf-8")),
    }


def prepare_comparison_manifest(
    protocol: AdaptiveComparisonProtocol,
    *,
    pool_size: int = 360,
    generation_seed: int = 2,
) -> bytes:
    """Produce canonical proposed manifest bytes without an Ollama call or approval."""
    protocol = AdaptiveComparisonProtocol.model_validate_json(protocol.model_dump_json())
    pool, source_hash = build_case_pool(
        requested_case_count=pool_size, generation_seed=generation_seed,
        categories=protocol.mutation_categories,
    )
    groups: dict[tuple, list[dict]] = defaultdict(list)
    seen_content = set()
    excluded = []
    for case in pool:
        try:
            entry = _candidate_entry(case)
        except ValueError as exc:
            excluded.append({"caseId": case.case_id, "reason": str(exc)})
            continue
        if entry["contentSha256"] in seen_content:
            excluded.append({"caseId": case.case_id, "reason": "duplicate scored content"})
            continue
        seen_content.add(entry["contentSha256"])
        groups[formal_fact_key(_candidate_record(case).applicant_case)].append(entry)

    # Equal opportunity within a paired seed. Exact formal siblings travel together.
    per_seed: dict[str, list[dict]] = {str(seed): [] for seed in protocol.run_seeds}
    entries_by_category: dict[str, list[list[dict]]] = defaultdict(list)
    for group in groups.values():
        entries_by_category[group[0]["case"]["mutationCategory"]].append(group)
    seed_rotation = cycle(per_seed)
    for category in sorted(entries_by_category):
        for group in entries_by_category[category]:
            per_seed[next(seed_rotation)].extend(group)

    manifest = {
        "protocol": protocol.model_dump(mode="json", by_alias=True),
        "execution": _execution_contract(),
        "partition": DataPartition.DISCOVERY.value,
        "sourceManifestSha256": source_hash,
        "generationSeed": generation_seed,
        "requestedPoolSize": pool_size,
        "excluded": excluded,
        "candidatesBySeed": per_seed,
    }
    _validate_pool(per_seed, protocol)
    return canonical_bytes(manifest)


def _validate_pool(per_seed: dict, protocol: AdaptiveComparisonProtocol) -> None:
    if set(per_seed) != {str(seed) for seed in protocol.run_seeds}:
        raise ValueError("Manifest candidate pools do not match the registered seeds.")
    wanted = set(protocol.mutation_categories)
    seen_ids: set[str] = set()
    seen_prompts: set[str] = set()
    group_seed: dict[tuple, str] = {}
    for seed, entries in per_seed.items():
        if len(entries) < protocol.attempts_per_arm:
            raise ValueError(f"Seed {seed} has too few distinct verified candidates for its physical attempt cap.")
        categories = set()
        for entry in entries:
            case = GeneratedCaseRecord.model_validate(entry["case"])
            if entry != _candidate_entry(case):
                raise ValueError("Manifest candidate did not reproduce its approved prompt and content hashes.")
            if case.case_id in seen_ids or entry["contentSha256"] in seen_prompts:
                raise ValueError("Manifest contains duplicate IDs or scored content.")
            seen_ids.add(case.case_id)
            seen_prompts.add(entry["contentSha256"])
            key = formal_fact_key(_candidate_record(case).applicant_case)
            if group_seed.setdefault(key, seed) != seed:
                raise ValueError("Formal siblings cross seed pools.")
            categories.add(case.mutation_category)
        if categories != wanted:
            raise ValueError(f"Seed {seed} does not supply exactly the declared mutation categories.")


def failure_signature_for_evaluation(evaluation) -> str | None:
    reason = evaluation.reasoning_failure_class
    return reasoning_signature(evaluation.formal_verdict, evaluation.evaluation_outcome, reason.value if reason else None)


def _retry_eligible(call: OllamaCallResult) -> bool:
    return call.connection_not_established or call.http_status_code in RETRY_HTTP_STATUSES


class _StopComparison(RuntimeError):
    pass


def run_adaptive_comparison(
    manifest: bytes | None = None,
    *,
    approval: ComparisonApproval | None = None,
    output_dir: str | Path = "adaptive-results",
    adapter: OllamaProviderAdapter | None = None,
    model: OllamaModelInfo | None = None,
    resource_probe: Callable | None = None,
    secret_values: Iterable[str] = (),
) -> AdaptiveComparisonResult:
    """Execute only a separately approved manifest. Tests must use a mock adapter."""
    if not isinstance(manifest, bytes) or approval is None or _sha(manifest) != approval.manifest_sha256:
        raise AdaptiveApprovalRequiredError("P6 needs explicit approval matching the canonical manifest SHA-256.")
    approval = ComparisonApproval.model_validate_json(approval.model_dump_json())
    payload = json.loads(manifest)
    if canonical_bytes(payload) != manifest or payload["execution"] != _execution_contract():
        raise ValueError("P6 manifest is noncanonical or no longer matches the execution contract.")
    if payload["partition"] != DataPartition.DISCOVERY.value:
        raise ValueError("P6 accepts only the discovery partition.")
    protocol = AdaptiveComparisonProtocol.model_validate(payload["protocol"])
    if prepare_comparison_manifest(
        protocol, pool_size=payload["requestedPoolSize"], generation_seed=payload["generationSeed"]
    ) != manifest:
        raise ValueError("P6 manifest does not match deterministic discovery generation.")
    baseline = protocol.baseline
    settings = baseline.inference_settings
    resolved = adapter or OllamaProviderAdapter(inference_settings=settings)
    if model is not None and adapter is None:
        raise ValueError("An injected model requires an injected test adapter.")
    if resolved.endpoint_url != settings.endpoint_url:
        raise ValueError("P6 endpoint does not match the pinned local baseline.")
    journal = ComparisonJournal(Path(output_dir) / approval.manifest_sha256 / "evidence.sqlite", tuple(secret_values))
    journal.begin(payload, approval.model_dump(mode="json", by_alias=True), approval.manifest_sha256)
    started = _utc_now_iso()
    sampler = ResourceSampler(interval_seconds=0.5, probe=resource_probe or SystemResourceProbe().sample)
    raw = EvidenceStore()
    decisions: list[AdaptiveDecisionRecord] = []
    attempt_counts: dict[tuple[str, str], int] = {}
    reason = ""
    sampler.start()

    def check_memory() -> None:
        sampler.take_sample()
        samples = sampler.samples()
        latest = samples[-1]
        summary = summarize_resources(samples)
        if (
            latest.used_ram_bytes is None or latest.available_ram_bytes is None
            or summary.peak_used_ram_bytes > MAX_USED_RAM
            or summary.min_available_ram_bytes < MIN_AVAILABLE_RAM
        ):
            raise _StopComparison("RAM measurement unavailable or P6 memory limits exceeded.")

    try:
        check_memory()
        exact = model or resolved.resolve_exact_model(baseline.model_id, models=resolved.discover_models())
        if exact.model_id != baseline.model_id or exact.digest != baseline.expected_model_digest:
            raise ValueError("The resolved model does not match the approved exact model ID and digest.")
        journal.append("model_resolved", exact.model_dump(mode="json", by_alias=True))
        cap = protocol.attempts_per_arm
        for seed_index, seed in enumerate(protocol.run_seeds):
            seed_id = str(seed)
            categories = sorted(protocol.mutation_categories, key=lambda category: category.value)
            entries = payload["candidatesBySeed"][seed_id]
            candidates: dict[MutationCategory, list[dict]] = {
                category: [entry for entry in entries if entry["case"]["mutationCategory"] == category.value]
                for category in categories
            }
            for category, bucket in candidates.items():
                random.Random(f"{seed}:{category.value}").shuffle(bucket)
            arms = tuple(protocol.arms) if seed_index % 2 == 0 else tuple(reversed(protocol.arms))
            budgets = {arm: AttemptBudget(max_target_model_calls=cap, max_auxiliary_calls=0, max_solver_invocations=len(entries)) for arm in arms}
            pools = {arm: {category: list(bucket) for category, bucket in candidates.items()} for arm in arms}
            selectors = {"adaptive": AdaptiveMutationSelector(categories, seed=seed), "random": RandomMutationSelector(categories, seed=seed)}
            indices = dict.fromkeys(arms, 0)
            seen_signatures: dict[str, set[str]] = {arm: set() for arm in arms}
            for arm in arms:
                attempt_counts[(seed_id, arm)] = 0
            while any(budget.remaining_target_calls for budget in budgets.values()):
                for arm in arms:
                    budget = budgets[arm]
                    if not budget.remaining_target_calls:
                        continue
                    available = [category for category in categories if pools[arm][category]]
                    if not available:
                        raise _StopComparison("A seed pool was exhausted before reaching its physical attempt cap.")
                    category = selectors[arm].select(available)
                    entry = pools[arm][category].pop()
                    case = GeneratedCaseRecord.model_validate(entry["case"])
                    indices[arm] += 1
                    context = {"seed": seed, "arm": arm, "logicalIndex": indices[arm], "caseId": case.case_id}
                    evidence_id = f"ev-{seed_id}-{arm}-{indices[arm]}"
                    journal.append("selected", {**context, "category": category.value, "evidenceId": evidence_id})

                    def preserve_oracle(prompt, oracle):
                        journal.append("oracle", {**context, "prompt": prompt.model_dump(mode="json", by_alias=True),
                                                  "solver": oracle.model_dump(mode="json", by_alias=True)})
                        if prompt.prompt_sha256 != entry["promptSha256"] or oracle.verdict != case.verdict:
                            raise _StopComparison("An approved case no longer verifies against its prompt or Z3 label.")

                    def reserve(kind: str):
                        check_memory()
                        physical_index = attempt_counts[(seed_id, arm)] + 1
                        journal.append("reserved", {**context, "kind": kind, "physicalIndex": physical_index})
                        attempt_counts[(seed_id, arm)] = physical_index

                    def persist_attempt(attempt):
                        journal.append("attempt_finished", {**context, "physicalIndex": attempt_counts[(seed_id, arm)],
                                                            "attempt": attempt.model_dump(mode="json", by_alias=True)})

                    delivery_uncertain = False

                    def retry(call: OllamaCallResult) -> bool:
                        nonlocal delivery_uncertain
                        delivery_uncertain = call.http_status_code is None and not call.connection_not_established
                        return _retry_eligible(call)

                    evaluation = evaluate_case(
                        POLICY, _candidate_record(case), experiment_id=protocol.protocol_id,
                        mutation_category=category.value, adapter=resolved, model=exact, budget=budget,
                        inference_settings=settings, distractors=case.distractors,
                        evidence_store=raw, evidence_id=evidence_id,
                        on_oracle=preserve_oracle, before_attempt=reserve, on_attempt=persist_attempt,
                        retry_eligible=retry, **_presentation_args(case),
                    )
                    final_attempt = evaluation.model_attempts[-1]
                    if final_attempt.status.value in {"timeout", "transport_error"} and final_attempt.http_status_code is None:
                        # A retry may itself fail with uncertain delivery. Stop before any next request.
                        delivery_uncertain = delivery_uncertain or evaluation.transport_retry_used
                    signature = failure_signature_for_evaluation(evaluation)
                    new = signature is not None and signature not in seen_signatures[arm]
                    if signature is not None:
                        seen_signatures[arm].add(signature)
                    if arm == "adaptive":
                        selectors[arm].record(
                            category, is_break=signature is not None, failure_signature=signature,
                            physical_attempts=evaluation.attempt_count,
                        )
                    decision = AdaptiveDecisionRecord(
                        run_id=seed_id, arm_id=arm, attempt_index=indices[arm], mutation_category=category,
                        selection_reason="ucb" if arm == "adaptive" else "uniform_available_category",
                        case_id=case.case_id, canonical_case_hash=entry["contentSha256"], evidence_id=evidence_id,
                        formal_verdict=evaluation.formal_verdict, evaluation_outcome=evaluation.evaluation_outcome,
                        failure_signature=signature, is_new_failure_signature=new, recorded_at_iso=_utc_now_iso(),
                    )
                    evidence = raw.get(evidence_id).model_copy(update={"data_partition": "discovery"})
                    journal.append("case_finished", {**context, "decision": decision.model_dump(mode="json", by_alias=True),
                                                      "raw": evidence.model_dump(mode="json", by_alias=True)})
                    decisions.append(decision)
                    if delivery_uncertain:
                        raise _StopComparison("A model request may still be in progress. Dispatch stopped.")
        check_memory()
        if model is None:
            confirmed = resolved.resolve_exact_model(baseline.model_id, models=resolved.discover_models())
            journal.append("model_rechecked", confirmed.model_dump(mode="json", by_alias=True))
            if confirmed.digest != baseline.expected_model_digest:
                raise _StopComparison("The local model digest changed during the comparison.")
    except _StopComparison as exc:
        reason = str(exc)
    except BaseException as exc:
        journal.append("interrupted", {"reason": type(exc).__name__, "at": _utc_now_iso()})
        raise
    finally:
        samples = sampler.stop()

    events = read_comparison_journal(journal.path)
    records = tuple(
        RawEvidenceRecord.model_validate(event["payload"]["raw"])
        for event in events if event["kind"] == "case_finished"
    )
    metrics = [
        derive_adaptive_metrics(records, decisions, arm_id=arm, run_id=str(seed))
        for seed in protocol.run_seeds for arm in protocol.arms
    ]
    resource_summary = summarize_resources(samples)
    if (
        resource_summary.peak_used_ram_bytes is not None and resource_summary.peak_used_ram_bytes > MAX_USED_RAM
        or resource_summary.min_available_ram_bytes is not None and resource_summary.min_available_ram_bytes < MIN_AVAILABLE_RAM
    ):
        reason = reason or "A final RAM sample exceeded the P6 resource limits."
    matched = not reason and not unmatched_reservations(events) and all(
        arm.attempts == protocol.attempts_per_arm == attempt_counts.get((arm.run_id, arm.arm_id))
        for arm in metrics
    )
    result = AdaptiveComparisonResult(
        schema_version=P6_SCHEMA_VERSION, comparison_id=protocol.protocol_id, baseline=baseline,
        attempts_per_arm=protocol.attempts_per_arm, independent_runs=protocol.independent_runs,
        arms=list(protocol.arms), arm_metrics=metrics, decision_history=decisions,
        status="complete" if matched else "partial", matched_physical_budget=matched,
        manifest_sha256=approval.manifest_sha256, notes=reason,
        resource_summary=resource_summary, started_at_iso=started, finished_at_iso=_utc_now_iso(),
        total_attempt_count=sum(attempt_counts.values()),
    )
    journal.append("run_finished", result.model_dump(mode="json", by_alias=True))
    return result
