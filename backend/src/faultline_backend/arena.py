"""Arena snapshot contract independent of LM Arena designs and scraped data.

The snapshot contract is a frozen local policy snapshot plus its deterministic
semantic hash. Arena records accept only contract fields and reject references
to LM Arena, LMSYS, Chatbot Arena, or scraped data.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterable
from datetime import datetime
from enum import Enum
from typing import Literal

from pydantic import ConfigDict, Field, field_validator, model_validator
from pydantic.alias_generators import to_camel

from .canonical import canonical_policy_json, policy_sha256
from .policy import POLICY_SCHEMA_VERSION, FaultLineModel, PolicyDocument
from .redaction import dumps_sanitized_json
from .validation import validate_policy_structure

ARENA_SCHEMA_VERSION = "1.0.0-provisional"
SNAPSHOT_SCHEMA_VERSION = POLICY_SCHEMA_VERSION
POLICY_HASH_PATTERN = re.compile(r"^[0-9a-f]{64}$")

FORBIDDEN_ARENA_TERMS = (
    "lm arena",
    "lmarena",
    "lm-arena",
    "lmsys",
    "chatbot arena",
    "chatbotarena",
    "scraped",
)


class DataProvenance(str, Enum):
    BACKEND_VERIFIED = "BACKEND_VERIFIED"
    DEMO_FIXTURE = "DEMO_FIXTURE"
    UNAVAILABLE = "UNAVAILABLE"
    PENDING = "PENDING"
    FAILED = "FAILED"


class ArenaModel(FaultLineModel):
    """Frozen JSON model for Arena snapshot records."""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        serialize_by_alias=True,
        extra="forbid",
        frozen=True,
    )


def _validate_utc_timestamp(value: str, field_name: str) -> str:
    text = value.strip()
    if not text:
        raise ValueError(f"{field_name} must be a non-empty ISO 8601 timestamp.")
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError(f"{field_name} must be an ISO 8601 timestamp.") from exc
    if parsed.tzinfo is None:
        raise ValueError(f"{field_name} must include a UTC offset or 'Z'.")
    return text


def _assert_independent_of_external_arena(payload: object) -> None:
    serialized = json.dumps(payload, ensure_ascii=False, default=str).lower()
    for term in FORBIDDEN_ARENA_TERMS:
        if term in serialized:
            raise ValueError(
                "Arena records must be independent of LM Arena designs and "
                "scraped data; forbidden term detected."
            )


class ArenaPolicySnapshot(ArenaModel):
    snapshot_at_iso: str
    snapshot_schema_version: str
    policy: PolicyDocument
    policy_hash: str

    @field_validator("snapshot_at_iso")
    @classmethod
    def _validate_snapshot_at(cls, value: str) -> str:
        return _validate_utc_timestamp(value, "snapshotAtIso")

    @field_validator("snapshot_schema_version")
    @classmethod
    def _validate_snapshot_schema(cls, value: str) -> str:
        if value != SNAPSHOT_SCHEMA_VERSION:
            raise ValueError(
                f'Unsupported snapshot schema version "{value}". '
                f'Expected "{SNAPSHOT_SCHEMA_VERSION}".'
            )
        return value

    @field_validator("policy_hash")
    @classmethod
    def _validate_hash_shape(cls, value: str) -> str:
        if not POLICY_HASH_PATTERN.fullmatch(value):
            raise ValueError("policyHash must be a lowercase 64-character SHA-256 hex digest.")
        return value

    @model_validator(mode="after")
    def _validate_snapshot_integrity(self) -> "ArenaPolicySnapshot":
        report = validate_policy_structure(self.policy)
        if not report.valid:
            raise ValueError(
                "Arena snapshot policy is structurally invalid: "
                + "; ".join(
                    issue.message
                    for issue in report.issues
                    if issue.severity == "error"
                )
            )
        expected_hash = policy_sha256(self.policy)
        if self.policy_hash != expected_hash:
            raise ValueError(
                "policyHash does not match the semantic hash of the snapshot policy."
            )
        _assert_independent_of_external_arena(
            self.model_dump(by_alias=True, exclude_none=True, mode="json")
        )
        return self

    @property
    def reference(self) -> str:
        return f"{self.policy.policy_id}@{self.policy.policy_version}"

    def verify_integrity(self) -> None:
        """Re-check the policy structure and semantic hash."""

        report = validate_policy_structure(self.policy)
        if not report.valid:
            raise ValueError("Arena snapshot policy is structurally invalid.")
        if policy_sha256(self.policy) != self.policy_hash:
            raise ValueError("Arena snapshot policy hash no longer matches.")
        _assert_independent_of_external_arena(
            self.model_dump(by_alias=True, exclude_none=True, mode="json")
        )


class ArenaRecord(ArenaModel):
    arena_schema_version: str = ARENA_SCHEMA_VERSION
    record_id: str
    recorded_at_iso: str
    policy_snapshot: ArenaPolicySnapshot
    provenance: DataProvenance = DataProvenance.PENDING
    notes: list[str] = Field(default_factory=list)

    @field_validator("arena_schema_version")
    @classmethod
    def _validate_arena_schema(cls, value: str) -> str:
        if value != ARENA_SCHEMA_VERSION:
            raise ValueError(
                f'Unsupported arena schema version "{value}". '
                f'Expected "{ARENA_SCHEMA_VERSION}".'
            )
        return value

    @field_validator("record_id")
    @classmethod
    def _validate_record_id(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("recordId must be a non-empty string.")
        return value

    @field_validator("recorded_at_iso")
    @classmethod
    def _validate_recorded_at(cls, value: str) -> str:
        return _validate_utc_timestamp(value, "recordedAtIso")

    @model_validator(mode="after")
    def _validate_independence(self) -> "ArenaRecord":
        _assert_independent_of_external_arena(
            self.model_dump(by_alias=True, exclude_none=True, mode="json")
        )
        return self


class ArenaSnapshotExportEnvelope(ArenaModel):
    envelope_type: Literal["faultline_arena_snapshot"] = "faultline_arena_snapshot"
    schema_version: str = ARENA_SCHEMA_VERSION
    exported_at_iso: str
    credentials_excluded: Literal[True] = True
    is_demo_fixture: bool
    record: ArenaRecord

    @field_validator("schema_version")
    @classmethod
    def _validate_envelope_schema(cls, value: str) -> str:
        if value != ARENA_SCHEMA_VERSION:
            raise ValueError(
                f'Unsupported envelope schema version "{value}". '
                f'Expected "{ARENA_SCHEMA_VERSION}".'
            )
        return value

    @field_validator("exported_at_iso")
    @classmethod
    def _validate_exported_at(cls, value: str) -> str:
        return _validate_utc_timestamp(value, "exportedAtIso")


def create_arena_snapshot(
    policy: PolicyDocument, snapshot_at_iso: str
) -> ArenaPolicySnapshot:
    """Create a frozen, hash-verified policy snapshot for an Arena record."""

    report = validate_policy_structure(policy)
    if not report.valid:
        raise ValueError(
            "Cannot snapshot a structurally invalid policy: "
            + "; ".join(
                issue.message for issue in report.issues if issue.severity == "error"
            )
        )
    frozen_policy = PolicyDocument.model_validate_json(canonical_policy_json(policy))
    return ArenaPolicySnapshot(
        snapshot_at_iso=snapshot_at_iso,
        snapshot_schema_version=SNAPSHOT_SCHEMA_VERSION,
        policy=frozen_policy,
        policy_hash=policy_sha256(frozen_policy),
    )


def create_arena_record(
    record_id: str,
    policy: PolicyDocument,
    recorded_at_iso: str,
    *,
    snapshot_at_iso: str | None = None,
    provenance: DataProvenance = DataProvenance.PENDING,
    notes: Iterable[str] = (),
) -> ArenaRecord:
    """Create an Arena record using the documented snapshot contract."""

    snapshot = create_arena_snapshot(
        policy, snapshot_at_iso if snapshot_at_iso is not None else recorded_at_iso
    )
    return ArenaRecord(
        record_id=record_id,
        recorded_at_iso=recorded_at_iso,
        policy_snapshot=snapshot,
        provenance=provenance,
        notes=list(notes),
    )


def serialize_arena_snapshot_export(
    record: ArenaRecord,
    exported_at_iso: str,
    secret_values: Iterable[str] = (),
) -> str:
    """Serialize an Arena record export with credential and secret hygiene."""

    envelope = ArenaSnapshotExportEnvelope(
        exported_at_iso=exported_at_iso,
        is_demo_fixture=record.provenance is DataProvenance.DEMO_FIXTURE,
        record=record,
    )
    payload = envelope.model_dump(by_alias=True, exclude_none=True, mode="json")
    return dumps_sanitized_json(payload, secret_values, indent=2)
