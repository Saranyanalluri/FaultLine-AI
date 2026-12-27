import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Table2 } from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  StatusBadge,
  Table,
  type TableColumn,
} from '../../../components/ui';
import type { CorrectionArmAggregate, CorrectionRunRecord } from '../../../types';
import { formatMetricValue, PROVENANCE_META } from '../../../utils';

export interface CorrectionRateChartProps {
  run: CorrectionRunRecord;
}

const ARM_COLORS: Record<CorrectionArmAggregate['armId'], string> = {
  original_response: '#F87171',
  simple_retry: '#60A5FA',
  evidence_guided: '#8B5CF6',
};

export function CorrectionRateChart({ run }: CorrectionRateChartProps) {
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const provMeta = PROVENANCE_META[run.provenance];

  const chartData = run.aggregates.map((agg) => ({
    armId: agg.armId,
    label: agg.label,
    accuracyPercent: agg.accuracyPercent,
    correctCount: agg.correctCount,
    scoredCases: agg.scoredCases,
    unscoredCases: agg.unscoredCases,
    excludedDisclosureCases: agg.excludedDisclosureCases,
    totalCohortCases: agg.totalCohortCases,
    modelCalls: agg.resources.totalTargetModelCalls,
    solverCalls: agg.resources.totalSolverCalls,
  }));

  const columns: TableColumn<CorrectionArmAggregate>[] = [
    {
      id: 'arm',
      header: 'Evaluation arm',
      render: (row) => <span className="font-medium text-[#F1F5F9]">{row.label}</span>,
    },
    {
      id: 'rate',
      header: 'Correction rate',
      align: 'right',
      mono: true,
      render: (row) =>
        row.accuracyPercent !== null ? `${formatMetricValue(row.accuracyPercent, 1)}%` : '—',
    },
    {
      id: 'ratio',
      header: 'Correct / Scored',
      align: 'right',
      mono: true,
      render: (row) => `${row.correctCount ?? '—'} / ${row.scoredCases}`,
    },
    {
      id: 'unscored',
      header: 'Unscored',
      align: 'right',
      mono: true,
      render: (row) => row.unscoredCases,
    },
    {
      id: 'excluded',
      header: 'Leak-excluded',
      align: 'right',
      mono: true,
      render: (row) => row.excludedDisclosureCases,
    },
    {
      id: 'calls',
      header: 'Model / Solver calls',
      align: 'right',
      mono: true,
      render: (row) =>
        `${row.resources.totalTargetModelCalls ?? '—'} / ${row.resources.totalSolverCalls ?? '—'}`,
    },
    {
      id: 'tokens',
      header: 'Est. tokens',
      align: 'right',
      mono: true,
      render: (row) =>
        row.resources.totalEstimatedTokens !== null
          ? row.resources.totalEstimatedTokens.toLocaleString()
          : '—',
    },
  ];

  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
              Original vs. Simple Retry vs. Evidence-Guided Correction
            </h2>
            <StatusBadge tone={provMeta.tone} label={provMeta.label} />
          </div>
          <p className="text-xs text-[#94A3B8]">
            Population A in-cohort comparison ({run.cohortSize} previously failing cases). Unscored
            outputs and direct answer-disclosure exclusions are removed from denominators.
          </p>
        </div>

        {run.aggregates.length > 0 && (
          <Button
            variant="secondary"
            size="sm"
            aria-pressed={viewMode === 'table'}
            leadingIcon={
              viewMode === 'chart' ? (
                <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
              )
            }
            onClick={() => setViewMode((v) => (v === 'chart' ? 'table' : 'chart'))}
          >
            {viewMode === 'chart' ? 'Table view' : 'Chart view'}
          </Button>
        )}
      </div>

      {run.aggregates.length === 0 ? (
        <EmptyState
          title="No arm aggregates recorded"
          description="Correction rate comparisons will appear once baseline, retry, and guided evaluations complete."
        />
      ) : viewMode === 'chart' ? (
        <div
          className="h-[260px] w-full"
          role="img"
          aria-label="Bar chart comparing correction accuracy across original response, simple retry, and evidence-guided correction."
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 10, right: 20, bottom: 8, left: 0 }}>
              <CartesianGrid stroke="#252C38" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: '#CBD5E1', fontSize: 12 }}
                axisLine={{ stroke: '#252C38' }}
                tickLine={false}
              />
              <YAxis
                domain={[0, 100]}
                unit="%"
                tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                axisLine={{ stroke: '#252C38' }}
                tickLine={{ stroke: '#252C38' }}
              />
              <RechartsTooltip
                cursor={{ fill: '#171C26', opacity: 0.6 }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0]?.payload as (typeof chartData)[number] | undefined;
                  if (!row) return null;
                  return (
                    <div className="rounded-[6px] border border-[#343E4F] bg-[#171C26] px-3 py-2 text-xs text-[#F1F5F9] space-y-1">
                      <p className="font-medium">{row.label}</p>
                      <dl className="space-y-0.5 font-mono tabular-nums text-[11px]">
                        <div className="flex justify-between gap-4">
                          <dt className="text-[#94A3B8]">Accuracy:</dt>
                          <dd>
                            {row.accuracyPercent !== null
                              ? `${formatMetricValue(row.accuracyPercent, 1)}%`
                              : '—'}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-4">
                          <dt className="text-[#94A3B8]">Correct / Scored:</dt>
                          <dd>
                            {row.correctCount ?? '—'} / {row.scoredCases}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-4">
                          <dt className="text-[#94A3B8]">Unscored / Excluded:</dt>
                          <dd>
                            {row.unscoredCases} / {row.excludedDisclosureCases}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-4">
                          <dt className="text-[#94A3B8]">Model / Solver calls:</dt>
                          <dd>
                            {row.modelCalls ?? '—'} / {row.solverCalls ?? '—'}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  );
                }}
              />
              <Bar dataKey="accuracyPercent" radius={[4, 4, 0, 0]} maxBarSize={68} isAnimationActive={false}>
                {chartData.map((entry) => (
                  <Cell key={entry.armId} fill={ARM_COLORS[entry.armId]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <Table
          caption="Correction accuracy and resource consumption across evaluation arms"
          columns={columns}
          rows={run.aggregates}
          getRowKey={(row) => row.armId}
        />
      )}

      <div className="grid grid-cols-1 gap-3 border-t border-[#252C38] pt-3 md:grid-cols-3 text-xs">
        {run.aggregates.map((agg) => (
          <div
            key={agg.armId}
            className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-[#F1F5F9]">{agg.label}</span>
              <span className="font-mono text-[11px] text-[#94A3B8]">
                n={agg.scoredCases}/{agg.totalCohortCases}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-[#CBD5E1] tabular-nums">
              <span>Calls: {agg.resources.totalTargetModelCalls ?? '—'}</span>
              <span>Solver: {agg.resources.totalSolverCalls ?? '—'}</span>
              <span>
                Chars:{' '}
                {agg.resources.totalPromptChars !== null
                  ? agg.resources.totalPromptChars.toLocaleString()
                  : '—'}
              </span>
            </div>
            <p className="text-[11px] text-[#94A3B8] leading-relaxed">{agg.resources.note}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}
