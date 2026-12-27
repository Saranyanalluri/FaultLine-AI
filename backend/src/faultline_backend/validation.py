"""Deterministic structural validation for policies and applicant cases.

This module checks syntax, identifiers, types, arity, references, domains,
fact-state rules, and complexity limits. It does not run Z3, does not assign
formal verdicts, and never resolves contradictory assertions.
"""

from __future__ import annotations

import re
from typing import Literal

from .numeric import compare_exact_decimals, is_exact_decimal_string, is_exact_integer_string
from .policy import (
    POLICY_LIMITS,
    POLICY_SCHEMA_VERSION,
    ApplicantCase,
    BooleanLiteral,
    BooleanPredicateNode,
    ComparisonOperator,
    DecimalLiteral,
    EnumLiteral,
    ExpressionNode,
    FactState,
    FaultLineModel,
    GroupExpressionNode,
    IntegerLiteral,
    NotExpressionNode,
    PolicyDocument,
    PolicyField,
    PolicyFieldType,
)

FIELD_ID_PATTERN = re.compile(r"^[a-z][a-z0-9_]{1,47}$")
POLICY_ID_PATTERN = re.compile(r"^[a-z][a-z0-9_-]{2,63}$")

STRUCTURAL_VALID_LABEL = "Structure valid — formal verification not performed."


class ValidationIssue(FaultLineModel):
    severity: Literal["error", "warning"]
    code: str
    message: str
    target_kind: Literal["policy", "field", "node", "fact", "assertion"]
    target_id: str | None = None
    suggestion: str | None = None


class ValidationReport(FaultLineModel):
    valid: bool
    error_count: int
    warning_count: int
    status_label: str
    issues: list[ValidationIssue]


def build_validation_report(issues: list[ValidationIssue]) -> ValidationReport:
    error_count = sum(1 for issue in issues if issue.severity == "error")
    warning_count = sum(1 for issue in issues if issue.severity == "warning")
    valid = error_count == 0
    if valid:
        status_label = STRUCTURAL_VALID_LABEL
    else:
        suffix = "" if error_count == 1 else "s"
        status_label = f"Structural issues detected ({error_count} error{suffix})"
    return ValidationReport(
        valid=valid,
        error_count=error_count,
        warning_count=warning_count,
        status_label=status_label,
        issues=issues,
    )


def compatible_operators(field_type: PolicyFieldType) -> tuple[ComparisonOperator, ...]:
    if field_type in (PolicyFieldType.BOOLEAN, PolicyFieldType.ENUM):
        return (ComparisonOperator.EQ, ComparisonOperator.NEQ)
    return (
        ComparisonOperator.EQ,
        ComparisonOperator.NEQ,
        ComparisonOperator.GT,
        ComparisonOperator.GTE,
        ComparisonOperator.LT,
        ComparisonOperator.LTE,
    )


def count_expression_nodes(node: ExpressionNode) -> int:
    if isinstance(node, GroupExpressionNode):
        return 1 + sum(count_expression_nodes(child) for child in node.children)
    if isinstance(node, NotExpressionNode):
        return 1 + count_expression_nodes(node.child)
    return 1


def get_expression_depth(node: ExpressionNode, current_depth: int = 1) -> int:
    if isinstance(node, GroupExpressionNode):
        if not node.children:
            return current_depth
        return max(
            get_expression_depth(child, current_depth + 1)
            for child in node.children
        )
    if isinstance(node, NotExpressionNode):
        return get_expression_depth(node.child, current_depth + 1)
    return current_depth


def _issue(
    severity: Literal["error", "warning"],
    code: str,
    message: str,
    target_kind: Literal["policy", "field", "node", "fact", "assertion"],
    target_id: str | None = None,
    suggestion: str | None = None,
) -> ValidationIssue:
    return ValidationIssue(
        severity=severity,
        code=code,
        message=message,
        target_kind=target_kind,
        target_id=target_id,
        suggestion=suggestion,
    )


