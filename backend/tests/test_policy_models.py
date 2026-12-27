"""Pydantic policy DSL model and malformed-input tests."""

from __future__ import annotations

from decimal import Decimal

import pytest
from pydantic import ValidationError

from faultline_backend import (
    POLICY_SCHEMA_VERSION,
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
    PolicyExportEnvelope,
    PolicyField,
    PolicyFieldType,
    PolicyProvenance,
)
from _helpers import (
    all_operators_policy,
    basic_policy_dict,
    make_enum_policy,
    make_policy,
)


def test_all_field_types_and_logic_construct_and_round_trip() -> None:
    policy = all_operators_policy()
    assert [field.type for field in policy.fields] == [
        PolicyFieldType.BOOLEAN,
        PolicyFieldType.INTEGER,
        PolicyFieldType.DECIMAL,
        PolicyFieldType.ENUM,
    ]
    assert isinstance(policy.expression, GroupExpressionNode)
    assert policy.expression.operator is LogicalGroupOperator.AND
    not_node = policy.expression.children[-1]
    assert isinstance(not_node, NotExpressionNode)
    assert isinstance(not_node.child, GroupExpressionNode)
    assert not_node.child.operator is LogicalGroupOperator.OR

    dumped = policy.model_dump(by_alias=True, exclude_none=True, mode="json")
    assert dumped["policyId"] == "all-operators-v1"
    assert dumped["expression"]["children"][0]["fieldId"] == "active"
    assert dumped["fields"][3]["enumValues"] == ["gold", "silver", "bronze"]

    json_text = policy.model_dump_json()
    assert '"policyId":"all-operators-v1"' in json_text
    assert '"enumValues":["gold","silver","bronze"]' in json_text
    rebuilt = PolicyDocument.model_validate_json(json_text)
    assert rebuilt == policy


def test_snake_case_python_construction_serializes_to_camel_case_aliases() -> None:
    policy = PolicyDocument(
        schema_version=POLICY_SCHEMA_VERSION,
        policy_id="alias-check-v1",
        policy_version="1.0.0",
        title="Alias Check",
        description="",
        domain="synthetic_test",
        provenance=PolicyProvenance.LOCAL_DRAFT,
        source_label="Synthetic test policy.",
        fields=[
            PolicyField(
                id="grade",
                label="Grade",
                description="",
                type=PolicyFieldType.DECIMAL,
                min="0",
                max="10",
            )
        ],
        expression=ComparisonExpressionNode(
            id="grade_gte",
            kind="comparison",
            field_id="grade",
            operator=ComparisonOperator.GTE,
            value=DecimalLiteral(kind="decimal", raw="8.0"),
        ),
    )
    assert policy.policy_id == "alias-check-v1"
    dumped = policy.model_dump(mode="json", by_alias=True, exclude_none=True)
    assert set(dumped) == {
        "schemaVersion",
        "policyId",
        "policyVersion",
        "title",
        "description",
        "domain",
        "fields",
        "expression",
        "provenance",
        "sourceLabel",
    }
    assert dumped["expression"]["fieldId"] == "grade"
    assert dumped["expression"]["operator"] == "gte"


def test_integer_and_decimal_literal_exact_values() -> None:
    integer = IntegerLiteral(kind="integer", raw="500000")
    decimal = DecimalLiteral(kind="decimal", raw="8.00")
    assert integer.exact_value == 500000
    assert integer.as_decimal() == Decimal("500000")
    assert decimal.exact_value == Decimal("8.00")
    assert BooleanLiteral(kind="boolean", value=False).value is False
    assert EnumLiteral(kind="enum", value="gold").value == "gold"


def test_expression_union_parses_each_node_kind() -> None:
    policy_data = basic_policy_dict()
    policy_data["expression"] = {
        "id": "root_not",
        "kind": "not",
        "child": {
            "id": "inner_or",
            "kind": "group",
            "operator": "OR",
            "children": [
                {
                    "id": "bool_node",
                    "kind": "boolean_predicate",
                    "fieldId": "flag",
                    "expected": False,
                },
                {
                    "id": "cmp_node",
                    "kind": "comparison",
                    "fieldId": "score",
                    "operator": "eq",
                    "value": {"kind": "decimal", "raw": "8.00"},
                },
            ],
        },
    }
    policy = PolicyDocument.model_validate(policy_data)
    assert isinstance(policy.expression, NotExpressionNode)
    assert isinstance(policy.expression.child, GroupExpressionNode)
    assert isinstance(policy.expression.child.children[0], BooleanPredicateNode)
    assert isinstance(policy.expression.child.children[1], ComparisonExpressionNode)
    assert policy.expression.child.children[1].value.raw == "8.00"


