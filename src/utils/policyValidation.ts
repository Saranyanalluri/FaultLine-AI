import {
  ApplicantCase,
  ExpressionNode,
  POLICY_LIMITS,
  POLICY_SCHEMA_VERSION,
  PolicyDocument,
  PolicyField,
  ValidationIssue,
  ValidationReport,
} from '../types';
import {
  compareExactDecimals,
  countExpressionNodes,
  getCompatibleOperators,
  getExpressionDepth,
  isExactDecimalString,
  isExactIntegerString,
} from './policyAst';

const IDENTIFIER_REGEX = /^[a-z][a-z0-9_]{1,47}$/;
const POLICY_ID_REGEX = /^[a-z][a-z0-9_-]{2,63}$/;

export const STRUCTURAL_VALID_LABEL =
  'Structure valid — formal verification not performed.';

export function buildValidationReport(issues: readonly ValidationIssue[]): ValidationReport {
  const errorCount = issues.filter((issue) => issue.severity === 'error').length;
  const warningCount = issues.filter((issue) => issue.severity === 'warning').length;
  const valid = errorCount === 0;
  return {
    valid,
    errorCount,
    warningCount,
    statusLabel: valid
      ? STRUCTURAL_VALID_LABEL
      : `Structural issues detected (${errorCount} error${errorCount === 1 ? '' : 's'})`,
    issues,
  };
}

/**
 * Deterministic frontend structural validation for a PolicyDocument.
 * Does NOT perform Z3 satisfiability checks or determine logical consistency.
 */
