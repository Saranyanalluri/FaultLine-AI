import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Card, StatusBadge } from '../../../components/ui';
import type {
  PairedOutcomeMatrix as PairedOutcomeMatrixData,
  TransferComputedMetrics,
} from '../../../types';

export interface PairedOutcomeMatrixProps {
  matrix: PairedOutcomeMatrixData;
  metrics: TransferComputedMetrics;
}

export function PairedOutcomeMatrix({ matrix, metrics }: PairedOutcomeMatrixProps) {
  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
            Paired Outcome Matrix (Baseline vs. Guided)
          </h2>
          <p className="text-xs text-[#94A3B8]">
            Case-level contingency table exposing both fixes and regressions rather than aggregate
            accuracy alone.
          </p>
        </div>

        <StatusBadge
          tone={metrics.matrixReconciles ? 'verified' : 'failure'}
          label={metrics.matrixReconciles ? 'Totals reconciled' : 'Count mismatch'}
          icon={
            metrics.matrixReconciles ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )
          }
        />
      </div>

      {metrics.matrixDiscrepancyNote && (
        <div className="rounded-[6px] border border-[#5A2224] bg-[#211011] px-3 py-2 text-xs text-[#FCA5A5]">
          {metrics.matrixDiscrepancyNote}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <caption className="sr-only">
            2x2 paired outcome matrix comparing baseline and guided verdicts on held-out cases
          </caption>
          <thead>
            <tr>
              <th className="p-2 text-left text-[#94A3B8] font-medium border-b border-[#252C38]">
                Baseline \ Guided
              </th>
              <th className="p-2 text-center text-[#34D399] font-medium border-b border-[#252C38]">
                Guided Correct
              </th>
              <th className="p-2 text-center text-[#F87171] font-medium border-b border-[#252C38]">
                Guided Incorrect
              </th>
              <th className="p-2 text-right text-[#94A3B8] font-medium border-b border-[#252C38]">
                Row Total
              </th>
            </tr>
          </thead>
          <tbody className="font-mono tabular-nums">
            <tr>
              <th className="p-3 text-left font-sans font-medium text-[#34D399] border-b border-[#252C38]">
                Baseline Correct
              </th>
              <td className="p-3 text-center border border-[#252C38] bg-[#11151D]">
                <div className="text-lg font-semibold text-[#F1F5F9]">{matrix.bothCorrect}</div>
                <div className="font-sans text-[11px] text-[#94A3B8]">Preserved correct</div>
              </td>
              <td className="p-3 text-center border border-[#5A2224] bg-[#211011]/70">
                <div className="text-lg font-semibold text-[#FCA5A5]">
                  {matrix.regressedByGuidance}
                </div>
                <div className="font-sans text-[11px] text-[#FCA5A5]">Regressed (B✓ → G✗)</div>
              </td>
              <td className="p-3 text-right text-[#CBD5E1] border-b border-[#252C38]">
                {matrix.bothCorrect + matrix.regressedByGuidance}
              </td>
            </tr>
            <tr>
              <th className="p-3 text-left font-sans font-medium text-[#F87171] border-b border-[#252C38]">
                Baseline Incorrect
              </th>
              <td className="p-3 text-center border border-[#1E4D3B] bg-[#0E1E19]/70">
                <div className="text-lg font-semibold text-[#6EE7B7]">
                  {matrix.fixedByGuidance}
                </div>
                <div className="font-sans text-[11px] text-[#6EE7B7]">Fixed (B✗ → G✓)</div>
              </td>
              <td className="p-3 text-center border border-[#252C38] bg-[#11151D]">
                <div className="text-lg font-semibold text-[#F1F5F9]">{matrix.bothIncorrect}</div>
                <div className="font-sans text-[11px] text-[#94A3B8]">Persistent failure</div>
              </td>
              <td className="p-3 text-right text-[#CBD5E1] border-b border-[#252C38]">
                {matrix.fixedByGuidance + matrix.bothIncorrect}
              </td>
            </tr>
          </tbody>
          <tfoot className="font-mono tabular-nums text-[#94A3B8]">
            <tr>
              <th className="p-2 text-left font-sans font-medium">Column Total</th>
              <td className="p-2 text-center">{matrix.bothCorrect + matrix.fixedByGuidance}</td>
              <td className="p-2 text-center">
                {matrix.regressedByGuidance + matrix.bothIncorrect}
              </td>
              <td className="p-2 text-right font-semibold text-[#F1F5F9]">
                {matrix.pairedScoredCases}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[#252C38] bg-[#090B10] px-3 py-2 text-xs text-[#94A3B8]">
        <span>
          Unscored / excluded from paired matrix:{' '}
          <strong className="font-mono text-[#F1F5F9]">{matrix.unscoredOrExcluded}</strong>
        </span>
        <span className="font-mono tabular-nums">
          Net flipped (Fixed − Regressed):{' '}
          <strong
            className={
              metrics.netFlippedCases > 0
                ? 'text-[#34D399]'
                : metrics.netFlippedCases < 0
                  ? 'text-[#F87171]'
                  : 'text-[#CBD5E1]'
            }
          >
            {metrics.netFlippedCases > 0 ? `+${metrics.netFlippedCases}` : metrics.netFlippedCases}
          </strong>
        </span>
      </div>
    </Card>
  );
}
