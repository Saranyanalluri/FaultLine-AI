"""Seeded dataset generation, validation, deduplication, and manifests for P3.

Each mutation attempt is either:
- a generated case with an explicit disposition (rejected, verified, unscored),
- a canonical duplicate tracked in duplicate_attempts, or
- rejected because the mutation is not applicable to the policy structure.

Verified and unscored cases are kept separate. A rejected case never carries a
formal verdict; an unscored oracle result never carries a formal verdict.
Discovery and held-out datasets are generated with explicit partitions and are
projected into the existing lockbox containers without mixing records.
"""

from __future__ import annotations

import hashlib
import json
import math
import random
from typing import Literal, Optional

from pydantic import Field, field_validator, model_validator

from .lockbox import (
    DataPartition,
    DiscoveryCorpus,
    HeldOutLockbox,
    LockboxIsolationError,
    SyntheticCaseRecord,
    assert_disjoint_splits,
)
from .mutations import (
    ALL_MUTATION_CATEGORIES,
    GENERATOR_VERSION,
    CandidateDraft,
    MutationCategory,
    MutationNotApplicableError,
    apply_mutation,
    generate_base_applicant_case,
)
from .oracle import QueryRunner, verify_policy
from .policy import (
    ApplicantCase,
    FactState,
    FaultLineModel,
    FormalVerdict,
    PolicyDocument,
)
from .prompts import PromptDistractor, SCORED_PROMPT_TEMPLATE_VERSION
from .validation import ValidationReport, validate_applicant_case, validate_policy_structure

DATASET_SCHEMA_VERSION = "1.0.0-provisional"
MANIFEST_VERSION = "p3-dataset-manifest-v1.0"
DEFAULT_MUTATION_ENABLED = (
    MutationCategory.MISSING_INFORMATION,
    MutationCategory.CONTRADICTORY_FACTS,
    MutationCategory.BOUNDARY_CONDITIONS,
    MutationCategory.LOGICAL_NEGATION,
    MutationCategory.EXCEPTIONS,
    MutationCategory.NESTED_CONDITIONS,
    MutationCategory.AND_OR_CONFUSION,
)
DuplicateHandlingMode = Literal["skip_duplicates", "allow_duplicates", "record_only"]
CaseDisposition = Literal["rejected", "verified", "unscored"]


class DatasetGenerationError(ValueError):
    """Raised when dataset generation inputs are structurally unusable."""


def _compact_json(value: object) -> str:
    return json.dumps(
        value,
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
    )


def _sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


