"""P8 evidence-guided correction pipeline (Population A: ``correction_cohort``).

Strictly binds archived correction evidence to the exact source case, policy
hash, scored prompt, Z3 proof, model identity, and allowed provenance.
Preserves the frozen baseline prompt (``SCORED_PROMPT_TEMPLATE_VERSION``).
"""

from __future__ import annotations

import hashlib
import json
import re
from collections.abc import Iterable, Sequence
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Literal, Optional

from pydantic import Field

from ..arena import DataProvenance
from ..budget import AttemptBudget, BudgetExhaustedError, RetryLimitExceededError
from ..dataset import policy_sha256_value
from ..evaluation import (
    EvaluationOutcome,
    EvaluationPopulation,
    ReasoningFailureClass,
)
from ..dispatch import require_inference_session, uncertain_delivery
from ..evidence import RawEvidenceRecord
from ..lockbox import DataPartition, LockboxIsolationError, PromptCaseInput, PromptFact, SyntheticCaseRecord
from ..ollama_adapter import (
    OllamaCallResult,
    OllamaCallStatus,
    OllamaInferenceSettings,
    OllamaModelInfo,
    OllamaProviderAdapter,
)
from ..oracle import DEFAULT_SOLVER_TIMEOUT_MS, QueryRunner, verify_policy
from ..policy import FaultLineModel, FormalVerdict, PolicyDocument
from ..presentation import Presentation, scored_prompt
from ..prompts import (
    SCORED_PROMPT_TEMPLATE_VERSION,
    PromptDistractor,
    TargetPrompt,
    build_scored_prompt,
    build_scored_prompt_for_record,
)
from ..redaction import sanitize_payload
from ..response_parsing import parse_model_response
from ..statistics import safe_rate_percent

CORRECTION_SCHEMA_VERSION = "0.1.0-provisional"
CORRECTIVE_PROMPT_TEMPLATE_VERSION = "backend-corrective-v1.0"
RETRY_HTTP_STATUSES = frozenset({429, 503})


def is_safe_retry_call(call: OllamaCallResult) -> bool:
    """Match P6 safe-retry policy: retry only confirmed pre-send or explicit 429/503 failures.

    Ambiguous timeouts and transport errors where ``http_status_code`` is None
    and ``connection_not_established`` is False must NOT trigger duplicate
    requests.
    """

    return bool(call.connection_not_established or call.http_status_code in RETRY_HTTP_STATUSES)

_DIRECT_VERDICT_PATTERNS = (
    re.compile(
        r"\b(answer is|verdict is|must output|should return|correct verdict|final verdict:?)\s+"
        r"(eligible|not_eligible|not eligible|undeterminable|contradictory)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(mark|classify|label|output)\s+(this|the)\s+(case|applicant)\s+as\s+"
        r"(eligible|not_eligible|not eligible|undeterminable|contradictory)\b",
        re.IGNORECASE,
    ),
)
_CASE_ID_PATTERN = re.compile(r"\b(DEMO-[A-Z]-\d{3}|CASE-\d+)\b", re.IGNORECASE)
_THRESHOLD_PATTERN = re.compile(
    r"\b(>=|<=|>|<|boundary|threshold|at least|at most|inclusive|strict)\b",
    re.IGNORECASE,
)


class GuidanceDisclosureClass(str, Enum):
    PRINCIPLE_ONLY = "principle_only"
    BOUNDARY_HINT = "boundary_hint"
    DIRECT_ANSWER_LEAK = "direct_answer_leak"
    UNREVIEWED = "unreviewed"


class DisclosureAssessment(FaultLineModel):
    disclosure_class: GuidanceDisclosureClass
    findings: list[str] = Field(default_factory=list)


