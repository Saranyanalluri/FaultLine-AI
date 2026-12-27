"""Tests for the P2 Z3 formal oracle, exact translation, and failure modes."""

from __future__ import annotations

from decimal import Decimal
from typing import Iterable

import pytest

from faultline_backend import (
    BASIC_SCHOLARSHIP_REFERENCE_CASES,
    BUNDLED_POLICY_TEMPLATES,
    POLICY_SCHEMA_VERSION,
    RECRUITMENT_SCREENING_TEMPLATE,
    SCHOLARSHIP_BASIC_TEMPLATE,
    SCHOLARSHIP_CONDITIONAL_TEMPLATE,
    ApplicantCase,
    ApplicantCaseProvenance,
    ApplicantFactEntry,
    BooleanPredicateNode,
    ComparisonExpressionNode,
    ComparisonOperator,
    FactAssertion,
    FactState,
    FormalVerdict,
    GroupExpressionNode,
    LogicalGroupOperator,
    NotExpressionNode,
    OracleValidationError,
    PolicyDocument,
    PolicyProvenance,
    QueryOutcome,
    SolverQueryStatus,
    verify_policy,
    z3_available,
    z3_version,
)
from faultline_backend.events import OutcomeEventType
from _helpers import all_operators_policy, clone_case, clone_policy


def known(field_id: str, value: str, assertion_id: str | None = None) -> ApplicantFactEntry:
    return ApplicantFactEntry(
        field_id=field_id,
        state=FactState.KNOWN,
        assertions=[
            FactAssertion(
                id=assertion_id or f"a_{field_id}",
                value=value,
            )
        ],
    )


def missing(field_id: str) -> ApplicantFactEntry:
    return ApplicantFactEntry(
        field_id=field_id,
        state=FactState.MISSING,
        assertions=[],
    )


def conflicting(field_id: str, *values: str) -> ApplicantFactEntry:
    return ApplicantFactEntry(
        field_id=field_id,
        state=FactState.CONFLICTING,
        assertions=[
            FactAssertion(id=f"a_{field_id}_{index}", value=value)
            for index, value in enumerate(values, start=1)
        ],
    )


def make_case(
    policy: PolicyDocument,
    case_id: str,
    facts: list[ApplicantFactEntry],
) -> ApplicantCase:
    return ApplicantCase(
        schema_version=POLICY_SCHEMA_VERSION,
        case_id=case_id,
        policy_id=policy.policy_id,
        policy_version=policy.policy_version,
        label=f"Synthetic case {case_id}",
        description="Synthetic test case for the P2 oracle.",
        facts=facts,
        provenance=ApplicantCaseProvenance.LOCAL_DRAFT,
    )


def test_tracking_literals_do_not_change_boolean_field_satisfiability():
    from faultline_backend.policy import PolicyField

    for field_id in ("core_0", "ordinary_flag"):
        field = PolicyField(id=field_id, type="boolean", label="Synthetic flag")
        policy = SCHOLARSHIP_BASIC_TEMPLATE.model_copy(update={
            "fields": [field],
            "expression": BooleanPredicateNode(
                id="test_flag", kind="boolean_predicate", field_id=field_id, expected=True,
            ),
        })
        result = verify_policy(policy, make_case(policy, "tracking-case", [missing(field_id)]))
        assert result.verdict is FormalVerdict.UNDETERMINABLE
        assert {witness[field_id] for witness in result.witnesses} == {"true", "false"}


def test_high_precision_threshold_distinguishes_neighboring_exact_literals():
    from faultline_backend.policy import DecimalLiteral, PolicyField

    threshold = "1.123456789012345678901234567890"
    lower = "1.123456789012345678901234567889"
    field = PolicyField(id="precise_measure", type="decimal", label="Synthetic measure", min="0", max="10")
    policy = SCHOLARSHIP_BASIC_TEMPLATE.model_copy(update={
        "fields": [field],
        "expression": ComparisonExpressionNode(
            id="precision_cutoff", kind="comparison", field_id=field.id,
            operator="gte", value=DecimalLiteral(kind="decimal", raw=threshold),
        ),
    })
    below = make_case(policy, "precision-below", [known(field.id, lower)])
    exact = make_case(policy, "precision-equal", [known(field.id, threshold)])
    assert verify_policy(policy, below).verdict is FormalVerdict.NOT_ELIGIBLE
    assert verify_policy(policy, exact).verdict is FormalVerdict.ELIGIBLE


