"""Tests for policy and applicant-case structural validation."""

from __future__ import annotations

import pytest

from faultline_backend import (
    BASIC_SCHOLARSHIP_REFERENCE_CASES,
    BUNDLED_POLICY_TEMPLATES,
    POLICY_LIMITS,
    POLICY_SCHEMA_VERSION,
    STRUCTURAL_VALID_LABEL,
    ApplicantCase,
    ApplicantFactEntry,
    BooleanLiteral,
    BooleanPredicateNode,
    ComparisonExpressionNode,
    ComparisonOperator,
    DecimalLiteral,
    EnumLiteral,
    FactAssertion,
    FactState,
    GroupExpressionNode,
    IntegerLiteral,
    LogicalGroupOperator,
    NotExpressionNode,
    PolicyDocument,
    PolicyField,
    PolicyFieldType,
    compatible_operators,
    validate_applicant_case,
    validate_policy_structure,
)
from _helpers import (
    all_operators_policy,
    clone_case,
    clone_policy,
    make_enum_policy,
    make_policy,
)


def issue_codes(report) -> list[str]:
    return [issue.code for issue in report.issues]


def make_case(policy: PolicyDocument, facts: list[ApplicantFactEntry], **overrides) -> ApplicantCase:
    data = {
        "schemaVersion": POLICY_SCHEMA_VERSION,
        "caseId": "test-case-1",
        "policyId": policy.policy_id,
        "policyVersion": policy.policy_version,
        "label": "Test Case",
        "description": "Synthetic applicant case.",
        "facts": [fact.model_dump(by_alias=True, exclude_none=True) for fact in facts],
        "provenance": "local_draft",
    }
    data.update(overrides)
    return ApplicantCase.model_validate(data)


def known(field_id: str, value: str, assertion_id: str = "a1") -> ApplicantFactEntry:
    return ApplicantFactEntry(
        field_id=field_id,
        state=FactState.KNOWN,
        assertions=[FactAssertion(id=assertion_id, value=value)],
    )


def missing(field_id: str) -> ApplicantFactEntry:
    return ApplicantFactEntry(
        field_id=field_id,
        state=FactState.MISSING,
        assertions=[],
    )


def conflicting(field_id: str, values: list[str]) -> ApplicantFactEntry:
    return ApplicantFactEntry(
        field_id=field_id,
        state=FactState.CONFLICTING,
        assertions=[
            FactAssertion(id=f"a{i}", value=value)
            for i, value in enumerate(values, start=1)
        ],
    )


def test_all_templates_and_valid_custom_policies_pass_structure_validation() -> None:
    for policy in (*BUNDLED_POLICY_TEMPLATES, all_operators_policy(), make_enum_policy()):
        report = validate_policy_structure(policy)
        assert report.valid is True
        assert report.error_count == 0
        assert report.warning_count == 0
        assert report.status_label == STRUCTURAL_VALID_LABEL


def test_policy_metadata_validation_errors() -> None:
    assert "POLICY_TITLE_MISSING" in issue_codes(
        validate_policy_structure(make_policy(title="   "))
    )
    assert "POLICY_ID_INVALID" in issue_codes(
        validate_policy_structure(make_policy(policy_id="Bad Policy!"))
    )
    assert "SCHEMA_VERSION_UNSUPPORTED" in issue_codes(
        validate_policy_structure(make_policy(schema_version="9.9.9-unknown"))
    )
    assert "POLICY_NO_FIELDS" in issue_codes(
        validate_policy_structure(make_policy(fields=[]))
    )

    bad_label = make_policy()
    bad_label.fields[0].label = "   "
    assert "FIELD_LABEL_MISSING" in issue_codes(validate_policy_structure(bad_label))

    bad_id = make_policy()
    bad_id.fields[0].id = "BadCamelCase!"
    assert "FIELD_ID_INVALID" in issue_codes(validate_policy_structure(bad_id))