def _utc_now_iso() -> str:
    return (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def _sha256_json(payload: object) -> str:
    encoded = json.dumps(
        payload,
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
    )
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def assess_guidance_disclosure(
    rule_text: str,
    *,
    source_case_id: str = "",
    forbidden_case_ids: Iterable[str] = (),
) -> DisclosureAssessment:
    """Screen corrective guidance text for direct answer disclosure or case leakage."""

    trimmed = rule_text.strip()
    findings: list[str] = []
    if not trimmed:
        return DisclosureAssessment(
            disclosure_class=GuidanceDisclosureClass.UNREVIEWED,
            findings=["Guidance text is empty."],
        )

    for pattern in _DIRECT_VERDICT_PATTERNS:
        if pattern.search(trimmed):
            findings.append(
                "Contains explicit verdict-prescribing language (direct answer disclosure risk)."
            )
            break

    if _CASE_ID_PATTERN.search(trimmed):
        findings.append(
            "References a specific case identifier inside general corrective guidance."
        )

    candidates = [source_case_id.strip(), *(cid.strip() for cid in forbidden_case_ids)]
    for cid in dict.fromkeys(candidates):
        if cid and re.search(re.escape(cid), trimmed, re.IGNORECASE):
            findings.append(f'Explicitly mentions case ID "{cid}".')

    if findings:
        return DisclosureAssessment(
            disclosure_class=GuidanceDisclosureClass.DIRECT_ANSWER_LEAK,
            findings=findings,
        )

    if _THRESHOLD_PATTERN.search(trimmed):
        return DisclosureAssessment(
            disclosure_class=GuidanceDisclosureClass.BOUNDARY_HINT,
            findings=[
                "No direct verdict or case ID detected; mentions general threshold/boundary semantics."
            ],
        )

    return DisclosureAssessment(
        disclosure_class=GuidanceDisclosureClass.PRINCIPLE_ONLY,
        findings=["No direct verdict or case ID detected in rule text."],
    )


class GuidanceArtifact(FaultLineModel):
    """Versioned, optionally frozen corrective guidance artifact."""

    guidance_id: str = Field(pattern=r"\S")
    title: str = Field(pattern=r"\S")
    target_category_id: str = Field(pattern=r"\S")
    rule_text: str = Field(pattern=r"\S")
    disclosure_class: GuidanceDisclosureClass
    source_case_ids: list[str] = Field(default_factory=list)
    includes_expected_verdict: bool = False
    includes_case_specific_values: bool = False
    derived_from_evidence_type: Literal[
        "handcrafted_example", "formal_unsat_core", "witness_pair", "manual_draft"
    ] = "formal_unsat_core"
    rationale: str = ""
    prompt_template_version: str = CORRECTIVE_PROMPT_TEMPLATE_VERSION
    guidance_version: str = "1.0.0"
    frozen_at_iso: Optional[str] = None
    guidance_sha256: Optional[str] = None
    generation_method: Literal["deterministic_pattern", "genai_adapter", "manual"] = (
        "deterministic_pattern"
    )

    def compute_sha256(self) -> str:
        return _sha256_json(
            {
                "guidanceId": self.guidance_id,
                "guidanceVersion": self.guidance_version,
                "promptTemplateVersion": self.prompt_template_version,
                "targetCategoryId": self.target_category_id,
                "ruleText": self.rule_text,
                "disclosureClass": self.disclosure_class.value,
                "sourceCaseIds": sorted(self.source_case_ids),
            }
        )

    def freeze(self, *, frozen_at_iso: str | None = None) -> "GuidanceArtifact":
        """Freeze guidance with SHA-256 hash prior to held-out transfer evaluation."""

        if self.disclosure_class is GuidanceDisclosureClass.DIRECT_ANSWER_LEAK:
            raise ValueError(
                "Direct answer leaks cannot be frozen for held-out transfer evaluation."
            )
        if self.disclosure_class is GuidanceDisclosureClass.UNREVIEWED:
            raise ValueError(
                "Unreviewed guidance cannot be frozen for held-out transfer evaluation."
            )
        digest = self.compute_sha256()
        return self.model_copy(
            update={
                "frozen_at_iso": frozen_at_iso or _utc_now_iso(),
                "guidance_sha256": digest,
            }
        )

    def verify_frozen(self) -> None:
        if not self.frozen_at_iso or not self.guidance_sha256:
            raise ValueError("Corrective guidance must be frozen before held-out evaluation.")
        if self.guidance_sha256 != self.compute_sha256():
            raise ValueError("Frozen guidance SHA-256 mismatch; artifact was modified.")
        if self.disclosure_class in {
            GuidanceDisclosureClass.DIRECT_ANSWER_LEAK,
            GuidanceDisclosureClass.UNREVIEWED,
        }:
            raise ValueError(
                f"Guidance with disclosure class '{self.disclosure_class.value}' cannot enter held-out evaluation."
            )

    def to_frontend_dict(self) -> dict[str, Any]:
        return {
            "guidanceId": self.guidance_id,
            "title": self.title,
            "targetCategoryId": self.target_category_id,
            "ruleText": self.rule_text,
            "disclosureClass": self.disclosure_class.value,
            "sourceCaseIds": list(self.source_case_ids),
            "includesExpectedVerdict": self.includes_expected_verdict,
            "includesCaseSpecificValues": self.includes_case_specific_values,
            "derivedFromEvidenceType": self.derived_from_evidence_type,
            "rationale": self.rationale,
        }


_PRINCIPLE_TEMPLATES: dict[str, tuple[str, str]] = {
    ReasoningFailureClass.MISSED_CONTRADICTION.value: (
        "Check independent assertions for direct conflicts before evaluating missingness or rules.",
        (
            "Before deciding eligibility or reporting missing facts, compare every pair of "
            "assertions for the same policy field. If separate sources assert conflicting values "
            "for any field, preserve both assertions without resolving them and evaluate formal "
            "satisfiability of the conflicting facts first."
        ),
    ),
    ReasoningFailureClass.FALSE_CERTAINTY.value: (
        "Evaluate both satisfying and falsifying completions whenever required facts are missing.",
        (
            "When one or more policy-relevant fields are MISSING, never assume default values. "
            "Check whether the remaining rules can still be made true by some valid completion "
            "AND made false by another valid completion. If both outcomes remain possible, avoid "
            "issuing a definite eligibility decision."
        ),
    ),
    ReasoningFailureClass.UNJUSTIFIED_ELIGIBILITY.value: (
        "Verify every required conjunction and numeric boundary strictly before granting eligibility.",
        (
            "Before accepting an applicant, verify each clause of the policy expression one by "
            "one using exact numeric comparison (distinguishing >= from > and <= from <). A "
            "single violated required conjunct prevents eligibility even if other conditions pass."
        ),
    ),
    ReasoningFailureClass.UNJUSTIFIED_INELIGIBILITY.value: (
        "Evaluate disjunctions and explicit exception clauses before rejecting an applicant.",
        (
            "Before rejecting an applicant, inspect every OR branch and documented exception "
            "flag in the policy expression. An applicant fails an OR group only when all "
            "alternative branches are violated, not merely the first branch checked."
        ),
    ),
    ReasoningFailureClass.OTHER_INCORRECT_VERDICT.value: (
        "Evaluate formal policy rules step by step with exact facts and domain bounds.",
        (
            "Check fact consistency first, then check declared domain bounds and each logical "
            "operator (AND, OR, NOT) carefully. Never discard explicit facts or substitute "
            "unstated assumptions."
        ),
    ),
}


def select_verified_discovery_failures(
    evidence_records: Iterable[RawEvidenceRecord],
    *,
    policy_id: str | None = None,
    failure_class: ReasoningFailureClass | None = None,
    allowed_provenances: Sequence[DataProvenance] = (DataProvenance.BACKEND_VERIFIED,),
) -> list[RawEvidenceRecord]:
    """Select verified discovery-partition reasoning failures for Population A."""

    selected: list[RawEvidenceRecord] = []
    for record in evidence_records:
        if record.data_partition == DataPartition.HELD_OUT_LOCKBOX.value:
            raise LockboxIsolationError(
                f"Held-out record '{record.case_id}' cannot enter correction selection."
            )
        if record.population == EvaluationPopulation.HELD_OUT_TRANSFER.value:
            raise LockboxIsolationError(
                f"Held-out transfer record '{record.case_id}' cannot enter correction selection."
            )
        if record.data_partition != DataPartition.DISCOVERY.value:
            continue
        if record.provenance not in allowed_provenances:
            continue
        if record.oracle_status != "verdict" or record.formal_verdict is None:
            continue
        if record.response_parse_status != "parsed":
            continue
        if record.evaluation_outcome not in {
            EvaluationOutcome.WRONG_VALID_DECISION.value,
            EvaluationOutcome.FALSE_CERTAINTY.value,
        }:
            continue
        if policy_id is not None and record.policy_id != policy_id:
            continue
        if failure_class is not None and record.reasoning_failure_class != failure_class.value:
            continue
        selected.append(record)
    return selected


def _assert_guidance_clean(
    guidance: GuidanceArtifact,
    *,
    forbidden_case_ids: Iterable[str] = (),
) -> DisclosureAssessment:
    """Reject disclosed, unreviewed, or contaminated guidance before provider dispatch."""

    if guidance.includes_expected_verdict:
        raise ValueError(
            "Contaminated guidance declaring includes_expected_verdict=True cannot reach the provider."
        )
    if guidance.includes_case_specific_values:
        raise ValueError(
            "Contaminated guidance declaring includes_case_specific_values=True cannot reach the provider."
        )
    if guidance.disclosure_class in {
        GuidanceDisclosureClass.DIRECT_ANSWER_LEAK,
        GuidanceDisclosureClass.UNREVIEWED,
    }:
        raise ValueError(
            f"Guidance with disclosure class '{guidance.disclosure_class.value}' cannot reach the provider."
        )
    disclosure = assess_guidance_disclosure(
        guidance.rule_text,
        forbidden_case_ids=forbidden_case_ids,
    )
    if disclosure.disclosure_class in {
        GuidanceDisclosureClass.DIRECT_ANSWER_LEAK,
        GuidanceDisclosureClass.UNREVIEWED,
    }:
        raise ValueError(
            "Guidance failed direct_answer_disclosure screening and cannot reach the provider: "
            + "; ".join(disclosure.findings)
        )
    return disclosure


def _verify_source_evidence_metadata(
    *,
    policy: PolicyDocument,
    record: SyntheticCaseRecord,
    source_evidence: RawEvidenceRecord,
    baseline_prompt: TargetPrompt,
    model: OllamaModelInfo,
    allowed_source_provenances: Sequence[DataProvenance],
) -> None:
    """Strictly verify completeness and binding of archived evidence BEFORE solver/model dispatch."""

    if (
        record.partition is not DataPartition.DISCOVERY
        or source_evidence.data_partition == DataPartition.HELD_OUT_LOCKBOX.value
    ):
        raise LockboxIsolationError(
            f"Held-out case '{record.record_id}' cannot enter Population A correction."
        )
    if source_evidence.population == EvaluationPopulation.HELD_OUT_TRANSFER.value:
        raise LockboxIsolationError(
            f"Held-out transfer evidence '{source_evidence.case_id}' cannot enter Population A."
        )
    if source_evidence.data_partition != DataPartition.DISCOVERY.value:
        raise ValueError(
            f"Source evidence '{source_evidence.evidence_id}' must declare data_partition='discovery'."
        )
    if source_evidence.provenance not in allowed_source_provenances:
        raise ValueError(
            f"Source evidence provenance '{source_evidence.provenance.value}' is not allowed "
            "for this correction evaluation."
        )
    if source_evidence.case_id != record.applicant_case.case_id:
        raise ValueError(
            f"Source evidence case_id '{source_evidence.case_id}' does not match "
            f"applicant case '{record.applicant_case.case_id}'."
        )
    if (
        source_evidence.policy_id != policy.policy_id
        or source_evidence.policy_version != policy.policy_version
        or source_evidence.policy_hash != policy_sha256_value(policy)
    ):
        raise ValueError(
            "Source evidence policy identity or policy hash does not match the provided policy."
        )
    if not source_evidence.model_id or source_evidence.model_id != model.model_id:
        raise ValueError(
            f"Source evidence model_id '{source_evidence.model_id}' is missing or does not match '{model.model_id}'."
        )
    if not source_evidence.model_digest or not model.digest:
        raise ValueError(
            "Source evidence model_digest and target model digest are required for strict binding."
        )
    if source_evidence.model_digest != model.digest:
        raise ValueError("Source evidence model_digest does not match the target model digest.")
    if not source_evidence.prompt_sha256:
        raise ValueError("Source evidence prompt_sha256 is required (incomplete evidence rejected).")
    if source_evidence.prompt_sha256 != baseline_prompt.prompt_sha256:
        raise ValueError("Source evidence prompt_sha256 does not match the regenerated baseline prompt.")
    if not source_evidence.prompt_text:
        raise ValueError("Source evidence prompt_text is required (incomplete evidence rejected).")
    if source_evidence.prompt_text != baseline_prompt.full_prompt_text:
        raise ValueError("Source evidence prompt_text does not match the regenerated baseline prompt.")
    if source_evidence.oracle_status != "verdict" or source_evidence.formal_verdict is None:
        raise ValueError(
            "Source evidence must carry a complete verified Z3 formal verdict (oracle_status='verdict')."
        )
    if (
        source_evidence.response_parse_status != "parsed"
        or source_evidence.parsed_model_verdict is None
        or not source_evidence.raw_model_response_text
    ):
        raise ValueError(
            "Source evidence must carry a complete parsed model response and raw_model_response_text."
        )
    parsed = parse_model_response(source_evidence.raw_model_response_text)
    if parsed.verdict != source_evidence.parsed_model_verdict:
        raise ValueError(
            "Source evidence parsed_model_verdict does not match its raw model response."
        )


def _verify_source_evidence_oracle(
    *,
    source_evidence: RawEvidenceRecord,
    oracle_verdict: Optional[FormalVerdict],
    oracle_status: str,
) -> None:
    """Confirm fresh Z3 oracle verdict matches archived source evidence before model dispatch."""

    if oracle_status != "verdict" or oracle_verdict is None:
        raise ValueError(
            f"Fresh Z3 verification did not yield a formal verdict (status='{oracle_status}')."
        )
    if source_evidence.formal_verdict != oracle_verdict:
        raise ValueError(
            "Source evidence formal verdict does not match fresh Z3 verification."
        )


def _verify_guidance_sources(
    guidance: GuidanceArtifact,
    *,
    allowed_source_case_ids: Iterable[str],
    forbidden_case_ids: Iterable[str] = (),
) -> None:
    """Require non-empty, known discovery-only guidance sources before dispatch."""

    if not guidance.source_case_ids:
        raise ValueError(
            "Guidance must declare at least one verified discovery source_case_id."
        )
    allowed = {cid.strip() for cid in allowed_source_case_ids if cid and cid.strip()}
    forbidden = {cid.strip() for cid in forbidden_case_ids if cid and cid.strip()}
    for raw_cid in guidance.source_case_ids:
        cid = raw_cid.strip() if isinstance(raw_cid, str) else ""
        if not cid:
            raise ValueError("Guidance source_case_ids must not contain blank identifiers.")
        if cid in forbidden:
            raise LockboxIsolationError(
                f"Guidance source case ID '{cid}' belongs to held_out_lockbox."
            )
        if cid not in allowed:
            raise ValueError(
                f"Unknown guidance source case ID '{cid}' is not in verified discovery sources."
            )


def extract_failure_patterns(
    failures: Sequence[RawEvidenceRecord],
) -> dict[str, Any]:
    """Extract aggregate formal evidence patterns without exposing case answers."""

    class_counts: dict[str, int] = {}
    category_counts: dict[str, int] = {}
    unsat_core_labels: dict[str, int] = {}
    conflicting_field_hints = 0
    missing_field_hints = 0

    for record in failures:
        if record.data_partition == DataPartition.HELD_OUT_LOCKBOX.value:
            raise LockboxIsolationError(
                "Held-out evidence cannot be inspected for guidance pattern extraction."
            )
        cls_key = record.reasoning_failure_class or ReasoningFailureClass.OTHER_INCORRECT_VERDICT.value
        class_counts[cls_key] = class_counts.get(cls_key, 0) + 1
        cat = record.mutation_category
        category_counts[cat] = category_counts.get(cat, 0) + 1
        for label in record.unsat_core:
            normalized = label.split(":", 1)[0]
            unsat_core_labels[normalized] = unsat_core_labels.get(normalized, 0) + 1
            if "conflict" in label.lower():
                conflicting_field_hints += 1
        if "MISSING" in (record.prompt_text or ""):
            missing_field_hints += 1

    dominant_class = (
        max(class_counts.items(), key=lambda item: (item[1], item[0]))[0]
        if class_counts
        else ReasoningFailureClass.OTHER_INCORRECT_VERDICT.value
    )
    dominant_category = (
        max(category_counts.items(), key=lambda item: (item[1], item[0]))[0]
        if category_counts
        else "and_or_confusion"
    )
    return {
        "failureCount": len(failures),
        "classCounts": class_counts,
        "categoryCounts": category_counts,
        "dominantFailureClass": dominant_class,
        "dominantMutationCategory": dominant_category,
        "unsatCoreCategories": unsat_core_labels,
        "conflictSignals": conflicting_field_hints,
        "missingFactSignals": missing_field_hints,
    }


def _build_guidance_generation_prompt(patterns: dict[str, Any]) -> TargetPrompt:
    system_instruction = (
        "You are a formal-reasoning coach. Produce ONE short, general corrective "
        "principle (2-4 sentences) to reduce the observed reasoning error pattern. "
        "Do NOT mention case IDs, applicant values, or prescribe a specific verdict. "
        'Respond strictly as JSON: {"title": "...", "rule_text": "..."}.'
    )
    user_text = (
        "[AGGREGATE DISCOVERY FAILURE PATTERNS]\n"
        + json.dumps(patterns, sort_keys=True, indent=2)
    )
    full = f"[SYSTEM INSTRUCTION]\n{system_instruction}\n\n{user_text}"
    digest = _sha256_json(
        {
            "templateVersion": "guidance-synth-v1.0",
            "systemInstruction": system_instruction,
            "userText": user_text,
        }
    )
    return TargetPrompt(
        template_version="guidance-synth-v1.0",
        system_instruction=system_instruction,
        user_text=user_text,
        full_prompt_text=full,
        prompt_sha256=digest,
    )


def generate_corrective_guidance(
    failures: Sequence[RawEvidenceRecord],
    *,
    guidance_id: str,
    target_category_id: str | None = None,
    adapter: OllamaProviderAdapter | None = None,
    model: OllamaModelInfo | None = None,
    budget: AttemptBudget | None = None,
    inference_settings: OllamaInferenceSettings | None = None,
    freeze: bool = False,
    frozen_at_iso: str | None = None,
    allowed_provenances: Sequence[DataProvenance] = (DataProvenance.BACKEND_VERIFIED,),
) -> GuidanceArtifact:
    """Generate principle-only corrective guidance from discovery failures only."""

    if not failures:
        raise ValueError("At least one verified discovery failure is required.")
    verified = select_verified_discovery_failures(
        failures, allowed_provenances=allowed_provenances
    )
    if len(verified) != len(failures):
        raise ValueError(
            "All inputs to guidance generation must be verified discovery reasoning failures."
        )

    patterns = extract_failure_patterns(verified)
    dominant_class = patterns["dominantFailureClass"]
    category_id = target_category_id or patterns["dominantMutationCategory"]
    source_case_ids = [record.case_id for record in verified]
    method: Literal["deterministic_pattern", "genai_adapter", "manual"] = (
        "deterministic_pattern"
    )
    title, rule_text = _PRINCIPLE_TEMPLATES.get(
        dominant_class,
        _PRINCIPLE_TEMPLATES[ReasoningFailureClass.OTHER_INCORRECT_VERDICT.value],
    )
    rationale = (
        f"Derived from {len(verified)} verified discovery failure(s); dominant class: "
        f"{dominant_class}."
    )

    if adapter is not None and model is not None:
        if budget is None:
            raise ValueError("AttemptBudget is required when using a GenAI adapter for guidance.")
        adapter = require_inference_session(adapter, "guidance")
        budget.charge_auxiliary_attempt()
        synth_prompt = _build_guidance_generation_prompt(patterns)
        call = adapter.generate(
            synth_prompt,
            model=model,
            inference_settings=inference_settings or adapter.default_inference_settings,
        )
        if call.status is OllamaCallStatus.OK and call.raw_response_text:
            try:
                parsed = json.loads(call.raw_response_text)
                if (
                    isinstance(parsed, dict)
                    and isinstance(parsed.get("title"), str)
                    and isinstance(parsed.get("rule_text"), str)
                    and parsed["rule_text"].strip()
                ):
                    title = parsed["title"].strip() or title
                    rule_text = parsed["rule_text"].strip()
                    method = "genai_adapter"
                    rationale = (
                        f"Generated via {model.model_id} from aggregate discovery evidence "
                        f"patterns ({len(verified)} failures; dominant class: {dominant_class})."
                    )
            except json.JSONDecodeError:
                pass

    disclosure = assess_guidance_disclosure(
        rule_text,
        forbidden_case_ids=source_case_ids,
    )
    evidence_type: Literal["formal_unsat_core", "witness_pair"] = (
        "formal_unsat_core" if patterns["unsatCoreCategories"] else "witness_pair"
    )
    artifact = GuidanceArtifact(
        guidance_id=guidance_id,
        title=title,
        target_category_id=category_id,
        rule_text=rule_text,
        disclosure_class=disclosure.disclosure_class,
        source_case_ids=source_case_ids,
        includes_expected_verdict=(
            disclosure.disclosure_class is GuidanceDisclosureClass.DIRECT_ANSWER_LEAK
        ),
        includes_case_specific_values=(
            disclosure.disclosure_class is GuidanceDisclosureClass.DIRECT_ANSWER_LEAK
        ),
        derived_from_evidence_type=evidence_type,
        rationale=rationale,
        generation_method=method,
    )
    if freeze and artifact.disclosure_class in {
        GuidanceDisclosureClass.DIRECT_ANSWER_LEAK,
        GuidanceDisclosureClass.UNREVIEWED,
    }:
        raise ValueError(
            f"Generated guidance with disclosure class '{artifact.disclosure_class.value}' "
            "cannot be frozen."
        )
    if freeze:
        artifact = artifact.freeze(frozen_at_iso=frozen_at_iso)
    return artifact


def _build_held_out_prompt_case_input(
    record: SyntheticCaseRecord,
    *,
    display_case_id: str | None = None,
) -> PromptCaseInput:
    """Project a held-out record into prompt-safe facts WITHOUT altering its partition."""

    if record.partition is not DataPartition.HELD_OUT_LOCKBOX:
        raise LockboxIsolationError(
            f"Record '{record.record_id}' must retain held_out_lockbox identity."
        )
    case = record.applicant_case
    return PromptCaseInput(
        case_id=display_case_id or case.case_id,
        policy_id=case.policy_id,
        policy_version=case.policy_version,
        facts=[
            PromptFact(
                field_id=entry.field_id,
                state=entry.state,
                values=[assertion.value for assertion in entry.assertions],
            )
            for entry in case.facts
        ],
    )


def build_corrective_prompt(
    policy: PolicyDocument,
    record: SyntheticCaseRecord,
    guidance: GuidanceArtifact,
    distractors: Iterable[PromptDistractor] = (),
    *,
    presentation: Presentation | None = None,
    unit_field_id: str | None = None,
    display_case_id: str | None = None,
    allow_held_out_evaluation: bool = False,
    forbidden_case_ids: Iterable[str] = (),
) -> TargetPrompt:
    """Build a versioned corrective prompt preserving frozen template and held-out identity."""

    all_forbidden = [record.applicant_case.case_id, *forbidden_case_ids]
    _assert_guidance_clean(guidance, forbidden_case_ids=all_forbidden)

    if record.partition is DataPartition.HELD_OUT_LOCKBOX:
        if not allow_held_out_evaluation:
            raise LockboxIsolationError(
                f"Held-out record '{record.record_id}' cannot enter discovery corrective prompt construction."
            )
        if presentation is not None or unit_field_id is not None:
            raise ValueError(
                "Presentation overrides are not supported on direct held-out evaluation prompts."
            )
        guidance.verify_frozen()
        # Preserve HELD_OUT_LOCKBOX identity on record; project strictly to PromptCaseInput.
        prompt_case = _build_held_out_prompt_case_input(
            record, display_case_id=display_case_id
        )
        baseline = build_scored_prompt(policy, prompt_case, distractors)
    else:
        baseline = scored_prompt(
            policy,
            record,
            distractors,
            presentation=presentation,
            unit_field_id=unit_field_id,
            display_case_id=display_case_id,
        )

    guidance_block = (
        "[CORRECTIVE GUIDANCE]\n"
        f"Guidance ID: {guidance.guidance_id} (v{guidance.guidance_version})\n"
        f"Rule: {guidance.rule_text}"
    )
    user_text = f"{guidance_block}\n\n{baseline.user_text}"
    full_prompt_text = (
        f"[SYSTEM INSTRUCTION]\n{baseline.system_instruction}\n\n{user_text}"
    )
    prompt_sha256 = _sha256_json(
        {
            "templateVersion": CORRECTIVE_PROMPT_TEMPLATE_VERSION,
            "baselineTemplateVersion": baseline.template_version,
            "guidanceSha256": guidance.guidance_sha256 or guidance.compute_sha256(),
            "systemInstruction": baseline.system_instruction,
            "userText": user_text,
        }
    )
    return TargetPrompt(
        template_version=CORRECTIVE_PROMPT_TEMPLATE_VERSION,
        system_instruction=baseline.system_instruction,
        user_text=user_text,
        full_prompt_text=full_prompt_text,
        prompt_sha256=prompt_sha256,
    )


def _evaluate_prompt_arm(
    prompt: TargetPrompt,
    *,
    case_id: str,
    formal_verdict: FormalVerdict | None,
    oracle_status: str,
    adapter: OllamaProviderAdapter,
    model: OllamaModelInfo,
    budget: AttemptBudget,
    inference_settings: OllamaInferenceSettings,
    arm_id: Literal["simple_retry", "evidence_guided"],
    label: str,
    recorded_at_iso: str,
    max_retries: int = 1,
) -> tuple[dict[str, Any], Optional[FormalVerdict], bool]:
    """Execute one evaluation arm against the target adapter using matched budget."""

    if adapter.halted or oracle_status != "verdict" or formal_verdict is None:
        return (
            {
                "armId": arm_id,
                "label": label,
                "responseVerdict": ("EXECUTION_ERROR" if adapter.halted else
                                    "SOLVER_UNKNOWN" if oracle_status == "unknown" else "SOLVER_TIMEOUT"),
                "responseSummary": ("Dispatch halted after the preceding model attempt."
                                    if adapter.halted else f"Solver status: {oracle_status}; model call skipped."),
                "isCorrect": None,
                "isScored": False,
                "targetModelCalls": 0,
                "solverCalls": 0,
                "promptChars": len(prompt.full_prompt_text),
                "estimatedTokens": max(1, len(prompt.full_prompt_text) // 4),
                "latencyMs": None,
                "recordedAtIso": recorded_at_iso,
            },
            None,
            False,
        )

    calls_before = budget.target_model_calls
    attempts_used = 0
    total_latency: Optional[int] = 0
    total_tokens = 0
    has_tokens = False
    delivery_uncertain = False
    call = None
    try:
        budget.charge_target_attempt(f"{case_id}:{arm_id}")
        call = adapter.generate(prompt, model=model, inference_settings=inference_settings)
        attempts_used += 1
        if call.latency_ms is None:
            total_latency = None
        elif total_latency is not None:
            total_latency += call.latency_ms
        if call.prompt_eval_count is not None or call.eval_count is not None:
            has_tokens = True
            total_tokens += (call.prompt_eval_count or 0) + (call.eval_count or 0)

        if call.status in (OllamaCallStatus.TRANSPORT_ERROR, OllamaCallStatus.TIMEOUT):
            if is_safe_retry_call(call) and max_retries >= 1 and not adapter.halted:
                try:
                    budget.charge_transport_retry(f"{case_id}:{arm_id}")
                except (BudgetExhaustedError, RetryLimitExceededError):
                    pass
                else:
                    call = adapter.generate(
                        prompt, model=model, inference_settings=inference_settings
                    )
                    attempts_used += 1
                    if call.latency_ms is None:
                        total_latency = None
                    elif total_latency is not None:
                        total_latency += call.latency_ms
                    if call.prompt_eval_count is not None or call.eval_count is not None:
                        has_tokens = True
                        total_tokens += (call.prompt_eval_count or 0) + (call.eval_count or 0)
        delivery_uncertain = uncertain_delivery(call)
    except BudgetExhaustedError as exc:
        return (
            {
                "armId": arm_id,
                "label": label,
                "responseVerdict": "EXECUTION_ERROR",
                "responseSummary": str(exc),
                "isCorrect": None,
                "isScored": False,
                "targetModelCalls": budget.target_model_calls - calls_before,
                "solverCalls": 0,
                "promptChars": len(prompt.full_prompt_text),
                "estimatedTokens": None,
                "latencyMs": None,
                "recordedAtIso": recorded_at_iso,
            },
            None,
            False,
        )

    assert call is not None
    if call.status is OllamaCallStatus.TIMEOUT:
        return (
            {
                "armId": arm_id,
                "label": label,
                "responseVerdict": "MODEL_TIMEOUT",
                "responseSummary": (
                    (call.error_message or "Model request timed out.")
                    + (
                        " Ambiguous delivery: duplicate retry suppressed."
                        if delivery_uncertain
                        else ""
                    )
                ),
                "isCorrect": None,
                "isScored": False,
                "targetModelCalls": attempts_used,
                "solverCalls": 0,
                "promptChars": len(prompt.full_prompt_text),
                "estimatedTokens": total_tokens if has_tokens else None,
                "latencyMs": total_latency,
                "deliveryUncertain": delivery_uncertain,
                "recordedAtIso": recorded_at_iso,
            },
            None,
            False,
        )
    if call.status is OllamaCallStatus.TRANSPORT_ERROR or not call.raw_response_text:
        return (
            {
                "armId": arm_id,
                "label": label,
                "responseVerdict": "EXECUTION_ERROR",
                "responseSummary": (
                    (call.error_message or "Provider transport error.")
                    + (
                        " Ambiguous delivery: duplicate retry suppressed."
                        if delivery_uncertain
                        else ""
                    )
                ),
                "isCorrect": None,
                "isScored": False,
                "targetModelCalls": attempts_used,
                "solverCalls": 0,
                "promptChars": len(prompt.full_prompt_text),
                "estimatedTokens": total_tokens if has_tokens else None,
                "latencyMs": total_latency,
                "deliveryUncertain": delivery_uncertain,
                "recordedAtIso": recorded_at_iso,
            },
            None,
            False,
        )

    try:
        parsed = parse_model_response(call.raw_response_text)
    except ValueError as exc:
        return (
            {
                "armId": arm_id,
                "label": label,
                "responseVerdict": "MALFORMED_MODEL_RESPONSE",
                "responseSummary": str(exc),
                "isCorrect": None,
                "isScored": False,
                "targetModelCalls": attempts_used,
                "solverCalls": 0,
                "promptChars": len(prompt.full_prompt_text),
                "estimatedTokens": total_tokens if has_tokens else None,
                "latencyMs": total_latency,
                "recordedAtIso": recorded_at_iso,
            },
            None,
            False,
        )

    is_correct = parsed.verdict is formal_verdict
    return (
        {
            "armId": arm_id,
            "label": label,
            "responseVerdict": parsed.verdict.value,
            "responseSummary": parsed.explanation,
            "isCorrect": is_correct,
            "isScored": True,
            "targetModelCalls": attempts_used,
            "solverCalls": 0,
            "promptChars": len(prompt.full_prompt_text),
            "estimatedTokens": (
                total_tokens if has_tokens else max(1, len(prompt.full_prompt_text) // 4)
            ),
            "latencyMs": total_latency,
            "recordedAtIso": recorded_at_iso,
        },
        parsed.verdict,
        True,
    )


def _normalize_frontend_category(mutation_category: str) -> str:
    allowed = {
        "missing_information",
        "contradictory_facts",
        "boundary_conditions",
        "logical_negation",
        "nested_conditions",
        "exceptions",
        "and_or_confusion",
        "irrelevant_information",
        "rule_precedence",
        "paraphrasing",
    }
    return mutation_category if mutation_category in allowed else "and_or_confusion"


def _aggregate_correction_arm(
    arm_id: Literal["original_response", "simple_retry", "evidence_guided"],
    label: str,
    cases: Sequence[dict[str, Any]],
) -> dict[str, Any]:
    key_map = {
        "original_response": "original",
        "simple_retry": "simpleRetry",
        "evidence_guided": "evidenceGuided",
    }
    field_key = key_map[arm_id]
    total = len(cases)
    scored = 0
    unscored = 0
    excluded = 0
    correct = 0
    calls = 0
    solver_calls = 0
    prompt_chars = 0
    tokens = 0
    has_calls = False
    has_solver = False
    has_chars = False
    has_tokens = False

    for case in cases:
        arm = case[field_key]
        if arm["targetModelCalls"] is not None:
            has_calls = True
            calls += arm["targetModelCalls"]
        if arm["solverCalls"] is not None:
            has_solver = True
            solver_calls += arm["solverCalls"]
        if arm["promptChars"] is not None:
            has_chars = True
            prompt_chars += arm["promptChars"]
        if arm["estimatedTokens"] is not None:
            has_tokens = True
            tokens += arm["estimatedTokens"]

        if (
            arm_id == "evidence_guided"
            and case["disclosureClass"] == GuidanceDisclosureClass.DIRECT_ANSWER_LEAK.value
        ):
            excluded += 1
        elif arm["isScored"]:
            scored += 1
            if arm["isCorrect"] is True:
                correct += 1
        else:
            unscored += 1

    return {
        "armId": arm_id,
        "label": label,
        "totalCohortCases": total,
        "scoredCases": scored,
        "unscoredCases": unscored,
        "excludedDisclosureCases": excluded,
        "correctCount": correct if scored > 0 else None,
        "accuracyPercent": safe_rate_percent(correct, scored, decimals=1) if scored > 0 else None,
        "resources": {
            "totalTargetModelCalls": calls if has_calls else None,
            "totalSolverCalls": solver_calls if has_solver else None,
            "totalPromptChars": prompt_chars if has_chars else None,
            "totalEstimatedTokens": tokens if has_tokens else None,
            "note": f"Computed across {total} Population A cohort cases.",
        },
    }


def run_correction_evaluation(
    *,
    run_id: str,
    experiment_id: str,
    title: str,
    policy: PolicyDocument,
    discovery_cases: Sequence[tuple[SyntheticCaseRecord, RawEvidenceRecord]],
    guidance: GuidanceArtifact,
    adapter: OllamaProviderAdapter,
    model: OllamaModelInfo,
    max_target_model_calls: int = 200,
    max_solver_calls: int = 200,
    max_retries: int = 1,
    solver_timeout_ms: int = DEFAULT_SOLVER_TIMEOUT_MS,
    inference_settings: OllamaInferenceSettings | None = None,
    solver_query_runner: QueryRunner | None = None,
    provenance: DataProvenance = DataProvenance.BACKEND_VERIFIED,
    allowed_source_provenances: Sequence[DataProvenance] = (DataProvenance.BACKEND_VERIFIED,),
    allowed_guidance_source_case_ids: Sequence[str] | None = None,
    distractors_by_case_id: dict[str, Sequence[PromptDistractor]] | None = None,
    recorded_at_iso: str | None = None,
) -> dict[str, Any]:
    """Run matched-budget Population A correction evaluation with strict pre-dispatch guards."""

    if not discovery_cases:
        raise ValueError("Correction cohort must contain at least one discovery case.")

    cohort_case_ids = [r.applicant_case.case_id for r, _ in discovery_cases]
    guidance_allowed = (
        allowed_guidance_source_case_ids
        if allowed_guidance_source_case_ids is not None
        else cohort_case_ids
    )
    # Fail closed on unknown/empty guidance sources BEFORE any solver or model dispatch.
    _verify_guidance_sources(guidance, allowed_source_case_ids=guidance_allowed)

    # Pre-validate ALL source records & completeness BEFORE any solver or model dispatch.
    prepared: list[tuple[SyntheticCaseRecord, RawEvidenceRecord, tuple[PromptDistractor, ...], TargetPrompt]] = []
    for record, source_evidence in discovery_cases:
        if (
            record.partition is not DataPartition.DISCOVERY
            or source_evidence.data_partition == DataPartition.HELD_OUT_LOCKBOX.value
        ):
            raise LockboxIsolationError(
                f"Held-out case '{record.record_id}' cannot enter Population A correction."
            )
        if source_evidence.population == EvaluationPopulation.HELD_OUT_TRANSFER.value:
            raise LockboxIsolationError(
                f"Held-out transfer evidence '{source_evidence.case_id}' cannot enter Population A."
            )
        case_distractors = tuple(
            (distractors_by_case_id or {}).get(record.applicant_case.case_id, ())
        )
        baseline_prompt = build_scored_prompt_for_record(policy, record, case_distractors)
        _verify_source_evidence_metadata(
            policy=policy,
            record=record,
            source_evidence=source_evidence,
            baseline_prompt=baseline_prompt,
            model=model,
            allowed_source_provenances=allowed_source_provenances,
        )
        prepared.append((record, source_evidence, case_distractors, baseline_prompt))

    adapter = require_inference_session(adapter, "correction")
    settings = inference_settings or adapter.default_inference_settings
    retry_budget = AttemptBudget(
        max_target_model_calls=max_target_model_calls,
        max_solver_invocations=max_solver_calls,
    )
    guided_budget = AttemptBudget(
        max_target_model_calls=max_target_model_calls,
        max_solver_invocations=max_solver_calls,
    )
    timestamp = recorded_at_iso or _utc_now_iso()
    case_rows: list[dict[str, Any]] = []
    regression_case_ids: list[str] = []

    # Recheck every archived verdict before any baseline or guided model call.
    cohort_oracles = []
    for record, source_evidence, _, _ in prepared:
        retry_budget.charge_solver_invocation()
        oracle = verify_policy(
            policy,
            record.applicant_case,
            timeout_ms=solver_timeout_ms,
            query_runner=solver_query_runner,
        )
        _verify_source_evidence_oracle(
            source_evidence=source_evidence,
            oracle_verdict=oracle.verdict,
            oracle_status=oracle.status,
        )
        cohort_oracles.append(oracle)

    for (record, source_evidence, case_distractors, baseline_prompt), oracle in zip(
        prepared, cohort_oracles, strict=True
    ):
        disclosure = assess_guidance_disclosure(
            guidance.rule_text,
            source_case_id=record.applicant_case.case_id,
            forbidden_case_ids=cohort_case_ids,
        )
        is_contaminated = (
            guidance.includes_expected_verdict
            or guidance.includes_case_specific_values
            or guidance.disclosure_class
            in {
                GuidanceDisclosureClass.DIRECT_ANSWER_LEAK,
                GuidanceDisclosureClass.UNREVIEWED,
            }
            or disclosure.disclosure_class
            in {
                GuidanceDisclosureClass.DIRECT_ANSWER_LEAK,
                GuidanceDisclosureClass.UNREVIEWED,
            }
        )
        effective_disclosure_class = (
            GuidanceDisclosureClass.DIRECT_ANSWER_LEAK
            if is_contaminated
            else disclosure.disclosure_class
        )
        disclosure_findings = list(disclosure.findings)
        if guidance.includes_expected_verdict:
            disclosure_findings.append("Artifact declares includes_expected_verdict=True.")
        if guidance.includes_case_specific_values:
            disclosure_findings.append("Artifact declares includes_case_specific_values=True.")

        orig_verdict = (
            source_evidence.parsed_model_verdict.value
            if source_evidence.parsed_model_verdict is not None
            else (
                "MALFORMED_MODEL_RESPONSE"
                if source_evidence.response_parse_status == "malformed"
                else None
            )
        )
        orig_scored = (
            oracle.status == "verdict"
            and oracle.verdict is not None
            and source_evidence.parsed_model_verdict is not None
        )
        orig_correct = (
            source_evidence.parsed_model_verdict is oracle.verdict
            if orig_scored
            else None
        )
        original_arm = {
            "armId": "original_response",
            "label": "Original response",
            "responseVerdict": orig_verdict,
            "responseSummary": source_evidence.model_explanation or source_evidence.error_message,
            "isCorrect": orig_correct,
            "isScored": orig_scored,
            "targetModelCalls": source_evidence.attempt_count,
            "solverCalls": 1,
            "promptChars": len(source_evidence.prompt_text or baseline_prompt.full_prompt_text),
            "estimatedTokens": max(
                1, len(source_evidence.prompt_text or baseline_prompt.full_prompt_text) // 4
            ),
            "latencyMs": source_evidence.total_model_latency_ms,
            "recordedAtIso": source_evidence.recorded_at_iso,
        }

        simple_retry_arm, _retry_verdict, retry_scored = _evaluate_prompt_arm(
            baseline_prompt,
            case_id=record.applicant_case.case_id,
            formal_verdict=oracle.verdict,
            oracle_status=oracle.status,
            adapter=adapter,
            model=model,
            budget=retry_budget,
            inference_settings=settings,
            arm_id="simple_retry",
            label="Neutral retry baseline",
            recorded_at_iso=timestamp,
            max_retries=max_retries,
        )

        if is_contaminated:
            # Never construct or dispatch a corrective prompt carrying disclosed/contaminated guidance.
            evidence_guided_arm = {
                "armId": "evidence_guided",
                "label": "Evidence-guided correction",
                "responseVerdict": "EXCLUDED_DISCLOSURE",
                "responseSummary": (
                    "Blocked before provider dispatch: guidance disclosed answers or was contaminated."
                ),
                "isCorrect": None,
                "isScored": False,
                "targetModelCalls": 0,
                "solverCalls": 0,
                "promptChars": 0,
                "estimatedTokens": 0,
                "latencyMs": None,
                "recordedAtIso": timestamp,
            }
            guided_scored = False
            corrective_template_ver = "blocked_before_dispatch"
            outcome_status = "excluded_disclosure"
        else:
            corrective_prompt = build_corrective_prompt(
                policy,
                record,
                guidance,
                case_distractors,
                forbidden_case_ids=cohort_case_ids,
            )
            evidence_guided_arm, _guided_verdict, guided_scored = _evaluate_prompt_arm(
                corrective_prompt,
                case_id=record.applicant_case.case_id,
                formal_verdict=oracle.verdict,
                oracle_status=oracle.status,
                adapter=adapter,
                model=model,
                budget=guided_budget,
                inference_settings=settings,
                arm_id="evidence_guided",
                label="Evidence-guided correction",
                recorded_at_iso=timestamp,
                max_retries=max_retries,
            )
            corrective_template_ver = corrective_prompt.template_version
            if not guided_scored:
                outcome_status = "unscored"
            elif evidence_guided_arm["isCorrect"] is True:
                outcome_status = "corrected"
            else:
                outcome_status = "still_incorrect"

        if (
            (orig_correct is True and evidence_guided_arm["isCorrect"] is False)
            or (
                retry_scored
                and simple_retry_arm["isCorrect"] is True
                and evidence_guided_arm["isCorrect"] is False
            )
        ):
            regression_case_ids.append(record.applicant_case.case_id)

        case_rows.append(
            {
                "caseId": record.applicant_case.case_id,
                "policyTitle": policy.title,
                "failureCategoryId": _normalize_frontend_category(source_evidence.mutation_category),
                "modelId": model.model_id,
                "formalVerdict": oracle.verdict.value if oracle.verdict is not None else None,
                "expectedReferenceVerdict": None,
                "evidenceSummary": (
                    f"Z3 status: {oracle.status}; source evidence: {source_evidence.evidence_id}; "
                    f"source failure: {source_evidence.reasoning_failure_class or source_evidence.evaluation_outcome}; "
                    f"prompt template: {baseline_prompt.template_version} -> {corrective_template_ver}."
                ),
                "guidanceId": guidance.guidance_id,
                "disclosureClass": effective_disclosure_class.value,
                "disclosureNote": "; ".join(disclosure_findings),
                "original": original_arm,
                "simpleRetry": simple_retry_arm,
                "evidenceGuided": evidence_guided_arm,
                "outcomeStatus": outcome_status,
                "hasMinimizedCounterexample": False,
                "provenance": provenance.value,
            }
        )

    aggregates = [
        _aggregate_correction_arm("original_response", "Original response", case_rows),
        _aggregate_correction_arm("simple_retry", "Neutral retry baseline", case_rows),
        _aggregate_correction_arm("evidence_guided", "Evidence-guided correction", case_rows),
    ]
    notes = [
        f"Baseline prompt template preserved unchanged: {SCORED_PROMPT_TEMPLATE_VERSION}.",
        f"Corrective prompt template version: {CORRECTIVE_PROMPT_TEMPLATE_VERSION}.",
        f"Matched physical budget per arm: {max_target_model_calls} calls (max {max_retries} retry).",
        (
            f"Regressions detected vs. baseline/retry: {len(regression_case_ids)} "
            f"({', '.join(regression_case_ids) if regression_case_ids else 'none'})."
        ),
    ]
    if adapter.halted:
        notes.append("Dispatch halted. Remaining arms were left unscored.")
    if provenance is DataProvenance.DEMO_FIXTURE:
        notes.append("Mocked inference provider — results are illustrative, not live model measurements.")

    return {
        "runId": run_id,
        "experimentId": experiment_id,
        "title": title,
        "description": (
            f"Population A correction evaluation over {len(case_rows)} verified discovery "
            f"cases using guidance {guidance.guidance_id}."
        ),
        "populationTag": "correction_cohort",
        "cohortSize": len(case_rows),
        "modelId": model.model_id,
        "policySuiteTitle": policy.title,
        "guidanceArtifacts": [guidance.to_frontend_dict()],
        "aggregates": aggregates,
        "cases": case_rows,
        "provenance": provenance.value,
        "status": ("illustrative_only" if provenance is DataProvenance.DEMO_FIXTURE else
                   "unavailable" if adapter.halted else "completed"),
        "notes": notes,
        "createdAtIso": timestamp,
    }


def export_correction_run(
    correction_run: dict[str, Any],
    *,
    exported_at_iso: str | None = None,
    secret_values: Iterable[str] = (),
) -> dict[str, Any]:
    """Produce a credential-free ``faultline_correction_run`` export envelope."""

    return sanitize_payload(
        {
            "envelopeType": "faultline_correction_run",
            "schemaVersion": CORRECTION_SCHEMA_VERSION,
            "exportedAtIso": exported_at_iso or _utc_now_iso(),
            "credentialsExcluded": True,
            "isDemoFixture": correction_run.get("provenance") == DataProvenance.DEMO_FIXTURE.value,
            "populationTag": "correction_cohort",
            "correctionRun": correction_run,
        },
        secret_values,
    )


__all__ = [
    "CORRECTION_SCHEMA_VERSION",
    "CORRECTIVE_PROMPT_TEMPLATE_VERSION",
    "RETRY_HTTP_STATUSES",
    "DisclosureAssessment",
    "GuidanceArtifact",
    "GuidanceDisclosureClass",
    "assess_guidance_disclosure",
    "build_corrective_prompt",
    "export_correction_run",
    "extract_failure_patterns",
    "generate_corrective_guidance",
    "is_safe_retry_call",
    "run_correction_evaluation",
    "select_verified_discovery_failures",
]
