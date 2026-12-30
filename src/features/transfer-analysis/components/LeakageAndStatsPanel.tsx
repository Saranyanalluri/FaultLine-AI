import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import { Card, StatusBadge } from '../../../components/ui';
import type {
  LeakageCheckItem,
  LeakageCheckStatus,
  TransferStatisticalEvidence,
} from '../../../types';

export interface LeakageAndStatsPanelProps {
  sourceCohortId: string;
  sourceCohortSize: number;
  heldOutSplitId: string;
  heldOutSize: number;
  leakageChecks: readonly LeakageCheckItem[];
  overallLeakageStatus: LeakageCheckStatus;
  statisticalEvidence: TransferStatisticalEvidence;
}

const LEAKAGE_BADGE_META: Record<
  LeakageCheckStatus,
  { tone: 'verified' | 'uncertainty' | 'failure' | 'neutral'; label: string }
> = {
  clear: { tone: 'verified', label: 'Clear' },
  warning: { tone: 'uncertainty', label: 'Review warning' },
  failed: { tone: 'failure', label: 'Leakage detected' },
  unavailable: { tone: 'neutral', label: 'Unavailable' },
};

export function LeakageAndStatsPanel({
  sourceCohortId,
  sourceCohortSize,
  heldOutSplitId,
  heldOutSize,
  leakageChecks,
  overallLeakageStatus,
  statisticalEvidence,
}: LeakageAndStatsPanelProps) {
  const overallMeta = LEAKAGE_BADGE_META[overallLeakageStatus];

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card padding="md" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
              Stored Dataset Separation &amp; Leakage Checks
            </h2>
            <p className="text-xs text-[#94A3B8]">
              Results recorded with this transfer run for Population A guidance sources and the
              held-out Population B cases.
            </p>
          </div>
          <StatusBadge tone={overallMeta.tone} label={`Stored status · ${overallMeta.label}`} />
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
          <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#C4B5FD]">
              Population A · Correction Source
            </div>
            <div className="mt-1 font-mono text-xs text-[#F1F5F9]">{sourceCohortId}</div>
            <div className="text-[#94A3B8]">{sourceCohortSize} previously failing cases</div>
          </div>
          <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#34D399]">
              Population B · Held-Out Split
            </div>
            <div className="mt-1 font-mono text-xs text-[#F1F5F9]">{heldOutSplitId}</div>
            <div className="text-[#94A3B8]">{heldOutSize} unseen evaluation cases</div>
          </div>
        </div>

        <ul className="space-y-2">
          {leakageChecks.map((check) => {
            const meta = LEAKAGE_BADGE_META[check.status];
            return (
              <li
                key={check.id}
                className="flex items-start justify-between gap-3 rounded-[6px] border border-[#252C38] bg-[#090B10] px-3 py-2.5 text-xs"
              >
                <div className="flex items-start gap-2 min-w-0">
                  {check.status === 'clear' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34D399] mt-0.5" aria-hidden="true" />
                  ) : check.status === 'failed' ? (
                    <ShieldAlert className="h-4 w-4 shrink-0 text-[#F87171] mt-0.5" aria-hidden="true" />
                  ) : check.status === 'warning' ? (
                    <AlertTriangle className="h-4 w-4 shrink-0 text-[#FBBF24] mt-0.5" aria-hidden="true" />
                  ) : (
                    <Info className="h-4 w-4 shrink-0 text-[#94A3B8] mt-0.5" aria-hidden="true" />
                  )}
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-medium text-[#F1F5F9]">{check.label}</p>
                    <p className="text-[#94A3B8] leading-relaxed">{check.detail}</p>
                  </div>
                </div>
                <StatusBadge
                  tone={meta.tone}
                  label={check.overlapCount !== null ? `${meta.label} (${check.overlapCount})` : meta.label}
                  className="shrink-0"
                />
              </li>
            );
          })}
        </ul>
      </Card>

      <Card padding="md" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
              Statistical Evidence Availability
            </h2>
            <p className="text-xs text-[#94A3B8]">
              Paired hypothesis tests and confidence intervals are never fabricated in frontend
              preview mode.
            </p>
          </div>
          <StatusBadge
            tone={statisticalEvidence.status === 'available' ? 'verified' : 'neutral'}
            label={statisticalEvidence.status === 'available' ? 'Computed' : 'Unavailable'}
          />
        </div>

        <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
          <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3">
            <dt className="text-[#94A3B8]">Paired test</dt>
            <dd className="mt-1 font-mono text-[#F1F5F9]">
              {statisticalEvidence.testName ?? '—'}
            </dd>
          </div>
          <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3">
            <dt className="text-[#94A3B8]">Exact p-value</dt>
            <dd className="mt-1 font-mono text-[#F1F5F9]">
              {statisticalEvidence.pValue !== null ? statisticalEvidence.pValue.toFixed(4) : '—'}
            </dd>
          </div>
          <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3">
            <dt className="text-[#94A3B8]">Confidence interval</dt>
            <dd className="mt-1 font-mono text-[#F1F5F9]">
              {statisticalEvidence.ciLowerPp !== null && statisticalEvidence.ciUpperPp !== null
                ? `[${statisticalEvidence.ciLowerPp.toFixed(1)}, ${statisticalEvidence.ciUpperPp.toFixed(1)}] pp`
                : '—'}
            </dd>
          </div>
          <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3">
            <dt className="text-[#94A3B8]">Effect size</dt>
            <dd className="mt-1 font-mono text-[#F1F5F9]">
              {statisticalEvidence.effectSizeLabel ?? '—'}
            </dd>
          </div>
        </dl>

        <div className="rounded-[6px] border border-[#252C38] bg-[#171C26]/70 p-3 text-xs text-[#CBD5E1] leading-relaxed">
          {statisticalEvidence.note}
        </div>
      </Card>
    </div>
  );
}
