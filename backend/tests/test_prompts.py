"""Tests for deterministic scored prompts and leakage/lockbox isolation."""

from __future__ import annotations

import pytest

from faultline_backend import (
    BASIC_SCHOLARSHIP_REFERENCE_CASES,
    SCHOLARSHIP_BASIC_TEMPLATE,
    DataPartition,
    FormalVerdict,
    HeldOutLockbox,
    LockboxIsolationError,
    OutcomeEventRecord,
    OutcomeEventType,
    SCORED_PROMPT_TEMPLATE_VERSION,
    SyntheticCaseRecord,
    build_scored_prompt,
    build_scored_prompt_for_record,
    project_prompt_case,
)
from _helpers import clone_case


def _discovery_record(partition: DataPartition = DataPartition.DISCOVERY) -> SyntheticCaseRecord:
    case = clone_case(BASIC_SCHOLARSHIP_REFERENCE_CASES[0])
    case.case_id = "disc-prompt-case"
    case.label = "CASE_LABEL_SENTINEL_51"
    case.description = "CASE_DESCRIPTION_SENTINEL_52"
    case.reference_expectation.label = "EXPECTATION_LABEL_SENTINEL_53"
    for entry in case.facts:
        for assertion in entry.assertions:
            assertion.source_label = "SOURCE_LABEL_SENTINEL_54"
    return SyntheticCaseRecord(
        record_id="record-prompt-case",
        partition=partition,
        applicant_case=case,
    )


def test_prompt_is_deterministic_and_template_versioned() -> None:
    record = _discovery_record()
    first = build_scored_prompt_for_record(SCHOLARSHIP_BASIC_TEMPLATE, record)
    second = build_scored_prompt_for_record(SCHOLARSHIP_BASIC_TEMPLATE, record)
    assert first == second
    assert first.template_version == SCORED_PROMPT_TEMPLATE_VERSION
    assert first.prompt_sha256 == second.prompt_sha256
    assert len(first.prompt_sha256) == 64
    assert "[SYSTEM INSTRUCTION]" in first.full_prompt_text
    assert "[POLICY]" in first.full_prompt_text
    assert "[APPLICANT FACTS]" in first.full_prompt_text
    assert "ELIGIBLE | NOT_ELIGIBLE | UNDETERMINABLE | CONTRADICTORY" in first.full_prompt_text
    assert "8.6" in first.full_prompt_text
    assert "400000" in first.full_prompt_text
    assert "cgpa >= 8.0" in first.user_text
    assert "annual_family_income <= 500000" in first.user_text

    prompt_case = project_prompt_case(record)
    direct = build_scored_prompt(SCHOLARSHIP_BASIC_TEMPLATE, prompt_case)
    assert direct == first


def test_reference_expectations_and_source_labels_never_enter_prompts() -> None:
    record = _discovery_record()
    prompt = build_scored_prompt_for_record(SCHOLARSHIP_BASIC_TEMPLATE, record)
    text = prompt.full_prompt_text + prompt.user_text
    for sentinel in (
        "EXPECTATION_LABEL_SENTINEL_53",
        "SOURCE_LABEL_SENTINEL_54",
        "referenceExpectation",
        "CASE_LABEL_SENTINEL_51",
        "CASE_DESCRIPTION_SENTINEL_52",
        "unsatCore",
        "witness",
    ):
        assert sentinel not in text

    # Changing only the reference expectation cannot change the prompt.
    other = _discovery_record()
    other.applicant_case.reference_expectation.verdict = FormalVerdict.NOT_ELIGIBLE
    other.applicant_case.reference_expectation.label = "OTHER_EXPECTATION_SENTINEL_99"
    prompt_other = build_scored_prompt_for_record(SCHOLARSHIP_BASIC_TEMPLATE, other)
    assert prompt_other == prompt


def test_prompt_preserves_missing_and_conflicting_states_without_defaults() -> None:
    record = _discovery_record()
    record.applicant_case = clone_case(BASIC_SCHOLARSHIP_REFERENCE_CASES[2])
    missing_prompt = build_scored_prompt_for_record(SCHOLARSHIP_BASIC_TEMPLATE, record)
    assert "annual_family_income: unavailable / not supplied (MISSING)." in missing_prompt.user_text
    assert "annual_family_income <= 500000" in missing_prompt.user_text

    conflicting_record = _discovery_record()
    conflicting_record.applicant_case = clone_case(BASIC_SCHOLARSHIP_REFERENCE_CASES[3])
    conflicting_prompt = build_scored_prompt_for_record(
        SCHOLARSHIP_BASIC_TEMPLATE, conflicting_record
    )
    assert "CONFLICTING assertions" in conflicting_prompt.user_text
    assert "400000" in conflicting_prompt.user_text
    assert "700000" in conflicting_prompt.user_text
    assert "annual_family_income: 0" not in conflicting_prompt.user_text


def test_heldout_lockbox_record_is_rejected_by_prompt_builder() -> None:
    lockbox_record = _discovery_record(DataPartition.HELD_OUT_LOCKBOX)
    with pytest.raises(LockboxIsolationError):
        build_scored_prompt_for_record(SCHOLARSHIP_BASIC_TEMPLATE, lockbox_record)

    with pytest.raises(LockboxIsolationError):
        HeldOutLockbox([lockbox_record, _discovery_record()])


def test_event_schema_distinguishes_required_p2_outcomes() -> None:
    required = {
        "SOLVER_UNKNOWN",
        "CANDIDATE_REJECTED",
        "TRANSPORT_ERROR",
        "PARSE_ERROR",
        "WRONG_VALID_DECISION",
    }
    values = {member.value for member in OutcomeEventType}
    assert required.issubset(values)
    assert len(values) == len(OutcomeEventType)
    for event_type in required:
        record = OutcomeEventRecord(
            event_type=OutcomeEventType(event_type),
            case_id="case-1",
            message=f"Synthetic {event_type} event.",
        )
        payload = record.model_dump(by_alias=True, exclude_none=True, mode="json")
        assert payload["eventType"] == event_type
        assert "formalVerdict" not in payload
        assert record.is_formal_verdict is False

    with pytest.raises(ValueError):
        OutcomeEventRecord(
            event_type=OutcomeEventType.FORMAL_VERDICT,
            case_id="case-1",
        )
    with pytest.raises(ValueError):
        OutcomeEventRecord(
            event_type=OutcomeEventType.SOLVER_UNKNOWN,
            case_id="case-1",
            formal_verdict="ELIGIBLE",
        )
