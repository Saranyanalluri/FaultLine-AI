import { CheckCircle2, MinusCircle, SlidersHorizontal, CircleDot } from 'lucide-react';
import { Card, StatusBadge } from '../../../components/ui';
import {
  FactDiffStatus,
  MinimizerClauseDiffItem,
  MinimizerFactDiffItem,
} from '../../../types';
import { SemanticTone } from '../../../utils';

export interface FactDiffViewerProps {
  factDiffs: readonly MinimizerFactDiffItem[];
  clauseDiffs: readonly MinimizerClauseDiffItem[];
}

function getFactStatusMeta(status: FactDiffStatus): {
  tone: SemanticTone;
  label: string;
  icon: typeof CheckCircle2;
} {
  switch (status) {
    case 'retained':
      return { tone: 'verified', label: 'Retained', icon: CheckCircle2 };
    case 'removed':
      return { tone: 'failure', label: 'Removed', icon: MinusCircle };
    case 'relaxed':
      return { tone: 'uncertainty', label: 'Relaxed', icon: SlidersHorizontal };
    default:
      return { tone: 'neutral', label: 'Unchanged', icon: CircleDot };
  }
}

export function FactDiffViewer({ factDiffs, clauseDiffs }: FactDiffViewerProps) {
  return (
    <Card padding="md" className="space-y-5">
      <div className="space-y-1">
        <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
          Original vs. Minimized Counterexample Diff
        </h2>
        <p className="text-xs text-[#94A3B8]">
          Exact raw values and states are preserved side-by-side without rounding or implicit
          coercion.
        </p>
      </div>

      <div className="overflow-x-auto rounded-[6px] border border-[#252C38]">
        <table className="w-full min-w-[680px] text-left text-xs">
          <thead className="border-b border-[#252C38] bg-[#171C26] text-[#94A3B8]">
            <tr>
              <th className="px-3.5 py-2.5 font-medium">Fact / Field</th>
              <th className="px-3.5 py-2.5 font-medium">Original</th>
              <th className="px-3.5 py-2.5 font-medium">Minimized</th>
              <th className="px-3.5 py-2.5 font-medium">Diff status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#252C38] bg-[#090B10]">
            {factDiffs.map((diff) => {
              const meta = getFactStatusMeta(diff.status);
              const Icon = meta.icon;
              return (
                <tr
                  key={diff.fieldId}
                  className={
                    diff.status === 'removed'
                      ? 'bg-[#1E1214]/40'
                      : diff.status === 'relaxed'
                        ? 'bg-[#1D180F]/40'
                        : undefined
                  }
                >
                  <td className="px-3.5 py-3">
                    <div className="font-medium text-[#F1F5F9]">{diff.label}</div>
                    <div className="font-mono text-[10px] text-[#8294AD]">{diff.fieldId}</div>
                  </td>
                  <td className="px-3.5 py-3 font-mono text-[#CBD5E1]">
                    <span>{diff.originalValueSummary}</span>
                    {diff.unit && diff.originalState === 'KNOWN' && (
                      <span className="ml-1 text-[11px] text-[#94A3B8]">{diff.unit}</span>
                    )}
                    <div className="text-[10px] text-[#8294AD]">{diff.originalState}</div>
                  </td>
                  <td className="px-3.5 py-3 font-mono text-[#F1F5F9]">
                    <span
                      className={diff.status === 'removed' ? 'line-through text-[#94A3B8]' : ''}
                    >
                      {diff.minimizedValueSummary}
                    </span>
                    {diff.unit && diff.minimizedState === 'KNOWN' && (
                      <span className="ml-1 text-[11px] text-[#94A3B8]">{diff.unit}</span>
                    )}
                    <div className="text-[10px] text-[#8294AD]">{diff.minimizedState}</div>
                  </td>
                  <td className="px-3.5 py-3">
                    <StatusBadge
                      tone={meta.tone}
                      label={meta.label}
                      icon={<Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {clauseDiffs.length > 0 && (
        <div className="space-y-2">
          <div className="font-mono text-[11px] uppercase tracking-wider text-[#94A3B8]">
            Policy Clause Participation
          </div>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {clauseDiffs.map((clause) => (
              <li
                key={clause.nodeId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[#252C38] bg-[#090B10] px-3 py-2 text-xs"
              >
                <span className="font-mono text-[#F1F5F9]">{clause.label}</span>
                <StatusBadge
                  tone={
                    clause.status === 'active'
                      ? 'verified'
                      : clause.status === 'redundant'
                        ? 'neutral'
                        : clause.status === 'simplified'
                          ? 'uncertainty'
                          : 'neutral'
                  }
                  label={clause.status}
                  mono
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
