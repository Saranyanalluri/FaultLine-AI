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
  StatusBadge,
  Table,
  type TableColumn,
} from '../../../components/ui';
import type { TransferComputedMetrics, TransferRunRecord } from '../../../types';
import { formatMetricValue, getDirectionMeta, PROVENANCE_META } from '../../../utils';

export interface TransferAccuracyChartProps {
  run: TransferRunRecord;
  metrics: TransferComputedMetrics;
}

interface AccuracyBarRow {
  id: 'baseline' | 'guided';
  label: string;
  accuracyPercent: number | null;
  correct: number | null;
  scored: number;
  fill: string;
}

export function TransferAccuracyChart({ run, metrics }: TransferAccuracyChartProps) {
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const provMeta = PROVENANCE_META[run.provenance];
  const dirMeta = getDirectionMeta(metrics.direction);

  const guidedColor =
    metrics.direction === 'improved'
      ? '#34D399'
      : metrics.direction === 'regressed'
        ? '#F87171'
        : '#94A3B8';

  const rows: AccuracyBarRow[] = [
    {
      id: 'baseline',
      label: 'Held-out baseline',
      accuracyPercent: metrics.baselineAccuracyPercent,
      correct: metrics.baselineCorrect,
      scored: metrics.pairedScoredCases,
      fill: '#60A5FA',
    },
    {
      id: 'guided',
      label: 'Held-out guided',
      accuracyPercent: metrics.guidedAccuracyPercent,
      correct: metrics.guidedCorrect,
      scored: metrics.pairedScoredCases,
      fill: guidedColor,
    },
  ];

  const columns: TableColumn<AccuracyBarRow>[] = [
    {
      id: 'arm',
      header: 'Held-out arm',
      render: (row) => <span className="font-medium text-[#F1F5F9]">{row.label}</span>,
    },
    {
      id: 'accuracy',
      header: 'Accuracy',
      align: 'right',
      mono: true,
      render: (row) =>
        row.accuracyPercent !== null ? `${formatMetricValue(row.accuracyPercent, 1)}%` : '—',
    },
    {
      id: 'ratio',
      header: 'Correct / Paired scored',
      align: 'right',
      mono: true,
      render: (row) => `${row.correct ?? '—'} / ${row.scored}`,
    },
  ];

  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
              Overall Held-Out Accuracy Comparison
            </h2>
            <StatusBadge tone={dirMeta.tone} label={dirMeta.label} />
            <StatusBadge tone={provMeta.tone} label={provMeta.label} />
          </div>
          <p className="text-xs text-[#94A3B8]">
            Unseen Population B split <span className="font-mono">{run.heldOutSplitId}</span> (
            {metrics.pairedScoredCases} paired scored cases; {run.pairedMatrix.unscoredOrExcluded}{' '}
            unscored/excluded).
          </p>
        </div>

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
      </div>

      {viewMode === 'chart' ? (
        <div
          className="h-[240px] w-full"
          role="img"
          aria-label="Bar chart comparing baseline accuracy versus guided accuracy on unseen held-out cases."
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 10, right: 20, bottom: 8, left: 0 }}>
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
                  const row = payload[0]?.payload as AccuracyBarRow | undefined;
                  if (!row) return null;
                  return (
                    <div className="rounded-[6px] border border-[#343E4F] bg-[#171C26] px-3 py-2 text-xs text-[#F1F5F9] space-y-0.5 font-mono tabular-nums">
                      <p className="font-sans font-medium">{row.label}</p>
                      <p>
                        Accuracy:{' '}
                        {row.accuracyPercent !== null
                          ? `${formatMetricValue(row.accuracyPercent, 1)}%`
                          : '—'}
                      </p>
                      <p>
                        Count: {row.correct ?? '—'} / {row.scored}
                      </p>
                    </div>
                  );
                }}
              />
              <Bar dataKey="accuracyPercent" radius={[4, 4, 0, 0]} maxBarSize={76} isAnimationActive={false}>
                {rows.map((entry) => (
                  <Cell key={entry.id} fill={entry.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <Table
          caption="Overall baseline versus guided accuracy on unseen held-out cases"
          columns={columns}
          rows={rows}
          getRowKey={(row) => row.id}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#252C38] pt-3 text-xs text-[#94A3B8]">
        <span>
          Guidance bundle: <span className="text-[#F1F5F9]">{run.guidanceTitle}</span> (
          <span className="font-mono">{run.guidanceId}</span>)
        </span>
        <span className="font-mono tabular-nums text-[#CBD5E1]">
          Δ = {metrics.deltaPp !== null ? `${formatMetricValue(metrics.deltaPp, 1, true)} pp` : '—'}
        </span>
      </div>
    </Card>
  );
}
