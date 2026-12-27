"""P6 adaptive mutation selection and random-search baseline comparison.

P6 compares an adaptive mutation-selection strategy against a seeded
random-search baseline under identical model settings, initial conditions,
and physical target-attempt budgets. The original scored prompt template
(``SCORED_PROMPT_TEMPLATE_VERSION``) is preserved unchanged as the baseline
prompt. The approved P5 model settings are frozen as the comparison baseline.
No live model calls are made by this module; the comparison protocol is
proposed for approval before execution.
"""

from __future__ import annotations

import json
import math
import random
from collections.abc import Iterable, Sequence
from datetime import datetime, timezone
from typing import Any, Literal, Optional

from pydantic import ConfigDict, Field, field_validator, model_validator
from pydantic.alias_generators import to_camel

from .evidence import RawEvidenceRecord
from .lockbox import DataPartition
from .mutations import ALL_MUTATION_CATEGORIES, MutationCategory
from .ollama_adapter import OllamaInferenceSettings
from .policy import FaultLineModel, FormalVerdict, PolicyDocument
from .prompts import SCORED_PROMPT_TEMPLATE_VERSION
from .templates import SCHOLARSHIP_BASIC_TEMPLATE

P6_SCHEMA_VERSION = "p6-adaptive-v2.0-proposed"
P6_RESULTS_DIR = "adaptive-results"

ADAPTIVE_ARMS = ("adaptive", "random")
DEFAULT_ATTEMPTS_PER_ARM = 40
DEFAULT_INDEPENDENT_RUNS = 3
DEFAULT_MUTATION_CATEGORIES = tuple(category for category in ALL_MUTATION_CATEGORIES if category not in {
    MutationCategory.EXCEPTIONS, MutationCategory.NESTED_CONDITIONS,
    MutationCategory.LOGICAL_NEGATION, MutationCategory.RULE_PRECEDENCE,
})

# Proposal defaults only. Approval is bound to a prepared manifest digest.
PROPOSED_RUN_SEEDS = (11, 12, 13)
UCB_EXPLORATION_RULE = (
    "sqrt(ln(total_attempts + 1) / (attempts_for_category + 1))"
)
FAILURE_SIGNATURE_DEFINITION = (
    "formal_verdict.value, evaluation_outcome, reasoning_failure_class"
)
STOPPING_RULE = (
    "equal physical attempt caps per arm and seed; retries consume that cap; "
    "comparisons require both arms to reach the cap in every seed"
)

# Baseline model settings frozen from the approved P5 pilot.
FROZEN_MODEL_ID = "llama3.2:3b"
FROZEN_MODEL_DIGEST = (
    "a80c4f17acd55265feec403c7aef86be0c25983ab279d83f3bcd3abbcb5b8b72"
)


