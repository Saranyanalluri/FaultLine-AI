import { MetricCard } from '../../../components/ui';
import { FailureSummaryMetric } from '../../../types';

export interface FailureSummaryMetricsProps {
  metrics: readonly FailureSummaryMetric[];
}

export function FailureSummaryMetrics({ metrics }: FailureSummaryMetricsProps) {
  return (
    <section
      aria-label="Failure investigation summary metrics"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
    >
      {metrics.map((metric) => {
        const displayValue = metric.value === null ? null : String(metric.value);
        const ratioNote =
          metric.numerator !== null && metric.denominator !== null
            ? `${metric.numerator} / ${metric.denominator}${
                metric.denominatorLabel ? ` ${metric.denominatorLabel}` : ''
              }`
            : null;
        const note = ratioNote
          ? `${ratioNote} · ${metric.definition}`
          : metric.definition;

        return (
          <MetricCard
            key={metric.id}
            label={metric.label}
            value={displayValue}
            note={note}
            provenance={metric.provenance}
          />
        );
      })}
    </section>
  );
}
