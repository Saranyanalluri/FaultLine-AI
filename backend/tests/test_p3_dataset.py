"""P3 tests for datasets, deduplication, lineage, signatures, manifests, and isolation."""

from __future__ import annotations

import random

import pytest
from pydantic import ValidationError

from faultline_backend import (
    ALL_MUTATION_CATEGORIES,
    SCHOLARSHIP_BASIC_TEMPLATE,
    SCHOLARSHIP_CONDITIONAL_TEMPLATE,
    ApplicantCase,
    DataPartition,
    DatasetGenerationError,
    GenerationConfig,
    LockboxIsolationError,
    MutationCategory,
    MutationCategoryConfig,
    QueryOutcome,
    build_scored_prompt_for_record,
    canonical_case_key,
    compute_failure_signature,
    generate_dataset,
    generate_partitioned_datasets,
    project_prompt_case,
    validate_applicant_case,
    verify_manifest_hash,
    verify_policy,
)
from faultline_backend.dataset import (
    canonical_case_key as dataset_canonical_key,
)
from faultline_backend.mutations import expression_depth
from _helpers import all_operators_policy


def _config(
    *,
    categories=(MutationCategory.MISSING_INFORMATION,),
    seed: int = 7,
    count: int = 6,
    partition: DataPartition = DataPartition.DISCOVERY,
    dataset_id: str | None = None,
    duplicate_handling: str = "skip_duplicates",
    max_attempts: int | None = None,
) -> GenerationConfig:
    return GenerationConfig(
        dataset_id=dataset_id,
        partition=partition,
        generation_seed=seed,
        requested_case_count=count,
        mutations=[
            MutationCategoryConfig(category_id=category, enabled=True, weight=1.0)
            for category in categories
        ],
        duplicate_handling=duplicate_handling,
        max_attempts=max_attempts,
    )


def _dual_boolean_policy():
    from faultline_backend import PolicyDocument

    return PolicyDocument.model_validate(
        {
            "schemaVersion": "1.0.0-provisional",
            "policyId": "dual-boolean-v1",
            "policyVersion": "1.0.0",
            "title": "Dual Boolean Synthetic Policy",
            "description": "Synthetic policy used to force canonical duplicates.",
            "domain": "synthetic_test",
            "provenance": "synthetic_template",
            "sourceLabel": "Synthetic test policy — not an official policy.",
            "isImmutableTemplate": True,
            "fields": [
                {"id": "active", "label": "Active", "type": "boolean"},
                {"id": "verified", "label": "Verified", "type": "boolean"},
            ],
            "expression": {
                "id": "dual_and",
                "kind": "group",
                "operator": "AND",
                "children": [
                    {
                        "id": "active_true",
                        "kind": "boolean_predicate",
                        "fieldId": "active",
                        "expected": True,
                    },
                    {
                        "id": "verified_true",
                        "kind": "boolean_predicate",
                        "fieldId": "verified",
                        "expected": True,
                    },
                ],
            },
        }
    )


def test_generation_is_reproducible_and_manifest_hash_detects_tampering():
    policy = SCHOLARSHIP_BASIC_TEMPLATE
    config = _config(
        categories=(
            MutationCategory.MISSING_INFORMATION,
            MutationCategory.CONTRADICTORY_FACTS,
            MutationCategory.BOUNDARY_CONDITIONS,
            MutationCategory.IRRELEVANT_INFORMATION,
        ),
        seed=17,
        count=8,
    )
    first = generate_dataset(policy, config)
    second = generate_dataset(policy, config)
    assert first.model_dump(by_alias=True, mode="json") == second.model_dump(
        by_alias=True, mode="json"
    )
    assert first.manifest.manifest_sha256 == second.manifest.manifest_sha256
    assert verify_manifest_hash(first.manifest)
    assert first.summary.generated_count == 8

    different_seed = generate_dataset(
        policy,
        _config(
            seed=18,
            count=8,
            categories=(MutationCategory.MISSING_INFORMATION,),
        ),
    )
    assert different_seed.manifest.manifest_sha256 != first.manifest.manifest_sha256
    assert {item.case_id for item in different_seed.generated_cases}.isdisjoint(
        {item.case_id for item in first.generated_cases}
    )

    tampered_manifest = first.manifest.model_copy(
        update={
            "summary": first.manifest.summary.model_copy(
                update={"verified_count": first.manifest.summary.verified_count + 1}
            )
        }
    )
    assert not verify_manifest_hash(tampered_manifest)
    tampered_with_hash = first.manifest.model_copy(
        update={
            "case_entries": first.manifest.case_entries[:-1],
        }
    )
    assert not verify_manifest_hash(tampered_with_hash)