def _utc_now_iso() -> str:
    return (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def _validate_iso_timestamp(value: str) -> str:
    text = value.strip()
    if not text:
        raise ValueError("Timestamp must be a non-empty ISO 8601 string.")
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError("Timestamp must be valid ISO 8601.") from exc
    if parsed.tzinfo is None:
        raise ValueError("Timestamp must include a UTC offset or 'Z'.")
    return text


def default_frozen_inference_settings() -> OllamaInferenceSettings:
    from .pilot import default_pilot_inference_settings

    return default_pilot_inference_settings()


class AdaptiveConfigError(ValueError):
    """Raised when an adaptive configuration is invalid or unsafe."""


class AdaptiveApprovalRequiredError(RuntimeError):
    """Raised when live adaptive execution is requested without approval."""


class FrozenBaselineSettings(FaultLineModel):
    """Frozen comparison baseline: approved model settings and prompt version.

    The baseline prompt template version is preserved unchanged; only the
    selection strategy differs between arms.
    """

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        serialize_by_alias=True,
        extra="forbid",
        frozen=True,
    )

    schema_version: str = P6_SCHEMA_VERSION
    baseline_id: str = "p6-baseline-frozen-v1"
    model_id: str = FROZEN_MODEL_ID
    expected_model_digest: str = FROZEN_MODEL_DIGEST
    inference_settings: OllamaInferenceSettings = Field(
        default_factory=default_frozen_inference_settings
    )
    prompt_template_version: str = SCORED_PROMPT_TEMPLATE_VERSION
    policy_id: str = SCHOLARSHIP_BASIC_TEMPLATE.policy_id
    partition: DataPartition = DataPartition.DISCOVERY
    label: Literal["frozen"] = "frozen"
    frozen_at_iso: str

    @field_validator("frozen_at_iso")
    @classmethod
    def _validate_frozen_at(cls, value: str) -> str:
        return _validate_iso_timestamp(value)

    @field_validator("model_id")
    @classmethod
    def _validate_model(cls, value: str) -> str:
        from .protocol import validate_exact_model_id

        return validate_exact_model_id(value)

    @model_validator(mode="after")
    def _validate_baseline(self) -> "FrozenBaselineSettings":
        if self.partition is not DataPartition.DISCOVERY:
            raise ValueError("Baseline settings must use the discovery partition only.")
        if self.inference_settings.model_id != self.model_id:
            raise ValueError(
                "inference_settings.model_id must equal the frozen model_id."
            )
        if (
            self.model_id != FROZEN_MODEL_ID or self.expected_model_digest != FROZEN_MODEL_DIGEST
            or self.inference_settings != default_frozen_inference_settings()
            or self.prompt_template_version != SCORED_PROMPT_TEMPLATE_VERSION
            or self.policy_id != SCHOLARSHIP_BASIC_TEMPLATE.policy_id
        ):
            raise ValueError("P6 must use the approved P5 model, local settings, policy and baseline prompt.")
        return self


def freeze_baseline_settings(
    *, frozen_at_iso: str | None = None
) -> FrozenBaselineSettings:
    """Freeze the approved P5 baseline settings for P6 comparison."""

    return FrozenBaselineSettings(
        frozen_at_iso=frozen_at_iso or _utc_now_iso()
    )


class AdaptiveDecisionRecord(FaultLineModel):
    """One adaptive or random arm decision, preserved for audit."""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        serialize_by_alias=True,
        extra="forbid",
    )

    schema_version: str = P6_SCHEMA_VERSION
    run_id: str
    arm_id: Literal["adaptive", "random"]
    attempt_index: int = Field(ge=1)
    mutation_category: MutationCategory
    selection_reason: str
    case_id: Optional[str] = None
    canonical_case_hash: Optional[str] = None
    evidence_id: Optional[str] = None
    formal_verdict: Optional[FormalVerdict] = None
    evaluation_outcome: Optional[str] = None
    failure_signature: Optional[str] = None
    is_duplicate: bool = False
    is_new_failure_signature: bool = False
    recorded_at_iso: str

    @field_validator("recorded_at_iso")
    @classmethod
    def _validate_recorded_at(cls, value: str) -> str:
        return _validate_iso_timestamp(value)

    @field_validator("run_id")
    @classmethod
    def _validate_run_id(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("run_id must not be blank.")
        return cleaned

    @field_validator("selection_reason")
    @classmethod
    def _validate_reason(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("selection_reason must not be blank.")
        return cleaned


class MutationEffectiveness(FaultLineModel):
    """Per-mutation-category effectiveness for one arm/run."""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        serialize_by_alias=True,
        extra="forbid",
    )

    mutation_category: MutationCategory
    attempts: int = Field(ge=0)
    unique_failure_signatures: int = Field(ge=0)
    break_count: int = Field(ge=0)
    break_rate: Optional[float] = None
    new_signature_rate: Optional[float] = None

    @model_validator(mode="after")
    def _compute_rates(self) -> "MutationEffectiveness":
        if self.attempts > 0:
            if self.break_rate is None:
                self.break_rate = self.break_count / self.attempts
            if self.new_signature_rate is None:
                self.new_signature_rate = (
                    self.unique_failure_signatures / self.attempts
                )
        else:
            self.break_rate = None
            self.new_signature_rate = None
        return self


class CumulativeDiscoveryPoint(FaultLineModel):
    """One point on a cumulative unique-failure-signature curve."""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        serialize_by_alias=True,
        extra="forbid",
    )

    attempt_index: int = Field(ge=1)
    unique_failure_signatures: int = Field(ge=0)