def _compare(left: str, operator: ComparisonOperator, right: str, field_type: str) -> bool:
    if field_type == "enum":
        if operator is ComparisonOperator.EQ:
            return left == right
        if operator is ComparisonOperator.NEQ:
            return left != right
        return False
    if field_type == "boolean":
        if operator is ComparisonOperator.EQ:
            return left == right
        if operator is ComparisonOperator.NEQ:
            return left != right
        return False
    left_value = Decimal(left)
    right_value = Decimal(right)
    if operator is ComparisonOperator.EQ:
        return left_value == right_value
    if operator is ComparisonOperator.NEQ:
        return left_value != right_value
    if operator is ComparisonOperator.GT:
        return left_value > right_value
    if operator is ComparisonOperator.GTE:
        return left_value >= right_value
    if operator is ComparisonOperator.LT:
        return left_value < right_value
    if operator is ComparisonOperator.LTE:
        return left_value <= right_value
    raise AssertionError(f"Unhandled operator {operator}")


def _eval_node(node, assignments: dict[str, str], field_types: dict[str, str]) -> bool:
    if isinstance(node, GroupExpressionNode):
        values = [_eval_node(child, assignments, field_types) for child in node.children]
        return all(values) if node.operator is LogicalGroupOperator.AND else any(values)
    if isinstance(node, NotExpressionNode):
        return not _eval_node(node.child, assignments, field_types)
    if isinstance(node, BooleanPredicateNode):
        expected = "true" if node.expected else "false"
        return assignments[node.field_id] == expected
    if isinstance(node, ComparisonExpressionNode):
        literal = node.value
        if literal.kind == "boolean":
            right = "true" if literal.value else "false"
        elif literal.kind == "enum":
            right = literal.value
        else:
            right = literal.raw
        return _compare(
            assignments[node.field_id],
            node.operator,
            right,
            field_types[node.field_id],
        )
    raise AssertionError(f"Unhandled node {type(node).__name__}")


def evaluate_policy(policy: PolicyDocument, assignments: dict[str, str]) -> bool:
    field_types = {field.id: field.type.value for field in policy.fields}
    assert set(assignments) == {field.id for field in policy.fields}
    for field in policy.fields:
        value = assignments[field.id]
        if field.type.value == "boolean":
            assert value in ("true", "false")
        elif field.type.value == "enum":
            assert value in (field.enum_values or [])
        elif field.type.value in ("integer", "decimal"):
            decimal_value = Decimal(value)
            if field.min is not None and field.min != "":
                assert decimal_value >= Decimal(field.min)
            if field.max is not None and field.max != "":
                assert decimal_value <= Decimal(field.max)
    return _eval_node(policy.expression, assignments, field_types)


def test_z3_is_available_and_versioned() -> None:
    assert z3_available() is True
    assert z3_version() is not None
    assert z3_version() != ""


