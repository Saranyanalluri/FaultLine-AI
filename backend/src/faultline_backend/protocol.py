"""Experiment protocol record for P3 model and benchmark freeze rules.

Proposed thresholds and illustrative data must be labeled explicitly. Exact
model identifiers and final benchmark sizes stay unset until a pilot is
complete; freezing before pilot completion is rejected.
"""

from __future__ import annotations

from datetime import datetime
from enum import Enum
import re
from typing import Literal, Optional

from pydantic import Field, field_validator, model_validator

from .policy import FaultLineModel

PROTOCOL_SCHEMA_VERSION = "0.1.0-provisional"
ILLUSTRATIVE_DATA_LABEL = "illustrative"
EXACT_MODEL_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/-]{1,127}$")
NON_EXACT_MODEL_WORDS = frozenset(
    {"latest", "unknown", "any", "default", "current", "auto", "*"}
)


class PilotStatus(str, Enum):
    NOT_STARTED = "not_started"
    RUNNING = "running"
    COMPLETE = "complete"


class ProtocolFreezeError(ValueError):
    """Raised when a protocol freeze is attempted before the pilot completes."""


class ProposedThreshold(FaultLineModel):
    threshold_id: str
    description: str
    value: str
    label: Literal["proposed"] = "proposed"

    @field_validator("threshold_id", "description", "value")
    @classmethod
    def _validate_non_blank(cls, value: str, info) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError(f"{info.field_name} must be a non-empty string.")
        return cleaned


def _validate_iso_timestamp(value: str) -> str:
    text = value.strip()
    if not text:
        raise ValueError("Timestamp must be a non-empty ISO 8601 timestamp.")
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError("Timestamp must be a valid ISO 8601 timestamp.") from exc
    if parsed.tzinfo is None:
        raise ValueError("Timestamp must include a UTC offset or 'Z'.")
    return text


