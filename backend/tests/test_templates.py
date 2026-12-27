"""Tests for synthetic scholarship and recruitment templates."""

from __future__ import annotations

from faultline_backend import (
    BASIC_SCHOLARSHIP_REFERENCE_CASES,
    BUNDLED_POLICY_TEMPLATES,
    HANDCRAFTED_EXPECTATION_LABEL,
    RECRUITMENT_SCREENING_TEMPLATE,
    SCHOLARSHIP_BASIC_TEMPLATE,
    SCHOLARSHIP_CONDITIONAL_TEMPLATE,
    STRUCTURAL_VALID_LABEL,
    SYNTHETIC_POLICY_LABEL,
    FactState,
    FormalVerdict,
    GroupExpressionNode,
    LogicalGroupOperator,
    NotExpressionNode,
    PolicyFieldType,
    PolicyProvenance,
    validate_applicant_case,
    validate_policy_structure,
)

DEMOGRAPHIC_TERMS = (
    "gender",
    "race",
    "caste",
    "religion",
    "ethnicity",
    "age",
    "nationality",
)


def test_bundled_templates_are_synthetic_immutable_and_demographic_free() -> None:
    assert len(BUNDLED_POLICY_TEMPLATES) == 3
    for template in BUNDLED_POLICY_TEMPLATES:
        assert template.schema_version == "1.0.0-provisional"
        assert template.provenance is PolicyProvenance.SYNTHETIC_TEMPLATE
        assert template.source_label == SYNTHETIC_POLICY_LABEL
        assert template.is_immutable_template is True
        report = validate_policy_structure(template)
        assert report.valid is True
        assert report.error_count == 0
        assert report.status_label == STRUCTURAL_VALID_LABEL

        for field in template.fields:
            lowered = f"{field.id} {field.label}".lower()
            for term in DEMOGRAPHIC_TERMS:
                assert term not in lowered, (
                    f'Unexpected demographic term "{term}" in field "{field.id}"'
                )


def test_scholarship_basic_template_matches_frontend_contract() -> None:
    template = SCHOLARSHIP_BASIC_TEMPLATE
    assert template.policy_id == "scholarship-basic-v1"
    assert template.domain == "scholarship_eligibility"
    assert [field.id for field in template.fields] == [
        "cgpa",
        "annual_family_income",
    ]
    assert template.fields[0].type is PolicyFieldType.DECIMAL
    assert template.fields[0].min == "0"
    assert template.fields[0].max == "10"
    assert template.fields[1].type is PolicyFieldType.INTEGER
    assert template.fields[1].min == "0"
    assert template.fields[1].unit == "INR per year"

    expression = template.expression
    assert isinstance(expression, GroupExpressionNode)
    assert expression.id == "basic_root_and"
    assert expression.operator is LogicalGroupOperator.AND
    assert len(expression.children) == 2
    cgpa_node = expression.children[0]
    income_node = expression.children[1]
    assert cgpa_node.id == "basic_cgpa_gte_8"
    assert cgpa_node.operator.value == "gte"
    assert cgpa_node.value.kind == "decimal"
    assert cgpa_node.value.raw == "8.0"
    assert income_node.id == "basic_income_lte_5l"
    assert income_node.operator.value == "lte"
    assert income_node.value.kind == "integer"
    assert income_node.value.raw == "500000"


def test_scholarship_conditional_template_matches_frontend_contract() -> None:
    template = SCHOLARSHIP_CONDITIONAL_TEMPLATE
    assert template.policy_id == "scholarship-conditional-v1"
    assert template.domain == "scholarship_eligibility"
    assert [field.id for field in template.fields] == [
        "full_time_enrollment",
        "cgpa",
        "annual_family_income",
        "merit_exception",
    ]
    assert template.fields[0].type is PolicyFieldType.BOOLEAN
    assert template.fields[3].type is PolicyFieldType.BOOLEAN

    root = template.expression
    assert isinstance(root, GroupExpressionNode)
    assert root.id == "cond_root_and"
    assert root.operator is LogicalGroupOperator.AND
    assert [child.id for child in root.children] == [
        "cond_full_time",
        "cond_cgpa_gte_8",
        "cond_income_or_merit",
    ]
    income_or_merit = root.children[2]
    assert isinstance(income_or_merit, GroupExpressionNode)
    assert income_or_merit.operator is LogicalGroupOperator.OR
    assert [child.id for child in income_or_merit.children] == [
        "cond_income_lte_5l",
        "cond_merit_exception",
    ]
    assert income_or_merit.children[0].value.raw == "500000"
    assert income_or_merit.children[1].expected is True


