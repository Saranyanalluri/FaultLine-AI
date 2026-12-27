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
  Table,
  TableColumn,
} from '../../../components/ui';
import { AdaptiveCategoryEffectiveness } from '../../../types';

export interface CategoryEffectivenessPanelProps {
  items: readonly AdaptiveCategoryEffectiveness[];
}

export function CategoryEffectivenessPanel({ items }: CategoryEffectivenessPanelProps) {
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');

  const columns: TableColumn<AdaptiveCategoryEffectiveness>[] = [
    {
      id: 'category',
      header: 'Mutation category',
      render: (row) => <span className="font-medium text-[#F1F5F9]">{row.label}</span>,
    },
    {
      id: 'rand_attempts',
      header: 'Random calls',
      align: 'right',
      mono: true,
      render: (row) => row.randomAttempts ?? '—',
    },
    {
      id: 'rand_sigs',
      header: 'Random sigs',
      align: 'right',
      mono: true,
      render: (row) => row.randomUniqueSignatures ?? '—',
    },
    {
      id: 'adap_attempts',
      header: 'Adaptive calls',
      align: 'right',
      mono: true,
      render: (row) => row.adaptiveAttempts ?? '—',
    },
    {
      id: 'adap_sigs',
      header: 'Adaptive sigs',
      align: 'right',
      mono: true,
      render: (row) => row.adaptiveUniqueSignatures ?? '—',
    },
    {
      id: 'weight',
      header: 'Final weight',
      align: 'right',
      mono: true,
      render: (row) =>
        row.finalAdaptiveWeight !== null ? row.finalAdaptiveWeight.toFixed(2) : '—',
    },
  ];

  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
            Failure Category Effectiveness
          </h2>
          <p className="text-xs text-[#94A3B8]">
            Compares unique failure signatures discovered per mutation category across Random and
            Adaptive arms alongside final adaptive sampling weights.
          </p>
        </div>
        {items.length > 0 && (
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

      {items.length === 0 ? (
        <EmptyState
          title="No category effectiveness breakdown available"
          description="Per-category allocations and unique signature yields are shown when recorded by both comparison arms."
        />
      ) : viewMode === 'chart' ? (
        <div
          className="h-[260px] w-full"
          role="img"
          aria-label="Grouped bar chart comparing unique failure signatures by mutation category for random versus adaptive testing."
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={[...items]}
              margin={{ top: 10, right: 20, bottom: 28, left: 0 }}
            >
              <CartesianGrid stroke="#252C38" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: '#94A3B8', fontSize: 10 }}
                axisLine={{ stroke: '#252C38' }}
                tickLine={{ stroke: '#252C38' }}
                interval={0}
                angle={-15}
                textAnchor="end"
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                axisLine={{ stroke: '#252C38' }}
                tickLine={{ stroke: '#252C38' }}
              />
              <Legend wrapperStyle={{ fontSize: '12px', color: '#CBD5E1', paddingTop: '14px' }} />
              <RechartsTooltip
                content={({ active, payload, label }) => {
                  if (!active || !payload?.length) return null;
                  return (
                    <div className="rounded-[6px] border border-[#343E4F] bg-[#171C26] px-3 py-2 text-xs text-[#F1F5F9]">
                      <p className="font-medium">{label}</p>
                      <dl className="mt-1 space-y-0.5 font-mono tabular-nums">
                        {payload.map((entry) => (
                          <div key={String(entry.dataKey)} className="flex justify-between gap-4">
                            <dt style={{ color: entry.color }}>{entry.name}:</dt>
                            <dd>{entry.value ?? '—'}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  );
                }}
              />
              <Bar
                dataKey="randomUniqueSignatures"
                name="Random sigs"
                fill="#60A5FA"
                radius={[3, 3, 0, 0]}
                isAnimationActive={false}
              />
              <Bar
                dataKey="adaptiveUniqueSignatures"
                name="Adaptive sigs"
                fill="#8B5CF6"
                radius={[3, 3, 0, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <Table
          caption="Failure category effectiveness across Random and Adaptive arms"
          columns={columns}
          rows={items}
          getRowKey={(row) => row.categoryId}
        />
      )}
    </Card>
  );
}
