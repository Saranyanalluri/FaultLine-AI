"""Shared test helpers for the backend policy contract suite."""

from __future__ import annotations

from faultline_backend import (
    POLICY_SCHEMA_VERSION,
    ApplicantCase,
    GroupExpressionNode,
    LogicalGroupOperator,
    PolicyDocument,
    PolicyField,
    PolicyFieldType,
    PolicyProvenance,
)


def clone_policy(policy: PolicyDocument) -> PolicyDocument:
    return PolicyDocument.model_validate(policy.model_dump(by_alias=True))


def clone_case(applicant_case: ApplicantCase) -> ApplicantCase:
    return ApplicantCase.model_validate(
        applicant_case.model_dump(by_alias=True)
    )


def basic_policy_dict(policy_id: str = "test-policy-v1") -> dict:
    return {
        "schemaVersion": POLICY_SCHEMA_VERSION,
        "policyId": policy_id,
        "policyVersion": "1.0.0",
        "title": "Test Policy",
        "description": "Synthetic test policy for backend validation.",
        "domain": "synthetic_test",
        "provenance": PolicyProvenance.LOCAL_DRAFT.value,
        "sourceLabel": "Synthetic test policy — not an official policy.",
        "fields": [
            {
                "id": "flag",
                "label": "Flag",
                "description": "Synthetic Boolean flag.",
                "type": "boolean",
            },
            {
                "id": "count",
                "label": "Count",
                "description": "Synthetic integer count.",
                "type": "integer",
                "min": "0",
                "max": "100",
            },
            {
                "id": "score",
                "label": "Score",
                "description": "Synthetic exact decimal score.",
                "type": "decimal",
                "min": "0.0",
                "max": "100.0",
            },
            {
                "id": "tier",
                "label": "Tier",
                "description": "Synthetic enumeration tier.",
                "type": "enum",
                "enumValues": ["gold", "silver", "bronze"],
            },
        ],
        "expression": {
            "id": "root_and",
            "kind": "group",
            "operator": "AND",
            "children": [
                {
                    "id": "flag_true",
                    "kind": "boolean_predicate",
                    "fieldId": "flag",
                    "expected": True,
                },
                {
                    "id": "count_gte_1",
                    "kind": "comparison",
                    "fieldId": "count",
                    "operator": "gte",
                    "value": {"kind": "integer", "raw": "1"},
                },
                {
                    "id": "score_gte_8",
                    "kind": "comparison",
                    "fieldId": "score",
                    "operator": "gte",
                    "value": {"kind": "decimal", "raw": "8.0"},
                },
                {
                    "id": "tier_or",
                    "kind": "group",
                    "operator": "OR",
                    "children": [
                        {
                            "id": "tier_eq_gold",
                            "kind": "comparison",
                            "fieldId": "tier",
                            "operator": "eq",
                            "value": {"kind": "enum", "value": "gold"},
                        },
                        {
                            "id": "tier_neq_bronze",
                            "kind": "comparison",
                            "fieldId": "tier",
                            "operator": "neq",
                            "value": {"kind": "enum", "value": "bronze"},
                        },
                    ],
                },
            ],
        },
    }


def make_policy(**overrides) -> PolicyDocument:
    data = basic_policy_dict()
    aliases = {
        "schema_version": "schemaVersion",
        "policy_id": "policyId",
        "policy_version": "policyVersion",
        "source_label": "sourceLabel",
        "research_notes": "researchNotes",
        "is_immutable_template": "isImmutableTemplate",
        "updated_at_iso": "updatedAtIso",
    }
    for key, value in overrides.items():
        data[aliases.get(key, key)] = value
    return PolicyDocument.model_validate(data)