def validate_policy_structure(policy: PolicyDocument) -> ValidationReport:
    """Validate the structure of *policy* without semantic solving."""

    issues: list[ValidationIssue] = []

    if not policy.title.strip():
        issues.append(
            _issue(
                "error",
                "POLICY_TITLE_MISSING",
                "Policy title is required.",
                "policy",
                policy.policy_id,
                "Provide a descriptive title for the policy.",
            )
        )

    if not POLICY_ID_PATTERN.fullmatch(policy.policy_id.strip()):
        issues.append(
            _issue(
                "error",
                "POLICY_ID_INVALID",
                f'Policy identifier "{policy.policy_id}" must match lowercase letters, '
                "digits, hyphens, or underscores (3–64 chars, starting with a letter).",
                "policy",
                policy.policy_id,
            )
        )

    if policy.schema_version != POLICY_SCHEMA_VERSION:
        issues.append(
            _issue(
                "error",
                "SCHEMA_VERSION_UNSUPPORTED",
                f'Unsupported schema version "{policy.schema_version}". '
                f'Expected "{POLICY_SCHEMA_VERSION}".',
                "policy",
            )
        )

    if not policy.fields:
        issues.append(
            _issue(
                "error",
                "POLICY_NO_FIELDS",
                "Policy must define at least one applicant field.",
                "policy",
                suggestion="Add a Boolean, Integer, Decimal, or Enumeration field.",
            )
        )

    if len(policy.fields) > POLICY_LIMITS["max_fields"]:
        issues.append(
            _issue(
                "error",
                "POLICY_TOO_MANY_FIELDS",
                f"Field count ({len(policy.fields)}) exceeds the limit of "
                f'{POLICY_LIMITS["max_fields"]}.',
                "policy",
            )
        )

    field_map: dict[str, PolicyField] = {}
    for field in policy.fields:
        if not FIELD_ID_PATTERN.fullmatch(field.id):
            issues.append(
                _issue(
                    "error",
                    "FIELD_ID_INVALID",
                    f'Field identifier "{field.id}" must be snake_case starting '
                    "with a letter (2–48 chars).",
                    "field",
                    field.id,
                    "Use lowercase letters, digits, and underscores (e.g., family_income).",
                )
            )

        if field.id in field_map:
            issues.append(
                _issue(
                    "error",
                    "FIELD_ID_DUPLICATE",
                    f'Duplicate field identifier "{field.id}". '
                    "Field identifiers must be unique.",
                    "field",
                    field.id,
                    "Rename or remove the duplicate field definition.",
                )
            )
        else:
            field_map[field.id] = field

        if not field.label.strip():
            issues.append(
                _issue(
                    "error",
                    "FIELD_LABEL_MISSING",
                    f'Field "{field.id}" requires a human-readable label.',
                    "field",
                    field.id,
                )
            )

        if field.type in (PolicyFieldType.INTEGER, PolicyFieldType.DECIMAL):
            check_number = (
                is_exact_integer_string
                if field.type is PolicyFieldType.INTEGER
                else is_exact_decimal_string
            )
            if field.min is not None and field.min != "" and not check_number(field.min):
                issues.append(
                    _issue(
                        "error",
                        "FIELD_DOMAIN_INVALID",
                        f'Minimum value "{field.min}" on field "{field.id}" is not a '
                        f"valid {field.type.value} literal.",
                        "field",
                        field.id,
                    )
                )
            if field.max is not None and field.max != "" and not check_number(field.max):
                issues.append(
                    _issue(
                        "error",
                        "FIELD_DOMAIN_INVALID",
                        f'Maximum value "{field.max}" on field "{field.id}" is not a '
                        f"valid {field.type.value} literal.",
                        "field",
                        field.id,
                    )
                )
            if field.min and field.max:
                comparison = compare_exact_decimals(field.min, field.max)
                if comparison is not None and comparison > 0:
                    issues.append(
                        _issue(
                            "error",
                            "FIELD_DOMAIN_RANGE_INVALID",
                            f"Minimum ({field.min}) exceeds maximum ({field.max}) "
                            f'on field "{field.id}".',
                            "field",
                            field.id,
                            "Ensure minimum is less than or equal to maximum.",
                        )
                    )

        if field.type is PolicyFieldType.ENUM:
            values = field.enum_values or []
            if not values:
                issues.append(
                    _issue(
                        "error",
                        "ENUM_VALUES_EMPTY",
                        f'Enumeration field "{field.id}" must declare at least one '
                        "allowed value.",
                        "field",
                        field.id,
                    )
                )
            elif len(values) > POLICY_LIMITS["max_enum_values"]:
                issues.append(
                    _issue(
                        "error",
                        "ENUM_VALUES_TOO_MANY",
                        f'Enumeration field "{field.id}" exceeds the limit of '
                        f'{POLICY_LIMITS["max_enum_values"]} values.',
                        "field",
                        field.id,
                    )
                )
            elif len(set(values)) != len(values):
                issues.append(
                    _issue(
                        "error",
                        "ENUM_VALUES_DUPLICATE",
                        f'Enumeration field "{field.id}" contains duplicate values.',
                        "field",
                        field.id,
                    )
                )
            elif any(not value.strip() for value in values):
                issues.append(
                    _issue(
                        "error",
                        "ENUM_VALUE_BLANK",
                        f'Enumeration field "{field.id}" contains a blank value.',
                        "field",
                        field.id,
                    )
                )

    total_nodes = count_expression_nodes(policy.expression)
    if total_nodes > POLICY_LIMITS["max_ast_nodes"]:
        issues.append(
            _issue(
                "error",
                "AST_NODE_LIMIT_EXCEEDED",
                f"Expression contains {total_nodes} nodes, exceeding the maximum "
                f'limit of {POLICY_LIMITS["max_ast_nodes"]}.',
                "node",
                policy.expression.id,
                "Simplify or split nested conditions before exporting.",
            )
        )

    depth = get_expression_depth(policy.expression)
    if depth > POLICY_LIMITS["max_ast_depth"]:
        issues.append(
            _issue(
                "error",
                "AST_DEPTH_LIMIT_EXCEEDED",
                f"Expression nesting depth ({depth}) exceeds the maximum limit of "
                f'{POLICY_LIMITS["max_ast_depth"]}.',
                "node",
                policy.expression.id,
                "Flatten unnecessary nested groups.",
            )
        )

    seen_node_ids: set[str] = set()
    _validate_expression_node(policy.expression, field_map, seen_node_ids, issues)

    return build_validation_report(issues)