class MutationCategoryConfig(FaultLineModel):
    category_id: MutationCategory
    enabled: bool = True
    weight: float = 1.0

    @field_validator("weight")
    @classmethod
    def _validate_weight(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("Mutation weight must be finite.")
        if value < 0:
            raise ValueError("Mutation weight must not be negative.")
        return float(value)


def default_mutation_configs() -> list[MutationCategoryConfig]:
    return [
        MutationCategoryConfig(
            category_id=category,
            enabled=category in DEFAULT_MUTATION_ENABLED,
            weight=1.0,
        )
        for category in ALL_MUTATION_CATEGORIES
    ]


class GenerationConfig(FaultLineModel):
    schema_version: str = DATASET_SCHEMA_VERSION
    dataset_id: Optional[str] = None
    partition: DataPartition = DataPartition.DISCOVERY
    generation_seed: int = 0
    requested_case_count: int = 10
    mutations: list[MutationCategoryConfig] = Field(default_factory=default_mutation_configs)
    duplicate_handling: DuplicateHandlingMode = "skip_duplicates"
    solver_timeout_ms: int = 5000
    max_attempts: Optional[int] = None

    @field_validator("schema_version")
    @classmethod
    def _validate_schema(cls, value: str) -> str:
        if value != DATASET_SCHEMA_VERSION:
            raise ValueError(
                f'Unsupported dataset schema version "{value}". Expected '
                f'"{DATASET_SCHEMA_VERSION}".'
            )
        return value

    @field_validator("dataset_id")
    @classmethod
    def _validate_dataset_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("dataset_id must not be blank when supplied.")
        return cleaned

    @field_validator("generation_seed")
    @classmethod
    def _validate_seed(cls, value: int) -> int:
        if isinstance(value, bool) or value < 0:
            raise ValueError("generation_seed must be a non-negative integer.")
        return value

    @field_validator("requested_case_count")
    @classmethod
    def _validate_case_count(cls, value: int) -> int:
        if isinstance(value, bool) or value < 1:
            raise ValueError("requested_case_count must be a positive integer.")
        if value > 10000:
            raise ValueError("requested_case_count must not exceed 10000.")
        return value

    @field_validator("solver_timeout_ms")
    @classmethod
    def _validate_timeout(cls, value: int) -> int:
        if isinstance(value, bool) or value < 1 or value > 60000:
            raise ValueError("solver_timeout_ms must be between 1 and 60000.")
        return value

    @field_validator("max_attempts")
    @classmethod
    def _validate_max_attempts(cls, value: int | None) -> int | None:
        if value is None:
            return None
        if isinstance(value, bool) or value < 1:
            raise ValueError("max_attempts must be a positive integer when supplied.")
        return value

    @model_validator(mode="after")
    def _validate_mutations(self) -> "GenerationConfig":
        seen: set[MutationCategory] = set()
        for item in self.mutations:
            if item.category_id in seen:
                raise ValueError(
                    f"Duplicate mutation category configuration: {item.category_id.value}."
                )
            seen.add(item.category_id)
        enabled_positive = [
            item for item in self.mutations if item.enabled and item.weight > 0
        ]
        if not enabled_positive:
            raise ValueError(
                "At least one enabled mutation category must have a positive weight."
            )
        return self

    def enabled_mutations(self) -> tuple[tuple[MutationCategory, float], ...]:
        return tuple(
            (item.category_id, item.weight)
            for item in self.mutations
            if item.enabled and item.weight > 0
        )


class MutationLineage(FaultLineModel):
    lineage_id: str
    case_id: str
    root_case_id: str
    parent_case_id: str
    generation_seed: int
    attempt_index: int
    mutation_category: MutationCategory
    operator_name: str
    target_fields: list[str] = Field(default_factory=list)
    detail: str = ""
    duplicate_of_case_id: Optional[str] = None
    counterfactual_pair_id: Optional[str] = None
    counterfactual_role: Optional[Literal["A", "B"]] = None


class GeneratedCaseRecord(FaultLineModel):
    case_id: str
    disposition: CaseDisposition
    mutation_category: MutationCategory
    applicant_case: Optional[ApplicantCase] = None
    validation_report: Optional[ValidationReport] = None
    rejection_reasons: list[str] = Field(default_factory=list)
    lineage: MutationLineage
    distractors: list[PromptDistractor] = Field(default_factory=list)
    presentation_notes: list[str] = Field(default_factory=list)
    canonical_key: Optional[str] = None
    duplicate_of_case_id: Optional[str] = None
    verdict: Optional[FormalVerdict] = None
    oracle_status: Optional[Literal["verdict", "timeout", "unknown", "error"]] = None
    solver_query_a_status: Optional[str] = None
    solver_query_b_status: Optional[str] = None
    solver_expression: Optional[str] = None
    unsat_core: list[str] = Field(default_factory=list)
    witnesses: list[dict[str, str]] = Field(default_factory=list)
    oracle_message: Optional[str] = None
    outcome_event_type: Optional[str] = None
    failure_signature: Optional[str] = None

    @model_validator(mode="after")
    def _validate_disposition(self) -> "GeneratedCaseRecord":
        if self.disposition == "verified":
            if self.applicant_case is None:
                raise ValueError("Verified cases require an applicant case.")
            if self.oracle_status != "verdict" or self.verdict is None:
                raise ValueError(
                    "Verified cases require oracle_status='verdict' and a formal verdict."
                )
            if self.failure_signature is None:
                raise ValueError("Verified cases require a deterministic failure signature.")
            if self.rejection_reasons:
                raise ValueError("Verified cases must not carry rejection reasons.")
        elif self.disposition == "unscored":
            if self.applicant_case is None:
                raise ValueError("Unscored cases require an applicant case.")
            if self.verdict is not None or self.failure_signature is not None:
                raise ValueError(
                    "Unscored cases must not carry a formal verdict or failure signature."
                )
            if self.oracle_status not in {"timeout", "unknown", "error"}:
                raise ValueError(
                    "Unscored cases require timeout, unknown, or error oracle status."
                )
        elif self.disposition == "rejected":
            if self.verdict is not None or self.failure_signature is not None:
                raise ValueError(
                    "Rejected cases must not carry a formal verdict or failure signature."
                )
            if not self.rejection_reasons:
                raise ValueError("Rejected cases require at least one rejection reason.")
            if self.oracle_status is not None:
                raise ValueError("Rejected cases must not carry oracle execution status.")
        if self.applicant_case is None and self.canonical_key is not None:
            raise ValueError("Rejected mutation attempts without a case have no canonical key.")
        return self


class DatasetSummary(FaultLineModel):
    generated_count: int
    rejected_count: int
    verified_count: int
    unscored_count: int
    unique_case_count: int
    duplicate_count: int
    skipped_duplicate_count: int
    verdict_counts: dict[str, int]
    category_counts: dict[str, int]
    rejection_reason_counts: dict[str, int]


class ManifestCaseEntry(FaultLineModel):
    case_id: str
    disposition: CaseDisposition
    mutation_category: MutationCategory
    canonical_key: Optional[str] = None
    case_sha256: Optional[str] = None
    verdict: Optional[FormalVerdict] = None
    failure_signature: Optional[str] = None
    lineage_id: str
    duplicate_of_case_id: Optional[str] = None
    counterfactual_pair_id: Optional[str] = None


class DatasetManifest(FaultLineModel):
    schema_version: str = DATASET_SCHEMA_VERSION
    manifest_version: str = MANIFEST_VERSION
    dataset_id: str
    partition: DataPartition
    policy_id: str
    policy_version: str
    policy_hash: str
    generator_version: str = GENERATOR_VERSION
    prompt_template_version: str = SCORED_PROMPT_TEMPLATE_VERSION
    generation_seed: int
    requested_case_count: int
    duplicate_handling: DuplicateHandlingMode
    mutations: list[MutationCategoryConfig]
    summary: DatasetSummary
    case_entries: list[ManifestCaseEntry]
    manifest_sha256: str = ""


class DatasetResult(FaultLineModel):
    schema_version: str = DATASET_SCHEMA_VERSION
    dataset_id: str
    partition: DataPartition
    policy_id: str
    policy_version: str
    policy_hash: str
    generator_version: str = GENERATOR_VERSION
    prompt_template_version: str = SCORED_PROMPT_TEMPLATE_VERSION
    generation_seed: int
    requested_case_count: int
    duplicate_handling: DuplicateHandlingMode
    mutations: list[MutationCategoryConfig]
    generated_cases: list[GeneratedCaseRecord]
    rejected_cases: list[GeneratedCaseRecord]
    verified_cases: list[GeneratedCaseRecord]
    unscored_cases: list[GeneratedCaseRecord]
    duplicate_attempts: list[GeneratedCaseRecord]
    summary: DatasetSummary
    manifest: DatasetManifest

    @model_validator(mode="after")
    def _validate_derived_views(self) -> "DatasetResult":
        if self.rejected_cases != [
            item for item in self.generated_cases if item.disposition == "rejected"
        ]:
            raise ValueError("rejected_cases must match generated_cases with disposition rejected.")
        if self.verified_cases != [
            item for item in self.generated_cases if item.disposition == "verified"
        ]:
            raise ValueError("verified_cases must match generated_cases with disposition verified.")
        if self.unscored_cases != [
            item for item in self.generated_cases if item.disposition == "unscored"
        ]:
            raise ValueError("unscored_cases must match generated_cases with disposition unscored.")
        computed = compute_dataset_summary(self.generated_cases, self.duplicate_attempts)
        if self.summary != computed:
            raise ValueError("Dataset summary is not consistent with case records.")
        if self.manifest.summary != computed:
            raise ValueError("Manifest summary is not consistent with dataset summary.")
        if (
            self.manifest.dataset_id != self.dataset_id
            or self.manifest.partition != self.partition
            or self.manifest.policy_hash != self.policy_hash
            or self.manifest.generation_seed != self.generation_seed
        ):
            raise ValueError("Manifest identity does not match dataset identity.")
        if not verify_manifest_hash(self.manifest):
            raise ValueError("Dataset manifest SHA-256 verification failed.")
        return self

    def accepted_records(self) -> tuple[SyntheticCaseRecord, ...]:
        """Return verified and unscored cases in their explicit partition."""

        records: list[SyntheticCaseRecord] = []
        for item in (*self.verified_cases, *self.unscored_cases):
            if item.applicant_case is None:  # pragma: no cover - model validated
                continue
            records.append(
                SyntheticCaseRecord(
                    record_id=f"rec-{item.case_id}",
                    partition=self.partition,
                    applicant_case=item.applicant_case,
                    lineage_root_id=item.lineage.root_case_id,
                )
            )
        return tuple(records)

    def to_discovery_corpus(self) -> DiscoveryCorpus:
        if self.partition is not DataPartition.DISCOVERY:
            raise LockboxIsolationError(
                "A held-out lockbox dataset cannot be converted into a discovery corpus."
            )
        return DiscoveryCorpus(self.accepted_records())

    def to_held_out_lockbox(self) -> HeldOutLockbox:
        if self.partition is not DataPartition.HELD_OUT_LOCKBOX:
            raise LockboxIsolationError(
                "A discovery dataset cannot be converted into a held-out lockbox."
            )
        return HeldOutLockbox(self.accepted_records())


# ---------------------------------------------------------------------------
# Canonicalization, signatures, and manifests
# ---------------------------------------------------------------------------


def resolve_dataset_id(policy: PolicyDocument, config: GenerationConfig) -> str:
    if config.dataset_id is not None:
        return config.dataset_id
    return f"{policy.policy_id}-{config.partition.value}-{config.generation_seed}"


def canonical_case_key(
    policy: PolicyDocument,
    case: ApplicantCase,
    distractors: tuple[PromptDistractor, ...] = (),
    presentation_notes: tuple[str, ...] = (),
) -> str:
    """Canonical semantic key ignoring fact order, source labels, and case IDs."""

    payload = {
        "policyId": policy.policy_id,
        "policyVersion": policy.policy_version,
        "policyHash": policy_sha256_value(policy),
        "facts": sorted(
            [
                {
                    "fieldId": entry.field_id,
                    "state": entry.state.value,
                    "values": sorted(
                        assertion.value for assertion in entry.assertions
                    ),
                }
                for entry in case.facts
            ],
            key=lambda item: item["fieldId"],
        ),
        "distractors": sorted(
            [
                {"attributeId": item.attribute_id, "value": item.value}
                for item in distractors
            ],
            key=lambda item: (item["attributeId"], item["value"]),
        ),
        "presentationNotes": sorted(presentation_notes),
    }
    return _sha256_text(_compact_json(payload))


def policy_sha256_value(policy: PolicyDocument) -> str:
    # Import here to avoid a circular dependency at module import time.
    from .canonical import policy_sha256

    return policy_sha256(policy)


def applicant_case_sha256(case: ApplicantCase) -> str:
    from .canonical import canonical_applicant_case_json

    return _sha256_text(canonical_applicant_case_json(case))


def compute_failure_signature(
    policy: PolicyDocument,
    case: ApplicantCase,
    lineage: MutationLineage,
    verdict: FormalVerdict,
) -> str:
    """Deterministic failure signature from policy, mutation category, and state pattern."""

    non_known_states = sorted(
        f"{entry.field_id}:{entry.state.value}"
        for entry in case.facts
        if entry.state is not FactState.KNOWN
    )
    payload = {
        "policyId": policy.policy_id,
        "policyVersion": policy.policy_version,
        "policyHash": policy_sha256_value(policy),
        "mutationCategory": lineage.mutation_category.value,
        "verdict": verdict.value,
        "targetFields": sorted(lineage.target_fields),
        "nonKnownStates": non_known_states,
    }
    digest = _sha256_text(_compact_json(payload))[:12]
    return f"SIG-{policy.policy_id}-{lineage.mutation_category.value}-{verdict.value}-{digest}"


def compute_dataset_summary(
    generated_cases: list[GeneratedCaseRecord] | tuple[GeneratedCaseRecord, ...],
    duplicate_attempts: list[GeneratedCaseRecord] | tuple[GeneratedCaseRecord, ...],
) -> DatasetSummary:
    generated_list = list(generated_cases)
    duplicate_list = list(duplicate_attempts)
    rejected = [item for item in generated_list if item.disposition == "rejected"]
    verified = [item for item in generated_list if item.disposition == "verified"]
    unscored = [item for item in generated_list if item.disposition == "unscored"]
    verdict_counts = {verdict.value: 0 for verdict in FormalVerdict}
    for item in verified:
        if item.verdict is not None:
            verdict_counts[item.verdict.value] += 1
    category_counts: dict[str, int] = {}
    for item in generated_list:
        key = item.mutation_category.value
        category_counts[key] = category_counts.get(key, 0) + 1
    rejection_reason_counts: dict[str, int] = {}
    for item in rejected:
        for reason in item.rejection_reasons:
            rejection_reason_counts[reason] = rejection_reason_counts.get(reason, 0) + 1
    generated_ids = {item.case_id for item in generated_list}
    skipped_duplicates = sum(
        1 for item in duplicate_list if item.case_id not in generated_ids
    )
    return DatasetSummary(
        generated_count=len(generated_list),
        rejected_count=len(rejected),
        verified_count=len(verified),
        unscored_count=len(unscored),
        unique_case_count=len(verified) + len(unscored),
        duplicate_count=len(duplicate_list),
        skipped_duplicate_count=skipped_duplicates,
        verdict_counts=verdict_counts,
        category_counts=dict(sorted(category_counts.items())),
        rejection_reason_counts=dict(sorted(rejection_reason_counts.items())),
    )


def _manifest_payload_without_hash(manifest: DatasetManifest) -> dict:
    payload = manifest.model_dump(by_alias=True, mode="json")
    payload.pop("manifestSha256", None)
    return payload


def compute_manifest_sha256(manifest: DatasetManifest) -> str:
    return _sha256_text(_compact_json(_manifest_payload_without_hash(manifest)))


def verify_manifest_hash(manifest: DatasetManifest) -> bool:
    if not manifest.manifest_sha256:
        return False
    return manifest.manifest_sha256 == compute_manifest_sha256(manifest)


def _build_manifest(
    *,
    policy: PolicyDocument,
    config: GenerationConfig,
    dataset_id: str,
    policy_hash: str,
    generated_cases: list[GeneratedCaseRecord],
    duplicate_attempts: list[GeneratedCaseRecord],
    summary: DatasetSummary,
) -> DatasetManifest:
    entries: list[ManifestCaseEntry] = []
    for item in generated_cases:
        entries.append(
            ManifestCaseEntry(
                case_id=item.case_id,
                disposition=item.disposition,
                mutation_category=item.mutation_category,
                canonical_key=item.canonical_key,
                case_sha256=(
                    applicant_case_sha256(item.applicant_case)
                    if item.applicant_case is not None
                    else None
                ),
                verdict=item.verdict,
                failure_signature=item.failure_signature,
                lineage_id=item.lineage.lineage_id,
                duplicate_of_case_id=item.duplicate_of_case_id,
                counterfactual_pair_id=item.lineage.counterfactual_pair_id,
            )
        )
    manifest = DatasetManifest(
        dataset_id=dataset_id,
        partition=config.partition,
        policy_id=policy.policy_id,
        policy_version=policy.policy_version,
        policy_hash=policy_hash,
        generation_seed=config.generation_seed,
        requested_case_count=config.requested_case_count,
        duplicate_handling=config.duplicate_handling,
        mutations=config.mutations,
        summary=summary,
        case_entries=entries,
        manifest_sha256="",
    )
    digest = compute_manifest_sha256(manifest)
    return manifest.model_copy(update={"manifest_sha256": digest})


# ---------------------------------------------------------------------------
# Generation loop
# ---------------------------------------------------------------------------


def _lineage(
    *,
    policy: PolicyDocument | None = None,
    base_case_id: str,
    case_id: str,
    seed: int,
    attempt_index: int,
    category: MutationCategory,
    target_fields: tuple[str, ...] | list[str] = (),
    detail: str = "",
    duplicate_of_case_id: str | None = None,
    counterfactual_pair_id: str | None = None,
    counterfactual_role: Literal["A", "B"] | None = None,
) -> MutationLineage:
    return MutationLineage(
        lineage_id=f"lin-{case_id}",
        case_id=case_id,
        root_case_id=base_case_id,
        parent_case_id=base_case_id,
        generation_seed=seed,
        attempt_index=attempt_index,
        mutation_category=category,
        operator_name=f"seeded-{category.value}",
        target_fields=list(target_fields),
        detail=detail,
        duplicate_of_case_id=duplicate_of_case_id,
        counterfactual_pair_id=counterfactual_pair_id,
        counterfactual_role=counterfactual_role,
    )


def _rejected_not_applicable(
    *,
    base_case_id: str,
    case_id: str,
    seed: int,
    attempt_index: int,
    category: MutationCategory,
    message: str,
) -> GeneratedCaseRecord:
    lineage = _lineage(
        base_case_id=base_case_id,
        case_id=case_id,
        seed=seed,
        attempt_index=attempt_index,
        category=category,
        detail=message,
    )
    return GeneratedCaseRecord(
        case_id=case_id,
        disposition="rejected",
        mutation_category=category,
        applicant_case=None,
        validation_report=None,
        rejection_reasons=[f"mutation_not_applicable:{category.value}"],
        lineage=lineage,
    )


def _process_draft(
    policy: PolicyDocument,
    config: GenerationConfig,
    dataset_id: str,
    draft: CandidateDraft,
    *,
    base_case_id: str,
    attempt_index: int,
    duplicate_of_first_case_id: str | None,
    query_runner: QueryRunner | None,
) -> GeneratedCaseRecord:
    case = draft.case
    lineage = _lineage(
        base_case_id=base_case_id,
        case_id=case.case_id,
        seed=config.generation_seed,
        attempt_index=attempt_index,
        category=draft.mutation_category,
        target_fields=draft.target_fields,
        detail=draft.detail,
        duplicate_of_case_id=duplicate_of_first_case_id,
        counterfactual_pair_id=draft.counterfactual_pair_id,
        counterfactual_role=draft.counterfactual_role,
    )
    key = canonical_case_key(
        policy,
        case,
        draft.distractors,
        draft.presentation_notes,
    )
    validation_report = validate_applicant_case(policy, case)
    if not validation_report.valid:
        reasons = [
            f"validation_error:{issue.code}"
            for issue in validation_report.issues
            if issue.severity == "error"
        ]
        return GeneratedCaseRecord(
            case_id=case.case_id,
            disposition="rejected",
            mutation_category=draft.mutation_category,
            applicant_case=case,
            validation_report=validation_report,
            rejection_reasons=reasons,
            lineage=lineage,
            distractors=list(draft.distractors),
            presentation_notes=list(draft.presentation_notes),
            canonical_key=key,
            duplicate_of_case_id=duplicate_of_first_case_id,
        )

    oracle_result = verify_policy(
        policy,
        case,
        timeout_ms=config.solver_timeout_ms,
        query_runner=query_runner,
    )
    if oracle_result.status == "verdict":
        if oracle_result.verdict is None:  # pragma: no cover - oracle validates shape
            raise DatasetGenerationError("Oracle verdict result is missing a verdict.")
        signature = compute_failure_signature(
            policy, case, lineage, oracle_result.verdict
        )
        return GeneratedCaseRecord(
            case_id=case.case_id,
            disposition="verified",
            mutation_category=draft.mutation_category,
            applicant_case=case,
            validation_report=validation_report,
            lineage=lineage,
            distractors=list(draft.distractors),
            presentation_notes=list(draft.presentation_notes),
            canonical_key=key,
            duplicate_of_case_id=duplicate_of_first_case_id,
            verdict=oracle_result.verdict,
            oracle_status="verdict",
            solver_query_a_status=oracle_result.query_a.status,
            solver_query_b_status=oracle_result.query_b.status,
            solver_expression=oracle_result.solver_expression,
            unsat_core=list(oracle_result.unsat_core),
            witnesses=list(oracle_result.witnesses),
            oracle_message=oracle_result.message,
            outcome_event_type=oracle_result.outcome_event_type,
            failure_signature=signature,
        )
    return GeneratedCaseRecord(
        case_id=case.case_id,
        disposition="unscored",
        mutation_category=draft.mutation_category,
        applicant_case=case,
        validation_report=validation_report,
        lineage=lineage,
        distractors=list(draft.distractors),
        presentation_notes=list(draft.presentation_notes),
        canonical_key=key,
        duplicate_of_case_id=duplicate_of_first_case_id,
        oracle_status=oracle_result.status,
        solver_query_a_status=oracle_result.query_a.status,
        solver_query_b_status=oracle_result.query_b.status,
        solver_expression=oracle_result.solver_expression,
        unsat_core=list(oracle_result.unsat_core),
        witnesses=list(oracle_result.witnesses),
        oracle_message=oracle_result.message,
        outcome_event_type=oracle_result.outcome_event_type,
        failure_signature=None,
    )


def generate_dataset(
    policy: PolicyDocument,
    config: GenerationConfig,
    *,
    query_runner: QueryRunner | None = None,
) -> DatasetResult:
    """Generate, validate, deduplicate, and verify a seeded synthetic dataset."""

    policy_report = validate_policy_structure(policy)
    if not policy_report.valid:
        messages = "; ".join(
            issue.message
            for issue in policy_report.issues
            if issue.severity == "error"
        )
        raise DatasetGenerationError(f"Policy is structurally invalid: {messages}")

    dataset_id = resolve_dataset_id(policy, config)
    policy_hash = policy_sha256_value(policy)
    rng = random.Random(config.generation_seed)
    enabled = config.enabled_mutations()
    categories = [category for category, _ in enabled]
    weights = [weight for _, weight in enabled]

    max_attempts = config.max_attempts or max(
        config.requested_case_count * 20, config.requested_case_count + 20
    )
    generated_cases: list[GeneratedCaseRecord] = []
    duplicate_attempts: list[GeneratedCaseRecord] = []
    seen_keys: dict[str, str] = {}

    attempt_index = 0
    while len(generated_cases) < config.requested_case_count and attempt_index < max_attempts:
        category = rng.choices(categories, weights=weights, k=1)[0]
        base_case_id = f"{dataset_id}-base-{attempt_index:06d}"
        draft_base_case_id = f"{dataset_id}-case-{attempt_index:06d}"
        base_case = generate_base_applicant_case(
            policy, rng, case_id=base_case_id
        )
        try:
            drafts = apply_mutation(
                policy,
                category,
                rng,
                base_case,
                attempt_index=attempt_index,
                case_id=draft_base_case_id,
            )
        except MutationNotApplicableError as exc:
            generated_cases.append(
                _rejected_not_applicable(
                    base_case_id=base_case_id,
                    case_id=f"{dataset_id}-rejected-{attempt_index:06d}",
                    seed=config.generation_seed,
                    attempt_index=attempt_index,
                    category=category,
                    message=str(exc),
                )
            )
            attempt_index += 1
            continue

        for draft in drafts:
            if len(generated_cases) >= config.requested_case_count:
                # Keep counterfactual pairs together; the final pair may add one
                # case beyond an odd requested count.
                if draft.counterfactual_role == "B":
                    pass
                else:
                    break
            key = canonical_case_key(
                policy,
                draft.case,
                draft.distractors,
                draft.presentation_notes,
            )
            first_case_id = seen_keys.get(key)
            is_duplicate = first_case_id is not None
            if is_duplicate and config.duplicate_handling == "skip_duplicates":
                assert first_case_id is not None
                lineage = _lineage(
                    base_case_id=base_case_id,
                    case_id=draft.case.case_id,
                    seed=config.generation_seed,
                    attempt_index=attempt_index,
                    category=draft.mutation_category,
                    target_fields=draft.target_fields,
                    detail=draft.detail,
                    duplicate_of_case_id=first_case_id,
                    counterfactual_pair_id=draft.counterfactual_pair_id,
                    counterfactual_role=draft.counterfactual_role,
                )
                duplicate_attempts.append(
                    GeneratedCaseRecord(
                        case_id=draft.case.case_id,
                        disposition="rejected",
                        mutation_category=draft.mutation_category,
                        applicant_case=draft.case,
                        validation_report=None,
                        rejection_reasons=["duplicate_canonical_case"],
                        lineage=lineage,
                        distractors=list(draft.distractors),
                        presentation_notes=list(draft.presentation_notes),
                        canonical_key=key,
                        duplicate_of_case_id=first_case_id,
                    )
                )
                continue

            duplicate_of = (
                first_case_id
                if is_duplicate and config.duplicate_handling == "record_only"
                else None
            )
            record = _process_draft(
                policy,
                config,
                dataset_id,
                draft,
                base_case_id=base_case_id,
                attempt_index=attempt_index,
                duplicate_of_first_case_id=duplicate_of,
                query_runner=query_runner,
            )
            if first_case_id is None:
                seen_keys[key] = record.case_id
            generated_cases.append(record)
            if is_duplicate:
                assert first_case_id is not None
                tracked = record.model_copy(
                    update={"duplicate_of_case_id": first_case_id}
                )
                duplicate_attempts.append(tracked)
        attempt_index += 1

    summary = compute_dataset_summary(generated_cases, duplicate_attempts)
    rejected = [item for item in generated_cases if item.disposition == "rejected"]
    verified = [item for item in generated_cases if item.disposition == "verified"]
    unscored = [item for item in generated_cases if item.disposition == "unscored"]
    manifest = _build_manifest(
        policy=policy,
        config=config,
        dataset_id=dataset_id,
        policy_hash=policy_hash,
        generated_cases=generated_cases,
        duplicate_attempts=duplicate_attempts,
        summary=summary,
    )
    return DatasetResult(
        dataset_id=dataset_id,
        partition=config.partition,
        policy_id=policy.policy_id,
        policy_version=policy.policy_version,
        policy_hash=policy_hash,
        generation_seed=config.generation_seed,
        requested_case_count=config.requested_case_count,
        duplicate_handling=config.duplicate_handling,
        mutations=config.mutations,
        generated_cases=generated_cases,
        rejected_cases=rejected,
        verified_cases=verified,
        unscored_cases=unscored,
        duplicate_attempts=duplicate_attempts,
        summary=summary,
        manifest=manifest,
    )


def generate_partitioned_datasets(
    policy: PolicyDocument,
    discovery_config: GenerationConfig,
    held_out_config: GenerationConfig,
    *,
    query_runner: QueryRunner | None = None,
) -> tuple[DatasetResult, DatasetResult]:
    """Generate isolated discovery and held-out datasets with separate seeds."""

    if discovery_config.partition is not DataPartition.DISCOVERY:
        raise LockboxIsolationError(
            "discovery_config must use the discovery partition."
        )
    if held_out_config.partition is not DataPartition.HELD_OUT_LOCKBOX:
        raise LockboxIsolationError(
            "held_out_config must use the held_out_lockbox partition."
        )
    if discovery_config.generation_seed == held_out_config.generation_seed:
        raise LockboxIsolationError(
            "Held-out generation seed must differ from the discovery seed."
        )
    if resolve_dataset_id(policy, discovery_config) == resolve_dataset_id(
        policy, held_out_config
    ):
        raise LockboxIsolationError(
            "Discovery and held-out datasets must use distinct dataset identifiers."
        )
    discovery = generate_dataset(
        policy, discovery_config, query_runner=query_runner
    )
    lockbox = generate_dataset(
        policy, held_out_config, query_runner=query_runner
    )
    discovery_ids = {item.case_id for item in discovery.generated_cases}
    lockbox_ids = {item.case_id for item in lockbox.generated_cases}
    if discovery_ids & lockbox_ids:
        raise LockboxIsolationError(
            "Discovery and held-out dataset case identifiers overlap."
        )
    assert_disjoint_splits(discovery.accepted_records(), lockbox.accepted_records())
    return discovery, lockbox


__all__ = [
    "CaseDisposition",
    "DATASET_SCHEMA_VERSION",
    "DatasetGenerationError",
    "DatasetManifest",
    "DatasetResult",
    "DatasetSummary",
    "DuplicateHandlingMode",
    "GenerationConfig",
    "GeneratedCaseRecord",
    "MANIFEST_VERSION",
    "ManifestCaseEntry",
    "MutationCategoryConfig",
    "MutationLineage",
    "applicant_case_sha256",
    "canonical_case_key",
    "compute_dataset_summary",
    "compute_failure_signature",
    "compute_manifest_sha256",
    "default_mutation_configs",
    "generate_dataset",
    "generate_partitioned_datasets",
    "resolve_dataset_id",
    "verify_manifest_hash",
]
