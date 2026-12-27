"""Lockbox isolation and prompt/guidance data boundaries.

Discovery data and held-out lockbox data use distinct types and separate
containers. Builders reject held-out records at runtime, and lookups raise
explicit errors instead of substituting another record.
"""

from __future__ import annotations

from collections.abc import Iterable
from enum import Enum

from pydantic import field_validator, model_validator

from .policy import (
    ApplicantCase,
    ApplicantFactEntry,
    FactState,
    FaultLineModel,
    ReferenceCaseExpectation,
)
from .numeric import parse_exact_decimal


class LockboxIsolationError(RuntimeError):
    """Raised when held-out data attempts to enter a discovery path."""


class RecordNotFoundError(LookupError):
    """Raised when an explicit record ID is absent; no fallback is returned."""

    def __init__(self, record_id: str, partition: str | None = None) -> None:
        self.record_id = record_id
        self.partition = partition
        where = f" in the {partition} partition" if partition else ""
        super().__init__(f"Record '{record_id}' was not found{where}.")


class DataPartition(str, Enum):
    DISCOVERY = "discovery"
    HELD_OUT_LOCKBOX = "held_out_lockbox"


class SyntheticCaseRecord(FaultLineModel):
    record_id: str
    partition: DataPartition
    applicant_case: ApplicantCase
    lineage_root_id: str | None = None
    policy_archetype_id: str | None = None

    @field_validator("record_id")
    @classmethod
    def _validate_record_id(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Record identifier is required.")
        return value


class PromptFact(FaultLineModel):
    field_id: str
    state: FactState
    values: list[str]


class PromptCaseInput(FaultLineModel):
    """Prompt-safe projection of a discovery case.

    Reference expectations, formal verdicts, and source labels are omitted.
    """

    case_id: str
    policy_id: str
    policy_version: str
    facts: list[PromptFact]


class GuidanceCaseInput(FaultLineModel):
    """Discovery-only case projection for guidance development."""

    case_id: str
    policy_id: str
    policy_version: str
    label: str
    facts: list[PromptFact]
    reference_expectation: ReferenceCaseExpectation | None = None


class TrainingCaseInput(FaultLineModel):
    """Discovery-only case projection for any future training path."""

    case_id: str
    policy_id: str
    policy_version: str
    facts: list[PromptFact]


def _copy_record(record: SyntheticCaseRecord) -> SyntheticCaseRecord:
    return SyntheticCaseRecord.model_validate(
        record.model_dump(by_alias=True, exclude_none=True)
    )


def formal_fact_key(case: ApplicantCase) -> tuple:
    """Compare concrete facts without presentation, IDs, or numeric spelling."""
    def value_key(value: str) -> tuple:
        exact = parse_exact_decimal(value)
        return ("number", *exact.as_integer_ratio()) if exact is not None else ("value", value)

    return tuple(sorted(
        (entry.field_id, tuple(sorted({value_key(a.value) for a in entry.assertions})))
        for entry in case.facts if entry.state is not FactState.MISSING
    ))


def assert_disjoint_splits(
    discovery: Iterable[SyntheticCaseRecord], held_out: Iterable[SyntheticCaseRecord]
) -> None:
    def keys(records: Iterable[SyntheticCaseRecord]) -> set[tuple]:
        result = set()
        for record in records:
            case = record.applicant_case
            result.add(("facts", case.policy_id, formal_fact_key(case)))
            if record.lineage_root_id:
                result.add(("lineage", record.lineage_root_id))
            if record.policy_archetype_id:
                result.add(("archetype", record.policy_archetype_id))
        return result

    if keys(discovery) & keys(held_out):
        raise LockboxIsolationError("Discovery and held-out splits share formal facts, lineage, or a policy archetype.")


def _record_facts(case: ApplicantCase) -> list[PromptFact]:
    return [
        PromptFact(
            field_id=entry.field_id,
            state=entry.state,
            values=[assertion.value for assertion in entry.assertions],
        )
        for entry in case.facts
    ]


def project_prompt_case(record: SyntheticCaseRecord) -> PromptCaseInput:
    """Project a discovery record into prompt-safe input.

    Held-out lockbox records are rejected. Conflicting assertions keep their
    original order and are never resolved.
    """

    if record.partition is not DataPartition.DISCOVERY:
        raise LockboxIsolationError(
            f"Record '{record.record_id}' is in the held-out lockbox and cannot "
            "enter prompt construction."
        )
    case = record.applicant_case
    return PromptCaseInput(
        case_id=case.case_id,
        policy_id=case.policy_id,
        policy_version=case.policy_version,
        facts=_record_facts(case),
    )


def project_guidance_case(record: SyntheticCaseRecord) -> GuidanceCaseInput:
    """Project a discovery record into guidance development input."""

    if record.partition is not DataPartition.DISCOVERY:
        raise LockboxIsolationError(
            f"Record '{record.record_id}' is in the held-out lockbox and cannot "
            "enter guidance development."
        )
    case = record.applicant_case
    return GuidanceCaseInput(
        case_id=case.case_id,
        policy_id=case.policy_id,
        policy_version=case.policy_version,
        label=case.label,
        facts=_record_facts(case),
        reference_expectation=case.reference_expectation,
    )


def project_training_case(record: SyntheticCaseRecord) -> TrainingCaseInput:
    """Project a discovery record into training-path input."""

    if record.partition is not DataPartition.DISCOVERY:
        raise LockboxIsolationError(
            f"Record '{record.record_id}' is in the held-out lockbox and cannot "
            "enter training data."
        )
    case = record.applicant_case
    return TrainingCaseInput(
        case_id=case.case_id,
        policy_id=case.policy_id,
        policy_version=case.policy_version,
        facts=_record_facts(case),
    )


class DiscoveryCorpus:
    """Container that accepts only discovery records."""

    def __init__(self, records: Iterable[SyntheticCaseRecord]) -> None:
        copied: dict[str, SyntheticCaseRecord] = {}
        case_ids: set[str] = set()
        for record in records:
            if record.partition is not DataPartition.DISCOVERY:
                raise LockboxIsolationError(
                    f"Record '{record.record_id}' is in the held-out lockbox and "
                    "cannot enter the discovery corpus."
                )
            if record.record_id in copied:
                raise ValueError(f"Duplicate record identifier: {record.record_id!r}.")
            case_id = record.applicant_case.case_id
            if case_id in case_ids:
                raise ValueError(f"Duplicate applicant case identifier: {case_id!r}.")
            case_ids.add(case_id)
            copied[record.record_id] = _copy_record(record)
        self._records = copied
        self._order = tuple(copied)

    def __len__(self) -> int:
        return len(self._records)

    def __contains__(self, record_id: object) -> bool:
        return record_id in self._records

    def record_ids(self) -> tuple[str, ...]:
        return self._order

    def records(self) -> tuple[SyntheticCaseRecord, ...]:
        return tuple(_copy_record(self._records[record_id]) for record_id in self._order)

    def get(self, record_id: str) -> SyntheticCaseRecord:
        if record_id not in self._records:
            raise RecordNotFoundError(record_id, "discovery")
        return _copy_record(self._records[record_id])

    def prompt_inputs(self) -> tuple[PromptCaseInput, ...]:
        return tuple(
            project_prompt_case(self._records[record_id])
            for record_id in self._order
        )

    def guidance_inputs(self) -> tuple[GuidanceCaseInput, ...]:
        return tuple(
            project_guidance_case(self._records[record_id])
            for record_id in self._order
        )

    def training_inputs(self) -> tuple[TrainingCaseInput, ...]:
        return tuple(
            project_training_case(self._records[record_id])
            for record_id in self._order
        )


class HeldOutLockbox:
    """Separate container for held-out evaluation records.

    Prompt construction and guidance development never accept this container or
    its records. ``records_for_final_evaluation`` is reserved for final
    held-out scoring by a future phase.
    """

    def __init__(self, records: Iterable[SyntheticCaseRecord]) -> None:
        copied: dict[str, SyntheticCaseRecord] = {}
        case_ids: set[str] = set()
        for record in records:
            if record.partition is not DataPartition.HELD_OUT_LOCKBOX:
                raise LockboxIsolationError(
                    f"Record '{record.record_id}' is not a held-out lockbox record."
                )
            if record.record_id in copied:
                raise ValueError(f"Duplicate lockbox record identifier: {record.record_id!r}.")
            case_id = record.applicant_case.case_id
            if case_id in case_ids:
                raise ValueError(f"Duplicate lockbox case identifier: {case_id!r}.")
            case_ids.add(case_id)
            copied[record.record_id] = _copy_record(record)
        self._records = copied
        self._order = tuple(copied)

    def __len__(self) -> int:
        return len(self._records)

    def record_ids(self) -> tuple[str, ...]:
        return self._order

    def records_for_final_evaluation(self) -> tuple[SyntheticCaseRecord, ...]:
        return tuple(_copy_record(self._records[record_id]) for record_id in self._order)

    def get_for_final_evaluation(self, record_id: str) -> SyntheticCaseRecord:
        if record_id not in self._records:
            raise RecordNotFoundError(record_id, "held_out_lockbox")
        return _copy_record(self._records[record_id])


class PartitionedSyntheticData:
    """Validated split of synthetic records into discovery and lockbox sets."""

    def __init__(self, records: Iterable[SyntheticCaseRecord]) -> None:
        materialized = list(records)
        record_ids: set[str] = set()
        case_ids: set[str] = set()
        for record in materialized:
            if record.record_id in record_ids:
                raise ValueError(f"Duplicate record identifier: {record.record_id!r}.")
            record_ids.add(record.record_id)
            case_id = record.applicant_case.case_id
            if case_id in case_ids:
                raise ValueError(f"Duplicate applicant case identifier: {case_id!r}.")
            case_ids.add(case_id)

        discovery = [
            record
            for record in materialized
            if record.partition is DataPartition.DISCOVERY
        ]
        lockbox = [
            record
            for record in materialized
            if record.partition is DataPartition.HELD_OUT_LOCKBOX
        ]
        assert_disjoint_splits(discovery, lockbox)
        self._discovery = DiscoveryCorpus(discovery)
        self._lockbox = HeldOutLockbox(lockbox)

    @property
    def discovery(self) -> DiscoveryCorpus:
        return self._discovery

    @property
    def lockbox(self) -> HeldOutLockbox:
        return self._lockbox

    @property
    def counts(self) -> dict[str, int]:
        return {
            "discovery": len(self._discovery),
            "heldOutLockbox": len(self._lockbox),
        }
