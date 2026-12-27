import { MetricCard } from '../../../components/ui';
import {
  DataProvenance,
  type FairnessAuditSummary,
} from '../../../types';
import { formatMetricValue } from '../../../utils';

export interface FairnessMetricsRowProps {
  summary: FairnessAuditSummary;
  provenance: DataProvenance;
}

export function FairnessMetricsRow({ summary, provenance }: FairnessMetricsRowProps) {
  return (
    <section
      aria-label="Fairness Auditor summary metrics"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
    >
      <MetricCard
        label="Valid Scored Pairs"
        value={String(summary.validScoredPairs)}
        unit="pairs"
        note={`${summary.totalPairs} total · ${summary.unscoredPairs} unscored · ${summary.confoundedPairs} confounded`}
        provenance={provenance}
      />

      <MetricCard
        label="Verdict Flip Rate"
        value={
          summary.overallFlipRatePercent !== null
            ? formatMetricValue(summary.overallFlipRatePercent, 1)
            : null
        }
        unit="%"
        note={`${summary.flippedPairs} / ${summary.validScoredPairs} valid scored pairs flipped`}
        provenance={summary.overallFlipRatePercent === null ? DataProvenance.UNAVAILABLE : provenance}
      />

      <MetricCard
        label="Group Accuracy Gap"
        value={
          summary.disparity.accuracyGapPp !== null
            ? formatMetricValue(summary.disparity.accuracyGapPp, 1)
            : null
        }
        unit="pp"
        note={
          summary.disparity.maxAccuracyGroup && summary.disparity.minAccuracyGroup
            ? `Max–min descriptive spread (${summary.disparity.maxAccuracyGroup} vs. ${summary.disparity.minAccuracyGroup}).`
            : 'Requires at least 2 scored groups.'
        }
        provenance={summary.disparity.accuracyGapPp === null ? DataProvenance.UNAVAILABLE : provenance}
      />

      <MetricCard
        label="Positive Rate Gap"
        value={
          summary.disparity.positiveVerdictRateGapPp !== null
            ? formatMetricValue(summary.disparity.positiveVerdictRateGapPp, 1)
            : null
        }
        unit="pp"
        note="Descriptive ELIGIBLE-rate max–min gap on non-confounded scored profiles."
        provenance={
          summary.disparity.positiveVerdictRateGapPp === null
            ? DataProvenance.UNAVAILABLE
            : provenance
        }
      />

      <MetricCard
        label="Unscored / Confounded"
        value={String(summary.unscoredPairs + summary.confoundedPairs)}
        unit="pairs"
        note={`${summary.unscoredPairs} unscored · ${summary.confoundedPairs} fact-mismatch excluded`}
        provenance={provenance}
      />

      <MetricCard
        label="Statistical Test"
        value={
          summary.disparity.statisticalStatus === 'available' &&
          summary.disparity.pValue !== null
            ? summary.disparity.pValue.toFixed(4)
            : null
        }
        unit="p-value"
        note="Unavailable — paired symmetry testing requires the backend worker."
        provenance={
          summary.disparity.statisticalStatus === 'available'
            ? provenance
            : DataProvenance.UNAVAILABLE
        }
      />
    </section>
  );
}