def _validate_expression_node(
    node: ExpressionNode,
    field_map: dict[str, PolicyField],
    seen_node_ids: set[str],
    issues: list[ValidationIssue],
) -> None:
    if not node.id.strip():
        issues.append(
            _issue(
                "error",
                "NODE_ID_MISSING",
                "An expression node is missing a stable identifier.",
                "node",
            )
        )
    elif node.id in seen_node_ids:
        issues.append(
            _issue(
                "error",
                "NODE_ID_DUPLICATE",
                f'Duplicate expression node identifier "{node.id}".',
                "node",
                node.id,
            )
        )
    else:
        seen_node_ids.add(node.id)

    if isinstance(node, GroupExpressionNode):
        if len(node.children) < 2:
            issues.append(
                _issue(
                    "error",
                    "GROUP_ARITY_INVALID",
                    f"{node.operator.value} group requires at least 2 child expressions "
                    f"(found {len(node.children)}).",
                    "node",
                    node.id,
                    "Add another condition or unwrap the group.",
                )
            )
        for child in node.children:
            _validate_expression_node(child, field_map, seen_node_ids, issues)
        return

    if isinstance(node, NotExpressionNode):
        _validate_expression_node(node.child, field_map, seen_node_ids, issues)
        return

    field = field_map.get(node.field_id)
    if field is None:
        issues.append(
            _issue(
                "error",
                "FIELD_REFERENCE_MISSING",
                f'Condition references unknown field "{node.field_id}".',
                "node",
                node.id,
                "Select an existing field or define it in the schema.",
            )
        )
        return

    if isinstance(node, BooleanPredicateNode):
        if field.type is not PolicyFieldType.BOOLEAN:
            issues.append(
                _issue(
                    "error",
                    "OPERATOR_TYPE_MISMATCH",
                    f'Boolean predicate targets non-Boolean field "{field.id}" '
                    f"({field.type.value}).",
                    "node",
                    node.id,
                    "Use a comparison condition compatible with the field type.",
                )
            )
        return

    allowed_ops = compatible_operators(field.type)
    if node.operator not in allowed_ops:
        issues.append(
            _issue(
                "error",
                "OPERATOR_TYPE_MISMATCH",
                f'Operator "{node.operator.value}" is not compatible with '
                f'{field.type.value} field "{field.id}".',
                "node",
                node.id,
                f"Allowed operators for {field.type.value}: "
                f"{', '.join(op.value for op in allowed_ops)}.",
            )
        )

    if field.type is PolicyFieldType.INTEGER:
        if not isinstance(node.value, IntegerLiteral):
            issues.append(
                _issue(
                    "error",
                    "LITERAL_TYPE_MISMATCH",
                    f'Condition on integer field "{field.id}" must use an '
                    "integer literal.",
                    "node",
                    node.id,
                )
            )
        elif not node.value.raw.strip():
            issues.append(
                _issue(
                    "error",
                    "COMPARISON_VALUE_MISSING",
                    f'Condition on "{field.id}" is missing a comparison value.',
                    "node",
                    node.id,
                )
            )
        elif not is_exact_integer_string(node.value.raw):
            issues.append(
                _issue(
                    "error",
                    "NUMERIC_LITERAL_INVALID",
                    f'Comparison value "{node.value.raw}" on integer field '
                    f'"{field.id}" is not an exact integer string.',
                    "node",
                    node.id,
                )
            )
    elif field.type is PolicyFieldType.DECIMAL:
        if not isinstance(node.value, DecimalLiteral):
            issues.append(
                _issue(
                    "error",
                    "LITERAL_TYPE_MISMATCH",
                    f'Condition on decimal field "{field.id}" must use a '
                    "decimal literal.",
                    "node",
                    node.id,
                )
            )
        elif not node.value.raw.strip():
            issues.append(
                _issue(
                    "error",
                    "COMPARISON_VALUE_MISSING",
                    f'Condition on "{field.id}" is missing a comparison value.',
                    "node",
                    node.id,
                )
            )
        elif not is_exact_decimal_string(node.value.raw):
            issues.append(
                _issue(
                    "error",
                    "NUMERIC_LITERAL_INVALID",
                    f'Comparison value "{node.value.raw}" on decimal field '
                    f'"{field.id}" is not an exact decimal string.',
                    "node",
                    node.id,
                )
            )
    elif field.type is PolicyFieldType.ENUM:
        if not isinstance(node.value, EnumLiteral) or not node.value.value.strip():
            issues.append(
                _issue(
                    "error",
                    "COMPARISON_VALUE_MISSING",
                    f'Condition on enumeration field "{field.id}" is missing a '
                    "selected value.",
                    "node",
                    node.id,
                )
            )
        elif node.value.value not in (field.enum_values or []):
            issues.append(
                _issue(
                    "error",
                    "ENUM_VALUE_INVALID",
                    f'Value "{node.value.value}" is not declared in field '
                    f'"{field.id}" enumValues.',
                    "node",
                    node.id,
                )
            )
    elif field.type is PolicyFieldType.BOOLEAN and not isinstance(
        node.value, BooleanLiteral
    ):
        issues.append(
            _issue(
                "error",
                "LITERAL_TYPE_MISMATCH",
                f'Condition on Boolean field "{field.id}" must use a Boolean literal.',
                "node",
                node.id,
            )
        )


