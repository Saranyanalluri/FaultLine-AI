import {
  ApplicantCase,
  ComparisonOperator,
  ExpressionNode,
  PolicyDocument,
  PolicyField,
} from '../types';
import { formatExactValueWithUnit } from './policyAst';

const OPERATOR_PROSE: Record<ComparisonOperator, string> = {
  eq: 'must equal',
  neq: 'must not equal',
  gt: 'must be strictly greater than',
  gte: 'must be at least',
  lt: 'must be strictly less than',
  lte: 'must not exceed',
};

function renderLeaf(
  node: Extract<ExpressionNode, { kind: 'comparison' | 'boolean_predicate' }>,
  fieldMap: Map<string, PolicyField>,
): string {
  const field = fieldMap.get(node.fieldId);
  const label = field?.label ?? `[unknown field: ${node.fieldId}]`;

  if (node.kind === 'boolean_predicate') {
    return `${label} must be ${node.expected ? 'true' : 'false'}`;
  }

  let valueText = '';
  if (node.value.kind === 'boolean') {
    valueText = node.value.value ? 'true' : 'false';
  } else if (node.value.kind === 'enum') {
    valueText = `"${node.value.value || 'unset'}"`;
  } else {
    valueText = formatExactValueWithUnit(node.value.raw || 'unset', field?.unit);
  }

  return `${label} ${OPERATOR_PROSE[node.operator]} ${valueText}`;
}

function renderNodeProse(
  node: ExpressionNode,
  fieldMap: Map<string, PolicyField>,
  depth = 0,
): string {
  if (node.kind === 'boolean_predicate' || node.kind === 'comparison') {
    return renderLeaf(node, fieldMap);
  }

  if (node.kind === 'not') {
    const inner = renderNodeProse(node.child, fieldMap, depth + 1);
    return `NOT (${inner})`;
  }

  if (node.children.length === 0) {
    return `(${node.operator}: empty group)`;
  }

  const connector = node.operator === 'AND' ? ' AND ' : ' OR ';
  const rendered = node.children.map((child) => {
    const text = renderNodeProse(child, fieldMap, depth + 1);
    return child.kind === 'group' ? `(${text})` : text;
  });

  if (depth === 0 && node.operator === 'AND') {
    return rendered.join(';\n  AND ');
  }
  return rendered.join(connector);
}

/**
 * Deterministic natural-language policy renderer directly from canonical AST.
 * Preserves inclusive vs. exclusive bounds, AND/OR, NOT, nested grouping, units,
 * Boolean predicates, and enumeration values without simplifying semantics.
 */
export function renderPolicyNaturalLanguage(policy: PolicyDocument): string {
  const fieldMap = new Map<string, PolicyField>(policy.fields.map((field) => [field.id, field]));
  const body = renderNodeProse(policy.expression, fieldMap, 0);
  return `An applicant satisfies "${policy.title}" (policy ${policy.policyId}, v${policy.policyVersion}) if and only if:\n  ${body}.`;
}

/**
 * Deterministic natural-language applicant fact description preserving MISSING
 * and CONFLICTING states without substituting defaults.
 */
export function renderApplicantCaseNaturalLanguage(
  policy: PolicyDocument,
  applicantCase: ApplicantCase,
): string {
  const fieldMap = new Map<string, PolicyField>(policy.fields.map((field) => [field.id, field]));
  const entryMap = new Map(applicantCase.facts.map((entry) => [entry.fieldId, entry]));

  const lines: string[] = [
    `Applicant case "${applicantCase.label}" (${applicantCase.caseId}):`,
  ];

  for (const field of policy.fields) {
    const entry = entryMap.get(field.id);
    if (!entry || entry.state === 'MISSING') {
      lines.push(`- ${field.label}: unavailable / not supplied (MISSING).`);
      continue;
    }

    if (entry.state === 'KNOWN') {
      const assertion = entry.assertions[0];
      if (!assertion) {
        lines.push(`- ${field.label}: marked KNOWN with no asserted value (malformed).`);
        continue;
      }
      const formatted =
        field.type === 'boolean' || field.type === 'enum'
          ? assertion.value
          : formatExactValueWithUnit(assertion.value, field.unit);
      const source = assertion.sourceLabel ? ` [source: ${assertion.sourceLabel}]` : '';
      lines.push(`- ${field.label}: ${formatted} (KNOWN)${source}.`);
      continue;
    }

    const statements = entry.assertions.map((assertion, idx) => {
      const formatted =
        field.type === 'boolean' || field.type === 'enum'
          ? assertion.value
          : formatExactValueWithUnit(assertion.value, field.unit);
      const source = assertion.sourceLabel ? assertion.sourceLabel : `source ${idx + 1}`;
      return `${source} asserts ${formatted}`;
    });
    lines.push(
      `- ${field.label}: CONFLICTING assertions — ${statements.join('; ')}.`,
    );
  }

  for (const entry of applicantCase.facts) {
    if (!fieldMap.has(entry.fieldId)) {
      lines.push(`- Unknown field "${entry.fieldId}": ${entry.state} (not in policy schema).`);
    }
  }

  return lines.join('\n');
}
