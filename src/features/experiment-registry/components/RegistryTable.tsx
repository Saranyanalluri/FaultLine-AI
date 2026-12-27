import { Search } from 'lucide-react';
import {
  Button,
  Input,
  Select,
  StatusBadge,
  Table,
  type TableColumn,
} from '../../../components/ui';
import type {
  RegistryEntrySource,
  RegistryEntryStatus,
  RegistryExperimentRecord,
  RegistryFilterOptions,
} from '../../../types';
import { PROVENANCE_META, REGISTRY_STATUS_META } from '../../../utils';

export interface RegistryTableProps {
  records: readonly RegistryExperimentRecord[];
  filters: RegistryFilterOptions;
  onFiltersChange: (next: RegistryFilterOptions) => void;
  selectedId: string | null;
  onSelectRecord: (record: RegistryExperimentRecord) => void;
}

const SOURCE_LABELS: Record<RegistryEntrySource, string> = {
  local_draft: 'Local draft',
  demo_fixture: 'Demo fixture',
  backend: 'Backend',
};

function formatShortTimestamp(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

export function RegistryTable({
  records,
  filters,
  onFiltersChange,
  selectedId,
  onSelectRecord,
}: RegistryTableProps) {
  const columns: readonly TableColumn<RegistryExperimentRecord>[] = [
    {
      id: 'experiment',
      header: 'Experiment',
      render: (row) => {
        const isSelected = row.id === selectedId;
        return (
          <div className="space-y-1 min-w-[200px]">
            <button
              type="button"
              onClick={() => onSelectRecord(row)}
              className={`text-left font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6] rounded-[4px] ${
                isSelected ? 'text-[#C4B5FD]' : 'text-[#F1F5F9] hover:text-[#C4B5FD]'
              }`}
            >
              {row.title}
            </button>
            <div className="font-mono text-[11px] text-[#94A3B8] break-all">{row.id}</div>
          </div>
        );
      },
    },
    {
      id: 'status',
      header: 'Status',
      render: (row) => {
        const meta = REGISTRY_STATUS_META[row.status];
        return <StatusBadge tone={meta.tone} label={meta.label} />;
      },
    },
    {
      id: 'provenance',
      header: 'Provenance',
      render: (row) => {
        const meta = PROVENANCE_META[row.provenance];
        return (
          <div className="space-y-1">
            <StatusBadge tone={meta.tone} label={meta.label} />
            <div className="text-[11px] text-[#94A3B8]">{SOURCE_LABELS[row.source]}</div>
          </div>
        );
      },
    },
    {
      id: 'model',
      header: 'Model',
      mono: true,
      render: (row) => <span className="text-[#CBD5E1]">{row.modelId ?? '—'}</span>,
    },
    {
      id: 'strategy',
      header: 'Strategy',
      render: (row) => <span className="text-xs text-[#CBD5E1]">{row.strategyLabel}</span>,
    },
    {
      id: 'seed',
      header: 'Seed',
      mono: true,
      align: 'right',
      render: (row) => (
        <span className="text-[#CBD5E1]">{row.seed !== null ? String(row.seed) : '—'}</span>
      ),
    },
    {
      id: 'updated',
      header: 'Updated',
      mono: true,
      render: (row) => (
        <span className="text-[#94A3B8] whitespace-nowrap">
          {formatShortTimestamp(row.reproducibility.updatedAtIso ?? row.reproducibility.createdAtIso)}
        </span>
      ),
    },
    {
      id: 'action',
      header: 'Inspect',
      align: 'right',
      render: (row) => (
        <Button
          size="sm"
          variant={row.id === selectedId ? 'primary' : 'secondary'}
          onClick={() => onSelectRecord(row)}
          aria-pressed={row.id === selectedId}
        >
          {row.id === selectedId ? 'Selected' : 'Details'}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
        <div className="xl:col-span-2">
          <Input
            label="Search experiments"
            value={filters.search}
            onChange={(event) =>
              onFiltersChange({ ...filters, search: event.target.value })
            }
            placeholder="Search ID, title, model, policy, or tag…"
            helperText={undefined}
          />
        </div>

        <Select
          label="Status"
          value={filters.status}
          onChange={(event) =>
            onFiltersChange({
              ...filters,
              status: event.target.value as RegistryEntryStatus | 'all',
            })
          }
          options={[
            { value: 'all', label: 'All statuses' },
            { value: 'completed', label: 'Completed' },
            { value: 'failed', label: 'Failed' },
            { value: 'running', label: 'Running' },
            { value: 'pending', label: 'Pending' },
            { value: 'local_draft', label: 'Local draft' },
            { value: 'demo_fixture', label: 'Demo fixture' },
          ]}
        />

        <Select
          label="Strategy"
          value={filters.strategy}
          onChange={(event) =>
            onFiltersChange({
              ...filters,
              strategy: event.target.value as RegistryFilterOptions['strategy'],
            })
          }
          options={[
            { value: 'all', label: 'All strategies' },
            { value: 'fixed_suite', label: 'Fixed Suite' },
            { value: 'random_testing', label: 'Random Testing' },
            { value: 'adaptive_testing', label: 'Adaptive Testing' },
            { value: 'unknown', label: 'Unspecified' },
          ]}
        />

        <div className="grid grid-cols-2 gap-3">
          <Select
            label="Source"
            value={filters.source}
            onChange={(event) =>
              onFiltersChange({
                ...filters,
                source: event.target.value as RegistryEntrySource | 'all',
              })
            }
            options={[
              { value: 'all', label: 'All' },
              { value: 'local_draft', label: 'Local draft' },
              { value: 'demo_fixture', label: 'Demo fixture' },
              { value: 'backend', label: 'Backend' },
            ]}
          />
          <Select
            label="Sort"
            value={filters.sortBy}
            onChange={(event) =>
              onFiltersChange({
                ...filters,
                sortBy: event.target.value as RegistryFilterOptions['sortBy'],
              })
            }
            options={[
              { value: 'updated_desc', label: 'Newest' },
              { value: 'updated_asc', label: 'Oldest' },
              { value: 'title_asc', label: 'Title A–Z' },
            ]}
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 text-xs text-[#94A3B8]">
        <span className="inline-flex items-center gap-1.5">
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          Showing {records.length} matching experiment{records.length === 1 ? '' : 's'}
        </span>
        {(filters.search ||
          filters.status !== 'all' ||
          filters.strategy !== 'all' ||
          filters.source !== 'all') && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              onFiltersChange({
                search: '',
                status: 'all',
                strategy: 'all',
                source: 'all',
                sortBy: filters.sortBy,
              })
            }
          >
            Clear filters
          </Button>
        )}
      </div>

      <Table
        caption="Registered FaultLine AI experiments, local drafts, and demonstration fixtures"
        columns={columns}
        rows={records}
        getRowKey={(row) => `${row.source}:${row.id}`}
        emptyMessage="No experiments match the current search and filter criteria."
      />
    </div>
  );
}