def test_duplicate_field_and_enum_rules() -> None:
    duplicate = make_policy()
    duplicate.fields.append(
        PolicyField(
            id="flag",
            label="Duplicate flag",
            description="Duplicate field id.",
            type=PolicyFieldType.BOOLEAN,
        )
    )
    report = validate_policy_structure(duplicate)
    assert report.valid is False
    assert "FIELD_ID_DUPLICATE" in issue_codes(report)

    empty_enum = make_enum_policy()
    empty_enum.fields[0].enum_values = []
    assert "ENUM_VALUES_EMPTY" in issue_codes(validate_policy_structure(empty_enum))

    duplicate_enum = make_enum_policy()
    duplicate_enum.fields[0].enum_values = ["tier_a", "tier_a"]
    assert "ENUM_VALUES_DUPLICATE" in issue_codes(
        validate_policy_structure(duplicate_enum)
    )

    blank_enum = make_enum_policy()
    blank_enum.fields[0].enum_values = ["tier_a", "  "]
    assert "ENUM_VALUE_BLANK" in issue_codes(validate_policy_structure(blank_enum))

    wide_enum = make_enum_policy()
    wide_enum.fields[0].enum_values = [f"tier_{i}" for i in range(33)]
    assert "ENUM_VALUES_TOO_MANY" in issue_codes(
        validate_policy_structure(wide_enum)
    )


def test_numeric_field_domain_and_exact_range_checks() -> None:
    bad_literals = make_policy()
    bad_literals.fields[1].min = "1e5"
    bad_literals.fields[1].max = "abc"
    report = validate_policy_structure(bad_literals)
    assert report.valid is False
    assert issue_codes(report).count("FIELD_DOMAIN_INVALID") == 2

    reversed_range = make_policy()
    reversed_range.fields[2].min = "10.0001"
    reversed_range.fields[2].max = "10"
    report = validate_policy_structure(reversed_range)
    assert "FIELD_DOMAIN_RANGE_INVALID" in issue_codes(report)

    equal_range = make_policy()
    equal_range.fields[2].min = "10.0000"
    equal_range.fields[2].max = "10"
    assert validate_policy_structure(equal_range).valid is True


def test_policy_field_and_node_complexity_limits() -> None:
    too_many_fields = make_policy()
    too_many_fields.fields = [
        PolicyField(
            id=f"field_{i}",
            label=f"Field {i}",
            description="",
            type=PolicyFieldType.BOOLEAN,
        )
        for i in range(POLICY_LIMITS["max_fields"] + 1)
    ]
    assert "POLICY_TOO_MANY_FIELDS" in issue_codes(
        validate_policy_structure(too_many_fields)
    )

    deep = clone_policy(make_policy())
    node = ComparisonExpressionNode(
        id="leaf",
        kind="comparison",
        field_id="score",
        operator=ComparisonOperator.GTE,
        value=DecimalLiteral(kind="decimal", raw="8.0"),
    )
    for index in range(POLICY_LIMITS["max_ast_depth"] + 1):
        node = NotExpressionNode(id=f"not_{index}", kind="not", child=node)
    deep.expression = node
    report = validate_policy_structure(deep)
    assert report.valid is False
    assert "AST_DEPTH_LIMIT_EXCEEDED" in issue_codes(report)

    wide = clone_policy(make_policy())
    wide.expression = GroupExpressionNode(
        id="wide_root",
        kind="group",
        operator=LogicalGroupOperator.AND,
        children=[
            ComparisonExpressionNode(
                id=f"c_{index}",
                kind="comparison",
                field_id="score",
                operator=ComparisonOperator.GTE,
                value=DecimalLiteral(kind="decimal", raw="8.0"),
            )
            for index in range(POLICY_LIMITS["max_ast_nodes"] + 1)
        ],
    )
    report = validate_policy_structure(wide)
    assert report.valid is False
    assert "AST_NODE_LIMIT_EXCEEDED" in issue_codes(report)


def test_group_arity_not_node_and_node_ids() -> None:
    one_child = clone_policy(make_policy())
    one_child.expression = GroupExpressionNode(
        id="bad_and",
        kind="group",
        operator=LogicalGroupOperator.AND,
        children=[
            ComparisonExpressionNode(
                id="only_child",
                kind="comparison",
                field_id="score",
                operator=ComparisonOperator.GTE,
                value=DecimalLiteral(kind="decimal", raw="8.0"),
            )
        ],
    )
    report = validate_policy_structure(one_child)
    assert "GROUP_ARITY_INVALID" in issue_codes(report)

    empty_or = clone_policy(make_policy())
    empty_or.expression = GroupExpressionNode(
        id="bad_or",
        kind="group",
        operator=LogicalGroupOperator.OR,
        children=[],
    )
    assert "GROUP_ARITY_INVALID" in issue_codes(validate_policy_structure(empty_or))

    valid_not = clone_policy(make_policy())
    valid_not.expression = NotExpressionNode(
        id="good_not",
        kind="not",
        child=ComparisonExpressionNode(
            id="score_lt",
            kind="comparison",
            field_id="score",
            operator=ComparisonOperator.LT,
            value=DecimalLiteral(kind="decimal", raw="5.0"),
        ),
    )
    assert validate_policy_structure(valid_not).valid is True

    blank_id = clone_policy(make_policy())
    blank_id.expression = ComparisonExpressionNode(
        id="   ",
        kind="comparison",
        field_id="score",
        operator=ComparisonOperator.GTE,
        value=DecimalLiteral(kind="decimal", raw="8.0"),
    )
    assert "NODE_ID_MISSING" in issue_codes(validate_policy_structure(blank_id))

    duplicate_id = clone_policy(make_policy())
    duplicate_id.expression = GroupExpressionNode(
        id="same_id",
        kind="group",
        operator=LogicalGroupOperator.AND,
        children=[
            ComparisonExpressionNode(
                id="same_id",
                kind="comparison",
                field_id="score",
                operator=ComparisonOperator.GTE,
                value=DecimalLiteral(kind="decimal", raw="8.0"),
            ),
            BooleanPredicateNode(
                id="other",
                kind="boolean_predicate",
                field_id="flag",
                expected=True,
            ),
        ],
    )
    report = validate_policy_structure(duplicate_id)
    assert "NODE_ID_DUPLICATE" in issue_codes(report)