def validate_applicant_case(
    policy: PolicyDocument,
    applicant_case: ApplicantCase,
) -> ValidationReport:
    """Validate applicant facts against *policy* without solving them."""

    issues: list[ValidationIssue] = []

    if applicant_case.schema_version != POLICY_SCHEMA_VERSION:
        issues.append(
            _issue(
                "error",
                "SCHEMA_VERSION_UNSUPPORTED",
                f'Unsupported applicant case schema version '
                f'"{applicant_case.schema_version}". Expected '
                f'"{POLICY_SCHEMA_VERSION}".',
                "policy",
            )
        )

    if not applicant_case.case_id.strip():
        issues.append(
            _issue(
                "error",
                "CASE_ID_INVALID",
                "Applicant case identifier is required.",
                "policy",
            )
        )

    if not applicant_case.label.strip():
        issues.append(
            _issue(
                "error",
                "CASE_LABEL_MISSING",
                "Applicant case label is required.",
                "policy",
            )
        )

    if (
        applicant_case.policy_id != policy.policy_id
        or applicant_case.policy_version != policy.policy_version
    ):
        issues.append(
            _issue(
                "error",
                "POLICY_REFERENCE_MISMATCH",
                f'Applicant case targets policy "{applicant_case.policy_id}" '
                f'v{applicant_case.policy_version}, but the supplied policy is '
                f'"{policy.policy_id}" v{policy.policy_version}.',
                "policy",
                applicant_case.case_id,
            )
        )

    field_map = {field.id: field for field in policy.fields}
    seen_fields: set[str] = set()

    for entry in applicant_case.facts:
        field = field_map.get(entry.field_id)
        if field is None:
            issues.append(
                _issue(
                    "error",
                    "APPLICANT_FIELD_UNKNOWN",
                    f'Applicant fact references unknown field "{entry.field_id}".',
                    "fact",
                    entry.field_id,
                    "Remove the unknown field or restore it in the policy schema.",
                )
            )
            continue

        if entry.field_id in seen_fields:
            issues.append(
                _issue(
                    "error",
                    "APPLICANT_FIELD_DUPLICATE",
                    f'Duplicate applicant fact entry for "{entry.field_id}".',
                    "fact",
                    entry.field_id,
                )
            )
            continue
        seen_fields.add(entry.field_id)

        if len(entry.assertions) > POLICY_LIMITS["max_assertions_per_field"]:
            issues.append(
                _issue(
                    "error",
                    "ASSERTION_LIMIT_EXCEEDED",
                    f'Field "{entry.field_id}" exceeds '
                    f'{POLICY_LIMITS["max_assertions_per_field"]} assertions.',
                    "fact",
                    entry.field_id,
                )
            )

        if entry.state is FactState.MISSING and len(entry.assertions) != 0:
            issues.append(
                _issue(
                    "error",
                    "MISSING_WITH_ASSERTIONS",
                    f'Field "{entry.field_id}" is marked MISSING but still carries '
                    f"{len(entry.assertions)} assertion(s).",
                    "fact",
                    entry.field_id,
                    "Clear assertions for MISSING facts or switch state to "
                    "KNOWN/CONFLICTING.",
                )
            )

        if entry.state is FactState.KNOWN and len(entry.assertions) != 1:
            issues.append(
                _issue(
                    "error",
                    "KNOWN_ASSERTION_COUNT_INVALID",
                    f'Field "{entry.field_id}" is marked KNOWN and must have exactly '
                    f"1 assertion (found {len(entry.assertions)}).",
                    "fact",
                    entry.field_id,
                )
            )

        if entry.state is FactState.CONFLICTING:
            if len(entry.assertions) < 2:
                issues.append(
                    _issue(
                        "error",
                        "CONFLICTING_NEEDS_MULTIPLE",
                        f'Field "{entry.field_id}" is marked CONFLICTING and must '
                        f"contain at least 2 assertions (found "
                        f"{len(entry.assertions)}).",
                        "fact",
                        entry.field_id,
                    )
                )
            else:
                issues.append(
                    _issue(
                        "warning",
                        "FACT_CONFLICTING_PRESERVED",
                        f'Field "{entry.field_id}" preserves '
                        f"{len(entry.assertions)} conflicting assertions for future "
                        "Z3 contradiction analysis.",
                        "fact",
                        entry.field_id,
                    )
                )

        for assertion in entry.assertions:
            trimmed = assertion.value.strip()
            if not trimmed:
                issues.append(
                    _issue(
                        "error",
                        "ASSERTION_VALUE_MALFORMED",
                        f'Assertion "{assertion.id}" for "{field.id}" is empty.',
                        "assertion",
                        assertion.id,
                        "Supply an explicit value or mark the fact as MISSING.",
                    )
                )
                continue

            if field.type is PolicyFieldType.BOOLEAN:
                if trimmed not in ("true", "false"):
                    issues.append(
                        _issue(
                            "error",
                            "ASSERTION_VALUE_MALFORMED",
                            f'Assertion "{assertion.value}" for Boolean field '
                            f'"{field.id}" must be "true" or "false".',
                            "assertion",
                            assertion.id,
                        )
                    )
            elif field.type is PolicyFieldType.INTEGER:
                if not is_exact_integer_string(trimmed):
                    issues.append(
                        _issue(
                            "error",
                            "ASSERTION_VALUE_MALFORMED",
                            f'Assertion "{assertion.value}" for integer field '
                            f'"{field.id}" is not an exact integer string.',
                            "assertion",
                            assertion.id,
                        )
                    )
                else:
                    _check_numeric_bounds_warning(
                        field, trimmed, assertion.id, issues
                    )
            elif field.type is PolicyFieldType.DECIMAL:
                if not is_exact_decimal_string(trimmed):
                    issues.append(
                        _issue(
                            "error",
                            "ASSERTION_VALUE_MALFORMED",
                            f'Assertion "{assertion.value}" for decimal field '
                            f'"{field.id}" is not an exact decimal string.',
                            "assertion",
                            assertion.id,
                        )
                    )
                else:
                    _check_numeric_bounds_warning(
                        field, trimmed, assertion.id, issues
                    )
            elif field.type is PolicyFieldType.ENUM:
                if trimmed not in (field.enum_values or []):
                    issues.append(
                        _issue(
                            "error",
                            "ASSERTION_VALUE_MALFORMED",
                            f'Assertion "{assertion.value}" is not an allowed '
                            f'enumeration value for "{field.id}".',
                            "assertion",
                            assertion.id,
                        )
                    )

    return build_validation_report(issues)


def _check_numeric_bounds_warning(
    field: PolicyField,
    value: str,
    assertion_id: str,
    issues: list[ValidationIssue],
) -> None:
    if field.min:
        comparison = compare_exact_decimals(value, field.min)
        if comparison is not None and comparison < 0:
            issues.append(
                _issue(
                    "warning",
                    "ASSERTION_OUT_OF_DOMAIN",
                    f'Assertion "{value}" is below declared minimum ({field.min}) '
                    f'for "{field.id}".',
                    "assertion",
                    assertion_id,
                )
            )
    if field.max:
        comparison = compare_exact_decimals(value, field.max)
        if comparison is not None and comparison > 0:
            issues.append(
                _issue(
                    "warning",
                    "ASSERTION_OUT_OF_DOMAIN",
                    f'Assertion "{value}" exceeds declared maximum ({field.max}) '
                    f'for "{field.id}".',
                    "assertion",
                    assertion_id,
                )
            )
