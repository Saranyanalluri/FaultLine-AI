"""Prospective change records and raw evidence preservation for P3.

Changes must be recorded before affected experiments start. Raw evidence keeps
prompts, responses, solver results, and timestamps; metrics are derived only
from preserved raw evidence.
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import datetime
from typing import Literal, Optional

from pydantic import Field, field_validator, model_validator

from .arena import DataProvenance
from .budget import BudgetExhaustedError
from .policy import FaultLineModel, FormalVerdict


class ProspectiveChangeError(ValueError):
    """Raised when a change record is invalid or missing before an experiment."""


class EvidenceNotFoundError(LookupError):
    """Raised when an explicit evidence ID is absent; no fallback is returned."""


def _validate_utc_timestamp(value: str, field_name: str) -> str:
    text = value.strip()
    if not text:
        raise ValueError(f"{field_name} must be a non-empty ISO 8601 timestamp.")
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError(f"{field_name} must be a valid ISO 8601 timestamp.") from exc
    if parsed.tzinfo is None:
        raise ValueError(f"{field_name} must include a UTC offset or 'Z'.")
    return text


def _parse_timestamp(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


class ProspectiveChangeRecord(FaultLineModel):
    change_id: str
    description: str
    scope: str
    affected_experiment_ids: list[str]
    recorded_at_iso: str
    protocol_version: Optional[str] = None

    @field_validator("change_id", "description", "scope")
    @classmethod
    def _validate_non_blank(cls, value: str, info) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError(f"{info.field_name} must be a non-empty string.")
        return cleaned

    @field_validator("affected_experiment_ids")
    @classmethod
    def _validate_experiment_ids(cls, value: list[str]) -> list[str]:
        if not value:
            raise ValueError(
                "affected_experiment_ids must list at least one experiment identifier."
            )
        cleaned = [item.strip() for item in value]
        if any(not item for item in cleaned):
            raise ValueError("affected_experiment_ids must not contain blank entries.")
        if len(set(cleaned)) != len(cleaned):
            raise ValueError("affected_experiment_ids must not contain duplicates.")
        return cleaned

    @field_validator("recorded_at_iso")
    @classmethod
    def _validate_recorded_at(cls, value: str) -> str:
        return _validate_utc_timestamp(value, "recorded_at_iso")


class ProspectiveChangeLog:
    """Append-only log of prospective changes recorded before experiments."""

    def __init__(self, records: Iterable[ProspectiveChangeRecord] = ()) -> None:
        self._records: list[ProspectiveChangeRecord] = []
        self._ids: set[str] = set()
        for record in records:
            self.record(record)

    def __len__(self) -> int:
        return len(self._records)

    def record(self, change: ProspectiveChangeRecord) -> ProspectiveChangeRecord:
        copied = ProspectiveChangeRecord.model_validate(
            change.model_dump(by_alias=True, exclude_none=True, mode="json")
        )
        if copied.change_id in self._ids:
            raise ProspectiveChangeError(
                f'Change ID "{copied.change_id}" is already recorded.'
            )
        self._ids.add(copied.change_id)
        self._records.append(copied)
        return ProspectiveChangeRecord.model_validate(
            copied.model_dump(by_alias=True, exclude_none=True, mode="json")
        )

    def records(self) -> tuple[ProspectiveChangeRecord, ...]:
        return tuple(
            ProspectiveChangeRecord.model_validate(
                record.model_dump(by_alias=True, exclude_none=True, mode="json")
            )
            for record in self._records
        )

    def changes_for_experiment(self, experiment_id: str) -> tuple[ProspectiveChangeRecord, ...]:
        return tuple(
            record
            for record in self.records()
            if experiment_id in record.affected_experiment_ids
        )

    def get(self, change_id: str) -> ProspectiveChangeRecord:
        for record in self._records:
            if record.change_id == change_id:
                return ProspectiveChangeRecord.model_validate(
                    record.model_dump(by_alias=True, exclude_none=True, mode="json")
                )
        raise ProspectiveChangeError(f'Change ID "{change_id}" was not recorded.')

    def validate_before_experiment(
        self,
        experiment_id: str,
        experiment_started_at_iso: str,
        *,
        required_change_ids: Iterable[str] = (),
    ) -> tuple[ProspectiveChangeRecord, ...]:
        """Verify required changes were recorded before the experiment started."""

        started = _parse_timestamp(
            _validate_utc_timestamp(experiment_started_at_iso, "experiment_started_at_iso")
        )
        required = tuple(required_change_ids)
        by_id = {record.change_id: record for record in self._records}
        for change_id in required:
            if change_id not in by_id:
                raise ProspectiveChangeError(
                    f'Required change "{change_id}" was not recorded before experiment '
                    f'"{experiment_id}".'
                )
            record = by_id[change_id]
            if experiment_id not in record.affected_experiment_ids:
                raise ProspectiveChangeError(
                    f'Change "{change_id}" does not list experiment "{experiment_id}".'
                )
            if _parse_timestamp(record.recorded_at_iso) >= started:
                raise ProspectiveChangeError(
                    f'Change "{change_id}" was not recorded before experiment '
                    f'"{experiment_id}" started.'
                )
        if not required:
            for record in self._records:
                if experiment_id not in record.affected_experiment_ids:
                    continue
                if _parse_timestamp(record.recorded_at_iso) >= started:
                    raise ProspectiveChangeError(
                        f'Change "{record.change_id}" was not recorded before '
                        f'experiment "{experiment_id}" started.'
                    )
        return tuple(
            record
            for record in self.records()
            if record.change_id in required
            or (
                not required and experiment_id in record.affected_experiment_ids
            )
        )


class RawEvidenceRecord(FaultLineModel):
    """Immutable raw evidence for one case, including prompts and solver results."""

    evidence_id: str
    experiment_id: str
    case_id: str
    mutation_category: str
    policy_id: str
    policy_version: str
    policy_hash: str
    data_partition: Optional[Literal["discovery", "held_out_lockbox"]] = None
    prompt_template_version: Optional[str] = None
    prompt_sha256: Optional[str] = None
    prompt_text: Optional[str] = None
    raw_model_response_text: Optional[str] = None
    raw_model_outcome: Optional[str] = None
    provider_id: Optional[str] = None
    model_id: Optional[str] = None
    model_digest: Optional[str] = None
    model_latency_ms: Optional[int] = None
    total_model_latency_ms: Optional[int] = None
    attempt_count: Optional[int] = None
    transport_retry_used: Optional[bool] = None
    response_parse_status: Optional[Literal["parsed", "malformed", "not_attempted"]] = None
    parsed_model_verdict: Optional[FormalVerdict] = None
    model_explanation: Optional[str] = None
    model_missing_facts: list[str] = Field(default_factory=list)
    model_conflicting_facts: list[str] = Field(default_factory=list)
    evaluation_outcome: Optional[str] = None
    reasoning_failure_class: Optional[str] = None
    outcome_event_type: Optional[str] = None
    raw_model_attempts_json: Optional[str] = None
    population: Optional[str] = None
    error_message: Optional[str] = None
    solver_query_a_status: Optional[str] = None
    solver_query_b_status: Optional[str] = None
    solver_expression: Optional[str] = None
    oracle_status: Optional[Literal["verdict", "timeout", "unknown", "error"]] = None
    formal_verdict: Optional[FormalVerdict] = None
    witnesses: list[dict[str, str]] = Field(default_factory=list)
    unsat_core: list[str] = Field(default_factory=list)
    raw_solver_result_json: Optional[str] = None
    recorded_at_iso: str
    provenance: DataProvenance = DataProvenance.BACKEND_VERIFIED

    @field_validator("evidence_id", "experiment_id", "case_id", "mutation_category")
    @classmethod
    def _validate_non_blank(cls, value: str, info) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError(f"{info.field_name} must be a non-empty string.")
        return cleaned

    @field_validator("recorded_at_iso")
    @classmethod
    def _validate_recorded_at(cls, value: str) -> str:
        return _validate_utc_timestamp(value, "recorded_at_iso")

    @model_validator(mode="after")
    def _validate_verdict_boundary(self) -> "RawEvidenceRecord":
        if self.oracle_status == "verdict":
            if self.formal_verdict is None:
                raise ValueError(
                    "Verdict oracle status requires a formal verdict from Z3."
                )
        elif self.formal_verdict is not None:
            raise ValueError(
                "Non-verdict oracle statuses must not carry a formal verdict."
            )
        if self.response_parse_status == "parsed":
            if self.parsed_model_verdict is None:
                raise ValueError(
                    "Parsed model responses require a parsed model verdict."
                )
        elif self.parsed_model_verdict is not None:
            raise ValueError(
                "Unparsed model responses must not carry a parsed model verdict."
            )
        return self


class EvidenceMetrics(FaultLineModel):
    total_records: int
    verified_records: int
    unscored_records: int
    not_executed_records: int
    verdict_counts: dict[str, int]
    oracle_status_counts: dict[str, int]


class EvidenceStore:
    """Append-only raw evidence store with explicit lookup errors."""

    def __init__(self, records: Iterable[RawEvidenceRecord] = ()) -> None:
        self._records: dict[str, RawEvidenceRecord] = {}
        self._order: list[str] = []
        for record in records:
            self.store(record)

    def __len__(self) -> int:
        return len(self._records)

    def store(self, record: RawEvidenceRecord) -> RawEvidenceRecord:
        if record.evidence_id in self._records:
            raise ValueError(f"Duplicate evidence identifier: {record.evidence_id!r}.")
        copied = RawEvidenceRecord.model_validate(
            record.model_dump(by_alias=True, exclude_none=True, mode="json")
        )
        self._records[copied.evidence_id] = copied
        self._order.append(copied.evidence_id)
        return RawEvidenceRecord.model_validate(
            copied.model_dump(by_alias=True, exclude_none=True, mode="json")
        )

    def records(self) -> tuple[RawEvidenceRecord, ...]:
        return tuple(
            RawEvidenceRecord.model_validate(
                self._records[evidence_id].model_dump(
                    by_alias=True, exclude_none=True, mode="json"
                )
            )
            for evidence_id in self._order
        )

    def get(self, evidence_id: str) -> RawEvidenceRecord:
        if evidence_id not in self._records:
            raise EvidenceNotFoundError(f'Evidence "{evidence_id}" was not found.')
        record = self._records[evidence_id]
        return RawEvidenceRecord.model_validate(
            record.model_dump(by_alias=True, exclude_none=True, mode="json")
        )

    def records_for_experiment(self, experiment_id: str) -> tuple[RawEvidenceRecord, ...]:
        return tuple(
            record
            for record in self.records()
            if record.experiment_id == experiment_id
        )

    def recompute_metrics(self, experiment_id: str | None = None) -> EvidenceMetrics:
        records = (
            self.records()
            if experiment_id is None
            else self.records_for_experiment(experiment_id)
        )
        return derive_metrics_from_raw_evidence(records)


def derive_metrics_from_raw_evidence(
    records: Iterable[RawEvidenceRecord],
) -> EvidenceMetrics:
    """Derive counts only from preserved raw evidence records."""

    materialized = tuple(records)
    verdict_counts: dict[str, int] = {
        verdict.value: 0 for verdict in FormalVerdict
    }
    oracle_status_counts: dict[str, int] = {
        "verdict": 0,
        "timeout": 0,
        "unknown": 0,
        "error": 0,
        "not_executed": 0,
    }
    verified = 0
    unscored = 0
    not_executed = 0
    for record in materialized:
        if record.oracle_status is None:
            oracle_status_counts["not_executed"] += 1
            not_executed += 1
            continue
        oracle_status_counts[record.oracle_status] += 1
        if record.oracle_status == "verdict":
            verified += 1
            if record.formal_verdict is not None:
                verdict_counts[record.formal_verdict.value] += 1
        else:
            unscored += 1
    return EvidenceMetrics(
        total_records=len(materialized),
        verified_records=verified,
        unscored_records=unscored,
        not_executed_records=not_executed,
        verdict_counts=verdict_counts,
        oracle_status_counts=oracle_status_counts,
    )


__all__ = [
    "BudgetExhaustedError",
    "EvidenceMetrics",
    "EvidenceNotFoundError",
    "EvidenceStore",
    "ProspectiveChangeError",
    "ProspectiveChangeLog",
    "ProspectiveChangeRecord",
    "RawEvidenceRecord",
    "derive_metrics_from_raw_evidence",
]
