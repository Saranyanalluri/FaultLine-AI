import { MetricCard } from '../../../components/ui';
import {
  DataProvenance,
  type TransferComputedMetrics,
  type TransferRunRecord,
} from '../../../types';
import { formatMetricValue } from '../../../utils';

export interface TransferMetricsRowProps {
  run: TransferRunRecord;
  metrics: TransferComputedMetrics;
}

export function TransferMetricsRow({ run, metrics }: TransferMetricsRowProps) {
  const prov = run.provenance;
  const statsUnavailable = run.statisticalEvidence.status !== 'available';

  return (
    <section
      aria-label="Transfer Analysis summary metrics"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
    >
      <MetricCard
        label="Held-Out Paired Cases"
        value={String(metrics.pairedScoredCases)}
        unit="cases"
        note={`${run.pairedMatrix.unscoredOrExcluded} unscored/excluded · total ${run.pairedMatrix.totalHeldOutCases}`}
        provenance={prov}
      />

      <MetricCard
        label="Baseline Accuracy"
        value={
          metrics.baselineAccuracyPercent !== null
            ? formatMetricValue(metrics.baselineAccuracyPercent, 1)
            : null
        }
        unit="%"
        note={`${metrics.baselineCorrect ?? '—'} / ${metrics.pairedScoredCases} paired scored`}
        provenance={metrics.baselineAccuracyPercent === null ? DataProvenance.UNAVAILABLE : prov}
      />

      <MetricCard
        label="Guided Accuracy"
        value={
          metrics.guidedAccuracyPercent !== null
            ? formatMetricValue(metrics.guidedAccuracyPercent, 1)
            : null
        }
        unit="%"
        note={`${metrics.guidedCorrect ?? '—'} / ${metrics.pairedScoredCases} paired scored`}
        provenance={metrics.guidedAccuracyPercent === null ? DataProvenance.UNAVAILABLE : prov}
      />

      <MetricCard
        label="Net Transfer Delta"
        value={metrics.deltaPp !== null ? formatMetricValue(metrics.deltaPp, 1, true) : null}
        unit="pp"
        note={
          metrics.deltaPp === null
            ? 'Unavailable.'
            : metrics.deltaPp > 0
              ? `Positive gain (${metrics.netFlippedCases >= 0 ? `+${metrics.netFlippedCases}` : metrics.netFlippedCases} net cases).`
              : metrics.deltaPp < 0
                ? `Negative regression (${metrics.netFlippedCases} net cases).`
                : 'Zero net change (fixes equal regressions).'
        }
        provenance={metrics.deltaPp === null ? DataProvenance.UNAVAILABLE : prov}
      />

      <MetricCard
        label="Regressions (B✓ → G✗)"
        value={String(run.pairedMatrix.regressedByGuidance)}
        unit="cases"
        note={
          metrics.regressionRatePercent !== null
            ? `${formatMetricValue(metrics.regressionRatePercent, 1)}% of paired scored cases`
            : 'Denominator unavailable.'
        }
        provenance={prov}
      />

      <MetricCard
        label="Statistical Significance"
        value={
          !statsUnavailable && run.statisticalEvidence.pValue !== null
            ? run.statisticalEvidence.pValue.toFixed(4)
            : null
        }
        unit="p-value"
        note={
          statsUnavailable
            ? 'Unavailable — requires backend paired statistical test.'
            : run.statisticalEvidence.testName ?? 'Backend paired test'
        }
        provenance={statsUnavailable ? DataProvenance.UNAVAILABLE : prov}
      />
    </section>
  );
}