def test_all_fourteen_categories_are_supported_and_oracle_consistent_in_one_dataset():
    policy = SCHOLARSHIP_BASIC_TEMPLATE
    config = _config(
        categories=ALL_MUTATION_CATEGORIES,
        seed=41,
        count=24,
        duplicate_handling="record_only",
    )
    result = generate_dataset(policy, config)
    assert result.partition is DataPartition.DISCOVERY
    assert result.policy_id == policy.policy_id
    assert result.summary.generated_count == len(result.generated_cases)
    assert result.summary.generated_count == (
        result.summary.rejected_count
        + result.summary.verified_count
        + result.summary.unscored_count
    )
    assert result.summary.unique_case_count == (
        result.summary.verified_count + result.summary.unscored_count
    )
    assert len(result.verified_cases) == result.summary.verified_count
    assert len(result.unscored_cases) == result.summary.unscored_count
    assert len(result.rejected_cases) == result.summary.rejected_count
    assert result.unscored_cases == []

    seen_ids: set[str] = set()
    for record in result.generated_cases:
        assert record.case_id not in seen_ids
        seen_ids.add(record.case_id)
        assert record.lineage.case_id == record.case_id
        assert record.lineage.generation_seed == config.generation_seed
        assert record.lineage.mutation_category is record.mutation_category
        assert record.lineage.root_case_id.startswith(result.dataset_id)
        if record.disposition == "verified":
            assert record.applicant_case is not None
            assert record.validation_report is not None
            assert record.validation_report.valid
            assert record.verdict is not None
            assert record.oracle_status == "verdict"
            assert record.failure_signature is not None
            oracle = verify_policy(policy, record.applicant_case)
            assert oracle.status == "verdict"
            assert oracle.verdict == record.verdict
            assert record.failure_signature == compute_failure_signature(
                policy, record.applicant_case, record.lineage, record.verdict
            )
            assert record.canonical_key == canonical_case_key(
                policy,
                record.applicant_case,
                tuple(record.distractors),
                tuple(record.presentation_notes),
            )
            assert record.lineage.lineage_id == f"lin-{record.case_id}"
        elif record.disposition == "rejected":
            assert record.verdict is None
            assert record.failure_signature is None
            assert record.oracle_status is None
            for reason in record.rejection_reasons:
                assert ":" in reason
        else:  # pragma: no cover - no unscored cases without injected failures
            raise AssertionError("Unexpected unscored record without injected runner failure")

    assert result.summary.category_counts.get("missing_information", 0) > 0
    assert result.summary.category_counts.get("contradictory_facts", 0) > 0
    assert result.manifest.summary == result.summary
    assert len(result.manifest.case_entries) == result.summary.generated_count
    assert verify_manifest_hash(result.manifest)