def test_all_four_formal_verdicts_from_reference_cases() -> None:
    assert [case.reference_expectation.verdict for case in BASIC_SCHOLARSHIP_REFERENCE_CASES] == [
        FormalVerdict.ELIGIBLE,
        FormalVerdict.NOT_ELIGIBLE,
        FormalVerdict.UNDETERMINABLE,
        FormalVerdict.CONTRADICTORY,
    ]
    expected_queries = {
        FormalVerdict.ELIGIBLE: (SolverQueryStatus.SAT, SolverQueryStatus.UNSAT),
        FormalVerdict.NOT_ELIGIBLE: (SolverQueryStatus.UNSAT, SolverQueryStatus.SAT),
        FormalVerdict.UNDETERMINABLE: (SolverQueryStatus.SAT, SolverQueryStatus.SAT),
        FormalVerdict.CONTRADICTORY: (SolverQueryStatus.UNSAT, SolverQueryStatus.UNSAT),
    }
    expected_witness_counts = {
        FormalVerdict.ELIGIBLE: 1,
        FormalVerdict.NOT_ELIGIBLE: 1,
        FormalVerdict.UNDETERMINABLE: 2,
        FormalVerdict.CONTRADICTORY: 0,
    }
    for reference_case in BASIC_SCHOLARSHIP_REFERENCE_CASES:
        result = verify_policy(SCHOLARSHIP_BASIC_TEMPLATE, reference_case)
        expected_verdict = reference_case.reference_expectation.verdict
        assert result.status == "verdict"
        assert result.verdict is expected_verdict
        assert (result.query_a.status, result.query_b.status) == expected_queries[
            expected_verdict
        ]
        assert len(result.witnesses) == expected_witness_counts[expected_verdict]
        assert result.outcome_event_type == OutcomeEventType.FORMAL_VERDICT.value
        assert "Query A: Facts" in result.solver_expression
        assert "Query B: Facts" in result.solver_expression
        response = result.to_response()
        assert response.status == "verdict"
        assert response.verdict is expected_verdict
        assert response.solver_expression == result.solver_expression


def test_solver_expression_is_reproducible_and_exact() -> None:
    case = clone_case(BASIC_SCHOLARSHIP_REFERENCE_CASES[0])
    first = verify_policy(SCHOLARSHIP_BASIC_TEMPLATE, case)
    second = verify_policy(SCHOLARSHIP_BASIC_TEMPLATE, case)
    assert first.solver_expression == second.solver_expression
    assert first.query_a.formula_text == second.query_a.formula_text
    assert first.query_b.formula_text == second.query_b.formula_text
    assert "(>= fl_cgpa 80)" in first.solver_expression
    assert "(<= fl_annual_family_income 500000)" in first.solver_expression
    assert "(assert (not (and (>= fl_cgpa 80)" in first.solver_expression
    assert "z3 " in first.solver_expression


@pytest.mark.parametrize(
    ("cgpa", "income", "expected"),
    [
        ("8.0", "500000", FormalVerdict.ELIGIBLE),
        ("8", "500000", FormalVerdict.ELIGIBLE),
        ("7.99999999999999999999", "500000", FormalVerdict.NOT_ELIGIBLE),
        ("8.00000000000000000001", "500000", FormalVerdict.ELIGIBLE),
        ("8.0", "500001", FormalVerdict.NOT_ELIGIBLE),
        ("8.0", "499999", FormalVerdict.ELIGIBLE),
        ("7.999999999", "500000", FormalVerdict.NOT_ELIGIBLE),
    ],
)
def test_numeric_boundaries_are_exact(
    cgpa: str, income: str, expected: FormalVerdict
) -> None:
    case = make_case(
        SCHOLARSHIP_BASIC_TEMPLATE,
        f"boundary-{cgpa}-{income}",
        [known("cgpa", cgpa), known("annual_family_income", income)],
    )
    result = verify_policy(SCHOLARSHIP_BASIC_TEMPLATE, case)
    assert result.status == "verdict"
    assert result.verdict is expected
    for witness in result.witnesses:
        assert evaluate_policy(SCHOLARSHIP_BASIC_TEMPLATE, witness) is (
            expected is FormalVerdict.ELIGIBLE or expected is FormalVerdict.UNDETERMINABLE
        )


