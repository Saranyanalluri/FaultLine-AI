import { useState } from 'react';
import { Link } from 'react-router-dom';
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
import { ArrowRight, BarChart3, Table2 } from 'lucide-react';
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
  FailureCategoryDatum,
  FailureDistribution,
} from '../../../types';
import { computeRatePercent, PROVENANCE_META } from '../../../utils';

export interface FailureDistributionPanelProps {
  data: FailureDistribution | null;
  loadState: CommandCenterLoadState;
  errorMessage?: string | null;
}

export function FailureDistributionPanel({
  data,
  loadState,
  errorMessage,
}: FailureDistributionPanelProps) {
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const provenanceMeta = data ? PROVENANCE_META[data.provenance] : null;

  const columns: TableColumn<FailureCategoryDatum>[] = [
    {
      id: 'category',
      header: 'Failure category',
      render: (row) => (
        <div>
          <p className="font-medium text-[#F1F5F9]">{row.label}</p>
          <p className="text-xs text-[#94A3B8]">{row.description}</p>
        </div>
      ),
    },
    {
      id: 'failures',
      header: 'Failures',
      align: 'right',
      mono: true,
      render: (row) => row.failureCount,
    },
    {
      id: 'evaluated',
      header: 'Evaluated denominator',
      align: 'right',
      mono: true,
      render: (row) => (row.evaluatedCount !== null ? row.evaluatedCount : '—'),
    },
    {
      id: 'rate',
      header: 'Category rate',
      align: 'right',
      mono: true,
      render: (row) => {
        const rate = computeRatePercent(row.failureCount, row.evaluatedCount, 1);
        return rate !== null ? `${rate.toFixed(1)}%` : '—';
      },
    },
  ];

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Failure Distribution</CardTitle>
            {provenanceMeta && (
              <StatusBadge tone={provenanceMeta.tone} label={provenanceMeta.label} />
            )}
          </div>
          <CardDescription>
            Failure counts across ten reasoning vulnerability categories.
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
                  <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                )
              }
              onClick={() => setViewMode((prev) => (prev === 'chart' ? 'table' : 'chart'))}
            >
              {viewMode === 'chart' ? 'Table view' : 'Chart view'}
            </Button>
          )}
          <Link to="/failures">
            <Button
              variant="ghost"
              size="sm"
              trailingIcon={<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Explorer
            </Button>
          </Link>
        </div>
      </CardHeader>

      <CardContent className="flex-1 space-y-3">
        {loadState === 'loading' ? (
          <LoadingState label="Loading failure distribution" />
        ) : loadState === 'error' ? (
          <ErrorState
            title="Unable to load failure distribution"
            description={errorMessage ?? 'The backend did not return category failure counts.'}
          />
        ) : !data ? (
          <EmptyState
            title="No failure distribution loaded"
            description="Connect a backend experiment or enable Demonstration Mode explicitly to inspect category-level failure counts."
          />
        ) : (
          <>
            {viewMode === 'chart' ? (
              <div
                className="h-[310px] w-full"
                role="img"
                aria-label="Horizontal bar chart showing failure counts across ten reasoning categories. Use Table view for the full accessible data table."
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={[...data.items]}
                    layout="vertical"
                    margin={{ top: 4, right: 20, bottom: 4, left: 8 }}
                  >
                    <CartesianGrid
                      stroke="#252C38"
                      strokeDasharray="3 3"
                      horizontal={false}
                    />
                    <XAxis
                      type="number"
                      tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                      axisLine={{ stroke: '#252C38' }}
                      tickLine={{ stroke: '#252C38' }}
                      allowDecimals={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="label"
                      width={142}
                      tick={{ fill: '#CBD5E1', fontSize: 11 }}
                      axisLine={{ stroke: '#252C38' }}
                      tickLine={false}
                    />
                    <RechartsTooltip
                      cursor={{ fill: 'rgba(139, 92, 246, 0.08)' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) {
                          return null;
                        }
                        const item = payload[0]?.payload as FailureCategoryDatum | undefined;
                        if (!item) {
                          return null;
                        }
                        const rate = computeRatePercent(
                          item.failureCount,
                          item.evaluatedCount,
                          1,
                        );
                        return (
                          <div className="rounded-[6px] border border-[#343E4F] bg-[#171C26] px-3 py-2 text-xs text-[#F1F5F9]">
                            <p className="font-medium">{item.label}</p>
                            <p className="mt-1 font-mono text-[#CBD5E1] tabular-nums">
                              Failures: {item.failureCount}
                              {item.evaluatedCount !== null ? ` / ${item.evaluatedCount}` : ''}
                              {rate !== null ? ` (${rate.toFixed(1)}%)` : ''}
                            </p>
                            <p className="mt-1 text-[11px] text-[#94A3B8] max-w-[220px]">
                              {item.description}
                            </p>
                          </div>
                        );
                      }}
                    />
                    <Bar dataKey="failureCount" name="Failure count" radius={[0, 4, 4, 0]}>
                      {data.items.map((item) => (
                        <Cell
                          key={item.id}
                          fill={item.failureCount === 0 ? '#34D399' : '#8B5CF6'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <Table
                caption="Failure counts and evaluated denominators by reasoning category"
                columns={columns}
                rows={data.items}
                getRowKey={(row) => row.id}
              />
            )}

            <p className="border-t border-[#252C38] pt-3 text-xs text-[#94A3B8] leading-relaxed">
              <strong className="font-medium text-[#CBD5E1]">
                {data.exclusive ? 'Mutually exclusive categories:' : 'Non-exclusive categories:'}
              </strong>{' '}
              {data.exclusivityNote}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