@pytest.mark.parametrize(
    ("category", "policy"),
    [
        (MutationCategory.MISSING_INFORMATION, SCHOLARSHIP_BASIC_TEMPLATE),
        (MutationCategory.CONTRADICTORY_FACTS, SCHOLARSHIP_BASIC_TEMPLATE),
        (MutationCategory.BOUNDARY_CONDITIONS, SCHOLARSHIP_BASIC_TEMPLATE),
        (MutationCategory.LOGICAL_NEGATION, all_operators_policy()),
        (MutationCategory.EXCEPTIONS, SCHOLARSHIP_CONDITIONAL_TEMPLATE),
        (MutationCategory.NESTED_CONDITIONS, SCHOLARSHIP_CONDITIONAL_TEMPLATE),
        (MutationCategory.AND_OR_CONFUSION, SCHOLARSHIP_CONDITIONAL_TEMPLATE),
        (MutationCategory.IRRELEVANT_INFORMATION, SCHOLARSHIP_BASIC_TEMPLATE),
        (MutationCategory.DEMOGRAPHIC_COUNTERFACTUALS, SCHOLARSHIP_BASIC_TEMPLATE),
        (MutationCategory.PARAPHRASING, SCHOLARSHIP_BASIC_TEMPLATE),
        (MutationCategory.UNIT_CONVERSION, SCHOLARSHIP_BASIC_TEMPLATE),
        (MutationCategory.RULE_PRECEDENCE, SCHOLARSHIP_CONDITIONAL_TEMPLATE),
        (MutationCategory.FACT_ORDERING, SCHOLARSHIP_BASIC_TEMPLATE),
        (MutationCategory.INCREASING_COMPLEXITY, SCHOLARSHIP_BASIC_TEMPLATE),
    ],
)
def test_each_category_generates_verified_cases_with_lineage_and_signatures(category, policy):
    result = generate_dataset(
        policy,
        _config(
            categories=(category,),
            seed=51,
            count=4,
            duplicate_handling="allow_duplicates",
        ),
    )
    assert result.summary.verified_count == 4
    assert result.summary.rejected_count == 0
    assert result.summary.unscored_count == 0
    assert result.verified_cases
    for record in result.generated_cases:
        assert record.disposition == "verified"
        assert record.mutation_category is category
        assert record.lineage.operator_name == f"seeded-{category.value}"
        assert record.applicant_case is not None
        assert validate_applicant_case(policy, record.applicant_case).valid
        assert record.failure_signature is not None
        assert record.failure_signature.startswith("SIG-")
        oracle = verify_policy(policy, record.applicant_case)
        assert oracle.status == "verdict"
        assert oracle.verdict == record.verdict

    if category is MutationCategory.DEMOGRAPHIC_COUNTERFACTUALS:
        pairs: dict[str, list] = {}
        for record in result.generated_cases:
            pair_id = record.lineage.counterfactual_pair_id
            assert pair_id is not None
            assert record.lineage.counterfactual_role in {"A", "B"}
            pairs.setdefault(pair_id, []).append(record)
        for pair_records in pairs.values():
            assert {item.lineage.counterfactual_role for item in pair_records} == {"A", "B"}
            first, second = pair_records
            assert first.applicant_case is not None and second.applicant_case is not None
            assert first.applicant_case.facts == second.applicant_case.facts
            assert first.distractors != second.distractors
            assert first.verdict == second.verdict
            assert first.failure_signature == second.failure_signature
    if category is MutationCategory.IRRELEVANT_INFORMATION:
        assert all(record.distractors for record in result.generated_cases)
    if category is MutationCategory.NESTED_CONDITIONS:
        assert expression_depth(policy.expression) >= 3


def test_inapplicable_candidates_are_rejected_and_never_receive_a_verdict():
    result = generate_dataset(
        SCHOLARSHIP_BASIC_TEMPLATE,
        _config(
            categories=(
                MutationCategory.LOGICAL_NEGATION,
                MutationCategory.EXCEPTIONS,
                MutationCategory.NESTED_CONDITIONS,
                MutationCategory.RULE_PRECEDENCE,
            ),
            seed=61,
            count=8,
        ),
    )
    assert result.summary.generated_count == 8
    assert result.summary.rejected_count == 8
    assert result.summary.verified_count == 0
    assert result.summary.unscored_count == 0
    assert result.summary.unique_case_count == 0
    assert result.verified_cases == []
    assert result.unscored_cases == []
    for record in result.rejected_cases:
        assert record.applicant_case is None
        assert record.validation_report is None
        assert record.verdict is None
        assert record.failure_signature is None
        assert record.oracle_status is None
        assert record.canonical_key is None
        assert record.rejection_reasons == [
            f"mutation_not_applicable:{record.mutation_category.value}"
        ]
    assert all(
        entry.case_sha256 is None and entry.verdict is None
        for entry in result.manifest.case_entries
    )