def test_exact_decimal_precision_and_large_integer_boundaries() -> None:
    policy = PolicyDocument.model_validate(
        {
            "schemaVersion": POLICY_SCHEMA_VERSION,
            "policyId": "precision-boundary-v1",
            "policyVersion": "1.0.0",
            "title": "Precision Boundary Policy",
            "description": "Synthetic exact numeric precision test.",
            "domain": "synthetic_test",
            "provenance": PolicyProvenance.LOCAL_DRAFT.value,
            "sourceLabel": "Synthetic test policy.",
            "fields": [
                {
                    "id": "score",
                    "label": "Score",
                    "type": "decimal",
                    "min": "-10",
                    "max": "10",
                },
                {
                    "id": "count",
                    "label": "Count",
                    "type": "integer",
                    "min": "0",
                },
            ],
            "expression": {
                "id": "root",
                "kind": "group",
                "operator": "AND",
                "children": [
                    {
                        "id": "score_boundary",
                        "kind": "comparison",
                        "fieldId": "score",
                        "operator": "gte",
                        "value": {
                            "kind": "decimal",
                            "raw": "-0.000000000000000001",
                        },
                    },
                    {
                        "id": "count_boundary",
                        "kind": "comparison",
                        "fieldId": "count",
                        "operator": "lte",
                        "value": {
                            "kind": "integer",
                            "raw": "999999999999999999999999999999",
                        },
                    },
                ],
            },
        }
    )
    threshold = "-0.000000000000000001"
    upper = "999999999999999999999999999999"
    eligible = make_case(
        policy,
        "precision-equal",
        [known("score", threshold), known("count", upper)],
    )
    result = verify_policy(policy, eligible)
    assert result.status == "verdict"
    assert result.verdict is FormalVerdict.ELIGIBLE

    below = make_case(
        policy,
        "precision-below",
        [known("score", "-0.000000000000000002"), known("count", upper)],
    )
    result_below = verify_policy(policy, below)
    assert result_below.status == "verdict"
    assert result_below.verdict is FormalVerdict.NOT_ELIGIBLE

    above = make_case(
        policy,
        "precision-above",
        [known("score", "0"), known("count", "1000000000000000000000000000000")],
    )
    result_above = verify_policy(policy, above)
    assert result_above.status == "verdict"
    assert result_above.verdict is FormalVerdict.NOT_ELIGIBLE


def test_nested_rules_boolean_predicates_and_negation() -> None:
    assert len(BUNDLED_POLICY_TEMPLATES) == 3

    def conditional_case(case_id: str, facts: list[ApplicantFactEntry]) -> ApplicantCase:
        return make_case(SCHOLARSHIP_CONDITIONAL_TEMPLATE, case_id, facts)

    merit_path = conditional_case(
        "cond-merit",
        [
            known("full_time_enrollment", "true"),
            known("cgpa", "8.0"),
            known("annual_family_income", "600000"),
            known("merit_exception", "true"),
        ],
    )
    assert verify_policy(SCHOLARSHIP_CONDITIONAL_TEMPLATE, merit_path).verdict is FormalVerdict.ELIGIBLE

    no_merit = conditional_case(
        "cond-no-merit",
        [
            known("full_time_enrollment", "true"),
            known("cgpa", "8.0"),
            known("annual_family_income", "600000"),
            known("merit_exception", "false"),
        ],
    )
    result = verify_policy(SCHOLARSHIP_CONDITIONAL_TEMPLATE, no_merit)
    assert result.verdict is FormalVerdict.NOT_ELIGIBLE
    violating = result.witnesses[0]
    assert violating["merit_exception"] == "false"
    assert evaluate_policy(SCHOLARSHIP_CONDITIONAL_TEMPLATE, violating) is False

    not_full_time = conditional_case(
        "cond-part-time",
        [
            known("full_time_enrollment", "false"),
            known("cgpa", "9.0"),
            known("annual_family_income", "100000"),
            known("merit_exception", "true"),
        ],
    )
    assert verify_policy(SCHOLARSHIP_CONDITIONAL_TEMPLATE, not_full_time).verdict is FormalVerdict.NOT_ELIGIBLE

    missing_merit_with_income = conditional_case(
        "cond-missing-merit",
        [
            known("full_time_enrollment", "true"),
            known("cgpa", "8.5"),
            known("annual_family_income", "400000"),
            missing("merit_exception"),
        ],
    )
    assert verify_policy(
        SCHOLARSHIP_CONDITIONAL_TEMPLATE, missing_merit_with_income
    ).verdict is FormalVerdict.ELIGIBLE

    missing_full_time = conditional_case(
        "cond-missing-fulltime",
        [
            missing("full_time_enrollment"),
            known("cgpa", "8.5"),
            known("annual_family_income", "400000"),
            known("merit_exception", "true"),
        ],
    )
    result_missing = verify_policy(SCHOLARSHIP_CONDITIONAL_TEMPLATE, missing_full_time)
    assert result_missing.verdict is FormalVerdict.UNDETERMINABLE

    recruitment_case = make_case(
        RECRUITMENT_SCREENING_TEMPLATE,
        "recruit-1",
        [
            known("relevant_experience", "2.0"),
            known("required_qualification", "false"),
            known("equivalent_qualification", "true"),
        ],
    )
    assert verify_policy(
        RECRUITMENT_SCREENING_TEMPLATE, recruitment_case
    ).verdict is FormalVerdict.ELIGIBLE

    nested_not_policy = all_operators_policy()
    nested_eligible = make_case(
        nested_not_policy,
        "nested-not-eligible",
        [
            known("active", "true"),
            known("age", "18"),
            known("score", "50.6"),
            known("tier", "bronze"),
        ],
    )
    assert verify_policy(nested_not_policy, nested_eligible).verdict is FormalVerdict.ELIGIBLE
    nested_not_eligible = make_case(
        nested_not_policy,
        "nested-not-ineligible",
        [
            known("active", "true"),
            known("age", "18"),
            known("score", "50.6"),
            known("tier", "gold"),
        ],
    )
    assert verify_policy(
        nested_not_policy, nested_not_eligible
    ).verdict is FormalVerdict.NOT_ELIGIBLE


