"""Tests for the Arena snapshot contract and external-data independence."""

from __future__ import annotations

import json

import pytest
from pydantic import ValidationError

from faultline_backend import (
    ARENA_SCHEMA_VERSION,
    SNAPSHOT_SCHEMA_VERSION,
    SCHOLARSHIP_BASIC_TEMPLATE,
    ArenaPolicySnapshot,
    ArenaRecord,
    ArenaSnapshotExportEnvelope,
    BooleanPredicateNode,
    ComparisonExpressionNode,
    ComparisonOperator,
    DataProvenance,
    DecimalLiteral,
    GroupExpressionNode,
    LogicalGroupOperator,
    create_arena_record,
    create_arena_snapshot,
    policy_sha256,
    serialize_arena_snapshot_export,
)
from _helpers import clone_policy

SNAPSHOT_AT = "2026-12-24T08:00:00.000Z"
RECORDED_AT = "2026-12-24T08:05:00.000Z"
EXPORTED_AT = "2026-12-24T08:10:00.000Z"
SECRET = "sk-arena-secret-123456"
BASE_TEMPLATE = clone_policy(SCHOLARSHIP_BASIC_TEMPLATE)


def test_snapshot_contract_is_complete_and_hash_verified() -> None:
    snapshot = create_arena_snapshot(BASE_TEMPLATE, SNAPSHOT_AT)
    payload = snapshot.model_dump(by_alias=True, exclude_none=True, mode="json")
    assert set(payload) == {
        "snapshotAtIso",
        "snapshotSchemaVersion",
        "policy",
        "policyHash",
    }
    assert snapshot.snapshot_at_iso == SNAPSHOT_AT
    assert snapshot.snapshot_schema_version == SNAPSHOT_SCHEMA_VERSION
    assert snapshot.snapshot_schema_version == "1.0.0-provisional"
    assert snapshot.policy_hash == policy_sha256(BASE_TEMPLATE)
    assert snapshot.reference == "scholarship-basic-v1@1.0.0"
    assert snapshot.policy == BASE_TEMPLATE
    snapshot.verify_integrity()

    rebuilt = ArenaPolicySnapshot.model_validate_json(snapshot.model_dump_json())
    assert rebuilt == snapshot


def test_arena_record_uses_only_documented_snapshot_fields() -> None:
    record = create_arena_record(
        "arena-rec-001",
        BASE_TEMPLATE,
        RECORDED_AT,
        provenance=DataProvenance.DEMO_FIXTURE,
        notes=["Synthetic scholarship fixture."],
    )
    payload = record.model_dump(by_alias=True, exclude_none=True, mode="json")
    assert set(payload) == {
        "arenaSchemaVersion",
        "recordId",
        "recordedAtIso",
        "policySnapshot",
        "provenance",
        "notes",
    }
    assert payload["arenaSchemaVersion"] == ARENA_SCHEMA_VERSION
    assert payload["recordId"] == "arena-rec-001"
    assert payload["recordedAtIso"] == RECORDED_AT
    assert payload["policySnapshot"]["snapshotAtIso"] == RECORDED_AT
    assert payload["policySnapshot"]["policyHash"] == policy_sha256(BASE_TEMPLATE)
    assert payload["provenance"] == "DEMO_FIXTURE"
    assert payload["notes"] == ["Synthetic scholarship fixture."]

    rebuilt = ArenaRecord.model_validate_json(record.model_dump_json())
    assert rebuilt == record
    rebuilt.policy_snapshot.verify_integrity()


def test_snapshot_and_record_are_frozen_at_top_level() -> None:
    snapshot = create_arena_snapshot(BASE_TEMPLATE, SNAPSHOT_AT)
    with pytest.raises(ValidationError):
        snapshot.policy_hash = "0" * 64  # type: ignore[misc]
    record = create_arena_record("arena-rec-002", BASE_TEMPLATE, RECORDED_AT)
    with pytest.raises(ValidationError):
        record.record_id = "changed"  # type: ignore[misc]


def test_tampering_with_snapshot_policy_is_detected() -> None:
    snapshot = create_arena_snapshot(BASE_TEMPLATE, SNAPSHOT_AT)
    snapshot.policy.expression.children[0].value = DecimalLiteral(
        kind="decimal", raw="7.0"
    )
    with pytest.raises(ValueError):
        snapshot.verify_integrity()