@pytest.mark.parametrize(
    ("query_status", "expected_oracle_status", "expected_event"),
    [
        ("TIMEOUT", "timeout", "SOLVER_TIMEOUT"),
        ("UNKNOWN", "unknown", "SOLVER_UNKNOWN"),
        ("ERROR", "error", "EXECUTION_ERROR"),
    ],
)
def test_unscored_cases_are_separate_and_never_get_formal_verdicts(
    query_status, expected_oracle_status, expected_event
):
    def failing_runner(query, timeout_ms):
        return QueryOutcome(
            status=query_status,
            duration_ms=1,
            message=f"Forced {query_status.lower()} for P3 test.",
        )

    result = generate_dataset(
        SCHOLARSHIP_BASIC_TEMPLATE,
        _config(
            categories=(MutationCategory.MISSING_INFORMATION,),
            seed=71,
            count=3,
        ),
        query_runner=failing_runner,
    )
    assert result.summary.generated_count == 3
    assert result.summary.rejected_count == 0
    assert result.summary.verified_count == 0
    assert result.summary.unscored_count == 3
    assert result.summary.unique_case_count == 3
    assert result.verified_cases == []
    assert result.summary.verdict_counts == {
        "ELIGIBLE": 0,
        "NOT_ELIGIBLE": 0,
        "UNDETERMINABLE": 0,
        "CONTRADICTORY": 0,
    }
    for record in result.unscored_cases:
        assert record.oracle_status == expected_oracle_status
        assert record.verdict is None
        assert record.failure_signature is None
        assert record.outcome_event_type == expected_event
        assert record.applicant_case is not None
        assert record.validation_report is not None
        assert record.validation_report.valid
        assert record.solver_expression
    for entry in result.manifest.case_entries:
        assert entry.disposition == "unscored"
        assert entry.verdict is None
        assert entry.failure_signature is None
    assert result.summary.duplicate_count == 0
    assert verify_manifest_hash(result.manifest)


def test_canonical_deduplication_modes_preserve_lineage_and_duplicate_flags():
    policy = _dual_boolean_policy()
    config = _config(
        categories=(MutationCategory.FACT_ORDERING,),
        seed=3,
        count=10,
        duplicate_handling="skip_duplicates",
        max_attempts=40,
    )
    skipped = generate_dataset(policy, config)
    assert skipped.summary.generated_count <= 4
    assert skipped.summary.generated_count >= 1
    assert skipped.summary.duplicate_count > 0
    assert skipped.summary.skipped_duplicate_count == skipped.summary.duplicate_count
    assert len(skipped.duplicate_attempts) == skipped.summary.duplicate_count
    generated_keys = [record.canonical_key for record in skipped.generated_cases]
    assert len(generated_keys) == len(set(generated_keys))
    generated_ids = {record.case_id for record in skipped.generated_cases}
    for duplicate in skipped.duplicate_attempts:
        assert duplicate.verdict is None
        assert duplicate.failure_signature is None
        assert duplicate.oracle_status is None
        assert duplicate.rejection_reasons == ["duplicate_canonical_case"]
        assert duplicate.duplicate_of_case_id in generated_ids
        assert duplicate.canonical_key in generated_keys
        assert duplicate.lineage.duplicate_of_case_id == duplicate.duplicate_of_case_id
        assert duplicate.lineage.mutation_category is MutationCategory.FACT_ORDERING

    record_only = generate_dataset(
        policy,
        _config(
            categories=(MutationCategory.FACT_ORDERING,),
            seed=3,
            count=8,
            duplicate_handling="record_only",
            max_attempts=80,
        ),
    )
    assert record_only.summary.generated_count == 8
    assert record_only.summary.duplicate_count > 0
    assert record_only.summary.skipped_duplicate_count == 0
    flagged = [
        record for record in record_only.generated_cases if record.duplicate_of_case_id
    ]
    assert flagged
    record_only_ids = {record.case_id for record in record_only.generated_cases}
    for record in flagged:
        assert record.duplicate_of_case_id in record_only_ids
        assert record.verdict is not None
        assert record.failure_signature is not None
    assert len(record_only.duplicate_attempts) == record_only.summary.duplicate_count
    assert all(
        item.duplicate_of_case_id is not None for item in record_only.duplicate_attempts
    )

    allowed = generate_dataset(
        policy,
        _config(
            categories=(MutationCategory.FACT_ORDERING,),
            seed=3,
            count=6,
            duplicate_handling="allow_duplicates",
            max_attempts=80,
        ),
    )
    assert allowed.summary.generated_count == 6
    assert allowed.summary.duplicate_count > 0
    assert all(
        record.duplicate_of_case_id is None for record in allowed.generated_cases
    )
    assert len(allowed.duplicate_attempts) == allowed.summary.duplicate_count
    assert all(
        item.duplicate_of_case_id is not None for item in allowed.duplicate_attempts
    )

    assert dataset_canonical_key(policy, allowed.generated_cases[0].applicant_case) == allowed.generated_cases[0].canonical_key