def test_missing_facts_produce_dual_counterexample_witnesses() -> None:
    case = clone_case(BASIC_SCHOLARSHIP_REFERENCE_CASES[2])
    result = verify_policy(SCHOLARSHIP_BASIC_TEMPLATE, case)
    assert result.verdict is FormalVerdict.UNDETERMINABLE
    assert result.query_a.status == SolverQueryStatus.SAT
    assert result.query_b.status == SolverQueryStatus.SAT
    assert len(result.witnesses) == 2
    assert len(result.witness_details) == 2
    detail_a, detail_b = result.witness_details
    assert detail_a.query_label == "Query A"
    assert detail_a.policy_satisfied is True
    assert detail_b.query_label == "Query B"
    assert detail_b.policy_satisfied is False
    witness_a = result.witnesses[0]
    witness_b = result.witnesses[1]
    assert witness_a["cgpa"] == "8.6"
    assert witness_b["cgpa"] == "8.6"
    assert Decimal(witness_a["annual_family_income"]) <= Decimal("500000")
    assert Decimal(witness_b["annual_family_income"]) > Decimal("500000")
    assert evaluate_policy(SCHOLARSHIP_BASIC_TEMPLATE, witness_a) is True
    assert evaluate_policy(SCHOLARSHIP_BASIC_TEMPLATE, witness_b) is False
    assert result.unsat_core == []


def test_missing_facts_respect_domain_bounds_in_witnesses() -> None:
    policy = PolicyDocument.model_validate(
        {
            "schemaVersion": POLICY_SCHEMA_VERSION,
            "policyId": "domain-witness-v1",
            "policyVersion": "1.0.0",
            "title": "Domain Witness Policy",
            "description": "Synthetic domain bounds witness test.",
            "domain": "synthetic_test",
            "provenance": PolicyProvenance.LOCAL_DRAFT.value,
            "sourceLabel": "Synthetic test policy.",
            "fields": [
                {
                    "id": "score",
                    "label": "Score",
                    "type": "decimal",
                    "min": "2.5",
                    "max": "7.5",
                },
                {
                    "id": "tier",
                    "label": "Tier",
                    "type": "enum",
                    "enumValues": ["gold", "silver"],
                },
                {
                    "id": "active",
                    "label": "Active",
                    "type": "boolean",
                },
            ],
            "expression": {
                "id": "root",
                "kind": "group",
                "operator": "AND",
                "children": [
                    {
                        "id": "score_gt_5",
                        "kind": "comparison",
                        "fieldId": "score",
                        "operator": "gt",
                        "value": {"kind": "decimal", "raw": "5.0"},
                    },
                    {
                        "id": "tier_silver",
                        "kind": "comparison",
                        "fieldId": "tier",
                        "operator": "eq",
                        "value": {"kind": "enum", "value": "silver"},
                    },
                    {
                        "id": "active_true",
                        "kind": "boolean_predicate",
                        "fieldId": "active",
                        "expected": True,
                    },
                ],
            },
        }
    )
    case = make_case(policy, "domain-missing", [missing("score"), missing("tier"), missing("active")])
    result = verify_policy(policy, case)
    assert result.verdict is FormalVerdict.UNDETERMINABLE
    assert len(result.witnesses) == 2
    for witness in result.witnesses:
        assert Decimal("2.5") <= Decimal(witness["score"]) <= Decimal("7.5")
        assert witness["tier"] in ("gold", "silver")
        assert witness["active"] in ("true", "false")
    assert evaluate_policy(policy, result.witnesses[0]) is True
    assert evaluate_policy(policy, result.witnesses[1]) is False


