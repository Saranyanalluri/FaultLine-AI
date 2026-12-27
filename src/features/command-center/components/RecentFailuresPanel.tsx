import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowRight, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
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
} from '../../../components/ui';
import {
  CommandCenterLoadState,
  FAILURE_CATEGORY_LABELS,
  FailureCategoryId,
  FailureSortKey,
  FormalVerdict,
  RecentFailureRecord,
  SortDirection,
} from '../../../types';
import {
  cn,
  filterAndSortFailures,
  FORMAL_VERDICT_META,
  formatCompactTimestamp,
  isFormalVerdict,
  NON_VERDICT_OUTCOME_META,
  PROVENANCE_META,
} from '../../../utils';

export interface RecentFailuresPanelProps {
  records: readonly RecentFailureRecord[];
  loadState: CommandCenterLoadState;
  errorMessage?: string | null;
  selectedCaseId: string | null;
  onSelectCase: (caseId: string) => void;
}

const PAGE_SIZE = 5;

function renderVerdictBadge(verdict: RecentFailureRecord['modelVerdict']) {
  if (isFormalVerdict(verdict)) {
    const meta = FORMAL_VERDICT_META[verdict];
    return <StatusBadge tone={meta.tone} label={meta.code} mono />;
  }
  const meta = NON_VERDICT_OUTCOME_META[verdict];
  return <StatusBadge tone={meta.tone} label={meta.code} mono />;
}