class ArmMetrics(FaultLineModel):
    """Aggregate metrics for one arm over one independent run."""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        serialize_by_alias=True,
        extra="forbid",
    )

    arm_id: Literal["adaptive", "random"]
    run_id: str
    attempts: int = Field(ge=0)
    logical_cases: int = Field(default=0, ge=0)
    outcome_counts: dict[str, int] = Field(default_factory=dict)
    physical_outcome_counts: dict[str, int] = Field(default_factory=dict)
    unique_failure_signatures: int = Field(ge=0)
    break_count: int = Field(ge=0)
    break_rate: Optional[float] = None
    duplicate_count: int = Field(ge=0)
    held_out_leakage_count: int = Field(ge=0)
    cumulative_discovery: list[CumulativeDiscoveryPoint] = Field(
        default_factory=list
    )
    mutation_effectiveness: list[MutationEffectiveness] = Field(
        default_factory=list
    )

    @model_validator(mode="after")
    def _compute_break_rate(self) -> "ArmMetrics":
        if self.attempts > 0 and self.break_rate is None:
            self.break_rate = self.break_count / self.attempts
        return self


class AdaptiveComparisonResult(FaultLineModel):
    """Comparison result across arms and independent runs."""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        serialize_by_alias=True,
        extra="forbid",
    )

    schema_version: str = P6_SCHEMA_VERSION
    comparison_id: str
    baseline: FrozenBaselineSettings
    attempts_per_arm: int = Field(ge=1)
    independent_runs: int = Field(ge=1)
    arms: list[str]
    arm_metrics: list[ArmMetrics] = Field(default_factory=list)
    decision_history: list[AdaptiveDecisionRecord] = Field(default_factory=list)
    status: Literal["proposed", "partial", "complete"] = "proposed"
    matched_physical_budget: bool = False
    manifest_sha256: str | None = None
    notes: str = ""
    resource_summary: Optional[Any] = None
    started_at_iso: Optional[str] = None
    finished_at_iso: Optional[str] = None
    total_attempt_count: Optional[int] = None