def validate_exact_model_id(value: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("Exact model identifiers must not be blank.")
    if cleaned.lower() in NON_EXACT_MODEL_WORDS or "*" in cleaned:
        raise ValueError(
            f'Model identifier "{value}" is not exact. Freeze an exact model identifier.'
        )
    if not EXACT_MODEL_ID_PATTERN.fullmatch(cleaned):
        raise ValueError(
            f'Model identifier "{value}" contains unsupported characters.'
        )
    return cleaned


class ExperimentProtocolRecord(FaultLineModel):
    schema_version: str = PROTOCOL_SCHEMA_VERSION
    protocol_id: str
    pilot_status: PilotStatus = PilotStatus.NOT_STARTED
    proposed_thresholds: list[ProposedThreshold] = Field(default_factory=list)
    illustrative_data_label: Literal["illustrative"] = ILLUSTRATIVE_DATA_LABEL
    freeze_status: Literal["pending", "frozen"] = "pending"
    exact_model_ids: Optional[list[str]] = None
    benchmark_size: Optional[int] = None
    frozen_at_iso: Optional[str] = None
    freeze_note: Optional[str] = None

    @field_validator("protocol_id")
    @classmethod
    def _validate_protocol_id(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("protocol_id must be a non-empty string.")
        return cleaned

    @field_validator("exact_model_ids")
    @classmethod
    def _validate_model_ids(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        cleaned = [validate_exact_model_id(item) for item in value]
        if not cleaned:
            raise ValueError("exact_model_ids must not be empty when supplied.")
        if len(set(cleaned)) != len(cleaned):
            raise ValueError("exact_model_ids must not contain duplicates.")
        return cleaned

    @field_validator("benchmark_size")
    @classmethod
    def _validate_benchmark_size(cls, value: int | None) -> int | None:
        if value is None:
            return None
        if isinstance(value, bool) or not isinstance(value, int):
            raise ValueError("benchmark_size must be an integer.")
        if value < 1:
            raise ValueError("benchmark_size must be a positive integer.")
        return value

    @field_validator("frozen_at_iso")
    @classmethod
    def _validate_frozen_at(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _validate_iso_timestamp(value)

    @model_validator(mode="after")
    def _validate_freeze_state(self) -> "ExperimentProtocolRecord":
        if self.schema_version != PROTOCOL_SCHEMA_VERSION:
            raise ValueError(
                f'Unsupported protocol schema version "{self.schema_version}".'
            )
        if self.freeze_status == "frozen":
            if self.pilot_status is not PilotStatus.COMPLETE:
                raise ValueError(
                    "Models and benchmark sizes cannot be frozen before pilot completion."
                )
            if not self.exact_model_ids:
                raise ValueError("Frozen protocol records require exact_model_ids.")
            if self.benchmark_size is None:
                raise ValueError("Frozen protocol records require benchmark_size.")
            if self.frozen_at_iso is None:
                raise ValueError("Frozen protocol records require frozen_at_iso.")
        else:
            if self.exact_model_ids is not None:
                raise ValueError(
                    "exact_model_ids must stay null until the protocol is frozen."
                )
            if self.benchmark_size is not None:
                raise ValueError(
                    "benchmark_size must stay null until the protocol is frozen."
                )
            if self.frozen_at_iso is not None:
                raise ValueError(
                    "frozen_at_iso must stay null until the protocol is frozen."
                )
        return self

    @property
    def is_frozen(self) -> bool:
        return self.freeze_status == "frozen"

    @property
    def has_proposed_label(self) -> bool:
        return all(
            threshold.label == "proposed" for threshold in self.proposed_thresholds
        ) and self.illustrative_data_label == "illustrative"


def create_protocol_record(
    protocol_id: str,
    *,
    proposed_thresholds: list[ProposedThreshold] | None = None,
) -> ExperimentProtocolRecord:
    """Create a pending protocol record without invented model or size values."""

    return ExperimentProtocolRecord(
        protocol_id=protocol_id,
        pilot_status=PilotStatus.NOT_STARTED,
        proposed_thresholds=list(proposed_thresholds or []),
        freeze_status="pending",
        exact_model_ids=None,
        benchmark_size=None,
        frozen_at_iso=None,
    )


def mark_pilot_running(record: ExperimentProtocolRecord) -> ExperimentProtocolRecord:
    if record.is_frozen:
        raise ProtocolFreezeError("A frozen protocol record cannot change pilot status.")
    if record.pilot_status is PilotStatus.NOT_STARTED:
        data = record.model_dump(by_alias=True, exclude_none=False, mode="json")
        data["pilotStatus"] = PilotStatus.RUNNING.value
        return ExperimentProtocolRecord.model_validate(data)
    return record


def mark_pilot_complete(record: ExperimentProtocolRecord) -> ExperimentProtocolRecord:
    if record.is_frozen:
        raise ProtocolFreezeError("A frozen protocol record cannot change pilot status.")
    data = record.model_dump(by_alias=True, exclude_none=False, mode="json")
    data["pilotStatus"] = PilotStatus.COMPLETE.value
    return ExperimentProtocolRecord.model_validate(data)


def freeze_after_pilot(
    record: ExperimentProtocolRecord,
    *,
    exact_model_ids: list[str],
    benchmark_size: int,
    frozen_at_iso: str,
    freeze_note: str | None = None,
) -> ExperimentProtocolRecord:
    """Freeze exact model identifiers and benchmark size after pilot completion."""

    if record.pilot_status is not PilotStatus.COMPLETE:
        raise ProtocolFreezeError(
            "Pilot must be complete before model identifiers and benchmark sizes are frozen."
        )
    if record.is_frozen:
        raise ProtocolFreezeError("Protocol record is already frozen.")
    data = record.model_dump(by_alias=True, exclude_none=False, mode="json")
    data.update(
        {
            "freezeStatus": "frozen",
            "exactModelIds": list(exact_model_ids),
            "benchmarkSize": benchmark_size,
            "frozenAtIso": frozen_at_iso,
            "freezeNote": freeze_note,
        }
    )
    return ExperimentProtocolRecord.model_validate(data)


__all__ = [
    "EXACT_MODEL_ID_PATTERN",
    "ExperimentProtocolRecord",
    "ILLUSTRATIVE_DATA_LABEL",
    "PilotStatus",
    "ProposedThreshold",
    "ProtocolFreezeError",
    "PROTOCOL_SCHEMA_VERSION",
    "create_protocol_record",
    "freeze_after_pilot",
    "mark_pilot_complete",
    "mark_pilot_running",
    "validate_exact_model_id",
]
