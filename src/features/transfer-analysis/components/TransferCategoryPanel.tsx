import { Card, StatusBadge, Table, type TableColumn } from '../../../components/ui';
import type { TransferCategoryDatum } from '../../../types';
import { formatMetricValue } from '../../../utils';

export interface TransferCategoryPanelProps {
  categories: readonly TransferCategoryDatum[];
}

export function TransferCategoryPanel({ categories }: TransferCategoryPanelProps) {
  const columns: TableColumn<TransferCategoryDatum>[] = [
    {
      id: 'label',
      header: 'Failure category',
      render: (row) => <span className="font-medium text-[#F1F5F9]">{row.label}</span>,
    },
    {
      id: 'evaluated',
      header: 'Scored / Unscored',
      align: 'right',
      mono: true,
      render: (row) => `${row.evaluatedCount} / ${row.unscoredCount}`,
    },
    {
      id: 'baseline',
      header: 'Baseline acc.',
      align: 'right',
      mono: true,
      render: (row) =>
        row.baselineAccuracyPercent !== null
          ? `${formatMetricValue(row.baselineAccuracyPercent, 1)}% (${row.baselineCorrect ?? '—'})`
          : '—',
    },
    {
      id: 'guided',
      header: 'Guided acc.',
      align: 'right',
      mono: true,
      render: (row) =>
        row.guidedAccuracyPercent !== null
          ? `${formatMetricValue(row.guidedAccuracyPercent, 1)}% (${row.guidedCorrect ?? '—'})`
          : '—',
    },
    {
      id: 'flips',
      header: 'Fixed / Regressed',
      align: 'right',
      mono: true,
      render: (row) => (
        <span>
          <span className="text-[#34D399]">+{row.fixedCount}</span>
          {' / '}
          <span className={row.regressedCount > 0 ? 'text-[#F87171]' : 'text-[#94A3B8]'}>
            -{row.regressedCount}
          </span>
        </span>
      ),
    },
    {
      id: 'delta',
      header: 'Delta (pp)',
      align: 'right',
      mono: true,
      render: (row) => {
        if (row.deltaPp === null) return <span className="text-[#8294AD]">—</span>;
        const tone = row.deltaPp > 0 ? 'verified' : row.deltaPp < 0 ? 'failure' : 'neutral';
        return (
          <StatusBadge
            tone={tone}
            label={`${formatMetricValue(row.deltaPp, 1, true)} pp`}
            mono
          />
        );
      },
    },
  ];

  return (
    <Card padding="md" className="space-y-4">
      <div className="space-y-1">
        <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
          Category-Level Held-Out Breakdown
        </h2>
        <p className="text-xs text-[#94A3B8]">
          Per-category accuracy deltas on unseen cases. Positive gains, zero ties, and negative
          regressions are displayed without clamping.
        </p>
      </div>

      <Table
        caption="Transfer performance breakdown by failure category"
        columns={columns}
        rows={categories}
        getRowKey={(row) => row.categoryId}
        emptyMessage="No category breakdown recorded for this held-out split."
      />
    </Card>
  );
}