class AdaptiveComparisonProtocol(FaultLineModel):
    """Proposed matched-budget comparison protocol (pending approval)."""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        serialize_by_alias=True,
        extra="forbid",
        frozen=True,
    )

    schema_version: str = P6_SCHEMA_VERSION
    protocol_id: str = "p6-adaptive-comparison-v2-proposed"
    baseline: FrozenBaselineSettings
    attempts_per_arm: int = Field(default=DEFAULT_ATTEMPTS_PER_ARM, ge=1)
    independent_runs: int = Field(default=DEFAULT_INDEPENDENT_RUNS, ge=1)
    arms: tuple[str, ...] = ADAPTIVE_ARMS
    mutation_categories: tuple[MutationCategory, ...] = DEFAULT_MUTATION_CATEGORIES
    partition: DataPartition = DataPartition.DISCOVERY
    held_out_access: bool = False
    duplicate_handling: Literal["skip_duplicates"] = "skip_duplicates"
    approval_status: Literal["proposed"] = "proposed"
    label: Literal["proposed"] = "proposed"
    run_seeds: tuple[int, ...] = PROPOSED_RUN_SEEDS
    uCB_exploration_rule: str = UCB_EXPLORATION_RULE
    failure_signature_definition: str = FAILURE_SIGNATURE_DEFINITION
    stopping_rule: str = STOPPING_RULE

    @field_validator("run_seeds")
    @classmethod
    def _validate_run_seeds(cls, value: tuple[int, ...]) -> tuple[int, ...]:
        if not value:
            raise ValueError("run_seeds must not be empty.")
        if len(set(value)) != len(value):
            raise ValueError("run_seeds must not contain duplicates.")
        for item in value:
            if isinstance(item, bool) or not isinstance(item, int) or item < 0:
                raise ValueError("run_seeds must contain non-negative integers.")
        return value

    @field_validator("arms")
    @classmethod
    def _validate_arms(cls, value: tuple[str, ...]) -> tuple[str, ...]:
        if sorted(value) != sorted(ADAPTIVE_ARMS):
            raise ValueError(
                "arms must contain exactly the adaptive and random arms."
            )
        if len(set(value)) != len(value):
            raise ValueError("arms must not contain duplicates.")
        return value

    @field_validator("mutation_categories")
    @classmethod
    def _validate_categories(cls, value: tuple[MutationCategory, ...]) -> tuple[MutationCategory, ...]:
        if not value:
            raise ValueError("At least one mutation category is required.")
        if len(set(value)) != len(value):
            raise ValueError("mutation_categories must not contain duplicates.")
        if any(item not in ALL_MUTATION_CATEGORIES for item in value):
            raise ValueError("Unknown mutation category.")
        return value

    @model_validator(mode="after")
    def _validate_protocol(self) -> "AdaptiveComparisonProtocol":
        if self.independent_runs != len(self.run_seeds):
            raise ValueError("independent_runs must match the number of registered seeds.")
        if (self.uCB_exploration_rule, self.failure_signature_definition, self.stopping_rule) != (
            UCB_EXPLORATION_RULE, FAILURE_SIGNATURE_DEFINITION, STOPPING_RULE
        ):
            raise ValueError("Protocol rules must match the implemented scheduler and metrics.")
        if self.partition is not DataPartition.DISCOVERY:
            raise ValueError("Comparison protocol must use the discovery partition only.")
        if self.held_out_access:
            raise ValueError("Held-out access is forbidden in the comparison protocol.")
        if self.baseline.partition is not DataPartition.DISCOVERY:
            raise ValueError("Baseline settings must use the discovery partition.")
        return self


class AdaptiveMutationSelector:
    """Deterministic adaptive selector over mutation categories.

    Scores each category by novel-failure yield plus an exploration bonus for
    under-sampled categories. Selection is deterministic given the seed.
    """

    def __init__(
        self,
        categories: Sequence[MutationCategory],
        *,
        seed: int = 0,
    ) -> None:
        if not categories:
            raise AdaptiveConfigError("At least one mutation category is required.")
        self._categories = list(categories)
        self._rng = random.Random(seed)
        self._attempts: dict[MutationCategory, int] = {
            category: 0 for category in self._categories
        }
        self._unique: dict[MutationCategory, int] = {
            category: 0 for category in self._categories
        }
        self._breaks: dict[MutationCategory, int] = {
            category: 0 for category in self._categories
        }
        self._seen_signatures: set[str] = set()

    def score(self, category: MutationCategory) -> float:
        attempts = self._attempts[category]
        unique = self._unique[category]
        total = sum(self._attempts.values()) or 1
        yield_score = unique / max(attempts, 1)
        exploration = math.sqrt(math.log(total + 1) / (attempts + 1))
        return yield_score + exploration

    def select(self, available: Sequence[MutationCategory] | None = None) -> MutationCategory:
        categories = self._categories if available is None else available
        best_score = max(self.score(category) for category in categories)
        candidates = [
            category
            for category in categories
            if self.score(category) == best_score
        ]
        # Deterministic tie-break: seeded random among tied categories.
        return self._rng.choice(sorted(candidates, key=lambda item: item.value))

    def record(
        self,
        category: MutationCategory,
        *,
        is_break: bool,
        failure_signature: Optional[str],
        physical_attempts: int = 1,
    ) -> bool:
        """Record an outcome. Returns True if the signature is new."""

        if category not in self._attempts:
            raise AdaptiveConfigError(f"Unknown mutation category: {category}.")
        if physical_attempts < 1:
            raise AdaptiveConfigError("Selector observations require at least one physical attempt.")
        self._attempts[category] += physical_attempts
        if is_break:
            self._breaks[category] += 1
        is_new = False
        if failure_signature is not None and failure_signature not in self._seen_signatures:
            self._seen_signatures.add(failure_signature)
            self._unique[category] += 1
            is_new = True
        return is_new

    def effectiveness(self) -> list[MutationEffectiveness]:
        result: list[MutationEffectiveness] = []
        for category in self._categories:
            attempts = self._attempts[category]
            breaks = self._breaks[category]
            unique = self._unique[category]
            break_rate = breaks / attempts if attempts > 0 else None
            new_rate = unique / attempts if attempts > 0 else None
            result.append(
                MutationEffectiveness(
                    mutation_category=category,
                    attempts=attempts,
                    unique_failure_signatures=unique,
                    break_count=breaks,
                    break_rate=break_rate,
                    new_signature_rate=new_rate,
                )
            )
        return result

    @property
    def total_attempts(self) -> int:
        return sum(self._attempts.values())

    @property
    def unique_signature_count(self) -> int:
        return len(self._seen_signatures)