def test_conflicting_assertions_give_contradiction_evidence() -> None:
    case = clone_case(BASIC_SCHOLARSHIP_REFERENCE_CASES[3])
    result = verify_policy(SCHOLARSHIP_BASIC_TEMPLATE, case)
    assert result.verdict is FormalVerdict.CONTRADICTORY
    assert result.query_a.status == SolverQueryStatus.UNSAT
    assert result.query_b.status == SolverQueryStatus.UNSAT
    assert result.witnesses == []
    assert result.witness_details == []
    assert any("a_ref_d_inc_1" in label for label in result.unsat_core)
    assert any("a_ref_d_inc_2" in label for label in result.unsat_core)
    assert not any(label.startswith("policy") for label in result.unsat_core)

    agreeing = make_case(
        SCHOLARSHIP_BASIC_TEMPLATE,
        "agreeing-conflicting-state",
        [
            known("cgpa", "8.6"),
            conflicting("annual_family_income", "400000", "0400000"),
        ],
    )
    agreeing_result = verify_policy(SCHOLARSHIP_BASIC_TEMPLATE, agreeing)
    assert agreeing_result.verdict is FormalVerdict.ELIGIBLE


def test_domain_constraint_conflict_is_contradictory() -> None:
    case = make_case(
        SCHOLARSHIP_BASIC_TEMPLATE,
        "domain-conflict",
        [known("cgpa", "11.0"), known("annual_family_income", "400000")],
    )
    result = verify_policy(SCHOLARSHIP_BASIC_TEMPLATE, case)
    assert result.verdict is FormalVerdict.CONTRADICTORY
    assert any(label == "domain:cgpa:max" for label in result.unsat_core)
    assert any("fact:cgpa" in label for label in result.unsat_core)


def test_exact_precision_witnesses_do_not_use_float_rounding() -> None:
    policy = PolicyDocument.model_validate(
        {
            "schemaVersion": POLICY_SCHEMA_VERSION,
            "policyId": "witness-precision-v1",
            "policyVersion": "1.0.0",
            "title": "Witness Precision Policy",
            "description": "Synthetic exact witness precision test.",
            "domain": "synthetic_test",
            "provenance": PolicyProvenance.LOCAL_DRAFT.value,
            "sourceLabel": "Synthetic test policy.",
            "fields": [
                {
                    "id": "value",
                    "label": "Value",
                    "type": "decimal",
                    "min": "0",
                    "max": "10",
                }
            ],
            "expression": {
                "id": "value_gte",
                "kind": "comparison",
                "fieldId": "value",
                "operator": "gte",
                "value": {
                    "kind": "decimal",
                    "raw": "8.12345678901234567890",
                },
            },
        }
    )
    case = make_case(policy, "precision-witness", [missing("value")])
    result = verify_policy(policy, case)
    assert result.verdict is FormalVerdict.UNDETERMINABLE
    witness_a, witness_b = result.witnesses
    assert Decimal(witness_a["value"]) >= Decimal("8.12345678901234567890")
    assert Decimal(witness_b["value"]) < Decimal("8.12345678901234567890")
    assert "8.1234567890123456789" in witness_a["value"]
    assert evaluate_policy(policy, witness_a) is True
    assert evaluate_policy(policy, witness_b) is False