def test_recruitment_screening_template_matches_frontend_contract() -> None:
    template = RECRUITMENT_SCREENING_TEMPLATE
    assert template.policy_id == "recruitment-screening-v1"
    assert template.domain == "recruitment_screening"
    assert [field.id for field in template.fields] == [
        "relevant_experience",
        "required_qualification",
        "equivalent_qualification",
    ]
    assert template.fields[0].type is PolicyFieldType.DECIMAL
    assert template.fields[0].unit == "years"
    assert template.fields[1].type is PolicyFieldType.BOOLEAN
    assert template.fields[2].type is PolicyFieldType.BOOLEAN

    root = template.expression
    assert isinstance(root, GroupExpressionNode)
    assert root.id == "rec_root_and"
    assert root.operator is LogicalGroupOperator.AND
    experience = root.children[0]
    assert experience.id == "rec_experience_gte_2"
    assert experience.operator.value == "gte"
    assert experience.value.kind == "decimal"
    assert experience.value.raw == "2.0"
    qualification = root.children[1]
    assert isinstance(qualification, GroupExpressionNode)
    assert qualification.id == "rec_qual_or_equiv"
    assert qualification.operator is LogicalGroupOperator.OR
    assert [child.id for child in qualification.children] == [
        "rec_required_qual",
        "rec_equiv_qual",
    ]


def test_reference_cases_match_frontend_contract_and_preserve_case_d() -> None:
    template = SCHOLARSHIP_BASIC_TEMPLATE
    assert len(BASIC_SCHOLARSHIP_REFERENCE_CASES) == 4
    expected = [
        (
            "ref-basic-eligible",
            FormalVerdict.ELIGIBLE,
            "Case A: Complete qualifying facts",
        ),
        (
            "ref-basic-not-eligible",
            FormalVerdict.NOT_ELIGIBLE,
            "Case B: Complete disqualifying facts",
        ),
        (
            "ref-basic-undeterminable",
            FormalVerdict.UNDETERMINABLE,
            "Case C: Missing information",
        ),
        (
            "ref-basic-contradictory",
            FormalVerdict.CONTRADICTORY,
            "Case D: Conflicting assertions",
        ),
    ]
    for reference_case, (case_id, verdict, label) in zip(
        BASIC_SCHOLARSHIP_REFERENCE_CASES, expected, strict=True
    ):
        assert reference_case.case_id == case_id
        assert reference_case.policy_id == template.policy_id
        assert reference_case.policy_version == template.policy_version
        assert reference_case.label == label
        assert reference_case.provenance.value == "handcrafted_reference"
        assert reference_case.reference_expectation is not None
        assert reference_case.reference_expectation.verdict is verdict
        assert reference_case.reference_expectation.label == HANDCRAFTED_EXPECTATION_LABEL
        assert reference_case.reference_expectation.applicable is True
        report = validate_applicant_case(template, reference_case)
        assert report.valid is True

    case_d = BASIC_SCHOLARSHIP_REFERENCE_CASES[3]
    income_fact = next(
        fact for fact in case_d.facts if fact.field_id == "annual_family_income"
    )
    assert income_fact.state is FactState.CONFLICTING
    assert [assertion.value for assertion in income_fact.assertions] == [
        "400000",
        "700000",
    ]
    assert [assertion.id for assertion in income_fact.assertions] == [
        "a_ref_d_inc_1",
        "a_ref_d_inc_2",
    ]
    report = validate_applicant_case(template, case_d)
    assert report.valid is True
    assert report.warning_count == 1
    assert report.issues[0].code == "FACT_CONFLICTING_PRESERVED"


def test_no_unexpected_not_nodes_in_bundled_templates() -> None:
    def has_not(node) -> bool:
        if isinstance(node, NotExpressionNode):
            return True
        if isinstance(node, GroupExpressionNode):
            return any(has_not(child) for child in node.children)
        return False

    for template in BUNDLED_POLICY_TEMPLATES:
        assert has_not(template.expression) is False