def all_operators_policy() -> PolicyDocument:
    """A valid policy covering all field types, operators, and nested NOT."""

    data = {
        "schemaVersion": POLICY_SCHEMA_VERSION,
        "policyId": "all-operators-v1",
        "policyVersion": "1.0.0",
        "title": "All Operators Policy",
        "description": "Synthetic test policy covering every DSL construct.",
        "domain": "synthetic_test",
        "provenance": "local_draft",
        "sourceLabel": "Synthetic test policy — not an official policy.",
        "fields": [
            {
                "id": "active",
                "label": "Active",
                "description": "Synthetic flag.",
                "type": "boolean",
            },
            {
                "id": "age",
                "label": "Age",
                "description": "Synthetic age.",
                "type": "integer",
                "min": "0",
                "max": "150",
            },
            {
                "id": "score",
                "label": "Score",
                "description": "Synthetic score.",
                "type": "decimal",
                "min": "0",
                "max": "100",
            },
            {
                "id": "tier",
                "label": "Tier",
                "description": "Synthetic tier.",
                "type": "enum",
                "enumValues": ["gold", "silver", "bronze"],
            },
        ],
        "expression": {
            "id": "root",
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
                    "id": "age_gte_18",
                    "kind": "comparison",
                    "fieldId": "age",
                    "operator": "gte",
                    "value": {"kind": "integer", "raw": "18"},
                },
                {
                    "id": "age_lte_150",
                    "kind": "comparison",
                    "fieldId": "age",
                    "operator": "lte",
                    "value": {"kind": "integer", "raw": "150"},
                },
                {
                    "id": "score_gt_50",
                    "kind": "comparison",
                    "fieldId": "score",
                    "operator": "gt",
                    "value": {"kind": "decimal", "raw": "50.5"},
                },
                {
                    "id": "score_neq_60",
                    "kind": "comparison",
                    "fieldId": "score",
                    "operator": "neq",
                    "value": {"kind": "decimal", "raw": "60.0"},
                },
                {
                    "id": "not_excluded",
                    "kind": "not",
                    "child": {
                        "id": "excluded_or",
                        "kind": "group",
                        "operator": "OR",
                        "children": [
                            {
                                "id": "score_lt_0",
                                "kind": "comparison",
                                "fieldId": "score",
                                "operator": "lt",
                                "value": {"kind": "decimal", "raw": "0.0"},
                            },
                            {
                                "id": "score_eq_100",
                                "kind": "comparison",
                                "fieldId": "score",
                                "operator": "eq",
                                "value": {"kind": "decimal", "raw": "100.0"},
                            },
                            {
                                "id": "tier_eq_gold",
                                "kind": "comparison",
                                "fieldId": "tier",
                                "operator": "eq",
                                "value": {"kind": "enum", "value": "gold"},
                            },
                            {
                                "id": "tier_neq_bronze",
                                "kind": "comparison",
                                "fieldId": "tier",
                                "operator": "neq",
                                "value": {"kind": "enum", "value": "bronze"},
                            },
                        ],
                    },
                },
            ],
        },
    }
    return PolicyDocument.model_validate(data)


def make_enum_policy() -> PolicyDocument:
    return PolicyDocument.model_validate(
        {
            "schemaVersion": POLICY_SCHEMA_VERSION,
            "policyId": "enum-check-v1",
            "policyVersion": "1.0.0",
            "title": "Enum Check",
            "description": "Verifies enum operator checks.",
            "domain": "synthetic_test",
            "provenance": "local_draft",
            "sourceLabel": "Synthetic test policy — not an official policy.",
            "fields": [
                {
                    "id": "tier_level",
                    "label": "Tier level",
                    "description": "Synthetic tier.",
                    "type": "enum",
                    "enumValues": ["tier_a", "tier_b"],
                }
            ],
            "expression": {
                "id": "tier_eq_a",
                "kind": "comparison",
                "fieldId": "tier_level",
                "operator": "eq",
                "value": {"kind": "enum", "value": "tier_a"},
            },
        }
    )


__all__ = [
    "GroupExpressionNode",
    "LogicalGroupOperator",
    "PolicyField",
    "PolicyFieldType",
    "all_operators_policy",
    "basic_policy_dict",
    "clone_case",
    "clone_policy",
    "make_enum_policy",
    "make_policy",
]
