import {
  ComparisonOperator,
  ExpressionNode,
  GroupExpressionNode,
  LogicalGroupOperator,
  PolicyField,
  PolicyFieldType,
  PolicyLiteral,
} from '../types';

let idSequence = 0;

export function createStableNodeId(prefix = 'node'): string {
  idSequence += 1;
  return `${prefix}_${Date.now().toString(36)}_${idSequence.toString(36)}`;
}

export const COMPARISON_OPERATOR_SYMBOLS: Record<ComparisonOperator, string> = {
  eq: '=',
  neq: '≠',
  gt: '>',
  gte: '≥',
  lt: '<',
  lte: '≤',
};

export const COMPARISON_OPERATOR_LABELS: Record<ComparisonOperator, string> = {
  eq: 'Equal to (=)',
  neq: 'Not equal to (≠)',
  gt: 'Greater than (>)',
  gte: 'Greater than or equal to (≥)',
  lt: 'Less than (<)',
  lte: 'Less than or equal to (≤)',
};

export function getCompatibleOperators(fieldType: PolicyFieldType): readonly ComparisonOperator[] {
  switch (fieldType) {
    case 'boolean':
    case 'enum':
      return ['eq', 'neq'];
    case 'integer':
    case 'decimal':
      return ['eq', 'neq', 'gt', 'gte', 'lt', 'lte'];
  }
}

export function createDefaultLiteral(field: PolicyField): PolicyLiteral {
  switch (field.type) {
    case 'boolean':
      return { kind: 'boolean', value: true };
    case 'integer':
      return { kind: 'integer', raw: field.min ?? '0' };
    case 'decimal':
      return { kind: 'decimal', raw: field.min ?? '0.0' };
    case 'enum':
      return { kind: 'enum', value: field.enumValues?.[0] ?? '' };
  }
}

export function createConditionForField(field: PolicyField, id?: string): ExpressionNode {
  const nodeId = id ?? createStableNodeId('cond');
  if (field.type === 'boolean') {
    return {
      id: nodeId,
      kind: 'boolean_predicate',
      fieldId: field.id,
      expected: true,
    };
  }
  return {
    id: nodeId,
    kind: 'comparison',
    fieldId: field.id,
    operator: field.type === 'enum' ? 'eq' : 'gte',
    value: createDefaultLiteral(field),
  };
}

export function createGroupNode(
  operator: LogicalGroupOperator,
  children: readonly ExpressionNode[],
  id?: string,
): GroupExpressionNode {
  return {
    id: id ?? createStableNodeId('grp'),
    kind: 'group',
    operator,
    children,
  };
}

export function cloneNodeWithNewIds(node: ExpressionNode): ExpressionNode {
  if (node.kind === 'group') {
    return {
      ...node,
      id: createStableNodeId('grp'),
      children: node.children.map(cloneNodeWithNewIds),
    };
  }
  if (node.kind === 'not') {
    return {
      ...node,
      id: createStableNodeId('not'),
      child: cloneNodeWithNewIds(node.child),
    };
  }
  if (node.kind === 'comparison') {
    return {
      ...node,
      id: createStableNodeId('cond'),
      value: { ...node.value },
    };
  }
  return {
    ...node,
    id: createStableNodeId('pred'),
  };
}

export function countExpressionNodes(node: ExpressionNode): number {
  if (node.kind === 'group') {
    return 1 + node.children.reduce((acc, child) => acc + countExpressionNodes(child), 0);
  }
  if (node.kind === 'not') {
    return 1 + countExpressionNodes(node.child);
  }
  return 1;
}

export function countLeafConditions(node: ExpressionNode): number {
  if (node.kind === 'group') {
    return node.children.reduce((acc, child) => acc + countLeafConditions(child), 0);
  }
  if (node.kind === 'not') {
    return countLeafConditions(node.child);
  }
  return 1;
}

export function getExpressionDepth(node: ExpressionNode, currentDepth = 1): number {
  if (node.kind === 'group') {
    if (node.children.length === 0) {
      return currentDepth;
    }
    return Math.max(...node.children.map((child) => getExpressionDepth(child, currentDepth + 1)));
  }
  if (node.kind === 'not') {
    return getExpressionDepth(node.child, currentDepth + 1);
  }
  return currentDepth;
}

export function collectReferencedFieldIds(
  node: ExpressionNode,
  result = new Set<string>(),
): Set<string> {
  if (node.kind === 'group') {
    for (const child of node.children) {
      collectReferencedFieldIds(child, result);
    }
  } else if (node.kind === 'not') {
    collectReferencedFieldIds(node.child, result);
  } else {
    result.add(node.fieldId);
  }
  return result;
}

export function findExpressionNodeById(
  root: ExpressionNode,
  targetId: string,
): ExpressionNode | undefined {
  if (root.id === targetId) {
    return root;
  }
  if (root.kind === 'group') {
    for (const child of root.children) {
      const found = findExpressionNodeById(child, targetId);
      if (found) {
        return found;
      }
    }
  } else if (root.kind === 'not') {
    return findExpressionNodeById(root.child, targetId);
  }
  return undefined;
}

