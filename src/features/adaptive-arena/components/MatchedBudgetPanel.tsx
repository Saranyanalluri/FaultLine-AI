import { AlertTriangle, CheckCircle2, CircleSlash, XCircle } from 'lucide-react';
import { Card, StatusBadge } from '../../../components/ui';
import { MatchedBudgetCheck, MatchedBudgetValidation } from '../../../types';
import { SemanticTone } from '../../../utils';

export interface MatchedBudgetPanelProps {
  validation: MatchedBudgetValidation;
  randomLabel: string;
  adaptiveLabel: string;
}

function getStatusMeta(status: MatchedBudgetCheck['status']): {
  tone: SemanticTone;
  label: string;
  icon: typeof CheckCircle2;
} {
  switch (status) {
    case 'matched':
      return { tone: 'verified', label: 'Matched', icon: CheckCircle2 };
    case 'mismatched':
      return { tone: 'failure', label: 'Mismatched', icon: XCircle };
    default:
      return { tone: 'neutral', label: 'Unavailable', icon: CircleSlash };
  }
}

export function MatchedBudgetPanel({
  validation,
  randomLabel,
  adaptiveLabel,
}: MatchedBudgetPanelProps) {
  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
            Matched-Budget Fairness Validation
          </h2>
          <p className="text-xs text-[#94A3B8] leading-relaxed">{validation.summary}</p>
        </div>
        <StatusBadge
          tone={validation.isValidForComparison ? 'verified' : 'failure'}
          label={
            validation.isValidForComparison
              ? `Valid comparison (${validation.matchedCount}/${validation.totalCount})`
              : `Invalid / incomplete (${validation.matchedCount}/${validation.totalCount})`
          }
          icon={
            validation.isValidForComparison ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )
          }
        />
      </div>

      <div className="overflow-x-auto rounded-[6px] border border-[#252C38]">
        <table className="w-full min-w-[680px] text-left text-xs">
          <thead className="border-b border-[#252C38] bg-[#171C26] text-[#94A3B8]">
            <tr>
              <th className="px-3.5 py-2.5 font-medium">Criterion</th>
              <th className="px-3.5 py-2.5 font-medium">{randomLabel}</th>
              <th className="px-3.5 py-2.5 font-medium">{adaptiveLabel}</th>
              <th className="px-3.5 py-2.5 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#252C38] bg-[#090B10]">
            {validation.checks.map((check) => {
              const meta = getStatusMeta(check.status);
              const Icon = meta.icon;
              return (
                <tr key={check.id}>
                  <td className="px-3.5 py-2.5">
                    <div className="font-medium text-[#F1F5F9]">{check.label}</div>
                    <div className="text-[11px] text-[#94A3B8]">{check.detail}</div>
                  </td>
                  <td className="px-3.5 py-2.5 font-mono text-[#CBD5E1] break-words max-w-[200px]">
                    {check.randomValue ?? '—'}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono text-[#CBD5E1] break-words max-w-[200px]">
                    {check.adaptiveValue ?? '—'}
                  </td>
                  <td className="px-3.5 py-2.5">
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
    </Card>
  );
}
