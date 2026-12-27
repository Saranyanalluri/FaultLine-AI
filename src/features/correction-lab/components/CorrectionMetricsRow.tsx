import { MetricCard } from '../../../components/ui';
import type { CorrectionSummaryMetric } from '../../../types';
import { formatMetricValue } from '../../../utils';

export interface CorrectionMetricsRowProps {
  metrics: readonly CorrectionSummaryMetric[];
}

export function CorrectionMetricsRow({ metrics }: CorrectionMetricsRowProps) {
  return (
    <section
      aria-label="Correction Lab summary metrics"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
    >
      {metrics.map((metric) => (
        <MetricCard
          key={metric.id}
          label={metric.label}
          value={
            metric.value !== null
              ? formatMetricValue(metric.value, metric.decimals, metric.signed)
              : null
          }
          unit={metric.unit}
          note={metric.note}
          provenance={metric.provenance}
        />
      ))}
    </section>
  );
}