def test_operator_and_literal_compatibility_rules() -> None:
    missing_ref = clone_policy(make_policy())
    missing_ref.expression = ComparisonExpressionNode(
        id="orphan_cmp",
        kind="comparison",
        field_id="nonexistent_field",
        operator=ComparisonOperator.GTE,
        value=DecimalLiteral(kind="decimal", raw="1.0"),
    )
    assert "FIELD_REFERENCE_MISSING" in issue_codes(
        validate_policy_structure(missing_ref)
    )

    bool_cmp = clone_policy(make_policy())
    bool_cmp.expression = ComparisonExpressionNode(
        id="bad_bool_cmp",
        kind="comparison",
        field_id="flag",
        operator=ComparisonOperator.GTE,
        value=BooleanLiteral(kind="boolean", value=True),
    )
    assert "OPERATOR_TYPE_MISMATCH" in issue_codes(
        validate_policy_structure(bool_cmp)
    )

    pred_on_decimal = clone_policy(make_policy())
    pred_on_decimal.expression = BooleanPredicateNode(
        id="bad_pred",
        kind="boolean_predicate",
        field_id="score",
        expected=True,
    )
    assert "OPERATOR_TYPE_MISMATCH" in issue_codes(
        validate_policy_structure(pred_on_decimal)
    )

    enum_order = make_enum_policy()
    enum_order.expression = ComparisonExpressionNode(
        id="bad_enum_op",
        kind="comparison",
        field_id="tier_level",
        operator=ComparisonOperator.LT,
        value=EnumLiteral(kind="enum", value="tier_a"),
    )
    assert "OPERATOR_TYPE_MISMATCH" in issue_codes(
        validate_policy_structure(enum_order)
    )
    assert compatible_operators(PolicyFieldType.ENUM) == (
        ComparisonOperator.EQ,
        ComparisonOperator.NEQ,
    )
    assert len(compatible_operators(PolicyFieldType.INTEGER)) == 6
    assert len(compatible_operators(PolicyFieldType.DECIMAL)) == 6

    int_with_decimal = clone_policy(make_policy())
    int_with_decimal.expression = ComparisonExpressionNode(
        id="bad_literal",
        kind="comparison",
        field_id="count",
        operator=ComparisonOperator.GTE,
        value=DecimalLiteral(kind="decimal", raw="1.0"),
    )
    assert "LITERAL_TYPE_MISMATCH" in issue_codes(
        validate_policy_structure(int_with_decimal)
    )

    decimal_with_integer = clone_policy(make_policy())
    decimal_with_integer.expression = ComparisonExpressionNode(
        id="bad_literal",
        kind="comparison",
        field_id="score",
        operator=ComparisonOperator.GTE,
        value=IntegerLiteral(kind="integer", raw="8"),
    )
    assert "LITERAL_TYPE_MISMATCH" in issue_codes(
        validate_policy_structure(decimal_with_integer)
    )

    bool_with_integer = clone_policy(make_policy())
    bool_with_integer.expression = ComparisonExpressionNode(
        id="bad_bool_literal",
        kind="comparison",
        field_id="flag",
        operator=ComparisonOperator.EQ,
        value=IntegerLiteral(kind="integer", raw="1"),
    )
    assert "LITERAL_TYPE_MISMATCH" in issue_codes(
        validate_policy_structure(bool_with_integer)
    )

    enum_with_decimal = clone_policy(make_policy())
    enum_with_decimal.expression = ComparisonExpressionNode(
        id="bad_enum_literal",
        kind="comparison",
        field_id="tier",
        operator=ComparisonOperator.EQ,
        value=DecimalLiteral(kind="decimal", raw="1.0"),
    )
    assert "COMPARISON_VALUE_MISSING" in issue_codes(
        validate_policy_structure(enum_with_decimal)
    )

    invalid_enum = make_enum_policy()
    invalid_enum.expression = ComparisonExpressionNode(
        id="bad_enum_value",
        kind="comparison",
        field_id="tier_level",
        operator=ComparisonOperator.EQ,
        value=EnumLiteral(kind="enum", value="tier_z"),
    )
    assert "ENUM_VALUE_INVALID" in issue_codes(
        validate_policy_structure(invalid_enum)
    )

    blank_enum_literal = make_enum_policy()
    blank_enum_literal.expression = ComparisonExpressionNode(
        id="blank_enum_value",
        kind="comparison",
        field_id="tier_level",
        operator=ComparisonOperator.EQ,
        value=EnumLiteral(kind="enum", value="   "),
    )
    assert "COMPARISON_VALUE_MISSING" in issue_codes(
        validate_policy_structure(blank_enum_literal)
    )


