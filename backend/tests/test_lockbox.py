"""Tests for lockbox isolation, no-substitution lookup, and data paths."""

from __future__ import annotations

import json

import pytest
from pydantic import ValidationError

from faultline_backend import (
    BASIC_SCHOLARSHIP_REFERENCE_CASES,
    SCHOLARSHIP_BASIC_TEMPLATE,
    ApplicantFactEntry,
    DataPartition,
    DiscoveryCorpus,
    FactAssertion,
    FactState,
    HeldOutLockbox,
    LockboxIsolationError,
    PartitionedSyntheticData,
    RecordNotFoundError,
    SyntheticCaseRecord,
    project_guidance_case,
    project_prompt_case,
    project_training_case,
)
from _helpers import clone_case

LOCKBOX_VALUE = "919191.9191"
LOCKBOX_CASE_ID = "heldout-sentinel-case-7731"
LOCKBOX_LABEL = "LOCKBOX_LABEL_SENTINEL_7731"
LOCKBOX_EXPECTATION = "LOCKBOX_EXPECTATION_SENTINEL_7731"
LOCKBOX_SOURCE = "LOCKBOX_SOURCE_SENTINEL_7731"


def make_record(
    partition: DataPartition,
    case_id: str,
    record_id: str,
    *,
    cgpa: str = "8.6",
    income: str = "400000",
    label: str | None = None,
    expectation_label: str | None = None,
    source_label: str = "Synthetic source",
) -> SyntheticCaseRecord:
    case = clone_case(BASIC_SCHOLARSHIP_REFERENCE_CASES[0])
    case.case_id = case_id
    case.label = label or f"Case {case_id}"
    if expectation_label is not None and case.reference_expectation is not None:
        case.reference_expectation.label = expectation_label
    case.facts = [
        ApplicantFactEntry(
            field_id="cgpa",
            state=FactState.KNOWN,
            assertions=[
                FactAssertion(id=f"{case_id}-cgpa", value=cgpa, source_label=source_label)
            ],
        ),
        ApplicantFactEntry(
            field_id="annual_family_income",
            state=FactState.KNOWN,
            assertions=[
                FactAssertion(id=f"{case_id}-income", value=income, source_label=source_label)
            ],
        ),
    ]
    return SyntheticCaseRecord(
        record_id=record_id,
        partition=partition,
        applicant_case=case,
    )


def make_partitioned_data() -> tuple[PartitionedSyntheticData, SyntheticCaseRecord]:
    discovery_a = make_record(
        DataPartition.DISCOVERY, "disc-a", "rec-disc-a", source_label="Synthetic transcript"
    )
    discovery_d = SyntheticCaseRecord(
        record_id="rec-disc-d",
        partition=DataPartition.DISCOVERY,
        applicant_case=clone_case(BASIC_SCHOLARSHIP_REFERENCE_CASES[3]),
    )
    lockbox = make_record(
        DataPartition.HELD_OUT_LOCKBOX,
        LOCKBOX_CASE_ID,
        "rec-lockbox-1",
        cgpa="9.9",
        income=LOCKBOX_VALUE,
        label=LOCKBOX_LABEL,
        expectation_label=LOCKBOX_EXPECTATION,
        source_label=LOCKBOX_SOURCE,
    )
    dataset = PartitionedSyntheticData([discovery_a, discovery_d, lockbox])
    return dataset, lockbox


def test_partitioned_data_separates_discovery_and_lockbox() -> None:
    dataset, _ = make_partitioned_data()
    assert dataset.counts == {"discovery": 2, "heldOutLockbox": 1}
    assert dataset.discovery.record_ids() == ("rec-disc-a", "rec-disc-d")
    assert dataset.lockbox.record_ids() == ("rec-lockbox-1",)
    assert "rec-lockbox-1" in dataset.lockbox.record_ids()
    assert "rec-lockbox-1" not in dataset.discovery
    assert len(dataset.discovery) == 2
    assert len(dataset.lockbox) == 1


def test_prompt_construction_excludes_lockbox_and_reference_expectations() -> None:
    dataset, lockbox = make_partitioned_data()
    prompt_inputs = dataset.discovery.prompt_inputs()
    prompt_text = json.dumps(
        [item.model_dump(by_alias=True, exclude_none=True, mode="json") for item in prompt_inputs]
    )
    assert [item.case_id for item in prompt_inputs] == ["disc-a", "ref-basic-contradictory"]
    for sentinel in (
        LOCKBOX_CASE_ID,
        LOCKBOX_VALUE,
        LOCKBOX_LABEL,
        LOCKBOX_EXPECTATION,
        LOCKBOX_SOURCE,
    ):
        assert sentinel not in prompt_text
    assert "referenceExpectation" not in prompt_text
    assert "ELIGIBLE" not in prompt_text
    assert "verdict" not in prompt_text

    with pytest.raises(LockboxIsolationError):
        project_prompt_case(lockbox)


def test_guidance_development_excludes_lockbox() -> None:
    dataset, lockbox = make_partitioned_data()
    guidance_inputs = dataset.discovery.guidance_inputs()
    guidance_text = json.dumps(
        [item.model_dump(by_alias=True, exclude_none=True, mode="json") for item in guidance_inputs]
    )
    assert [item.case_id for item in guidance_inputs] == [
        "disc-a",
        "ref-basic-contradictory",
    ]
    for sentinel in (
        LOCKBOX_CASE_ID,
        LOCKBOX_VALUE,
        LOCKBOX_LABEL,
        LOCKBOX_EXPECTATION,
        LOCKBOX_SOURCE,
    ):
        assert sentinel not in guidance_text
    # Discovery-side expectations remain available for guidance development.
    assert "ELIGIBLE" in guidance_text

    with pytest.raises(LockboxIsolationError):
        project_guidance_case(lockbox)