def test_failure_signature_groups_same_state_pattern_and_differs_by_category():
    result = generate_dataset(
        SCHOLARSHIP_BASIC_TEMPLATE,
        _config(
            categories=(
                MutationCategory.MISSING_INFORMATION,
                MutationCategory.CONTRADICTORY_FACTS,
            ),
            seed=81,
            count=12,
            duplicate_handling="allow_duplicates",
        ),
    )
    by_pattern: dict[tuple[str, tuple[str, ...], str], set[str]] = {}
    for record in result.generated_cases:
        assert record.verdict is not None
        pattern = (
            record.mutation_category.value,
            tuple(sorted(record.lineage.target_fields)),
            record.verdict.value,
        )
        signature = record.failure_signature
        assert signature is not None
        by_pattern.setdefault(pattern, set()).add(signature)
    assert by_pattern
    assert all(len(signatures) == 1 for signatures in by_pattern.values())
    signatures_by_category: dict[str, set[str]] = {}
    for (category, _targets, _verdict), signatures in by_pattern.items():
        signatures_by_category.setdefault(category, set()).update(signatures)
    assert signatures_by_category["missing_information"].isdisjoint(
        signatures_by_category["contradictory_facts"]
    )


def test_discovery_and_held_out_datasets_remain_isolated_and_prompts_do_not_leak():
    policy = SCHOLARSHIP_BASIC_TEMPLATE
    discovery_config = _config(
        categories=(MutationCategory.IRRELEVANT_INFORMATION,),
        seed=11,
        count=5,
        partition=DataPartition.DISCOVERY,
        dataset_id="p3-discovery",
    )
    held_config = _config(
        categories=(MutationCategory.IRRELEVANT_INFORMATION,),
        seed=22,
        count=3,
        partition=DataPartition.HELD_OUT_LOCKBOX,
        dataset_id="p3-lockbox",
    )
    discovery, lockbox = generate_partitioned_datasets(
        policy, discovery_config, held_config
    )
    assert discovery.partition is DataPartition.DISCOVERY
    assert lockbox.partition is DataPartition.HELD_OUT_LOCKBOX
    discovery_ids = {item.case_id for item in discovery.generated_cases}
    lockbox_ids = {item.case_id for item in lockbox.generated_cases}
    assert discovery_ids.isdisjoint(lockbox_ids)
    assert discovery.manifest.manifest_sha256 != lockbox.manifest.manifest_sha256
    assert discovery.policy_hash == lockbox.policy_hash

    with pytest.raises(LockboxIsolationError):
        discovery.to_held_out_lockbox()
    with pytest.raises(LockboxIsolationError):
        lockbox.to_discovery_corpus()

    discovery_corpus = discovery.to_discovery_corpus()
    lockbox_store = lockbox.to_held_out_lockbox()
    assert len(discovery_corpus) == len(discovery.verified_cases) + len(
        discovery.unscored_cases
    )
    assert len(lockbox_store) == len(lockbox.verified_cases) + len(
        lockbox.unscored_cases
    )

    discovery_record = next(
        record for record in discovery_corpus.records() if record.applicant_case.case_id in discovery_ids
    )
    matching_generated = next(
        item
        for item in discovery.generated_cases
        if item.case_id == discovery_record.applicant_case.case_id
    )
    prompt = build_scored_prompt_for_record(
        policy, discovery_record, distractors=matching_generated.distractors
    )
    assert "[IRRELEVANT ATTRIBUTES]" in prompt.full_prompt_text
    assert "Synthetic placeholder" in prompt.full_prompt_text
    assert discovery_record.applicant_case.case_id in prompt.full_prompt_text
    for held_id in lockbox_ids:
        assert held_id not in prompt.full_prompt_text
        assert held_id not in discovery.manifest.model_dump_json()
    for forbidden in (
        "referenceExpectation",
        "Handcrafted reference expectations",
        "Solver-generated",
        "failureSignature",
        "unsatCore",
        "outcomeEventType",
    ):
        assert forbidden not in prompt.full_prompt_text

    for lock_record in lockbox_store.records_for_final_evaluation():
        with pytest.raises(LockboxIsolationError):
            project_prompt_case(lock_record)
        with pytest.raises(LockboxIsolationError):
            build_scored_prompt_for_record(policy, lock_record)

    with pytest.raises(LockboxIsolationError):
        generate_partitioned_datasets(
            policy,
            _config(
                categories=(MutationCategory.MISSING_INFORMATION,),
                seed=33,
                count=2,
                partition=DataPartition.DISCOVERY,
                dataset_id="disc-a",
            ),
            _config(
                categories=(MutationCategory.MISSING_INFORMATION,),
                seed=33,
                count=2,
                partition=DataPartition.HELD_OUT_LOCKBOX,
                dataset_id="held-a",
            ),
        )
    with pytest.raises(LockboxIsolationError):
        generate_partitioned_datasets(policy, held_config, discovery_config)