export function validatePolicyStructure(policy: PolicyDocument): ValidationReport {
  const issues: ValidationIssue[] = [];

  if (!policy.title.trim()) {
    issues.push({
      severity: 'error',
      code: 'POLICY_TITLE_MISSING',
      message: 'Policy title is required.',
      targetKind: 'policy',
      targetId: policy.policyId,
      suggestion: 'Provide a descriptive title for the policy.',
    });
  }

  if (!POLICY_ID_REGEX.test(policy.policyId.trim())) {
    issues.push({
      severity: 'error',
      code: 'POLICY_ID_INVALID',
      message: `Policy identifier "${policy.policyId}" must match lowercase letters, digits, hyphens, or underscores (3–64 chars, starting with a letter).`,
      targetKind: 'policy',
      targetId: policy.policyId,
    });
  }

  if (policy.schemaVersion !== POLICY_SCHEMA_VERSION) {
    issues.push({
      severity: 'error',
      code: 'SCHEMA_VERSION_UNSUPPORTED',
      message: `Unsupported schema version "${policy.schemaVersion}". Expected "${POLICY_SCHEMA_VERSION}".`,
      targetKind: 'policy',
    });
  }

  if (policy.fields.length === 0) {
    issues.push({
      severity: 'error',
      code: 'POLICY_NO_FIELDS',
      message: 'Policy must define at least one applicant field.',
      targetKind: 'policy',
      suggestion: 'Add a Boolean, Integer, Decimal, or Enumeration field in the schema editor.',
    });
  }

  if (policy.fields.length > POLICY_LIMITS.maxFields) {
    issues.push({
      severity: 'error',
      code: 'POLICY_TOO_MANY_FIELDS',
      message: `Field count (${policy.fields.length}) exceeds the limit of ${POLICY_LIMITS.maxFields}.`,
      targetKind: 'policy',
    });
  }

  const fieldMap = new Map<string, PolicyField>();
  const duplicateIds = new Set<string>();

  for (const field of policy.fields) {
    if (!IDENTIFIER_REGEX.test(field.id)) {
      issues.push({
        severity: 'error',
        code: 'FIELD_ID_INVALID',
        message: `Field identifier "${field.id}" must be snake_case starting with a letter (2–48 chars).`,
        targetKind: 'field',
        targetId: field.id,
        suggestion: 'Use lowercase letters, digits, and underscores (e.g., family_income).',
      });
    }

    if (fieldMap.has(field.id)) {
      duplicateIds.add(field.id);
      issues.push({
        severity: 'error',
        code: 'FIELD_ID_DUPLICATE',
        message: `Duplicate field identifier "${field.id}". Field identifiers must be unique.`,
        targetKind: 'field',
        targetId: field.id,
        suggestion: 'Rename or remove the duplicate field definition.',
      });
    } else {
      fieldMap.set(field.id, field);
    }

    if (!field.label.trim()) {
      issues.push({
        severity: 'error',
        code: 'FIELD_LABEL_MISSING',
        message: `Field "${field.id}" requires a human-readable label.`,
        targetKind: 'field',
        targetId: field.id,
      });
    }

    if (field.type === 'integer' || field.type === 'decimal') {
      const checkNumber = field.type === 'integer' ? isExactIntegerString : isExactDecimalString;
      if (field.min !== undefined && field.min !== '' && !checkNumber(field.min)) {
        issues.push({
          severity: 'error',
          code: 'FIELD_DOMAIN_INVALID',
          message: `Minimum value "${field.min}" on field "${field.id}" is not a valid ${field.type} literal.`,
          targetKind: 'field',
          targetId: field.id,
        });
      }
      if (field.max !== undefined && field.max !== '' && !checkNumber(field.max)) {
        issues.push({
          severity: 'error',
          code: 'FIELD_DOMAIN_INVALID',
          message: `Maximum value "${field.max}" on field "${field.id}" is not a valid ${field.type} literal.`,
          targetKind: 'field',
          targetId: field.id,
        });
      }
      if (field.min && field.max) {
        const cmp = compareExactDecimals(field.min, field.max);
        if (cmp !== null && cmp > 0) {
          issues.push({
            severity: 'error',
            code: 'FIELD_DOMAIN_RANGE_INVALID',
            message: `Minimum (${field.min}) exceeds maximum (${field.max}) on field "${field.id}".`,
            targetKind: 'field',
            targetId: field.id,
            suggestion: 'Ensure minimum is less than or equal to maximum.',
          });
        }
      }
    }

    if (field.type === 'enum') {
      const values = field.enumValues ?? [];
      if (values.length === 0) {
        issues.push({
          severity: 'error',
          code: 'ENUM_VALUES_EMPTY',
          message: `Enumeration field "${field.id}" must declare at least one allowed value.`,
          targetKind: 'field',
          targetId: field.id,
        });
      } else if (new Set(values).size !== values.length) {
        issues.push({
          severity: 'error',
          code: 'ENUM_VALUES_DUPLICATE',
          message: `Enumeration field "${field.id}" contains duplicate values.`,
          targetKind: 'field',
          targetId: field.id,
        });
      } else if (values.some((val) => !val.trim())) {
        issues.push({
          severity: 'error',
          code: 'ENUM_VALUE_BLANK',
          message: `Enumeration field "${field.id}" contains a blank value.`,
          targetKind: 'field',
          targetId: field.id,
        });
      }
    }
  }

  const totalNodes = countExpressionNodes(policy.expression);
  if (totalNodes > POLICY_LIMITS.maxAstNodes) {
    issues.push({
      severity: 'error',
      code: 'AST_NODE_LIMIT_EXCEEDED',
      message: `Expression contains ${totalNodes} nodes, exceeding the maximum limit of ${POLICY_LIMITS.maxAstNodes}.`,
      targetKind: 'node',
      targetId: policy.expression.id,
      suggestion: 'Simplify or split nested conditions before exporting.',
    });
  }

  const depth = getExpressionDepth(policy.expression);
  if (depth > POLICY_LIMITS.maxAstDepth) {
    issues.push({
      severity: 'error',
      code: 'AST_DEPTH_LIMIT_EXCEEDED',
      message: `Expression nesting depth (${depth}) exceeds the maximum limit of ${POLICY_LIMITS.maxAstDepth}.`,
      targetKind: 'node',
      targetId: policy.expression.id,
      suggestion: 'Flatten unnecessary nested groups.',
    });
  }

  const seenNodeIds = new Set<string>();
  validateExpressionNode(policy.expression, fieldMap, seenNodeIds, issues);

  return buildValidationReport(issues);
}

