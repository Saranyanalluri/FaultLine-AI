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
  VerdictPerformanceDatum,
  VerdictPerformanceSummary,
} from '../../../types';
import { computeRatePercent, PROVENANCE_META } from '../../../utils';

export interface VerdictPerformancePanelProps {
  data: VerdictPerformanceSummary | null;
  loadState: CommandCenterLoadState;
  errorMessage?: string | null;
}

export function VerdictPerformancePanel({
  data,
  loadState,
  errorMessage,
}: VerdictPerformancePanelProps) {
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const provenanceMeta = data ? PROVENANCE_META[data.provenance] : null;

  const chartData =
    data?.items.map((row) => ({
      ...row,
      axisLabel: `${row.verdict} (n=${row.totalCases})`,
    })) ?? [];

  const columns: TableColumn<VerdictPerformanceDatum>[] = [
    {
      id: 'verdict',
      header: 'Formal verdict',
      mono: true,
      render: (row) => row.verdict,
    },
    {
      id: 'correct',
      header: 'Correct',
      align: 'right',
      mono: true,
      render: (row) => <span className="text-[#34D399]">{row.correctCount}</span>,
    },
    {
      id: 'incorrect',
      header: 'Incorrect',
      align: 'right',
      mono: true,
      render: (row) => <span className="text-[#F87171]">{row.incorrectCount}</span>,
    },
    {
      id: 'unscored',
      header: 'Unscored',
      align: 'right',
      mono: true,
      render: (row) => <span className="text-[#FBBF24]">{row.unscoredCount}</span>,
    },
    {
      id: 'total',
      header: 'Sample (n)',
      align: 'right',
      mono: true,
      render: (row) => row.totalCases,
    },
    {
      id: 'accuracy',
      header: 'Scored accuracy',
      align: 'right',
      mono: true,
      render: (row) => {
        const scored = row.correctCount + row.incorrectCount;
        const rate = computeRatePercent(row.correctCount, scored, 1);
        return rate !== null ? `${rate.toFixed(1)}%` : '—';
      },
    },
  ];

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Formal Verdict Performance</CardTitle>
            {provenanceMeta && (
              <StatusBadge tone={provenanceMeta.tone} label={provenanceMeta.label} />
            )}
          </div>
          <CardDescription>
            Correct, incorrect, and unscored outcomes grouped by formal verdict class.
          </CardDescription>
        </div>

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
      </CardHeader>

      <CardContent className="flex-1 space-y-3">
        {loadState === 'loading' ? (
          <LoadingState label="Loading verdict performance" />
        ) : loadState === 'error' ? (
          <ErrorState
            title="Unable to load verdict performance"
            description={errorMessage ?? 'The backend did not return verdict-level breakdown counts.'}
          />
        ) : !data ? (
          <EmptyState
            title="No verdict breakdown loaded"
            description="Unscored timeouts, unknowns, and malformed outputs are tracked separately once experiment data is available."
          />
        ) : (
          <>
            {viewMode === 'chart' ? (
              <div
                className="h-[310px] w-full"
                role="img"
                aria-label="Stacked bar chart showing correct, incorrect, and unscored counts across ELIGIBLE, NOT_ELIGIBLE, UNDETERMINABLE, and CONTRADICTORY verdicts. Use Table view for the full accessible table."
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    margin={{ top: 8, right: 16, bottom: 20, left: 0 }}
                  >
                    <CartesianGrid stroke="#252C38" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="verdict"
                      tick={{ fill: '#CBD5E1', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                      axisLine={{ stroke: '#252C38' }}
                      tickLine={false}
                      interval={0}
                      height={36}
                    />
                    <YAxis
                      tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                      axisLine={{ stroke: '#252C38' }}
                      tickLine={{ stroke: '#252C38' }}
                      allowDecimals={false}
                    />
                    <Legend
                      wrapperStyle={{ fontSize: '12px', color: '#CBD5E1', paddingTop: '8px' }}
                    />
                    <RechartsTooltip
                      cursor={{ fill: 'rgba(139, 92, 246, 0.08)' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) {
                          return null;
                        }
                        const row = payload[0]?.payload as VerdictPerformanceDatum | undefined;
                        if (!row) {
                          return null;
                        }
                        const scored = row.correctCount + row.incorrectCount;
                        const accuracy = computeRatePercent(row.correctCount, scored, 1);
                        return (
                          <div className="rounded-[6px] border border-[#343E4F] bg-[#171C26] px-3 py-2 text-xs text-[#F1F5F9]">
                            <p className="font-mono font-medium">
                              {row.verdict} (n={row.totalCases})
                            </p>
                            <dl className="mt-1.5 space-y-0.5 font-mono tabular-nums">
                              <div className="flex justify-between gap-4 text-[#34D399]">
                                <dt>Correct:</dt>
                                <dd>{row.correctCount}</dd>
                              </div>
                              <div className="flex justify-between gap-4 text-[#F87171]">
                                <dt>Incorrect:</dt>
                                <dd>{row.incorrectCount}</dd>
                              </div>
                              <div className="flex justify-between gap-4 text-[#FBBF24]">
                                <dt>Unscored:</dt>
                                <dd>{row.unscoredCount}</dd>
                              </div>
                              <div className="flex justify-between gap-4 border-t border-[#252C38] pt-1 text-[#CBD5E1]">
                                <dt>Scored acc:</dt>
                                <dd>{accuracy !== null ? `${accuracy.toFixed(1)}%` : '—'}</dd>
                              </div>
                            </dl>
                          </div>
                        );
                      }}
                    />
                    <Bar
                      dataKey="correctCount"
                      name="Correct verdicts"
                      stackId="verdicts"
                      fill="#34D399"
                    />
                    <Bar
                      dataKey="incorrectCount"
                      name="Incorrect verdicts"
                      stackId="verdicts"
                      fill="#F87171"
                    />
                    <Bar
                      dataKey="unscoredCount"
                      name="Unscored outcomes"
                      stackId="verdicts"
                      fill="#FBBF24"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <Table
                caption="Model correctness and unscored counts by formal verdict"
                columns={columns}
                rows={data.items}
                getRowKey={(row) => row.verdict}
              />
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#252C38] pt-3 text-xs text-[#94A3B8]">
              <span>
                Unscored outcomes (timeouts, solver unknown, malformed output, execution errors) are
                excluded from accuracy denominators.
              </span>
              <span className="font-mono tabular-nums text-[#CBD5E1]">
                {data.items.map((row) => `${row.verdict}: n=${row.totalCases}`).join(' · ')}
              </span>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
