import { MetricCard } from '../../../components/ui';
import {
  DataProvenance,
  type FailureMinimizationRecord,
  type MinimizationSummaryMetrics as MinimizationSummaryMetricsData,
} from '../../../types';

export interface MinimizationSummaryMetricsProps {
  record: FailureMinimizationRecord;
  metrics: MinimizationSummaryMetricsData;
}

export function MinimizationSummaryMetrics({
  record,
  metrics,
}: MinimizationSummaryMetricsProps) {
  const prov = record.provenance;

  return (
    <section
      aria-label="Failure minimization summary metrics"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
    >
      <MetricCard
        label="Original → Minimized Facts"
        value={
          metrics.minimizedFactCount !== null
            ? `${metrics.originalFactCount} → ${metrics.minimizedFactCount}`
            : String(metrics.originalFactCount)
        }
        note={`${metrics.retainedCount} retained · ${metrics.removedCount} removed · ${metrics.relaxedCount} relaxed`}
        provenance={prov}
      />

      <MetricCard
        label="Fact Reduction Ratio"
        value={
          metrics.factReductionPercent !== null
            ? `${metrics.factReductionPercent}%`
            : null
        }
        note="Percentage of input facts dropped while preserving the failure predicate."
        provenance={metrics.factReductionPercent === null ? DataProvenance.UNAVAILABLE : prov}
      />

      <MetricCard
        label="Prompt Size Reduction"
        value={
          metrics.promptReductionPercent !== null
            ? `${metrics.promptReductionPercent}%`
            : null
        }
        note={
          record.originalPromptChars !== null && record.minimizedPromptChars !== null
            ? `${record.originalPromptChars} → ${record.minimizedPromptChars} chars`
            : 'Character length comparison unavailable.'
        }
        provenance={metrics.promptReductionPercent === null ? DataProvenance.UNAVAILABLE : prov}
      />

      <MetricCard
        label="Target / Solver Calls"
        value={
          record.totalTargetModelCalls !== null || record.totalSolverCalls !== null
            ? `${record.totalTargetModelCalls ?? '—'} / ${record.totalSolverCalls ?? '—'}`
            : null
        }
        note={`${metrics.acceptedSteps} accepted · ${metrics.revertedSteps} reverted steps`}
        provenance={
          record.totalTargetModelCalls === null && record.totalSolverCalls === null
            ? DataProvenance.UNAVAILABLE
            : prov
        }
      />

      <MetricCard
        label="1-Minimality Proof"
        value={
          record.isMinimalProven === true
            ? 'Proven'
            : record.isMinimalProven === false
              ? 'Not proven'
              : null
        }
        note="Only marked Proven when the backend exhaustively confirms removing any single remaining element breaks the predicate."
        provenance={record.isMinimalProven === null ? DataProvenance.UNAVAILABLE : prov}
      />
    </section>
  );
}