function validateExpressionNode(
  node: ExpressionNode,
  fieldMap: Map<string, PolicyField>,
  seenNodeIds: Set<string>,
  issues: ValidationIssue[],
): void {
  if (!node.id.trim()) {
    issues.push({
      severity: 'error',
      code: 'NODE_ID_MISSING',
      message: 'An expression node is missing a stable identifier.',
      targetKind: 'node',
    });
  } else if (seenNodeIds.has(node.id)) {
    issues.push({
      severity: 'error',
      code: 'NODE_ID_DUPLICATE',
      message: `Duplicate expression node identifier "${node.id}".`,
      targetKind: 'node',
      targetId: node.id,
    });
  } else {
    seenNodeIds.add(node.id);
  }

  if (node.kind === 'group') {
    if (node.operator !== 'AND' && node.operator !== 'OR') {
      issues.push({
        severity: 'error',
        code: 'OPERATOR_UNSUPPORTED',
        message: `Unsupported logical group operator "${String(node.operator)}".`,
        targetKind: 'node',
        targetId: node.id,
      });
    }
    if (node.children.length < 2) {
      issues.push({
        severity: 'error',
        code: 'GROUP_ARITY_INVALID',
        message: `${node.operator} group requires at least 2 child expressions (found ${node.children.length}).`,
        targetKind: 'node',
        targetId: node.id,
        suggestion: 'Add another condition or unwrap the group.',
      });
    }
    for (const child of node.children) {
      validateExpressionNode(child, fieldMap, seenNodeIds, issues);
    }
    return;
  }

  if (node.kind === 'not') {
    if (!node.child || typeof node.child !== 'object') {
      issues.push({
        severity: 'error',
        code: 'NOT_ARITY_INVALID',
        message: 'NOT operator must contain exactly 1 child expression.',
        targetKind: 'node',
        targetId: node.id,
      });
      return;
    }
    validateExpressionNode(node.child, fieldMap, seenNodeIds, issues);
    return;
  }

  const field = fieldMap.get(node.fieldId);
  if (!field) {
    issues.push({
      severity: 'error',
      code: 'FIELD_REFERENCE_MISSING',
      message: `Condition references unknown field "${node.fieldId}".`,
      targetKind: 'node',
      targetId: node.id,
      suggestion: 'Select an existing field or define it in the Field Schema Editor.',
    });
    return;
  }

  if (node.kind === 'boolean_predicate') {
    if (field.type !== 'boolean') {
      issues.push({
        severity: 'error',
        code: 'OPERATOR_TYPE_MISMATCH',
        message: `Boolean predicate targets non-Boolean field "${field.id}" (${field.type}).`,
        targetKind: 'node',
        targetId: node.id,
        suggestion: 'Use a comparison condition compatible with the field type.',
      });
    }
    return;
  }

  if (node.kind === 'comparison') {
    const allowedOps = getCompatibleOperators(field.type);
    if (!allowedOps.includes(node.operator)) {
      issues.push({
        severity: 'error',
        code: 'OPERATOR_TYPE_MISMATCH',
        message: `Operator "${node.operator}" is not compatible with ${field.type} field "${field.id}".`,
        targetKind: 'node',
        targetId: node.id,
        suggestion: `Allowed operators for ${field.type}: ${allowedOps.join(', ')}.`,
      });
    }

    if (field.type === 'integer') {
      if (node.value.kind !== 'integer') {
        issues.push({
          severity: 'error',
          code: 'LITERAL_TYPE_MISMATCH',
          message: `Condition on integer field "${field.id}" must use an integer literal.`,
          targetKind: 'node',
          targetId: node.id,
        });
      } else if (!node.value.raw.trim()) {
        issues.push({
          severity: 'error',
          code: 'COMPARISON_VALUE_MISSING',
          message: `Condition on "${field.id}" is missing a comparison value.`,
          targetKind: 'node',
          targetId: node.id,
        });
      } else if (!isExactIntegerString(node.value.raw)) {
        issues.push({
          severity: 'error',
          code: 'NUMERIC_LITERAL_INVALID',
          message: `Comparison value "${node.value.raw}" on integer field "${field.id}" is not an exact integer string.`,
          targetKind: 'node',
          targetId: node.id,
        });
      }
    } else if (field.type === 'decimal') {
      if (node.value.kind !== 'decimal') {
        issues.push({
          severity: 'error',
          code: 'LITERAL_TYPE_MISMATCH',
          message: `Condition on decimal field "${field.id}" must use a decimal literal.`,
          targetKind: 'node',
          targetId: node.id,
        });
      } else if (!node.value.raw.trim()) {
        issues.push({
          severity: 'error',
          code: 'COMPARISON_VALUE_MISSING',
          message: `Condition on "${field.id}" is missing a comparison value.`,
          targetKind: 'node',
          targetId: node.id,
        });
      } else if (!isExactDecimalString(node.value.raw)) {
        issues.push({
          severity: 'error',
          code: 'NUMERIC_LITERAL_INVALID',
          message: `Comparison value "${node.value.raw}" on decimal field "${field.id}" is not an exact decimal string.`,
          targetKind: 'node',
          targetId: node.id,
        });
      }
    } else if (field.type === 'enum') {
      if (node.value.kind !== 'enum' || !node.value.value.trim()) {
        issues.push({
          severity: 'error',
          code: 'COMPARISON_VALUE_MISSING',
          message: `Condition on enumeration field "${field.id}" is missing a selected value.`,
          targetKind: 'node',
          targetId: node.id,
        });
      } else if (!(field.enumValues ?? []).includes(node.value.value)) {
        issues.push({
          severity: 'error',
          code: 'ENUM_VALUE_INVALID',
          message: `Value "${node.value.value}" is not declared in field "${field.id}" enumValues.`,
          targetKind: 'node',
          targetId: node.id,
        });
      }
    } else if (field.type === 'boolean' && node.value.kind !== 'boolean') {
      issues.push({
        severity: 'error',
        code: 'LITERAL_TYPE_MISMATCH',
        message: `Condition on Boolean field "${field.id}" must use a Boolean literal.`,
        targetKind: 'node',
        targetId: node.id,
      });
    }
  } else {
    issues.push({
      severity: 'error',
      code: 'NODE_KIND_UNSUPPORTED',
      message: `Unsupported expression node kind "${String((node as { kind?: unknown }).kind)}".`,
      targetKind: 'node',
    });
  }
}