def test_training_path_excludes_lockbox_and_rejects_lockbox_records() -> None:
    dataset, lockbox = make_partitioned_data()
    training_inputs = dataset.discovery.training_inputs()
    training_text = json.dumps(
        [
            item.model_dump(by_alias=True, exclude_none=True, mode="json")
            for item in training_inputs
        ]
    )
    assert [item.case_id for item in training_inputs] == [
        "disc-a",
        "ref-basic-contradictory",
    ]
    for sentinel in (
        LOCKBOX_CASE_ID,
        LOCKBOX_VALUE,
        LOCKBOX_LABEL,
        LOCKBOX_EXPECTATION,
        LOCKBOX_SOURCE,
    ):
        assert sentinel not in training_text
    assert "referenceExpectation" not in training_text
    assert "ELIGIBLE" not in training_text

    with pytest.raises(LockboxIsolationError):
        project_training_case(lockbox)


def test_discovery_corpus_rejects_heldout_records_directly() -> None:
    _, lockbox = make_partitioned_data()
    with pytest.raises(LockboxIsolationError):
        DiscoveryCorpus([lockbox])
    with pytest.raises(LockboxIsolationError):
        HeldOutLockbox([make_record(DataPartition.DISCOVERY, "disc-x", "rec-x")])


def test_lookup_never_substitutes_missing_or_lockbox_records() -> None:
    dataset, _ = make_partitioned_data()
    with pytest.raises(RecordNotFoundError) as missing_discovery:
        dataset.discovery.get("missing-id")
    assert missing_discovery.value.record_id == "missing-id"

    with pytest.raises(RecordNotFoundError):
        dataset.discovery.get("rec-lockbox-1")

    with pytest.raises(RecordNotFoundError):
        dataset.lockbox.get_for_final_evaluation("missing-lockbox-id")
    with pytest.raises(RecordNotFoundError):
        dataset.lockbox.get_for_final_evaluation("rec-disc-a")


def test_conflicting_facts_are_preserved_in_prompt_and_guidance_projections() -> None:
    dataset, _ = make_partitioned_data()
    prompt_case = next(
        item
        for item in dataset.discovery.prompt_inputs()
        if item.case_id == "ref-basic-contradictory"
    )
    income = next(fact for fact in prompt_case.facts if fact.field_id == "annual_family_income")
    assert income.state is FactState.CONFLICTING
    assert income.values == ["400000", "700000"]

    guidance_case = next(
        item
        for item in dataset.discovery.guidance_inputs()
        if item.case_id == "ref-basic-contradictory"
    )
    guidance_income = next(
        fact for fact in guidance_case.facts if fact.field_id == "annual_family_income"
    )
    assert guidance_income.state is FactState.CONFLICTING
    assert guidance_income.values == ["400000", "700000"]


def test_lockbox_records_remain_preserved_for_final_evaluation() -> None:
    dataset, original = make_partitioned_data()
    stored = dataset.lockbox.get_for_final_evaluation("rec-lockbox-1")
    assert stored == original
    assert stored.applicant_case.case_id == LOCKBOX_CASE_ID
    income = next(
        fact
        for fact in stored.applicant_case.facts
        if fact.field_id == "annual_family_income"
    )
    assert income.assertions[0].value == LOCKBOX_VALUE


def test_duplicate_ids_are_rejected_across_and_within_partitions() -> None:
    first = make_record(DataPartition.DISCOVERY, "case-a", "record-1")
    duplicate_record_same_partition = make_record(
        DataPartition.DISCOVERY, "case-b", "record-1"
    )
    with pytest.raises(ValueError):
        PartitionedSyntheticData([first, duplicate_record_same_partition])

    lockbox_same_record_id = make_record(
        DataPartition.HELD_OUT_LOCKBOX, "case-c", "record-1"
    )
    with pytest.raises(ValueError):
        PartitionedSyntheticData([first, lockbox_same_record_id])

    discovery_same_case = make_record(DataPartition.DISCOVERY, "case-a", "record-2")
    with pytest.raises(ValueError):
        DiscoveryCorpus([first, discovery_same_case])

    lockbox_same_case = make_record(
        DataPartition.HELD_OUT_LOCKBOX, "case-a", "record-3"
    )
    with pytest.raises(ValueError):
        PartitionedSyntheticData([first, lockbox_same_case])


def test_records_returned_are_deep_copies() -> None:
    dataset, _ = make_partitioned_data()
    record = dataset.discovery.get("rec-disc-a")
    record.applicant_case.facts[0].assertions[0].value = "0.0"
    record.applicant_case.label = "changed"
    fresh = dataset.discovery.get("rec-disc-a")
    assert fresh.applicant_case.facts[0].assertions[0].value == "8.6"
    assert fresh.applicant_case.label != "changed"

    prompt_item = dataset.discovery.prompt_inputs()[0]
    original_values = list(prompt_item.facts[0].values)
    prompt_item.facts[0].values.append("mutated")
    assert dataset.discovery.prompt_inputs()[0].facts[0].values == original_values


def test_blank_record_id_is_rejected() -> None:
    with pytest.raises(ValidationError):
        make_record(DataPartition.DISCOVERY, "case-blank", "   ")