def test_snapshot_creation_rejects_invalid_policy_and_timestamps() -> None:
    bad_policy = clone_policy(BASE_TEMPLATE)
    bad_policy.expression = GroupExpressionNode(
        id="bad_and",
        kind="group",
        operator=LogicalGroupOperator.AND,
        children=[
            ComparisonExpressionNode(
                id="only_child",
                kind="comparison",
                field_id="cgpa",
                operator=ComparisonOperator.GTE,
                value=DecimalLiteral(kind="decimal", raw="8.0"),
            )
        ],
    )
    with pytest.raises(ValueError):
        create_arena_snapshot(bad_policy, SNAPSHOT_AT)

    for bad_time in (
        "",
        "not-a-timestamp",
        "2026-12-24T08:00:00",
        "2026-12-24",
    ):
        with pytest.raises(ValidationError):
            create_arena_snapshot(BASE_TEMPLATE, bad_time)

    valid = create_arena_snapshot(BASE_TEMPLATE, SNAPSHOT_AT).model_dump(
        by_alias=True, mode="json"
    )
    for field, value in (
        ("snapshotSchemaVersion", "9.9.9"),
        ("policyHash", "ABC"),
        ("policyHash", "0" * 64),
    ):
        bad = dict(valid)
        bad[field] = value
        with pytest.raises(ValidationError):
            ArenaPolicySnapshot.model_validate(bad)


def test_external_arena_fields_and_content_are_rejected() -> None:
    snapshot = create_arena_snapshot(BASE_TEMPLATE, SNAPSHOT_AT)
    record_payload = {
        "arenaSchemaVersion": ARENA_SCHEMA_VERSION,
        "recordId": "arena-rec-003",
        "recordedAtIso": RECORDED_AT,
        "policySnapshot": snapshot.model_dump(by_alias=True, mode="json"),
        "provenance": "PENDING",
        "notes": [],
    }
    for external_key in (
        "lmsys",
        "lmArena",
        "leaderboard",
        "eloRating",
        "scrapedAt",
        "sourceUrl",
        "chatbotArenaRank",
    ):
        bad = dict(record_payload)
        bad[external_key] = "external value"
        with pytest.raises(ValidationError):
            ArenaRecord.model_validate(bad)

    for note in (
        "Derived from LM Arena leaderboard data.",
        "Collected from LMSYS Chatbot Arena.",
        "Includes scraped external records.",
        "Imported Chatbot Arena rankings.",
    ):
        with pytest.raises(ValidationError):
            ArenaRecord.model_validate({**record_payload, "notes": [note]})

    lmArenaPolicy = clone_policy(BASE_TEMPLATE)
    lmArenaPolicy.description = "Policy inspired by LM Arena scraped data."
    with pytest.raises(ValueError):
        create_arena_snapshot(lmArenaPolicy, SNAPSHOT_AT)


def test_snapshot_export_round_trip_and_secret_hygiene() -> None:
    record = create_arena_record(
        "arena-rec-004",
        BASE_TEMPLATE,
        RECORDED_AT,
        provenance=DataProvenance.DEMO_FIXTURE,
        notes=[f"Synthetic note containing accidental secret {SECRET}."],
    )
    exported = serialize_arena_snapshot_export(
        record, EXPORTED_AT, secret_values=[SECRET]
    )
    assert SECRET not in exported
    assert "[REDACTED]" in exported
    payload = json.loads(exported)
    assert payload["envelopeType"] == "faultline_arena_snapshot"
    assert payload["schemaVersion"] == ARENA_SCHEMA_VERSION
    assert payload["exportedAtIso"] == EXPORTED_AT
    assert payload["credentialsExcluded"] is True
    assert payload["isDemoFixture"] is True
    assert payload["record"]["recordId"] == "arena-rec-004"
    assert payload["record"]["policySnapshot"]["policyHash"] == policy_sha256(
        BASE_TEMPLATE
    )

    envelope = ArenaSnapshotExportEnvelope.model_validate_json(exported)
    assert envelope.record.record_id == "arena-rec-004"
    assert envelope.is_demo_fixture is True

    pending = create_arena_record("arena-rec-005", BASE_TEMPLATE, RECORDED_AT)
    pending_export = json.loads(
        serialize_arena_snapshot_export(pending, EXPORTED_AT)
    )
    assert pending_export["isDemoFixture"] is False
    assert pending_export["credentialsExcluded"] is True


def test_arena_export_contains_no_forbidden_external_terms() -> None:
    record = create_arena_record("arena-rec-006", BASE_TEMPLATE, RECORDED_AT)
    exported = serialize_arena_snapshot_export(record, EXPORTED_AT).lower()
    for term in (
        "lm arena",
        "lmarena",
        "lmsys",
        "chatbot arena",
        "scraped",
    ):
        assert term not in exported