/**
 * Deterministic structural validation for ApplicantCase facts.
 * Intentionally allows structurally valid CONFLICTING assertions to pass so
 * they can be submitted to the future Z3 solver for formal contradiction analysis.
 */
export function validateApplicantCase(
  policy: PolicyDocument,
  applicantCase: ApplicantCase,
): ValidationReport {
  const issues: ValidationIssue[] = [];
  const fieldMap = new Map<string, PolicyField>();
  for (const field of policy.fields) {
    fieldMap.set(field.id, field);
  }

  const seenFields = new Set<string>();
  for (const entry of applicantCase.facts) {
    const field = fieldMap.get(entry.fieldId);
    if (!field) {
      issues.push({
        severity: 'error',
        code: 'APPLICANT_FIELD_UNKNOWN',
        message: `Applicant fact references unknown field "${entry.fieldId}".`,
        targetKind: 'fact',
        targetId: entry.fieldId,
        suggestion: 'Remove the unknown field or restore it in the policy schema.',
      });
      continue;
    }

    if (seenFields.has(entry.fieldId)) {
      issues.push({
        severity: 'error',
        code: 'APPLICANT_FIELD_DUPLICATE',
        message: `Duplicate applicant fact entry for "${entry.fieldId}".`,
        targetKind: 'fact',
        targetId: entry.fieldId,
      });
      continue;
    }
    seenFields.add(entry.fieldId);

    if (entry.assertions.length > POLICY_LIMITS.maxAssertionsPerField) {
      issues.push({
        severity: 'error',
        code: 'ASSERTION_LIMIT_EXCEEDED',
        message: `Field "${entry.fieldId}" exceeds ${POLICY_LIMITS.maxAssertionsPerField} assertions.`,
        targetKind: 'fact',
        targetId: entry.fieldId,
      });
    }

    if (entry.state === 'MISSING' && entry.assertions.length !== 0) {
      issues.push({
        severity: 'error',
        code: 'MISSING_WITH_ASSERTIONS',
        message: `Field "${entry.fieldId}" is marked MISSING but still carries ${entry.assertions.length} assertion(s).`,
        targetKind: 'fact',
        targetId: entry.fieldId,
        suggestion: 'Clear assertions for MISSING facts or switch state to KNOWN/CONFLICTING.',
      });
    }

    if (entry.state === 'KNOWN' && entry.assertions.length !== 1) {
      issues.push({
        severity: 'error',
        code: 'KNOWN_ASSERTION_COUNT_INVALID',
        message: `Field "${entry.fieldId}" is marked KNOWN and must have exactly 1 assertion (found ${entry.assertions.length}).`,
        targetKind: 'fact',
        targetId: entry.fieldId,
      });
    }

    if (entry.state === 'CONFLICTING') {
      if (entry.assertions.length < 2) {
        issues.push({
          severity: 'error',
          code: 'CONFLICTING_NEEDS_MULTIPLE',
          message: `Field "${entry.fieldId}" is marked CONFLICTING and must contain at least 2 assertions.`,
          targetKind: 'fact',
          targetId: entry.fieldId,
        });
      } else {
        issues.push({
          severity: 'warning',
          code: 'FACT_CONFLICTING_PRESERVED',
          message: `Field "${entry.fieldId}" preserves ${entry.assertions.length} conflicting assertions for future Z3 contradiction analysis.`,
          targetKind: 'fact',
          targetId: entry.fieldId,
        });
      }
    }

    for (const assertion of entry.assertions) {
      const trimmed = assertion.value.trim();
      if (!trimmed) {
        issues.push({
          severity: 'error',
          code: 'ASSERTION_VALUE_MALFORMED',
          message: `Assertion "${assertion.id}" for "${field.id}" is empty.`,
          targetKind: 'assertion',
          targetId: assertion.id,
          suggestion: 'Supply an explicit value or mark the fact as MISSING.',
        });
        continue;
      }

      if (field.type === 'boolean') {
        if (trimmed !== 'true' && trimmed !== 'false') {
          issues.push({
            severity: 'error',
            code: 'ASSERTION_VALUE_MALFORMED',
            message: `Assertion "${assertion.value}" for Boolean field "${field.id}" must be "true" or "false".`,
            targetKind: 'assertion',
            targetId: assertion.id,
          });
        }
      } else if (field.type === 'integer') {
        if (!isExactIntegerString(trimmed)) {
          issues.push({
            severity: 'error',
            code: 'ASSERTION_VALUE_MALFORMED',
            message: `Assertion "${assertion.value}" for integer field "${field.id}" is not an exact integer string.`,
            targetKind: 'assertion',
            targetId: assertion.id,
          });
        } else {
          checkNumericBoundsWarning(field, trimmed, assertion.id, issues);
        }
      } else if (field.type === 'decimal') {
        if (!isExactDecimalString(trimmed)) {
          issues.push({
            severity: 'error',
            code: 'ASSERTION_VALUE_MALFORMED',
            message: `Assertion "${assertion.value}" for decimal field "${field.id}" is not an exact decimal string.`,
            targetKind: 'assertion',
            targetId: assertion.id,
          });
        } else {
          checkNumericBoundsWarning(field, trimmed, assertion.id, issues);
        }
      } else if (field.type === 'enum') {
        if (!(field.enumValues ?? []).includes(trimmed)) {
          issues.push({
            severity: 'error',
            code: 'ASSERTION_VALUE_MALFORMED',
            message: `Assertion "${assertion.value}" is not an allowed enumeration value for "${field.id}".`,
            targetKind: 'assertion',
            targetId: assertion.id,
          });
        }
      }
    }
  }

  return buildValidationReport(issues);
}

function checkNumericBoundsWarning(
  field: PolicyField,
  value: string,
  assertionId: string,
  issues: ValidationIssue[],
): void {
  if (field.min) {
    const cmp = compareExactDecimals(value, field.min);
    if (cmp !== null && cmp < 0) {
      issues.push({
        severity: 'warning',
        code: 'ASSERTION_OUT_OF_DOMAIN',
        message: `Assertion "${value}" is below declared minimum (${field.min}) for "${field.id}".`,
        targetKind: 'assertion',
        targetId: assertionId,
      });
    }
  }
  if (field.max) {
    const cmp = compareExactDecimals(value, field.max);
    if (cmp !== null && cmp > 0) {
      issues.push({
        severity: 'warning',
        code: 'ASSERTION_OUT_OF_DOMAIN',
        message: `Assertion "${value}" exceeds declared maximum (${field.max}) for "${field.id}".`,
        targetKind: 'assertion',
        targetId: assertionId,
      });
    }
  }
}
