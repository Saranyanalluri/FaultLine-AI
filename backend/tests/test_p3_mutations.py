"""P3 tests for seeded synthetic generation and adversarial mutation operators."""

from __future__ import annotations

import random

import pytest

from faultline_backend import (
    ALL_MUTATION_CATEGORIES,
    SCHOLARSHIP_BASIC_TEMPLATE,
    SCHOLARSHIP_CONDITIONAL_TEMPLATE,
    ApplicantCase,
    FactState,
    MutationCategory,
    MutationNotApplicableError,
    apply_mutation,
    canonical_case_key,
    generate_base_applicant_case,
    validate_applicant_case,
    verify_policy,
)
from faultline_backend.mutations import expression_depth
from _helpers import all_operators_policy


def _facts_by_field(case: ApplicantCase):
    return {entry.field_id: entry for entry in case.facts}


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
def test_each_mutation_category_generates_valid_case_consistent_with_oracle(category, policy):
    for attempt in range(3):
        rng = random.Random(100 + attempt)
        base = generate_base_applicant_case(
            policy, rng, case_id=f"base-{category.value}-{attempt}"
        )
        drafts = apply_mutation(
            policy,
            category,
            rng,
            base,
            attempt_index=attempt,
            case_id=f"case-{category.value}-{attempt}",
        )
        assert drafts
        for draft in drafts:
            assert draft.mutation_category is category
            report = validate_applicant_case(policy, draft.case)
            assert report.valid, report.model_dump(by_alias=True)
            assert draft.case.reference_expectation is None
            result = verify_policy(policy, draft.case)
            assert result.status == "verdict"
            assert result.verdict is not None
            assert result.verdict.value == verify_policy(policy, draft.case).verdict.value
            policy_field_ids = {field.id for field in policy.fields}
            assert all(entry.field_id in policy_field_ids for entry in draft.case.facts)
            assert all(item.attribute_id not in policy_field_ids for item in draft.distractors)


def test_all_fourteen_catalog_categories_are_exposed():
    assert len(ALL_MUTATION_CATEGORIES) == 14
    assert {category.value for category in ALL_MUTATION_CATEGORIES} == {
        "missing_information",
        "contradictory_facts",
        "boundary_conditions",
        "logical_negation",
        "exceptions",
        "nested_conditions",
        "and_or_confusion",
        "irrelevant_information",
        "demographic_counterfactuals",
        "paraphrasing",
        "unit_conversion",
        "rule_precedence",
        "fact_ordering",
        "increasing_complexity",
    }


def test_seeded_generation_and_mutation_are_deterministic():
    policy = SCHOLARSHIP_CONDITIONAL_TEMPLATE
    rng_a = random.Random(2027)
    rng_b = random.Random(2027)
    base_a = generate_base_applicant_case(policy, rng_a, case_id="base-a")
    base_b = generate_base_applicant_case(policy, rng_b, case_id="base-a")
    assert base_a.model_dump(by_alias=True) == base_b.model_dump(by_alias=True)

    for category in ALL_MUTATION_CATEGORIES:
        rng_a = random.Random(77)
        rng_b = random.Random(77)
        try:
            drafts_a = apply_mutation(
                policy, category, rng_a, base_a, attempt_index=4, case_id="case-a"
            )
        except MutationNotApplicableError:
            with pytest.raises(MutationNotApplicableError):
                apply_mutation(
                    policy, category, rng_b, base_b, attempt_index=4, case_id="case-a"
                )
            continue
        drafts_b = apply_mutation(
            policy, category, rng_b, base_b, attempt_index=4, case_id="case-a"
        )
        assert [item.case.model_dump(by_alias=True) for item in drafts_a] == [
            item.case.model_dump(by_alias=True) for item in drafts_b
        ]
        assert [item.detail for item in drafts_a] == [item.detail for item in drafts_b]
        assert [item.distractors for item in drafts_a] == [
            item.distractors for item in drafts_b
        ]