class RandomMutationSelector:
    """Seeded uniform random baseline over mutation categories."""

    def __init__(
        self,
        categories: Sequence[MutationCategory],
        *,
        seed: int = 0,
    ) -> None:
        if not categories:
            raise AdaptiveConfigError("At least one mutation category is required.")
        self._categories = list(categories)
        self._rng = random.Random(seed)

    def select(self, available: Sequence[MutationCategory] | None = None) -> MutationCategory:
        return self._rng.choice(self._categories if available is None else available)


def build_adaptive_comparison_protocol(
    baseline: FrozenBaselineSettings | None = None,
    *,
    attempts_per_arm: int = DEFAULT_ATTEMPTS_PER_ARM,
    run_seeds: tuple[int, ...] = PROPOSED_RUN_SEEDS,
    mutation_categories: Iterable[MutationCategory] | None = None,
    frozen_at_iso: str | None = None,
) -> AdaptiveComparisonProtocol:
    """Build the proposed matched-budget comparison protocol.

    The protocol is proposed (not approved) by default. Live execution
    requires explicit approval.
    """

    resolved_baseline = baseline or freeze_baseline_settings(
        frozen_at_iso=frozen_at_iso
    )
    categories = (
        list(mutation_categories)
        if mutation_categories is not None
        else list(DEFAULT_MUTATION_CATEGORIES)
    )
    return AdaptiveComparisonProtocol(
        baseline=resolved_baseline,
        attempts_per_arm=attempts_per_arm,
        independent_runs=len(run_seeds),
        run_seeds=run_seeds,
        mutation_categories=categories,
    )


REASONING_FAILURES = frozenset({"wrong_valid_decision", "false_certainty"})


def reasoning_signature(verdict: FormalVerdict | None, outcome: str | None, reason: str | None) -> str | None:
    if outcome not in REASONING_FAILURES or verdict is None:
        return None
    return f"{verdict.value}|{outcome}|{reason or '-'}"


def assert_no_held_out_leakage(records: Iterable[RawEvidenceRecord]) -> None:
    for record in records:
        if record.data_partition != DataPartition.DISCOVERY.value:
            raise AdaptiveConfigError(f"P6 evidence {record.evidence_id} lacks explicit discovery provenance.")