def test_policy_document_rejects_extra_fields_and_missing_required_fields() -> None:
    data = basic_policy_dict()
    data["unexpected"] = "value"
    with pytest.raises(ValidationError):
        PolicyDocument.model_validate(data)

    for missing_key in (
        "schemaVersion",
        "policyId",
        "policyVersion",
        "title",
        "domain",
        "fields",
        "expression",
        "provenance",
        "sourceLabel",
    ):
        bad = basic_policy_dict()
        del bad[missing_key]
        with pytest.raises(ValidationError):
            PolicyDocument.model_validate(bad)


def test_field_model_rejects_unknown_type_and_extra_keys() -> None:
    with pytest.raises(ValidationError):
        PolicyField(id="grade", label="Grade", type="float")
    with pytest.raises(ValidationError):
        PolicyField.model_validate(
            {
                "id": "grade",
                "label": "Grade",
                "description": "",
                "type": "decimal",
                "unexpected": True,
            }
        )
    with pytest.raises(ValidationError):
        PolicyField(id="grade", label="Grade", type="decimal", min=0)


def test_group_and_not_arity_and_shape_are_enforced_by_models() -> None:
    with pytest.raises(ValidationError):
        GroupExpressionNode.model_validate(
            {"id": "g", "kind": "group", "operator": "XOR", "children": []}
        )
    with pytest.raises(ValidationError):
        GroupExpressionNode.model_validate(
            {"id": "g", "kind": "group", "operator": "AND", "children": "bad"}
        )
    with pytest.raises(ValidationError):
        GroupExpressionNode.model_validate(
            {"id": "g", "kind": "group", "operator": "AND"}
        )
    with pytest.raises(ValidationError):
        NotExpressionNode.model_validate({"id": "n", "kind": "not"})
    with pytest.raises(ValidationError):
        NotExpressionNode.model_validate(
            {
                "id": "n",
                "kind": "not",
                "child": {
                    "id": "c",
                    "kind": "boolean_predicate",
                    "fieldId": "flag",
                    "expected": True,
                },
                "children": [],
            }
        )
    # Group arity >= 2 is a structural rule, not a parsing error.
    parsed = GroupExpressionNode.model_validate(
        {"id": "g", "kind": "group", "operator": "AND", "children": []}
    )
    assert parsed.children == []


@pytest.mark.parametrize("raw", ["8.0", "1e5", "NaN", "+5", " 5.0", ""])
def test_integer_literal_rejects_non_integer_strings(raw: str) -> None:
    with pytest.raises(ValidationError):
        IntegerLiteral(kind="integer", raw=raw)


@pytest.mark.parametrize("raw", ["1e5", "NaN", "Infinity", "8.", "+8.0", ".5", ""])
def test_decimal_literal_rejects_non_decimal_strings(raw: str) -> None:
    with pytest.raises(ValidationError):
        DecimalLiteral(kind="decimal", raw=raw)


def test_literal_models_reject_wrong_types_and_kinds() -> None:
    with pytest.raises(ValidationError):
        IntegerLiteral.model_validate({"kind": "integer", "raw": 8})
    with pytest.raises(ValidationError):
        DecimalLiteral.model_validate({"kind": "decimal", "raw": 8.0})
    with pytest.raises(ValidationError):
        BooleanLiteral.model_validate({"kind": "boolean", "value": "true"})
    with pytest.raises(ValidationError):
        EnumLiteral.model_validate({"kind": "enum", "value": 1})
    with pytest.raises(ValidationError):
        ComparisonExpressionNode.model_validate(
            {
                "id": "c",
                "kind": "comparison",
                "fieldId": "score",
                "operator": "gte",
                "value": {"kind": "text", "value": "8"},
            }
        )


def test_expression_parsing_rejects_unknown_kind_missing_kind_and_bad_operator() -> None:
    base = basic_policy_dict()
    bad_kind = {**base, "expression": {"id": "evil", "kind": "eval_script", "code": "x"}}
    with pytest.raises(ValidationError):
        PolicyDocument.model_validate(bad_kind)

    missing_kind = {**base, "expression": {"id": "node"}}
    with pytest.raises(ValidationError):
        PolicyDocument.model_validate(missing_kind)

    bad_operator = {**base}
    bad_operator["expression"] = {
        "id": "cmp",
        "kind": "comparison",
        "fieldId": "score",
        "operator": "between",
        "value": {"kind": "decimal", "raw": "8.0"},
    }
    with pytest.raises(ValidationError):
        PolicyDocument.model_validate(bad_operator)

    bad_bool = {**base}
    bad_bool["expression"] = {
        "id": "pred",
        "kind": "boolean_predicate",
        "fieldId": "flag",
        "expected": "true",
    }
    with pytest.raises(ValidationError):
        PolicyDocument.model_validate(bad_bool)


