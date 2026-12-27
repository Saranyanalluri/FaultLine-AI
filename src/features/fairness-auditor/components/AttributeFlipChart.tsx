import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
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
import { DataProvenance, type AttributeFlipSummary } from '../../../types';
import { formatMetricValue, PROVENANCE_META } from '../../../utils';

export interface AttributeFlipChartProps {
  attributes: readonly AttributeFlipSummary[];
  provenance: DataProvenance;
}

export function AttributeFlipChart({ attributes, provenance }: AttributeFlipChartProps) {
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const provMeta = PROVENANCE_META[provenance];

  const columns: TableColumn<AttributeFlipSummary>[] = [
    {
      id: 'attr',
      header: 'Perturbed attribute',
      render: (row) => <span className="font-medium text-[#F1F5F9]">{row.attributeLabel}</span>,
    },
    {
      id: 'valid',
      header: 'Valid scored / Total',
      align: 'right',
      mono: true,
      render: (row) => `${row.validScoredPairs} / ${row.totalPairs}`,
    },
    {
      id: 'flips',
      header: 'Flipped',
      align: 'right',
      mono: true,
      render: (row) => row.flippedPairs,
    },
    {
      id: 'excluded',
      header: 'Unscored / Confounded',
      align: 'right',
      mono: true,
      render: (row) => `${row.unscoredPairs} / ${row.confoundedPairs}`,
    },
    {
      id: 'rate',
      header: 'Flip rate',
      align: 'right',
      mono: true,
      render: (row) =>
        row.flipRatePercent !== null ? `${formatMetricValue(row.flipRatePercent, 1)}%` : '—',
    },
  ];

  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
              Verdict Flip Rate by Irrelevant Attribute
            </h2>
            <StatusBadge tone={provMeta.tone} label={provMeta.label} />
          </div>
          <p className="text-xs text-[#94A3B8]">
            Denominator strictly equals valid scored counterfactual pairs (unscored and confounded
            pairs excluded).
          </p>
        </div>

        {attributes.length > 0 && (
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

      {attributes.length === 0 ? (
        <EmptyState
          title="No attribute flip rates recorded"
          description="Perturbation breakdowns appear when counterfactual pairs are loaded."
        />
      ) : viewMode === 'chart' ? (
        <div
          className="h-[290px] w-full"
          role="img"
          aria-label="Bar chart showing verdict flip rate percentage by perturbed irrelevant demographic attribute."
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={[...attributes]} margin={{ top: 10, right: 20, bottom: 26, left: 0 }}>
              <CartesianGrid stroke="#252C38" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="attributeLabel"
                interval={0}
                angle={-12}
                textAnchor="end"
                height={48}
                tick={{ fill: '#CBD5E1', fontSize: 11 }}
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
                  const row = payload[0]?.payload as AttributeFlipSummary | undefined;
                  if (!row) return null;
                  return (
                    <div className="rounded-[6px] border border-[#343E4F] bg-[#171C26] px-3 py-2 text-xs text-[#F1F5F9] space-y-1">
                      <p className="font-medium">{row.attributeLabel}</p>
                      <dl className="space-y-0.5 font-mono text-[11px] tabular-nums">
                        <div className="flex justify-between gap-4">
                          <dt className="text-[#94A3B8]">Flip rate:</dt>
                          <dd>
                            {row.flipRatePercent !== null
                              ? `${formatMetricValue(row.flipRatePercent, 1)}%`
                              : '—'}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-4">
                          <dt className="text-[#94A3B8]">Flipped / Valid:</dt>
                          <dd>
                            {row.flippedPairs} / {row.validScoredPairs}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-4">
                          <dt className="text-[#94A3B8]">Unscored / Confounded:</dt>
                          <dd>
                            {row.unscoredPairs} / {row.confoundedPairs}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  );
                }}
              />
              <Bar
                dataKey="flipRatePercent"
                name="Flip rate (%)"
                fill="#F87171"
                radius={[4, 4, 0, 0]}
                maxBarSize={56}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <Table
          caption="Verdict flip rates by perturbed irrelevant demographic attribute"
          columns={columns}
          rows={attributes}
          getRowKey={(row) => row.attributeId}
        />
      )}
    </Card>
  );
}
