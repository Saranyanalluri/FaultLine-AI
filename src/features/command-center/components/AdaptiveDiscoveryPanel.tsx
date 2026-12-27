import { useState } from 'react';
import { Link } from 'react-router-dom';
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
import { ArrowRight, LineChart as LineChartIcon, Table2 } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  LoadingState,
  StatusBadge,
  Table,
  TableColumn,
} from '../../../components/ui';
import {
  CommandCenterLoadState,
  DiscoveryComparison,
  DiscoveryCurvePoint,
} from '../../../types';
import { PROVENANCE_META } from '../../../utils';

export interface AdaptiveDiscoveryPanelProps {
  data: DiscoveryComparison | null;
  loadState: CommandCenterLoadState;
  errorMessage?: string | null;
}

export function AdaptiveDiscoveryPanel({
  data,
  loadState,
  errorMessage,
}: AdaptiveDiscoveryPanelProps) {
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const provenanceMeta = data ? PROVENANCE_META[data.provenance] : null;

  const columns: TableColumn<DiscoveryCurvePoint>[] = [
    {
      id: 'calls',
      header: 'Target model calls',
      align: 'right',
      mono: true,
      render: (row) => row.modelCalls,
    },
    {
      id: 'random',
      header: 'Random testing (cumulative)',
      align: 'right',
      mono: true,
      render: (row) => row.randomCumulativeSignatures,
    },
    {
      id: 'adaptive',
      header: 'Adaptive testing (cumulative)',
      align: 'right',
      mono: true,
      render: (row) => row.adaptiveCumulativeSignatures,
    },
  ];

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Adaptive vs. Random Discovery</CardTitle>
            {provenanceMeta && (
              <StatusBadge tone={provenanceMeta.tone} label={provenanceMeta.label} />
            )}
          </div>
          <CardDescription>
            Cumulative unique failure signatures discovered under a matched target-model call budget.
          </CardDescription>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {data && (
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
              onClick={() => setViewMode((prev) => (prev === 'chart' ? 'table' : 'chart'))}
            >
              {viewMode === 'chart' ? 'Table view' : 'Chart view'}
            </Button>
          )}
          <Link to="/adaptive">
            <Button
              variant="ghost"
              size="sm"
              trailingIcon={<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Adaptive Arena
            </Button>
          </Link>
        </div>
      </CardHeader>

      <CardContent className="flex-1 space-y-3">
        {loadState === 'loading' ? (
          <LoadingState label="Loading discovery curves" />
        ) : loadState === 'error' ? (
          <ErrorState
            title="Unable to load discovery curves"
            description={errorMessage ?? 'Matched-budget discovery series could not be loaded.'}
          />
        ) : !data ? (
          <EmptyState
            title="Matched-budget comparison required"
            description="Discovery curves are displayed only when Random and Adaptive testing share the same model, call budget, and failure signature definition."
          />
        ) : (
          <>
            <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs">
              <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] px-3 py-2">
                <dt className="text-[#94A3B8]">Model identifier</dt>
                <dd className="mt-0.5 font-mono text-[#F1F5F9]">{data.modelId}</dd>
              </div>
              <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] px-3 py-2">
                <dt className="text-[#94A3B8]">Call budget</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-[#F1F5F9]">
                  {data.callBudget} model calls
                </dd>
              </div>
              <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] px-3 py-2">
                <dt className="text-[#94A3B8]">Seeds</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-[#F1F5F9]">
                  {data.seedCount !== null ? `${data.seedCount} seeds` : 'Not specified'}
                </dd>
              </div>
            </dl>

            {viewMode === 'chart' ? (
              <div
                className="h-[260px] w-full"
                role="img"
                aria-label="Line chart comparing cumulative unique failure signatures between random testing and adaptive testing across target model calls."
              >
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={[...data.points]}
                    margin={{ top: 10, right: 20, bottom: 16, left: 0 }}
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
                        offset: -10,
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
                    <Legend
                      wrapperStyle={{ fontSize: '12px', color: '#CBD5E1', paddingTop: '10px' }}
                    />
                    <RechartsTooltip
                      content={({ active, payload, label }) => {
                        if (!active || !payload?.length) {
                          return null;
                        }
                        return (
                          <div className="rounded-[6px] border border-[#343E4F] bg-[#171C26] px-3 py-2 text-xs text-[#F1F5F9]">
                            <p className="font-mono font-medium">Calls: {label}</p>
                            <dl className="mt-1 space-y-0.5 font-mono tabular-nums">
                              {payload.map((entry) => (
                                <div key={String(entry.dataKey)} className="flex justify-between gap-4">
                                  <dt style={{ color: entry.color }}>{entry.name}:</dt>
                                  <dd>{entry.value}</dd>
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
                      name="Random testing"
                      stroke="#60A5FA"
                      strokeWidth={2}
                      strokeDasharray="5 4"
                      dot={{ r: 3, fill: '#60A5FA' }}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="adaptiveCumulativeSignatures"
                      name="Adaptive testing"
                      stroke="#8B5CF6"
                      strokeWidth={2}
                      dot={{ r: 3, fill: '#8B5CF6' }}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <Table
                caption="Cumulative unique failure signatures by target model calls"
                columns={columns}
                rows={data.points}
                getRowKey={(row) => String(row.modelCalls)}
              />
            )}

            <p className="border-t border-[#252C38] pt-3 text-xs text-[#94A3B8] leading-relaxed">
              <strong className="font-medium text-[#CBD5E1]">Signature definition:</strong>{' '}
              {data.signatureDefinition} No confidence intervals or statistical superiority claims
              are computed in this view.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