def test_validation_report_counts_and_serialization_shape() -> None:
    policy = make_policy(title="   ")
    policy.fields[0].label = ""
    report = validate_policy_structure(policy)
    assert report.valid is False
    assert report.error_count == 2
    assert report.warning_count == 0
    assert report.status_label == "Structural issues detected (2 errors)"
    dumped = report.model_dump(by_alias=True, exclude_none=True)
    assert dumped["errorCount"] == 2
    assert dumped["warningCount"] == 0
    assert dumped["statusLabel"].startswith("Structural issues detected")
    assert dumped["issues"][0]["targetKind"] == "policy"


def test_reference_cases_validate_and_conflicts_are_preserved() -> None:
    policy = BUNDLED_POLICY_TEMPLATES[0]
    expected_verdicts = [
        "ELIGIBLE",
        "NOT_ELIGIBLE",
        "UNDETERMINABLE",
        "CONTRADICTORY",
    ]
    for reference_case, expected_verdict in zip(
        BASIC_SCHOLARSHIP_REFERENCE_CASES, expected_verdicts, strict=True
    ):
        assert reference_case.reference_expectation is not None
        assert reference_case.reference_expectation.verdict.value == expected_verdict
        assert reference_case.reference_expectation.applicable is True
        report = validate_applicant_case(policy, reference_case)
        assert report.valid is True, issue_codes(report)

    case_d = BASIC_SCHOLARSHIP_REFERENCE_CASES[3]
    before = clone_case(case_d)
    report = validate_applicant_case(policy, case_d)
    assert report.valid is True
    assert report.error_count == 0
    assert report.warning_count == 1
    assert "FACT_CONFLICTING_PRESERVED" in issue_codes(report)
    conflicting_entry = case_d.facts[1]
    assert conflicting_entry.state is FactState.CONFLICTING
    assert [assertion.value for assertion in conflicting_entry.assertions] == [
        "400000",
        "700000",
    ]
    assert [assertion.source_label for assertion in conflicting_entry.assertions] == [
        "Synthetic form",
        "Synthetic tax record",
    ]
    # Validation must not mutate or resolve the contradictory facts.
    assert case_d == before


def test_known_zero_and_false_are_not_coerced_to_missing() -> None:
    basic = BUNDLED_POLICY_TEMPLATES[0]
    zero_case = make_case(
        basic,
        [known("cgpa", "0"), known("annual_family_income", "0", "a2")],
    )
    report = validate_applicant_case(basic, zero_case)
    assert report.valid is True
    assert issue_codes(report) == []

    conditional = BUNDLED_POLICY_TEMPLATES[1]
    false_case = make_case(
        conditional,
        [
            known("full_time_enrollment", "false"),
            known("cgpa", "8.5", "a2"),
            missing("annual_family_income"),
            known("merit_exception", "false", "a3"),
        ],
    )
    assert validate_applicant_case(conditional, false_case).valid is True


