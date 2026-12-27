import { MetricCard } from '../../../components/ui';
import { AdaptiveSummaryMetric } from '../../../types';

export interface AdaptiveMetricsRowProps {
  metrics: readonly AdaptiveSummaryMetric[];
}

export function AdaptiveMetricsRow({ metrics }: AdaptiveMetricsRowProps) {
  return (
    <section
      aria-label="Adaptive Arena primary metrics"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
    >
      {metrics.map((metric) => {
        const displayValue =
          metric.value === null
            ? null
            : metric.signed && metric.value > 0
              ? `+${metric.value}`
              : String(metric.value);
        return (
          <MetricCard
            key={metric.id}
            label={metric.label}
            value={displayValue}
            unit={metric.unit}
            note={metric.definition}
            provenance={metric.provenance}
          />
        );
      })}
    </section>
  );
}
