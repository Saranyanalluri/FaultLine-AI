import { useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { LineChart as LineChartIcon, Table2 } from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  StatusBadge,
  Table,
  TableColumn,
} from '../../../components/ui';
import { AdaptiveComparisonRecord, AdaptiveCurvePoint } from '../../../types';
import { PROVENANCE_META } from '../../../utils';

export interface CumulativeDiscoveryChartProps {
  record: AdaptiveComparisonRecord;
  isValidComparison: boolean;
}

export function CumulativeDiscoveryChart({
  record,
  isValidComparison,
}: CumulativeDiscoveryChartProps) {
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const provMeta = PROVENANCE_META[record.provenance];

  const columns: TableColumn<AdaptiveCurvePoint>[] = [
    {
      id: 'calls',
      header: 'Target model calls',
      align: 'right',
      mono: true,
      render: (row) => row.modelCalls,
    },
    {
      id: 'random',
      header: 'Random cumulative sigs',
      align: 'right',
      mono: true,
      render: (row) =>
        row.randomCumulativeSignatures !== null ? row.randomCumulativeSignatures : '—',
    },
    {
      id: 'adaptive',
      header: 'Adaptive cumulative sigs',
      align: 'right',
      mono: true,
      render: (row) =>
        row.adaptiveCumulativeSignatures !== null ? row.adaptiveCumulativeSignatures : '—',
    },
    {
      id: 'seed_spread',
      header: 'Adaptive seed range',
      align: 'right',
      mono: true,
      render: (row) =>
        row.adaptiveSeedMin !== undefined &&
        row.adaptiveSeedMin !== null &&
        row.adaptiveSeedMax !== undefined &&
        row.adaptiveSeedMax !== null
          ? `${row.adaptiveSeedMin}–${row.adaptiveSeedMax}`
          : '—',
    },
  ];

  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
              Cumulative Failure Discovery Curve
            </h2>
            <StatusBadge tone={provMeta.tone} label={provMeta.label} />
          </div>
          <p className="text-xs text-[#94A3B8]">
            Unique failure signatures discovered vs. target model calls (including retries).
            {!isValidComparison && ' Note: arm budgets/settings differ — interpret curves cautiously.'}
          </p>
        </div>
        {record.curvePoints.length > 0 && (
          <Button
            variant="secondary"
            size="sm"
            aria-pressed={viewMode === 'table'}
            leadingIcon={
              viewMode === 'chart' ? (
                <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <LineChartIcon className="h-3.5 w-3.5" aria-hidden="true" />
              )
            }
            onClick={() => setViewMode((v) => (v === 'chart' ? 'table' : 'chart'))}
          >
            {viewMode === 'chart' ? 'Table view' : 'Chart view'}
          </Button>
        )}
      </div>

      {record.curvePoints.length === 0 ? (
        <EmptyState
          title="No discovery curve points recorded"
          description="Curve trajectories will appear once matched-budget runs record cumulative unique signatures."
        />
      ) : viewMode === 'chart' ? (
        <div
          className="h-[290px] w-full"
          role="img"
          aria-label="Line chart comparing cumulative unique failure signatures between random baseline and adaptive search."
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={[...record.curvePoints]}
              margin={{ top: 10, right: 24, bottom: 20, left: 0 }}
            >
              <CartesianGrid stroke="#252C38" strokeDasharray="3 3" />
              <XAxis
                dataKey="modelCalls"
                tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                axisLine={{ stroke: '#252C38' }}
                tickLine={{ stroke: '#252C38' }}
                label={{
                  value: 'Target model calls',
                  position: 'insideBottom',
                  offset: -12,
                  fill: '#94A3B8',
                  fontSize: 11,
                }}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                axisLine={{ stroke: '#252C38' }}
                tickLine={{ stroke: '#252C38' }}
              />
              <Legend wrapperStyle={{ fontSize: '12px', color: '#CBD5E1', paddingTop: '12px' }} />
              <RechartsTooltip
                content={({ active, payload, label }) => {
                  if (!active || !payload?.length) return null;
                  return (
                    <div className="rounded-[6px] border border-[#343E4F] bg-[#171C26] px-3 py-2 text-xs text-[#F1F5F9]">
                      <p className="font-mono font-medium">Calls: {label}</p>
                      <dl className="mt-1 space-y-0.5 font-mono tabular-nums">
                        {payload.map((entry) => (
                          <div
                            key={String(entry.dataKey)}
                            className="flex justify-between gap-4"
                          >
                            <dt style={{ color: entry.color }}>{entry.name}:</dt>
                            <dd>{entry.value ?? '—'}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  );
                }}
              />
              <Line
                type="monotone"
                dataKey="randomCumulativeSignatures"
                name="Random baseline"
                stroke="#60A5FA"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={{ r: 3, fill: '#60A5FA' }}
                connectNulls={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="adaptiveCumulativeSignatures"
                name="Adaptive search"
                stroke="#8B5CF6"
                strokeWidth={2}
                dot={{ r: 3, fill: '#8B5CF6' }}
                connectNulls={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <Table
          caption="Cumulative unique failure signatures by target model calls"
          columns={columns}
          rows={record.curvePoints}
          getRowKey={(row) => String(row.modelCalls)}
        />
      )}

      <p className="border-t border-[#252C38] pt-3 text-xs text-[#94A3B8] leading-relaxed">
        <strong className="font-medium text-[#CBD5E1]">Signature definition:</strong>{' '}
        {record.signatureDefinition} No confidence intervals or statistical superiority tests are
        computed in this frontend preview.
      </p>
    </Card>
  );
}