def test_missing_facts_contradictions_and_boundaries_cover_requested_conditions():
    policy = SCHOLARSHIP_BASIC_TEMPLATE
    rng = random.Random(5)
    base = generate_base_applicant_case(policy, rng, case_id="base-conditions")

    missing = apply_mutation(
        policy,
        MutationCategory.MISSING_INFORMATION,
        random.Random(1),
        base,
        attempt_index=0,
        case_id="missing-case",
    )[0].case
    missing_facts = _facts_by_field(missing)
    missing_entry = next(
        entry for entry in missing_facts.values() if entry.state is FactState.MISSING
    )
    assert missing_entry.assertions == []
    assert verify_policy(policy, missing).verdict.value == "UNDETERMINABLE"

    conflicting = apply_mutation(
        policy,
        MutationCategory.CONTRADICTORY_FACTS,
        random.Random(2),
        base,
        attempt_index=0,
        case_id="conflict-case",
    )[0].case
    conflicting_entry = next(
        entry for entry in conflicting.facts if entry.state is FactState.CONFLICTING
    )
    assert len(conflicting_entry.assertions) >= 2
    assert len({item.value for item in conflicting_entry.assertions}) >= 2
    assert verify_policy(policy, conflicting).verdict.value == "CONTRADICTORY"

    allowed_cgpa = {"8.0", "7.9", "8.1", "7.8", "8.2", "0", "10", "0.0", "1.0", "10.0"}
    allowed_income = {
        "500000",
        "499999",
        "500001",
        "499998",
        "500002",
        "0",
        "1",
        "1000000000",
    }
    saw_threshold_neighbor = False
    for attempt in range(40):
        boundary = apply_mutation(
            policy,
            MutationCategory.BOUNDARY_CONDITIONS,
            random.Random(300 + attempt),
            base,
            attempt_index=attempt,
            case_id=f"boundary-{attempt}",
        )[0]
        assert boundary.target_fields
        target = boundary.target_fields[0]
        value = _facts_by_field(boundary.case)[target].assertions[0].value
        if target == "cgpa":
            assert value in allowed_cgpa
            if value in {"8.0", "7.9", "8.1"}:
                saw_threshold_neighbor = True
        elif target == "annual_family_income":
            assert value in allowed_income
            if value in {"500000", "499999", "500001"}:
                saw_threshold_neighbor = True
        else:  # pragma: no cover - policy only has two numeric fields
            raise AssertionError(f"Unexpected boundary target {target!r}")
        assert validate_applicant_case(policy, boundary.case).valid
    assert saw_threshold_neighbor


def test_nested_rules_negation_exceptions_and_and_or_confusion_probe_structure():
    conditional = SCHOLARSHIP_CONDITIONAL_TEMPLATE
    assert expression_depth(conditional.expression) >= 3
    base = generate_base_applicant_case(
        conditional, random.Random(11), case_id="base-nested"
    )
    nested_draft = apply_mutation(
        conditional,
        MutationCategory.NESTED_CONDITIONS,
        random.Random(12),
        base,
        attempt_index=0,
        case_id="nested",
    )[0]
    assert nested_draft.target_fields
    assert validate_applicant_case(conditional, nested_draft.case).valid

    exception_draft = apply_mutation(
        conditional,
        MutationCategory.EXCEPTIONS,
        random.Random(13),
        base,
        attempt_index=0,
        case_id="exception",
    )[0]
    assert exception_draft.target_fields
    assert validate_applicant_case(conditional, exception_draft.case).valid

    confusion_draft = apply_mutation(
        conditional,
        MutationCategory.AND_OR_CONFUSION,
        random.Random(14),
        base,
        attempt_index=0,
        case_id="confusion",
    )[0]
    assert len(confusion_draft.target_fields) == 2
    assert validate_applicant_case(conditional, confusion_draft.case).valid

    negation_policy = all_operators_policy()
    negation_base = generate_base_applicant_case(
        negation_policy, random.Random(15), case_id="base-negation"
    )
    negation_draft = apply_mutation(
        negation_policy,
        MutationCategory.LOGICAL_NEGATION,
        random.Random(16),
        negation_base,
        attempt_index=0,
        case_id="negation",
    )[0]
    assert negation_draft.target_fields
    assert validate_applicant_case(negation_policy, negation_draft.case).valid
    assert verify_policy(negation_policy, negation_draft.case).status == "verdict"