def test_irrelevant_attributes_prompt_does_not_alter_eligibility_verdict():
    policy = SCHOLARSHIP_BASIC_TEMPLATE
    result = generate_dataset(
        policy,
        _config(
            categories=(MutationCategory.IRRELEVANT_INFORMATION,),
            seed=91,
            count=4,
        ),
    )
    corpus = result.to_discovery_corpus()
    for record in result.generated_cases:
        assert record.applicant_case is not None
        assert record.distractors
        assert record.oracle_status == "verdict"
        oracle = verify_policy(policy, record.applicant_case)
        assert oracle.verdict == record.verdict
        stored = corpus.get(f"rec-{record.case_id}")
        prompt = build_scored_prompt_for_record(
            policy, stored, distractors=record.distractors
        )
        for item in record.distractors:
            assert item.attribute_id in prompt.full_prompt_text
            assert item.value in prompt.full_prompt_text
        assert validate_applicant_case(policy, stored.applicant_case).valid


def test_generation_config_and_invalid_policy_are_rejected_explicitly():
    with pytest.raises(ValidationError):
        GenerationConfig(requested_case_count=0)
    with pytest.raises(ValidationError):
        GenerationConfig(generation_seed=-1)
    with pytest.raises(ValidationError):
        GenerationConfig(solver_timeout_ms=0)
    with pytest.raises(ValidationError):
        GenerationConfig(
            mutations=[
                MutationCategoryConfig(
                    category_id=MutationCategory.MISSING_INFORMATION, weight=-1
                )
            ]
        )
    with pytest.raises(ValidationError):
        GenerationConfig(
            mutations=[
                MutationCategoryConfig(
                    category_id=MutationCategory.MISSING_INFORMATION, weight=1
                ),
                MutationCategoryConfig(
                    category_id=MutationCategory.MISSING_INFORMATION, weight=2
                ),
            ]
        )
    with pytest.raises(ValidationError):
        GenerationConfig(
            mutations=[
                MutationCategoryConfig(
                    category_id=MutationCategory.MISSING_INFORMATION, enabled=False
                )
            ]
        )
    with pytest.raises(ValidationError):
        GenerationConfig(schema_version="0.0.0")

    invalid_policy = SCHOLARSHIP_BASIC_TEMPLATE.model_copy(update={"title": "   "})
    with pytest.raises(DatasetGenerationError):
        generate_dataset(invalid_policy, _config())
