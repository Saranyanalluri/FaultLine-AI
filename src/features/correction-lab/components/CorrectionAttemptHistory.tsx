import { useMemo, useState } from 'react';
import {
  Card,
  Input,
  Select,
  StatusBadge,
  Table,
  type TableColumn,
} from '../../../components/ui';
import {
  FAILURE_CATEGORY_LABELS,
  type CorrectionCaseRecord,
  type FailureCategoryId,
  type GuidanceDisclosureClass,
} from '../../../types';
import { DISCLOSURE_CLASS_META, filterCorrectionCases } from '../../../utils';
import { CorrectionCaseComparison } from './CorrectionCaseComparison';

export interface CorrectionAttemptHistoryProps {
  cases: readonly CorrectionCaseRecord[];
  selectedCaseId: string;
  onSelectCaseId: (caseId: string) => void;
}

const DISCLOSURE_OPTIONS = [
  { value: 'all', label: 'All disclosure classes' },
  { value: 'principle_only', label: 'Principle only' },
  { value: 'boundary_hint', label: 'Boundary hint' },
  { value: 'direct_answer_leak', label: 'Direct answer leak' },
  { value: 'unreviewed', label: 'Unreviewed' },
];

const CATEGORY_OPTIONS = [
  { value: 'all', label: 'All failure categories' },
  ...(Object.keys(FAILURE_CATEGORY_LABELS) as FailureCategoryId[]).map((id) => ({
    value: id,
    label: FAILURE_CATEGORY_LABELS[id],
  })),
];

export function CorrectionAttemptHistory({
  cases,
  selectedCaseId,
  onSelectCaseId,
}: CorrectionAttemptHistoryProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<FailureCategoryId | 'all'>('all');
  const [disclosure, setDisclosure] = useState<GuidanceDisclosureClass | 'all'>('all');

  const filtered = useMemo(
    () => filterCorrectionCases(cases, { search, category, disclosure }),
    [cases, search, category, disclosure],
  );

  const activeCase =
    filtered.find((c) => c.caseId === selectedCaseId) ??
    cases.find((c) => c.caseId === selectedCaseId) ??
    filtered[0] ??
    null;

  const columns: TableColumn<CorrectionCaseRecord>[] = [
    {
      id: 'caseId',
      header: 'Case ID',
      mono: true,
      render: (row) => (
        <button
          type="button"
          onClick={() => onSelectCaseId(row.caseId)}
          className="font-mono text-xs text-[#C4B5FD] underline-offset-2 hover:underline cursor-pointer"
        >
          {row.caseId}
        </button>
      ),
    },
    {
      id: 'category',
      header: 'Category',
      render: (row) => FAILURE_CATEGORY_LABELS[row.failureCategoryId],
    },
    {
      id: 'disclosure',
      header: 'Disclosure check',
      render: (row) => {
        const meta = DISCLOSURE_CLASS_META[row.disclosureClass];
        return <StatusBadge tone={meta.tone} label={meta.shortLabel} />;
      },
    },
    {
      id: 'orig',
      header: 'Original',
      mono: true,
      render: (row) => row.original.responseVerdict ?? '—',
    },
    {
      id: 'retry',
      header: 'Simple retry',
      mono: true,
      render: (row) => row.simpleRetry.responseVerdict ?? '—',
    },
    {
      id: 'guided',
      header: 'Evidence-guided',
      mono: true,
      render: (row) => row.evidenceGuided.responseVerdict ?? '—',
    },
    {
      id: 'status',
      header: 'Outcome',
      render: (row) => {
        const tone =
          row.outcomeStatus === 'corrected'
            ? 'verified'
            : row.outcomeStatus === 'excluded_disclosure' || row.outcomeStatus === 'still_incorrect'
              ? 'failure'
              : 'neutral';
        const label =
          row.outcomeStatus === 'corrected'
            ? 'Corrected'
            : row.outcomeStatus === 'excluded_disclosure'
              ? 'Excluded (leak)'
              : row.outcomeStatus === 'still_incorrect'
                ? 'Still incorrect'
                : row.outcomeStatus === 'unscored'
                  ? 'Unscored'
                  : 'Illustrative';
        return <StatusBadge tone={tone} label={label} />;
      },
    },
  ];

  return (
    <div className="space-y-4">
      <Card padding="md" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
              Attempt History (Representative Case Traces)
            </h2>
            <p className="text-xs text-[#94A3B8]">
              Select any row to inspect side-by-side original, simple retry, and evidence-guided
              attempts with source evidence links.
            </p>
          </div>
          <span className="font-mono text-xs text-[#94A3B8]">
            {filtered.length} / {cases.length} shown
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Input
            label="Search cases"
            placeholder="Case ID, policy, guidance..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select
            label="Filter category"
            value={category}
            onChange={(e) => setCategory(e.target.value as FailureCategoryId | 'all')}
            options={CATEGORY_OPTIONS}
          />
          <Select
            label="Filter disclosure class"
            value={disclosure}
            onChange={(e) => setDisclosure(e.target.value as GuidanceDisclosureClass | 'all')}
            options={DISCLOSURE_OPTIONS}
          />
        </div>

        <Table
          caption="Correction Lab attempt history table"
          columns={columns}
          rows={filtered}
          getRowKey={(row) => row.caseId}
          emptyMessage="No correction attempts match the selected filters."
        />
      </Card>

      {activeCase && <CorrectionCaseComparison record={activeCase} />}
    </div>
  );
}
