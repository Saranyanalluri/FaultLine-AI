import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleSlash,
  XCircle,
} from 'lucide-react';
import { Card, StatusBadge } from '../../../components/ui';
import {
  ExpressionNode,
  PolicyDocument,
  RuleNodeEvaluationStatus,
} from '../../../types';
import { SemanticTone } from '../../../utils';

export interface RuleEvaluationTreeProps {
  policy: PolicyDocument;
  witnessNodeEvaluations?: {
    witnessId: string;
    witnessLabel: string;
    origin: 'handcrafted_illustrative' | 'solver_generated';
    statuses: Record<string, RuleNodeEvaluationStatus>;
  };
}

const OPERATOR_LABELS: Record<string, string> = {
  eq: '=',
  neq: '≠',
  gt: '>',
  gte: '≥',
  lt: '<',
  lte: '≤',
};

function getNodeStatusMeta(status: RuleNodeEvaluationStatus): {
  tone: SemanticTone;
  icon: typeof CheckCircle2;
} {
  switch (status) {
    case 'SATISFIED':
      return { tone: 'verified', icon: CheckCircle2 };
    case 'VIOLATED':
      return { tone: 'failure', icon: XCircle };
    case 'UNRESOLVED':
      return { tone: 'uncertainty', icon: AlertTriangle };
    default:
      return { tone: 'neutral', icon: CircleSlash };
  }
}

function TreeNodeRow({
  node,
  fieldLabels,
  statuses,
  depth,
}: {
  node: ExpressionNode;
  fieldLabels: Map<string, string>;
  statuses: Record<string, RuleNodeEvaluationStatus>;
  depth: number;
}) {
  const [expanded, setExpanded] = useState(true);
  const status: RuleNodeEvaluationStatus = statuses[node.id] ?? 'NOT_EVALUATED';
  const meta = getNodeStatusMeta(status);
  const Icon = meta.icon;

  let summary = '';
  if (node.kind === 'group') {
    summary = `${node.operator} (${node.children.length} clauses)`;
  } else if (node.kind === 'not') {
    summary = 'NOT';
  } else if (node.kind === 'comparison') {
    const fieldName = fieldLabels.get(node.fieldId) ?? node.fieldId;
    const op = OPERATOR_LABELS[node.operator] ?? node.operator;
    const val =
      node.value.kind === 'integer' || node.value.kind === 'decimal'
        ? node.value.raw
        : String(node.value.value);
    summary = `${fieldName} ${op} ${val}`;
  } else {
    const fieldName = fieldLabels.get(node.fieldId) ?? node.fieldId;
    summary = `${fieldName} is ${node.expected ? 'true' : 'false'}`;
  }

  const hasChildren = node.kind === 'group' || node.kind === 'not';

  return (
    <div className="space-y-1.5">
      <div
        className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[#252C38] bg-[#090B10] px-3 py-2"
        style={{ marginLeft: depth > 0 ? `${Math.min(depth * 18, 72)}px` : undefined }}
      >
        <div className="flex items-center gap-2 min-w-0">
          {hasChildren ? (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
              aria-label={`${expanded ? 'Collapse' : 'Expand'} ${summary}`}
              className="rounded p-0.5 text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
            >
              {expanded ? (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          ) : (
            <span className="w-4 shrink-0" aria-hidden="true" />
          )}
          <span className="font-mono text-xs text-[#F1F5F9] break-words">{summary}</span>
          <span className="font-mono text-[10px] text-[#8294AD]">{node.id}</span>
        </div>
        <StatusBadge
          tone={meta.tone}
          label={status}
          icon={<Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
          mono
        />
      </div>

      {expanded && node.kind === 'group' && (
        <div className="space-y-1.5">
          {node.children.map((child) => (
            <TreeNodeRow
              key={child.id}
              node={child}
              fieldLabels={fieldLabels}
              statuses={statuses}
              depth={depth + 1}
            />
          ))}
        </div>
      )}

      {expanded && node.kind === 'not' && (
        <TreeNodeRow
          node={node.child}
          fieldLabels={fieldLabels}
          statuses={statuses}
          depth={depth + 1}
        />
      )}
    </div>
  );
}

export function RuleEvaluationTree({
  policy,
  witnessNodeEvaluations,
}: RuleEvaluationTreeProps) {
  const fieldLabels = new Map(policy.fields.map((f) => [f.id, f.label]));

  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h3 className="font-display text-base font-semibold text-[#F1F5F9]">
            Rule Evaluation Tree
          </h3>
          <p className="text-xs text-[#94A3B8]">
            Displays canonical policy AST clauses. Clause satisfaction states are only meaningful
            relative to a specific witness assignment.
          </p>
        </div>
        {witnessNodeEvaluations ? (
          <StatusBadge
            tone={
              witnessNodeEvaluations.origin === 'handcrafted_illustrative'
                ? 'uncertainty'
                : 'verified'
            }
            label={
              witnessNodeEvaluations.origin === 'handcrafted_illustrative'
                ? 'Scoped to handcrafted witness'
                : 'Scoped to solver witness'
            }
          />
        ) : (
          <StatusBadge tone="neutral" label="NOT_EVALUATED" mono />
        )}
      </div>

      {witnessNodeEvaluations ? (
        <div className="rounded-[6px] border border-[#252C38] bg-[#171C26] px-3 py-2 text-xs text-[#CBD5E1]">
          Showing clause statuses scoped strictly to:{' '}
          <span className="font-medium text-[#F1F5F9]">
            {witnessNodeEvaluations.witnessLabel}
          </span>
          . These do not replace formal dual-query verification.
        </div>
      ) : (
        <div className="rounded-[6px] border border-[#252C38] bg-[#171C26] px-3 py-2 text-xs text-[#94A3B8]">
          No witness-scoped clause evaluations are recorded for this case. Nodes remain
          NOT_EVALUATED.
        </div>
      )}

      <TreeNodeRow
        node={policy.expression}
        fieldLabels={fieldLabels}
        statuses={witnessNodeEvaluations?.statuses ?? {}}
        depth={0}
      />
    </Card>
  );
}