@pytest.mark.parametrize(
    ("failure_status", "expected_status", "expected_event"),
    [
        (SolverQueryStatus.TIMEOUT, "timeout", OutcomeEventType.SOLVER_TIMEOUT.value),
        (SolverQueryStatus.UNKNOWN, "unknown", OutcomeEventType.SOLVER_UNKNOWN.value),
        (SolverQueryStatus.ERROR, "error", OutcomeEventType.EXECUTION_ERROR.value),
    ],
)
def test_solver_failure_statuses_are_separate_from_formal_verdicts(
    failure_status: str,
    expected_status: str,
    expected_event: str,
) -> None:
    def runner(query, timeout_ms):
        if query.query_id == "B":
            return QueryOutcome(
                status=failure_status,
                duration_ms=3,
                message=f"Injected {failure_status}",
            )
        return QueryOutcome(
            status=SolverQueryStatus.SAT,
            duration_ms=1,
            assignments={
                field.id: ("true" if field.type.value == "boolean" else "8.6")
                for field in SCHOLARSHIP_BASIC_TEMPLATE.fields
            },
        )

    case = clone_case(BASIC_SCHOLARSHIP_REFERENCE_CASES[0])
    result = verify_policy(
        SCHOLARSHIP_BASIC_TEMPLATE,
        case,
        timeout_ms=25,
        query_runner=runner,
    )
    assert result.status == expected_status
    assert result.verdict is None
    assert result.witnesses == []
    assert result.unsat_core == []
    assert result.outcome_event_type == expected_event
    assert (result.query_a.status, result.query_b.status) == (
        SolverQueryStatus.SAT,
        failure_status,
    )
    assert result.message is not None
    assert failure_status in result.message
    response_payload = result.to_response().model_dump(
        by_alias=True, exclude_none=True
    )
    assert "verdict" not in response_payload


def test_runner_exception_becomes_execution_error() -> None:
    def runner(query, timeout_ms):
        raise RuntimeError("injected runner failure")

    case = clone_case(BASIC_SCHOLARSHIP_REFERENCE_CASES[0])
    result = verify_policy(SCHOLARSHIP_BASIC_TEMPLATE, case, query_runner=runner)
    assert result.status == "error"
    assert result.verdict is None
    assert result.query_a.status == SolverQueryStatus.ERROR
    assert result.query_b.status == SolverQueryStatus.ERROR
    assert "injected runner failure" in (result.message or "")
    assert result.outcome_event_type == OutcomeEventType.EXECUTION_ERROR.value


def test_structural_validation_rejects_invalid_policy_and_case() -> None:
    from faultline_backend import BooleanPredicateNode, GroupExpressionNode, LogicalGroupOperator

    invalid_policy = clone_policy(SCHOLARSHIP_BASIC_TEMPLATE)
    invalid_policy.expression = GroupExpressionNode(
        id="bad_and",
        kind="group",
        operator=LogicalGroupOperator.AND,
        children=[
            BooleanPredicateNode(
                id="flag",
                kind="boolean_predicate",
                field_id="cgpa",
                expected=True,
            )
        ],
    )
    valid_case = clone_case(BASIC_SCHOLARSHIP_REFERENCE_CASES[0])
    with pytest.raises(OracleValidationError) as invalid_policy_error:
        verify_policy(invalid_policy, valid_case)
    assert invalid_policy_error.value.report is not None
    assert invalid_policy_error.value.report.valid is False

    mismatch_case = clone_case(BASIC_SCHOLARSHIP_REFERENCE_CASES[0])
    mismatch_case.policy_id = "other-policy-v1"
    with pytest.raises(OracleValidationError) as mismatch_error:
        verify_policy(SCHOLARSHIP_BASIC_TEMPLATE, mismatch_case)
    assert "policy" in str(mismatch_error.value).lower()

    unknown_field_case = make_case(
        SCHOLARSHIP_BASIC_TEMPLATE,
        "unknown-field",
        [known("cgpa", "8.6"), known("does_not_exist", "1")],
    )
    with pytest.raises(OracleValidationError):
        verify_policy(SCHOLARSHIP_BASIC_TEMPLATE, unknown_field_case)
