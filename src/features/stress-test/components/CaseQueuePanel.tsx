import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpDown, ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import {
  Button,
  CodeBlock,
  Drawer,
  EmptyState,
  Input,
  Select,
  StatusBadge,
} from '../../../components/ui';
import { useAppState } from '../../../state';
import { DataProvenance, ExperimentCaseRecord } from '../../../types';
import { MUTATION_CATEGORY_LABELS } from '../../../utils';

export interface CaseQueuePanelProps {
  cases: readonly ExperimentCaseRecord[];
}

type SortKey = 'caseId' | 'mutationCategory' | 'status' | 'evaluationStatus';

const PAGE_SIZE = 5;

export function CaseQueuePanel({ cases }: CaseQueuePanelProps) {
  const { setSelectedFailureFixtureId } = useAppState();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sortKey, setSortKey] = useState<SortKey>('caseId');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(0);
  const [selectedCase, setSelectedCase] = useState<ExperimentCaseRecord | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = cases.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && item.mutationCategory !== categoryFilter) return false;
      if (q) {
        const hay = `${item.caseId} ${item.mutationCategory} ${item.modelVerdict ?? ''} ${item.formalVerdict ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      const av = String(a[sortKey]);
      const bv = String(b[sortKey]);
      return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    });
  }, [cases, search, statusFilter, categoryFilter, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageItems = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  if (cases.length === 0) {
    return (
      <EmptyState
        title="Case queue is empty"
        description="No experiment cases have been generated or executed. Connect a verified backend or activate Demonstration Mode to inspect static illustrative snapshots."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Input
          label="Search cases"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
          placeholder="Search Case ID or verdict..."
        />
        <Select
          label="Filter by case status"
          value={statusFilter}
          options={[
            { value: 'all', label: 'All statuses' },
            { value: 'queued', label: 'Queued' },
            { value: 'running', label: 'Running' },
            { value: 'scored', label: 'Scored' },
            { value: 'retry_scheduled', label: 'Retry scheduled' },
            { value: 'unscored', label: 'Unscored' },
            { value: 'failed', label: 'Failed' },
          ]}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(0);
          }}
        />
        <Select
          label="Filter by mutation category"
          value={categoryFilter}
          options={[
            { value: 'all', label: 'All categories' },
            ...Object.entries(MUTATION_CATEGORY_LABELS).map(([id, label]) => ({
              value: id,
              label,
            })),
          ]}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(0);
          }}
        />
      </div>

      <div className="overflow-x-auto rounded-[6px] border border-[#252C38]">
        <table className="w-full min-w-[780px] border-collapse text-left text-xs">
          <caption className="sr-only">Experiment case queue</caption>
          <thead className="bg-[#171C26] text-[#94A3B8]">
            <tr className="border-b border-[#252C38]">
              <SortHeader label="Case ID" onClick={() => toggleSort('caseId')} />
              <SortHeader label="Mutation category" onClick={() => toggleSort('mutationCategory')} />
              <SortHeader label="Case status" onClick={() => toggleSort('status')} />
              <th scope="col" className="px-3 py-2.5 font-medium">Model verdict</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Formal verdict</th>
              <SortHeader label="Evaluation" onClick={() => toggleSort('evaluationStatus')} />
              <th scope="col" className="px-3 py-2.5 font-medium text-right">Target calls</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Provenance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#252C38] bg-[#090B10]">
            {pageItems.map((row) => (
              <tr
                key={row.caseId}
                tabIndex={0}
                onClick={() => setSelectedCase(row)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedCase(row);
                  }
                }}
                className="cursor-pointer hover:bg-[#11151D] focus:bg-[#11151D]"
              >
                <td className="px-3 py-2.5 font-mono text-[#F1F5F9]">{row.caseId}</td>
                <td className="px-3 py-2.5 text-[#CBD5E1]">
                  {MUTATION_CATEGORY_LABELS[row.mutationCategory]}
                </td>
                <td className="px-3 py-2.5 font-mono text-[#CBD5E1]">{row.status}</td>
                <td className="px-3 py-2.5 font-mono text-[#CBD5E1]">
                  {row.modelVerdict ?? '—'}
                </td>
                <td className="px-3 py-2.5 font-mono text-[#CBD5E1]">
                  {row.formalVerdict ?? '—'}
                </td>
                <td className="px-3 py-2.5">
                  <StatusBadge
                    tone={
                      row.evaluationStatus === 'match'
                        ? 'verified'
                        : row.evaluationStatus === 'mismatch'
                          ? 'failure'
                          : row.evaluationStatus === 'unscored'
                            ? 'uncertainty'
                            : 'neutral'
                    }
                    label={row.evaluationStatus}
                  />
                </td>
                <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#CBD5E1]">
                  {row.targetModelCalls === null ? '—' : row.targetModelCalls}
                </td>
                <td className="px-3 py-2.5">
                  <StatusBadge
                    tone={row.provenance === DataProvenance.DEMO_FIXTURE ? 'uncertainty' : 'neutral'}
                    label={row.provenance}
                    mono
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-xs text-[#94A3B8]">
        <span>
          Showing {pageItems.length} of {filtered.length} matching case(s)
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={safePage === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            leadingIcon={<ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Prev
          </Button>
          <span className="font-mono tabular-nums">
            {safePage + 1} / {totalPages}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={safePage >= totalPages - 1}
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            leadingIcon={<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Next
          </Button>
        </div>
      </div>

      <Drawer
        open={Boolean(selectedCase)}
        onClose={() => setSelectedCase(null)}
        title={selectedCase ? `Case Detail — ${selectedCase.caseId}` : 'Case Detail'}
        side="right"
        className="max-w-lg"
      >
        {selectedCase && (
          <div className="p-5 space-y-5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge
                tone={selectedCase.provenance === DataProvenance.DEMO_FIXTURE ? 'uncertainty' : 'neutral'}
                label={selectedCase.provenance}
                mono
              />
              <StatusBadge
                tone={selectedCase.evaluationStatus === 'mismatch' ? 'failure' : selectedCase.evaluationStatus === 'match' ? 'verified' : 'neutral'}
                label={selectedCase.evaluationStatus}
              />
            </div>

            <div className="space-y-1.5">
              <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">Policy Snapshot</h3>
              <p className="text-[#CBD5E1]">{selectedCase.policySnapshotTitle}</p>
            </div>

            <div className="space-y-2">
              <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">Applicant Facts</h3>
              <ul className="space-y-1.5">
                {selectedCase.applicantFactsSummary.map((fact) => (
                  <li
                    key={fact.fieldId}
                    className="rounded-[4px] border border-[#252C38] bg-[#090B10] px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <span className="font-mono text-[#CBD5E1]">{fact.fieldId}</span>
                    <span className="font-mono text-[#94A3B8]">
                      {fact.state}: {fact.valueSummary}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-[4px] border border-[#252C38] bg-[#090B10] p-2.5">
                <div className="text-[#94A3B8]">Model verdict</div>
                <div className="mt-1 font-mono text-sm text-[#F1F5F9]">
                  {selectedCase.modelVerdict ?? '—'}
                </div>
              </div>
              <div className="rounded-[4px] border border-[#252C38] bg-[#090B10] p-2.5">
                <div className="text-[#94A3B8]">Formal verdict</div>
                <div className="mt-1 font-mono text-sm text-[#F1F5F9]">
                  {selectedCase.formalVerdict ?? '—'}
                </div>
              </div>
            </div>

            <CodeBlock
              title="Prompt"
              language="text"
              code={selectedCase.promptPreview ?? 'Unavailable — no prompt dispatched in preview mode.'}
            />
            <CodeBlock
              title="Model Response"
              language="text"
              code={selectedCase.modelResponseText ?? 'Unavailable — no model response recorded.'}
            />

            <dl className="grid grid-cols-2 gap-2 rounded-[6px] border border-[#252C38] bg-[#090B10] p-3">
              <div>
                <dt className="text-[#94A3B8]">Provider</dt>
                <dd className="font-mono text-[#CBD5E1]">
                  {selectedCase.executionMetadata.providerId ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[#94A3B8]">Model</dt>
                <dd className="font-mono text-[#CBD5E1]">
                  {selectedCase.executionMetadata.modelId ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[#94A3B8]">Recorded at</dt>
                <dd className="font-mono text-[#CBD5E1]">
                  {selectedCase.executionMetadata.recordedAtIso ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[#94A3B8]">Solver status</dt>
                <dd className="font-mono text-[#CBD5E1]">
                  {selectedCase.executionMetadata.solverStatus ?? '—'}
                </dd>
              </div>
            </dl>

            {selectedCase.linkedFailureCaseId && (
              <Link
                to={`/failures?case=${encodeURIComponent(selectedCase.linkedFailureCaseId)}`}
                onClick={() => setSelectedFailureFixtureId(selectedCase.linkedFailureCaseId ?? null)}
                className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#43306E] bg-[#181428] px-3 py-2 text-xs font-medium text-[#C4B5FD] hover:bg-[#221B3A]"
              >
                <span>Open in Failure Explorer ({selectedCase.linkedFailureCaseId})</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}

function SortHeader({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <th scope="col" className="px-3 py-2.5 font-medium">
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-1 hover:text-[#F1F5F9] cursor-pointer"
      >
        <span>{label}</span>
        <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
      </button>
    </th>
  );
}