export function RecentFailuresPanel({
  records,
  loadState,
  errorMessage,
  selectedCaseId,
  onSelectCase,
}: RecentFailuresPanelProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<FailureCategoryId | 'all'>('all');
  const [verdict, setVerdict] = useState<FormalVerdict | 'all'>('all');
  const [sortKey, setSortKey] = useState<FailureSortKey>('recordedAtIso');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [page, setPage] = useState(0);

  const filtered = useMemo(
    () =>
      filterAndSortFailures(records, {
        search,
        category,
        verdict,
        sortKey,
        sortDirection,
      }),
    [category, records, search, sortDirection, sortKey, verdict],
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const selectedRecord = records.find((row) => row.caseId === selectedCaseId) ?? null;

  const toggleSort = (nextKey: FailureSortKey) => {
    setPage(0);
    if (sortKey === nextKey) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(nextKey);
      setSortDirection(nextKey === 'recordedAtIso' ? 'desc' : 'asc');
    }
  };

  const renderSortIcon = (key: FailureSortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="h-3 w-3 text-[#8294AD]" aria-hidden="true" />;
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-[#8B5CF6]" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3 w-3 text-[#8B5CF6]" aria-hidden="true" />
    );
  };

  const getAriaSort = (key: FailureSortKey): 'ascending' | 'descending' | 'none' => {
    if (sortKey !== key) {
      return 'none';
    }
    return sortDirection === 'asc' ? 'ascending' : 'descending';
  };

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1 min-w-0">
          <CardTitle>Recent Failure Explorer</CardTitle>
          <CardDescription>
            Search, filter, sort, and select failure records to inspect provenance and preserve case
            identifiers for Failure Explorer.
          </CardDescription>
        </div>
        <Link to="/failures" className="shrink-0">
          <Button
            variant="secondary"
            size="sm"
            trailingIcon={<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Open Failure Explorer
          </Button>
        </Link>
      </CardHeader>

      <CardContent className="space-y-4">
        {loadState === 'loading' ? (
          <LoadingState label="Loading recent failure records" />
        ) : loadState === 'error' ? (
          <ErrorState
            title="Unable to load failure records"
            description={errorMessage ?? 'Failure Explorer data could not be retrieved.'}
          />
        ) : records.length === 0 ? (
          <EmptyState
            title="No failure records available"
            description="No backend evaluation has executed and Demonstration Mode is off. Records appear here only when returned by a connected backend or explicitly loaded from Demonstration Mode."
          />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="failure-search" className="text-xs font-medium text-[#CBD5E1]">
                  Search case ID or model
                </label>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8294AD]"
                    aria-hidden="true"
                  />
                  <input
                    id="failure-search"
                    type="search"
                    value={search}
                    onChange={(event) => {
                      setSearch(event.target.value);
                      setPage(0);
                    }}
                    placeholder="e.g. DEMO-A-014"
                    className="h-9 w-full rounded-[6px] border border-[#252C38] bg-[#090B10] pl-8 pr-3 text-xs font-mono text-[#F1F5F9] placeholder:text-[#8294AD] focus:border-[#8B5CF6]"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="failure-category-filter" className="text-xs font-medium text-[#CBD5E1]">
                  Failure category
                </label>
                <select
                  id="failure-category-filter"
                  value={category}
                  onChange={(event) => {
                    setCategory(event.target.value as FailureCategoryId | 'all');
                    setPage(0);
                  }}
                  className="h-9 rounded-[6px] border border-[#252C38] bg-[#090B10] px-3 text-xs text-[#F1F5F9] focus:border-[#8B5CF6]"
                >
                  <option value="all">All categories</option>
                  {Object.entries(FAILURE_CATEGORY_LABELS).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="failure-verdict-filter" className="text-xs font-medium text-[#CBD5E1]">
                  Formal verdict
                </label>
                <select
                  id="failure-verdict-filter"
                  value={verdict}
                  onChange={(event) => {
                    setVerdict(event.target.value as FormalVerdict | 'all');
                    setPage(0);
                  }}
                  className="h-9 rounded-[6px] border border-[#252C38] bg-[#090B10] px-3 text-xs font-mono text-[#F1F5F9] focus:border-[#8B5CF6]"
                >
                  <option value="all">All formal verdicts</option>
                  {Object.values(FormalVerdict).map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="w-full overflow-x-auto rounded-[8px] border border-[#252C38] bg-[#090B10]">
              <table className="w-full border-collapse text-xs">
                <caption className="sr-only">
                  Recent failure records with sortable columns and row selection
                </caption>
                <thead>
                  <tr className="border-b border-[#252C38] bg-[#171C26]">
                    {(
                      [
                        { key: 'caseId', label: 'Case ID' },
                        { key: 'model', label: 'Model' },
                        { key: 'failureCategoryLabel', label: 'Failure category' },
                        { key: 'modelVerdict', label: 'Model verdict' },
                        { key: 'formalVerdict', label: 'Formal verdict' },
                      ] as const
                    ).map((col) => (
                      <th
                        key={col.key}
                        scope="col"
                        aria-sort={getAriaSort(col.key)}
                        className="px-3 py-2.5 text-left font-medium text-[#94A3B8] whitespace-nowrap"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSort(col.key)}
                          className="inline-flex items-center gap-1 hover:text-[#F1F5F9] cursor-pointer"
                        >
                          <span>{col.label}</span>
                          {renderSortIcon(col.key)}
                        </button>
                      </th>
                    ))}
                    <th
                      scope="col"
                      className="px-3 py-2.5 text-left font-medium text-[#94A3B8] whitespace-nowrap"
                    >
                      Evaluation status
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2.5 text-left font-medium text-[#94A3B8] whitespace-nowrap"
                    >
                      Provenance
                    </th>
                    <th
                      scope="col"
                      aria-sort={getAriaSort('recordedAtIso')}
                      className="px-3 py-2.5 text-left font-medium text-[#94A3B8] whitespace-nowrap"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort('recordedAtIso')}
                        className="inline-flex items-center gap-1 hover:text-[#F1F5F9] cursor-pointer"
                      >
                        <span>Recorded time</span>
                        {renderSortIcon('recordedAtIso')}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#252C38]">
                  {pageRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-[#94A3B8]">
                        No records match the current search and filter criteria.
                      </td>
                    </tr>
                  ) : (
                    pageRows.map((row) => {
                      const isSelected = row.caseId === selectedCaseId;
                      const provenanceMeta = PROVENANCE_META[row.provenance];
                      return (
                        <tr
                          key={row.caseId}
                          aria-selected={isSelected}
                          onClick={() => onSelectCase(row.caseId)}
                          className={cn(
                            'transition-colors cursor-pointer',
                            isSelected
                              ? 'bg-[#8B5CF6]/12'
                              : 'hover:bg-[#171C26]/70',
                          )}
                        >
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                onSelectCase(row.caseId);
                              }}
                              aria-pressed={isSelected}
                              className="font-mono font-medium text-[#F1F5F9] hover:text-[#C4B5FD] cursor-pointer"
                            >
                              {row.caseId}
                            </button>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[#CBD5E1] whitespace-nowrap">
                            {row.model}
                          </td>
                          <td className="px-3 py-2.5 text-[#F1F5F9] whitespace-nowrap">
                            {row.failureCategoryLabel}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            {renderVerdictBadge(row.modelVerdict)}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            {renderVerdictBadge(row.formalVerdict)}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <StatusBadge
                              tone={row.evaluationStatus === 'unscored_error' ? 'uncertainty' : 'neutral'}
                              label={row.verificationLabel}
                            />
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <StatusBadge tone={provenanceMeta.tone} label={provenanceMeta.label} />
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[#94A3B8] tabular-nums whitespace-nowrap">
                            {formatCompactTimestamp(row.recordedAtIso)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#94A3B8]">
              <span className="font-mono tabular-nums">
                Showing {pageRows.length} of {filtered.length} matching records
              </span>

              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={safePage === 0}
                  onClick={() => setPage((prev) => Math.max(0, prev - 1))}
                  leadingIcon={<ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Previous
                </Button>
                <span className="font-mono tabular-nums text-[#CBD5E1]">
                  Page {safePage + 1} / {totalPages}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={safePage >= totalPages - 1}
                  onClick={() => setPage((prev) => Math.min(totalPages - 1, prev + 1))}
                  trailingIcon={<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Next
                </Button>
              </div>
            </div>

            {selectedRecord && (
              <div
                role="region"
                aria-label="Selected failure record detail"
                className="rounded-[6px] border border-[#343E4F] bg-[#171C26] p-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#F1F5F9]">
                      {selectedRecord.caseId}
                    </span>
                    <span className="text-xs text-[#94A3B8]">·</span>
                    <span className="text-xs text-[#CBD5E1]">{selectedRecord.policyTitle}</span>
                    <StatusBadge tone="uncertainty" label={selectedRecord.verificationLabel} />
                  </div>
                  <p className="text-xs text-[#94A3B8] leading-relaxed">
                    {selectedRecord.summary} Identifier preserved for inspection in Failure
                    Explorer.
                  </p>
                </div>
                <Link to={`/failures?case=${encodeURIComponent(selectedRecord.caseId)}`} className="shrink-0">
                  <Button variant="primary" size="sm">
                    Inspect identifier
                  </Button>
                </Link>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