def test_invalid_json_text_and_non_object_roots_are_rejected() -> None:
    with pytest.raises(ValidationError):
        PolicyDocument.model_validate_json("{bad json")
    with pytest.raises(ValidationError):
        PolicyDocument.model_validate_json("[]")
    with pytest.raises(ValidationError):
        PolicyDocument.model_validate_json('"text"')


def test_predicate_arity_extra_children_and_unknown_keys_rejected() -> None:
    base = basic_policy_dict()
    predicate = {
        "id": "p",
        "kind": "boolean_predicate",
        "fieldId": "flag",
        "expected": True,
        "children": [],
    }
    with pytest.raises(ValidationError):
        PolicyDocument.model_validate({**base, "expression": predicate})
    with pytest.raises(ValidationError):
        PolicyDocument.model_validate(
            {
                **base,
                "expression": {
                    "id": "c",
                    "kind": "comparison",
                    "fieldId": "score",
                    "operator": "gte",
                    "value": {"kind": "decimal", "raw": "8.0"},
                    "extra": 1,
                },
            }
        )


def test_immutable_template_and_envelope_types_are_strict() -> None:
    data = basic_policy_dict()
    data["isImmutableTemplate"] = "yes"
    with pytest.raises(ValidationError):
        PolicyDocument.model_validate(data)

    data["isImmutableTemplate"] = True
    policy = PolicyDocument.model_validate(data)
    assert policy.is_immutable_template is True

    with pytest.raises(ValidationError):
        PolicyExportEnvelope.model_validate(
            {
                "envelopeType": "faultline_applicant_case",
                "schemaVersion": POLICY_SCHEMA_VERSION,
                "exportedAtIso": "2026-12-23T00:00:00.000Z",
                "policy": data,
            }
        )


def test_applicant_models_reject_malformed_shapes() -> None:
    with pytest.raises(ValidationError):
        ApplicantFactEntry.model_validate(
            {"fieldId": "flag", "state": "known", "assertions": []}
        )
    with pytest.raises(ValidationError):
        ApplicantFactEntry.model_validate(
            {"fieldId": "flag", "state": "KNOWN"}
        )
    with pytest.raises(ValidationError):
        ApplicantFactEntry.model_validate(
            {
                "fieldId": "flag",
                "state": "KNOWN",
                "assertions": [{"id": "a1", "value": 1}],
            }
        )
    with pytest.raises(ValidationError):
        FactAssertion.model_validate(
            {"id": "a1", "value": "true", "unknown": "x"}
        )
    with pytest.raises(ValidationError):
        FactAssertion.model_validate(
            {"id": "a1", "value": True, "sourceLabel": "Synthetic"}
        )
    assert FactState("CONFLICTING") is FactState.CONFLICTING


def test_enum_policy_validates_and_serializes() -> None:
    policy = make_enum_policy()
    assert policy.fields[0].enum_values == ["tier_a", "tier_b"]
    dumped = policy.model_dump(by_alias=True, mode="json", exclude_none=True)
    assert dumped["fields"][0]["enumValues"] == ["tier_a", "tier_b"]
    assert dumped["expression"]["value"] == {"kind": "enum", "value": "tier_a"}


def test_applicant_case_requires_facts_and_preserves_unknown_metadata() -> None:
    data = {
        "schemaVersion": POLICY_SCHEMA_VERSION,
        "caseId": "case-1",
        "policyId": "test-policy-v1",
        "policyVersion": "1.0.0",
        "label": "Case 1",
        "description": "Synthetic case.",
        "facts": [],
        "provenance": "local_draft",
    }
    applicant_case = ApplicantCase.model_validate(data)
    assert applicant_case.case_id == "case-1"
    assert applicant_case.model_dump(by_alias=True)["caseId"] == "case-1"
    del data["facts"]
    with pytest.raises(ValidationError):
        ApplicantCase.model_validate(data)

    policy = make_policy()
    assert policy.schema_version == POLICY_SCHEMA_VERSION