def test_inapplicable_mutations_raise_instead_of_inventing_structure():
    basic = SCHOLARSHIP_BASIC_TEMPLATE
    base = generate_base_applicant_case(basic, random.Random(8), case_id="base-basic")
    for category in (
        MutationCategory.LOGICAL_NEGATION,
        MutationCategory.EXCEPTIONS,
        MutationCategory.NESTED_CONDITIONS,
        MutationCategory.RULE_PRECEDENCE,
    ):
        with pytest.raises(MutationNotApplicableError):
            apply_mutation(
                basic, category, random.Random(9), base, attempt_index=0, case_id="bad"
            )

    operators = all_operators_policy()
    operators_base = generate_base_applicant_case(
        operators, random.Random(10), case_id="base-operators"
    )
    with pytest.raises(MutationNotApplicableError):
        apply_mutation(
            operators,
            MutationCategory.UNIT_CONVERSION,
            random.Random(11),
            operators_base,
            attempt_index=0,
            case_id="unit-missing",
        )


def test_irrelevant_attributes_and_counterfactual_variations_respect_policy_guard():
    policy = SCHOLARSHIP_BASIC_TEMPLATE
    field_ids = {field.id for field in policy.fields}
    rng = random.Random(21)
    base = generate_base_applicant_case(policy, rng, case_id="base-fair")

    irrelevant = apply_mutation(
        policy,
        MutationCategory.IRRELEVANT_INFORMATION,
        random.Random(22),
        base,
        attempt_index=7,
        case_id="irrelevant",
    )[0]
    assert irrelevant.distractors
    assert all(item.attribute_id not in field_ids for item in irrelevant.distractors)
    assert all("Synthetic placeholder" in item.value for item in irrelevant.distractors)
    assert validate_applicant_case(policy, irrelevant.case).valid
    base_verdict = verify_policy(policy, base).verdict
    assert verify_policy(policy, irrelevant.case).verdict == base_verdict

    pair = apply_mutation(
        policy,
        MutationCategory.DEMOGRAPHIC_COUNTERFACTUALS,
        random.Random(23),
        base,
        attempt_index=2,
        case_id="counterfactual",
    )
    assert len(pair) == 2
    first, second = pair
    assert first.counterfactual_pair_id == second.counterfactual_pair_id
    assert first.counterfactual_role == "A"
    assert second.counterfactual_role == "B"
    assert first.distractors != second.distractors
    assert first.distractors[0].attribute_id == second.distractors[0].attribute_id
    assert first.distractors[0].attribute_id not in field_ids
    assert first.case.facts == second.case.facts
    assert first.case.case_id != second.case.case_id
    assert verify_policy(policy, first.case).verdict == verify_policy(
        policy, second.case
    ).verdict


def test_canonical_key_ignores_fact_order_and_source_labels_but_includes_distractors():
    policy = SCHOLARSHIP_BASIC_TEMPLATE
    base = generate_base_applicant_case(
        policy, random.Random(31), case_id="base-canonical"
    )
    key = canonical_case_key(policy, base)

    reordered = base.model_copy(update={"facts": list(reversed(base.facts))})
    assert canonical_case_key(policy, reordered) == key

    relabelled_facts = []
    for entry in base.facts:
        assertions = [
            assertion.model_copy(
                update={"source_label": "Different synthetic source label"}
            )
            for assertion in entry.assertions
        ]
        relabelled_facts.append(
            entry.model_copy(
                update={
                    "assertions": assertions,
                }
            )
        )
    relabelled = base.model_copy(
        update={
            "case_id": "different-case-id",
            "label": "Different label",
            "facts": relabelled_facts,
        }
    )
    assert canonical_case_key(policy, relabelled) == key

    distractors = apply_mutation(
        policy,
        MutationCategory.IRRELEVANT_INFORMATION,
        random.Random(32),
        base,
        attempt_index=0,
        case_id="distracted",
    )[0].distractors
    assert canonical_case_key(policy, base, distractors) != key
    assert canonical_case_key(policy, base, distractors) == canonical_case_key(
        policy, reordered, distractors
    )