def test_missing_known_and_conflicting_assertion_count_rules() -> None:
    policy = all_operators_policy()

    missing_with_value = make_case(policy, [known("score", "85.0")])
    missing_with_value.facts[0].state = FactState.MISSING
    report = validate_applicant_case(policy, missing_with_value)
    assert "MISSING_WITH_ASSERTIONS" in issue_codes(report)

    empty_known = make_case(policy, [missing("score")])
    empty_known.facts[0].state = FactState.KNOWN
    report = validate_applicant_case(policy, empty_known)
    assert "KNOWN_ASSERTION_COUNT_INVALID" in issue_codes(report)

    single_conflict = make_case(policy, [known("score", "85.0")])
    single_conflict.facts[0].state = FactState.CONFLICTING
    report = validate_applicant_case(policy, single_conflict)
    assert "CONFLICTING_NEEDS_MULTIPLE" in issue_codes(report)

    too_many = make_case(
        policy,
        [conflicting("score", [f"{index}.0" for index in range(13)])],
    )
    report = validate_applicant_case(policy, too_many)
    assert "ASSERTION_LIMIT_EXCEEDED" in issue_codes(report)

    at_limit = make_case(
        policy,
        [conflicting("score", [f"{index}.0" for index in range(12)])],
    )
    report = validate_applicant_case(policy, at_limit)
    assert report.valid is True
    assert "FACT_CONFLICTING_PRESERVED" in issue_codes(report)


def test_unknown_and_duplicate_fact_fields_are_rejected() -> None:
    policy = all_operators_policy()
    unknown = make_case(policy, [known("not_a_field", "1")])
    assert "APPLICANT_FIELD_UNKNOWN" in issue_codes(
        validate_applicant_case(policy, unknown)
    )

    duplicate = make_case(
        policy,
        [known("score", "85.0", "s1"), known("score", "90.0", "s2")],
    )
    assert "APPLICANT_FIELD_DUPLICATE" in issue_codes(
        validate_applicant_case(policy, duplicate)
    )


@pytest.mark.parametrize(
    ("field_id", "value"),
    [
        ("active", "yes"),
        ("active", "True"),
        ("active", ""),
        ("age", "1.0"),
        ("age", "1e3"),
        ("age", "150.0"),
        ("score", "8."),
        ("score", "NaN"),
        ("score", "Infinity"),
        ("score", "   "),
        ("tier", "platinum"),
    ],
)
def test_malformed_fact_assertion_values_are_rejected(
    field_id: str, value: str
) -> None:
    policy = all_operators_policy()
    case = make_case(policy, [known(field_id, value)])
    report = validate_applicant_case(policy, case)
    assert report.valid is False
    assert "ASSERTION_VALUE_MALFORMED" in issue_codes(report)


def test_exact_numeric_bounds_warnings_at_boundaries() -> None:
    policy = all_operators_policy()

    at_bounds = make_case(
        policy,
        [
            known("age", "150"),
            known("score", "100.0000000000000000000", "s2"),
        ],
    )
    report = validate_applicant_case(policy, at_bounds)
    assert report.valid is True
    assert report.warning_count == 0

    below_min = make_case(policy, [known("score", "-0.0000000000000000001")])
    report = validate_applicant_case(policy, below_min)
    assert report.valid is True
    assert "ASSERTION_OUT_OF_DOMAIN" in issue_codes(report)
    assert report.warning_count == 1

    above_max = make_case(
        policy,
        [
            known("score", "100.0000000000000000001"),
            known("age", "151", "a2"),
        ],
    )
    report = validate_applicant_case(policy, above_max)
    assert report.valid is True
    assert issue_codes(report).count("ASSERTION_OUT_OF_DOMAIN") == 2
    assert report.warning_count == 2


def test_case_metadata_and_policy_reference_validation() -> None:
    policy = BUNDLED_POLICY_TEMPLATES[0]
    case = BASIC_SCHOLARSHIP_REFERENCE_CASES[0]

    bad_schema = clone_case(case)
    bad_schema.schema_version = "9.9.9"
    assert "SCHEMA_VERSION_UNSUPPORTED" in issue_codes(
        validate_applicant_case(policy, bad_schema)
    )

    blank_id = clone_case(case)
    blank_id.case_id = "   "
    assert "CASE_ID_INVALID" in issue_codes(
        validate_applicant_case(policy, blank_id)
    )

    blank_label = clone_case(case)
    blank_label.label = "   "
    assert "CASE_LABEL_MISSING" in issue_codes(
        validate_applicant_case(policy, blank_label)
    )

    wrong_policy = clone_case(case)
    wrong_policy.policy_id = "other-policy-v1"
    assert "POLICY_REFERENCE_MISMATCH" in issue_codes(
        validate_applicant_case(policy, wrong_policy)
    )

    wrong_version = clone_case(case)
    wrong_version.policy_version = "2.0.0"
    assert "POLICY_REFERENCE_MISMATCH" in issue_codes(
        validate_applicant_case(policy, wrong_version)
    )
