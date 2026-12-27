import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { Card, EmptyState, StatusBadge } from '../../../components/ui';
import { FAILURE_CATEGORY_LABELS, type TransferRegressionRecord } from '../../../types';

export interface TransferRegressionsPanelProps {
  regressions: readonly TransferRegressionRecord[];
  totalRegressedCount: number;
}

export function TransferRegressionsPanel({
  regressions,
  totalRegressedCount,
}: TransferRegressionsPanelProps) {
  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
            Individual Regressions (Baseline Correct → Guided Incorrect)
          </h2>
          <p className="text-xs text-[#94A3B8]">
            Even when net accuracy improves or ties, individual regressions must be inspected before
            deploying corrective guidance.
          </p>
        </div>
        <StatusBadge
          tone={totalRegressedCount > 0 ? 'failure' : 'verified'}
          label={`${totalRegressedCount} regressed case${totalRegressedCount === 1 ? '' : 's'}`}
        />
      </div>

      {regressions.length === 0 ? (
        <EmptyState
          title="No individual regressions listed"
          description={
            totalRegressedCount > 0
              ? `${totalRegressedCount} regressions are recorded in the paired matrix, but detailed case rows require the backend store.`
              : 'Zero baseline-correct cases flipped to incorrect under guidance.'
          }
        />
      ) : (
        <div className="space-y-2.5">
          {regressions.map((item) => (
            <div
              key={item.caseId}
              className="rounded-[6px] border border-[#5A2224]/70 bg-[#211011]/35 p-3.5 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-[#F1F5F9]">
                    {item.caseId}
                  </span>
                  <StatusBadge tone="neutral" label={FAILURE_CATEGORY_LABELS[item.categoryId]} />
                  <span className="text-xs text-[#94A3B8]">{item.policyTitle}</span>
                </div>
                <Link
                  to={`/proofs?case=${encodeURIComponent(item.caseId)}`}
                  className="inline-flex h-7 items-center gap-1 rounded-[6px] border border-[#252C38] bg-[#11151D] px-2 text-[11px] font-medium text-[#CBD5E1] hover:bg-[#171C26]"
                >
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  Inspect
                </Link>
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                <StatusBadge tone="verified" label={`Baseline: ${item.baselineVerdict}`} mono />
                <span className="text-[#94A3B8]">→</span>
                <StatusBadge tone="failure" label={`Guided: ${item.guidedVerdict}`} mono />
                {item.formalVerdict ? (
                  <StatusBadge tone="verified" label={`Z3: ${item.formalVerdict}`} mono />
                ) : (
                  <span className="text-[#FBBF24]">
                    Z3: Not verified (expected: {item.expectedReferenceVerdict ?? '—'})
                  </span>
                )}
              </div>

              <p className="text-xs text-[#CBD5E1] leading-relaxed">{item.note}</p>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