export function updateNodeById(
  root: ExpressionNode,
  targetId: string,
  updater: (node: ExpressionNode) => ExpressionNode,
): ExpressionNode {
  if (root.id === targetId) {
    return updater(root);
  }
  if (root.kind === 'group') {
    return {
      ...root,
      children: root.children.map((child) => updateNodeById(child, targetId, updater)),
    };
  }
  if (root.kind === 'not') {
    return {
      ...root,
      child: updateNodeById(root.child, targetId, updater),
    };
  }
  return root;
}

export function removeNodeById(root: ExpressionNode, targetId: string): ExpressionNode {
  if (root.kind === 'group') {
    return {
      ...root,
      children: root.children
        .filter((child) => child.id !== targetId)
        .map((child) => removeNodeById(child, targetId)),
    };
  }
  if (root.kind === 'not') {
    if (root.child.id === targetId) {
      return root;
    }
    return {
      ...root,
      child: removeNodeById(root.child, targetId),
    };
  }
  return root;
}

export function addChildToGroup(
  root: ExpressionNode,
  groupId: string,
  child: ExpressionNode,
): ExpressionNode {
  return updateNodeById(root, groupId, (node) => {
    if (node.kind !== 'group') {
      return node;
    }
    return {
      ...node,
      children: [...node.children, child],
    };
  });
}

export function duplicateChildInGroup(
  root: ExpressionNode,
  groupId: string,
  childId: string,
): ExpressionNode {
  return updateNodeById(root, groupId, (node) => {
    if (node.kind !== 'group') {
      return node;
    }
    const index = node.children.findIndex((item) => item.id === childId);
    if (index === -1) {
      return node;
    }
    const target = node.children[index];
    if (!target) {
      return node;
    }
    const copy = cloneNodeWithNewIds(target);
    const next = [...node.children];
    next.splice(index + 1, 0, copy);
    return { ...node, children: next };
  });
}

export function moveChildInGroup(
  root: ExpressionNode,
  groupId: string,
  childId: string,
  direction: 'up' | 'down',
): ExpressionNode {
  return updateNodeById(root, groupId, (node) => {
    if (node.kind !== 'group') {
      return node;
    }
    const index = node.children.findIndex((item) => item.id === childId);
    if (index === -1) {
      return node;
    }
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= node.children.length) {
      return node;
    }
    const next = [...node.children];
    const current = next[index];
    const swap = next[targetIndex];
    if (!current || !swap) {
      return node;
    }
    next[index] = swap;
    next[targetIndex] = current;
    return { ...node, children: next };
  });
}

export function removeFieldReferencesFromAst(
  root: ExpressionNode,
  fieldId: string,
): ExpressionNode | null {
  if (root.kind === 'group') {
    const remaining = root.children
      .map((child) => removeFieldReferencesFromAst(child, fieldId))
      .filter((child): child is ExpressionNode => child !== null);
    return { ...root, children: remaining };
  }
  if (root.kind === 'not') {
    const nextChild = removeFieldReferencesFromAst(root.child, fieldId);
    if (!nextChild) {
      return null;
    }
    return { ...root, child: nextChild };
  }
  return root.fieldId === fieldId ? null : root;
}

/**
 * Exact decimal string comparison using BigInt (zero floating-point loss).
 * Returns -1 if a < b, 0 if a === b, 1 if a > b, or null if either is malformed.
 */
const INTEGER_REGEX = /^-?\d+$/;
const DECIMAL_REGEX = /^-?\d+(?:\.\d+)?$/;

export function isExactIntegerString(value: string): boolean {
  return INTEGER_REGEX.test(value.trim());
}

export function isExactDecimalString(value: string): boolean {
  return DECIMAL_REGEX.test(value.trim());
}

export function compareExactDecimals(a: string, b: string): -1 | 0 | 1 | null {
  const ta = a.trim();
  const tb = b.trim();
  if (!DECIMAL_REGEX.test(ta) || !DECIMAL_REGEX.test(tb)) {
    return null;
  }

  const negA = ta.startsWith('-');
  const negB = tb.startsWith('-');
  const absA = negA ? ta.slice(1) : ta;
  const absB = negB ? tb.slice(1) : tb;

  const [intA = '0', fracA = ''] = absA.split('.');
  const [intB = '0', fracB = ''] = absB.split('.');

  const scale = Math.max(fracA.length, fracB.length);
  const scaledA = BigInt(intA + fracA.padEnd(scale, '0'));
  const scaledB = BigInt(intB + fracB.padEnd(scale, '0'));

  const signedA = negA ? -scaledA : scaledA;
  const signedB = negB ? -scaledB : scaledB;

  if (signedA < signedB) {
    return -1;
  }
  if (signedA > signedB) {
    return 1;
  }
  return 0;
}

export function formatExactValueWithUnit(raw: string, unit?: string): string {
  const trimmed = raw.trim();
  if (!unit) {
    return trimmed;
  }
  if (unit.toLowerCase().includes('inr')) {
    const match = trimmed.match(/^(\d+)(\.\d+)?$/);
    if (match) {
      const intPart = match[1] ?? trimmed;
      const fracPart = match[2] ?? '';
      const formattedInt = formatIndianIntegerGrouping(intPart);
      return `₹${formattedInt}${fracPart}`;
    }
    return `${trimmed} ${unit}`;
  }
  return `${trimmed} ${unit}`;
}

function formatIndianIntegerGrouping(digits: string): string {
  if (digits.length <= 3) {
    return digits;
  }
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3);
  return `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${lastThree}`;
}
