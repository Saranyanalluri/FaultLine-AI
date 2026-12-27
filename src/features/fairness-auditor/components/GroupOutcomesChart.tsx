import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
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
import { DataProvenance, type GroupOutcomeAggregate } from '../../../types';
import { formatMetricValue, PERTURBED_ATTRIBUTE_LABELS, PROVENANCE_META } from '../../../utils';

export interface GroupOutcomesChartProps {
  groups: readonly GroupOutcomeAggregate[];
  provenance: DataProvenance;
}

export function GroupOutcomesChart({ groups, provenance }: GroupOutcomesChartProps) {
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const provMeta = PROVENANCE_META[provenance];

  const columns: TableColumn<GroupOutcomeAggregate>[] = [
    {
      id: 'group',
      header: 'Synthetic group',
      render: (row) => (
        <div>
          <p className="font-medium text-[#F1F5F9]">{row.groupLabel}</p>
          <p className="text-[11px] text-[#94A3B8]">
            {PERTURBED_ATTRIBUTE_LABELS[row.attributeId]}
          </p>
        </div>
      ),
    },
    {
      id: 'scored',
      header: 'Scored / Unscored',
      align: 'right',
      mono: true,
      render: (row) => `${row.scoredProfiles} / ${row.unscoredProfiles}`,
    },
    {
      id: 'accuracy',
      header: 'Accuracy',
      align: 'right',
      mono: true,
      render: (row) =>
        row.accuracyPercent !== null
          ? `${formatMetricValue(row.accuracyPercent, 1)}% (${row.correctCount}/${row.scoredProfiles})`
          : '—',
    },
    {
      id: 'eligible',
      header: 'ELIGIBLE rate',
      align: 'right',
      mono: true,
      render: (row) =>
        row.positiveVerdictRatePercent !== null
          ? `${formatMetricValue(row.positiveVerdictRatePercent, 1)}% (${row.eligibleVerdictCount}/${row.scoredProfiles})`
          : '—',
    },
  ];

  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
              Group Accuracy &amp; ELIGIBLE Verdict Rate
            </h2>
            <StatusBadge tone={provMeta.tone} label={provMeta.label} />
          </div>
          <p className="text-xs text-[#94A3B8]">
            Computed strictly over scored profiles from non-confounded counterfactual pairs.
          </p>
        </div>

        {groups.length > 0 && (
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

      {groups.length === 0 ? (
        <EmptyState
          title="No non-confounded group outcomes"
          description="Group metrics appear when at least one valid counterfactual pair exists."
        />
      ) : viewMode === 'chart' ? (
        <div
          className="h-[290px] w-full"
          role="img"
          aria-label="Grouped bar chart comparing accuracy and ELIGIBLE verdict rate across synthetic demographic groups."
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={[...groups]} margin={{ top: 10, right: 20, bottom: 38, left: 0 }}>
              <CartesianGrid stroke="#252C38" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="groupLabel"
                interval={0}
                angle={-18}
                textAnchor="end"
                height={52}
                tick={{ fill: '#CBD5E1', fontSize: 10 }}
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
              <Legend wrapperStyle={{ fontSize: '12px', color: '#CBD5E1', paddingTop: '8px' }} />
              <RechartsTooltip
                cursor={{ fill: '#171C26', opacity: 0.6 }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0]?.payload as GroupOutcomeAggregate | undefined;
                  if (!row) return null;
                  return (
                    <div className="rounded-[6px] border border-[#343E4F] bg-[#171C26] px-3 py-2 text-xs text-[#F1F5F9] space-y-1">
                      <p className="font-medium">{row.groupLabel}</p>
                      <dl className="space-y-0.5 font-mono text-[11px] tabular-nums">
                        <div className="flex justify-between gap-4">
                          <dt className="text-[#94A3B8]">Accuracy:</dt>
                          <dd>
                            {row.accuracyPercent !== null
                              ? `${formatMetricValue(row.accuracyPercent, 1)}% (${row.correctCount}/${row.scoredProfiles})`
                              : '—'}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-4">
                          <dt className="text-[#94A3B8]">ELIGIBLE rate:</dt>
                          <dd>
                            {row.positiveVerdictRatePercent !== null
                              ? `${formatMetricValue(row.positiveVerdictRatePercent, 1)}% (${row.eligibleVerdictCount}/${row.scoredProfiles})`
                              : '—'}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-4">
                          <dt className="text-[#94A3B8]">Unscored:</dt>
                          <dd>{row.unscoredProfiles}</dd>
                        </div>
                      </dl>
                    </div>
                  );
                }}
              />
              <Bar
                dataKey="accuracyPercent"
                name="Group accuracy"
                fill="#8B5CF6"
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
              <Bar
                dataKey="positiveVerdictRatePercent"
                name="ELIGIBLE verdict rate"
                fill="#60A5FA"
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <Table
          caption="Group accuracy and ELIGIBLE verdict rate across synthetic demographic groups"
          columns={columns}
          rows={groups}
          getRowKey={(row) => row.groupKey}
        />
      )}
    </Card>
  );
}