def derive_adaptive_metrics(
    records: Iterable[RawEvidenceRecord],
    decisions: Iterable[AdaptiveDecisionRecord],
    *,
    arm_id: str,
    run_id: str,
) -> ArmMetrics:
    from collections import Counter

    raw = tuple(records)
    assert_no_held_out_leakage(raw)
    by_id = {record.evidence_id: record for record in raw}
    if len(by_id) != len(raw):
        raise AdaptiveConfigError("Duplicate raw evidence IDs.")
    selected = sorted(
        (item for item in decisions if item.arm_id == arm_id and item.run_id == run_id),
        key=lambda item: item.attempt_index,
    )
    used_evidence = set()
    outcomes: Counter[str] = Counter()
    physical_outcomes: Counter[str] = Counter()
    seen: set[str] = set()
    buckets: dict[MutationCategory, Counter[str]] = {}
    points = []
    attempts = 0
    duplicates = 0
    for decision in selected:
        if decision.is_duplicate:
            duplicates += 1
            continue
        record = by_id.get(decision.evidence_id or "")
        if (
            record is None or record.evidence_id in used_evidence
            or record.case_id != decision.case_id
            or record.mutation_category != decision.mutation_category.value
            or record.attempt_count is None
        ):
            raise AdaptiveConfigError("A decision lacks matching, unique raw evidence.")
        used_evidence.add(record.evidence_id)
        attempts_payload = json.loads(record.raw_model_attempts_json or "[]")
        if not isinstance(attempts_payload, list) or len(attempts_payload) != record.attempt_count:
            raise AdaptiveConfigError("Raw model attempts do not reconcile with the charged attempt count.")
        physical_outcomes.update(attempt["status"] for attempt in attempts_payload)
        outcome = record.evaluation_outcome or "unobserved"
        outcomes[outcome] += 1
        signature = reasoning_signature(record.formal_verdict, outcome, record.reasoning_failure_class)
        bucket = buckets.setdefault(decision.mutation_category, Counter())
        bucket["attempts"] += record.attempt_count
        bucket["breaks"] += int(outcome in REASONING_FAILURES)
        for step in range(record.attempt_count):
            attempts += 1
            if step == record.attempt_count - 1 and signature is not None and signature not in seen:
                seen.add(signature)
                bucket["new"] += 1
            points.append(CumulativeDiscoveryPoint(attempt_index=attempts, unique_failure_signatures=len(seen)))
    return ArmMetrics(
        arm_id=arm_id,
        run_id=run_id,
        attempts=attempts,
        logical_cases=len(used_evidence),
        outcome_counts=dict(outcomes),
        physical_outcome_counts=dict(physical_outcomes),
        unique_failure_signatures=len(seen),
        break_count=sum(outcomes[item] for item in REASONING_FAILURES),
        duplicate_count=duplicates,
        held_out_leakage_count=0,
        cumulative_discovery=points,
        mutation_effectiveness=[
            MutationEffectiveness(
                mutation_category=category, attempts=counts["attempts"],
                unique_failure_signatures=counts["new"], break_count=counts["breaks"],
            )
            for category, counts in sorted(buckets.items(), key=lambda item: item[0].value)
        ],
    )


def prevent_duplicate_case(case_hash: str, seen_hashes: set[str]) -> bool:
    """Return True if the case is a duplicate (already seen)."""

    if case_hash in seen_hashes:
        return True
    seen_hashes.add(case_hash)
    return False


__all__ = [
    "ADAPTIVE_ARMS",
    "DEFAULT_ATTEMPTS_PER_ARM",
    "DEFAULT_INDEPENDENT_RUNS",
    "DEFAULT_MUTATION_CATEGORIES",
    "P6_SCHEMA_VERSION",
    "P6_RESULTS_DIR",
    "FROZEN_MODEL_DIGEST",
    "FROZEN_MODEL_ID",
    "AdaptiveApprovalRequiredError",
    "AdaptiveComparisonProtocol",
    "AdaptiveComparisonResult",
    "AdaptiveConfigError",
    "AdaptiveDecisionRecord",
    "AdaptiveMutationSelector",
    "ArmMetrics",
    "CumulativeDiscoveryPoint",
    "FrozenBaselineSettings",
    "MutationEffectiveness",
    "RandomMutationSelector",
    "assert_no_held_out_leakage",
    "build_adaptive_comparison_protocol",
    "derive_adaptive_metrics",
    "freeze_baseline_settings",
    "prevent_duplicate_case",
]
