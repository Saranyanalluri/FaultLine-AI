import { useMemo, useState } from 'react';
import { ArrowUpDown, ChevronLeft, ChevronRight, RotateCcw, Search } from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  Input,
  Select,
  StatusBadge,
} from '../../../components/ui';
import {
  DataProvenance,
  EvidenceAvailability,
  EvidenceEvaluationStatus,
  FailureClassificationId,
  FailureEvidenceRecord,
  FailureExplorerFilterOptions,
  FormalVerdict,
  MutationCategoryId,
  NonVerdictOutcome,
} from '../../../types';
import {
  ALL_CLASSIFICATION_META,
  EVALUATION_STATUS_LABELS,
  EVIDENCE_AVAILABILITY_LABELS,
  MUTATION_CATEGORY_CATALOG,
  SemanticTone,
} from '../../../utils';

export interface FailureRecordsTableProps {
  allRecords: readonly FailureEvidenceRecord[];
  filteredRecords: readonly FailureEvidenceRecord[];
  selectedCaseId: string | null;
  filters: FailureExplorerFilterOptions;
  onFiltersChange: (next: FailureExplorerFilterOptions) => void;
  onResetFilters: () => void;
  onSelectCase: (caseId: string) => void;
}

const PAGE_SIZE = 10;

function getEvalTone(status: EvidenceEvaluationStatus): SemanticTone {
  switch (status) {
    case 'correct_agreement':
      return 'verified';
    case 'incorrect_verdict':
    case 'contradiction_missed':
      return 'failure';
    case 'unjustified_certainty':
      return 'uncertainty';
    case 'unscored_outcome':
      return 'info';
    default:
      return 'neutral';
  }
}

function getVerdictTone(verdict: FormalVerdict | NonVerdictOutcome | null): SemanticTone {
  switch (verdict) {
    case FormalVerdict.ELIGIBLE:
      return 'verified';
    case FormalVerdict.NOT_ELIGIBLE:
      return 'failure';
    case FormalVerdict.UNDETERMINABLE:
      return 'uncertainty';
    case FormalVerdict.CONTRADICTORY:
      return 'accent';
    case null:
      return 'neutral';
    default:
      return 'info';
  }
}

export function FailureRecordsTable({
  allRecords,
  filteredRecords,
  selectedCaseId,
  filters,
  onFiltersChange,
  onResetFilters,
  onSelectCase,
}: FailureRecordsTableProps) {
  const [page, setPage] = useState(0);

  const uniqueExperiments = useMemo(
    () => Array.from(new Set(allRecords.map((r) => r.experimentId))),
    [allRecords],
  );
  const uniqueModels = useMemo(
    () => Array.from(new Set(allRecords.map((r) => r.modelId))),
    [allRecords],
  );

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageRecords = filteredRecords.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const updateFilter = <K extends keyof FailureExplorerFilterOptions>(
    key: K,
    value: FailureExplorerFilterOptions[K],
  ) => {
    setPage(0);
    onFiltersChange({ ...filters, [key]: value });
  };

  const toggleSort = (key: FailureExplorerFilterOptions['sortKey']) => {
    if (filters.sortKey === key) {
      updateFilter('sortDirection', filters.sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      onFiltersChange({ ...filters, sortKey: key, sortDirection: 'asc' });
      setPage(0);
    }
  };

  const mutationLabelMap = useMemo(
    () => new Map(MUTATION_CATEGORY_CATALOG.map((m) => [m.id, m.label])),
    [],
  );

  return (
    <Card padding="none" className="overflow-hidden">
      <div className="space-y-3 border-b border-[#252C38] bg-[#171C26] p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="relative">
            <Input
              label="Search"
              placeholder="Search case ID, classification, summary..."
              value={filters.search}
              onChange={(e) => updateFilter('search', e.target.value)}
              className="pl-9"
            />
            <Search
              className="pointer-events-none absolute left-3 bottom-2.5 h-4 w-4 text-[#8294AD]"
              aria-hidden="true"
            />
          </div>

          <Select
            label="Experiment"
            value={filters.experimentId}
            onChange={(e) => updateFilter('experimentId', e.target.value)}
            options={[
              { value: 'all', label: 'All experiments' },
              ...uniqueExperiments.map((id) => ({ value: id, label: id })),
            ]}
          />

          <Select
            label="Model"
            value={filters.modelId}
            onChange={(e) => updateFilter('modelId', e.target.value)}
            options={[
              { value: 'all', label: 'All models' },
              ...uniqueModels.map((id) => ({ value: id, label: id })),
            ]}
          />

          <Select
            label="Mutation category"
            value={filters.mutationCategory}
            onChange={(e) =>
              updateFilter('mutationCategory', e.target.value as MutationCategoryId | 'all')
            }
            options={[
              { value: 'all', label: 'All mutation categories' },
              ...MUTATION_CATEGORY_CATALOG.map((cat) => ({ value: cat.id, label: cat.label })),
            ]}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
          <Select
            label="Classification"
            value={filters.classification}
            onChange={(e) =>
              updateFilter('classification', e.target.value as FailureClassificationId | 'all')
            }
            options={[
              { value: 'all', label: 'All classifications' },
              ...Object.values(ALL_CLASSIFICATION_META)
                .filter((m) => m.kind === 'reasoning_failure')
                .map((m) => ({ value: m.id, label: `Reasoning: ${m.label}` })),
              ...Object.values(ALL_CLASSIFICATION_META)
                .filter((m) => m.kind === 'execution_outcome')
                .map((m) => ({ value: m.id, label: `Execution: ${m.label}` })),
            ]}
          />

          <Select
            label="Model decision"
            value={filters.modelVerdict}
            onChange={(e) =>
              updateFilter(
                'modelVerdict',
                e.target.value as FormalVerdict | NonVerdictOutcome | 'all',
              )
            }
            options={[
              { value: 'all', label: 'All model decisions' },
              ...Object.values(FormalVerdict).map((v) => ({ value: v, label: v })),
              ...Object.values(NonVerdictOutcome).map((v) => ({ value: v, label: v })),
            ]}
          />

          <Select
            label="Formal verdict"
            value={filters.formalVerdict}
            onChange={(e) =>
              updateFilter('formalVerdict', e.target.value as FormalVerdict | 'all')
            }
            options={[
              { value: 'all', label: 'All formal verdicts' },
              ...Object.values(FormalVerdict).map((v) => ({ value: v, label: v })),
            ]}
          />

          <Select
            label="Evaluation status"
            value={filters.evaluationStatus}
            onChange={(e) =>
              updateFilter('evaluationStatus', e.target.value as EvidenceEvaluationStatus | 'all')
            }
            options={[
              { value: 'all', label: 'All evaluation statuses' },
              ...(Object.keys(EVALUATION_STATUS_LABELS) as EvidenceEvaluationStatus[]).map(
                (key) => ({ value: key, label: EVALUATION_STATUS_LABELS[key] }),
              ),
            ]}
          />

          <Select
            label="Evidence availability"
            value={filters.evidenceAvailability}
            onChange={(e) =>
              updateFilter(
                'evidenceAvailability',
                e.target.value as EvidenceAvailability | 'all',
              )
            }
            options={[
              { value: 'all', label: 'All evidence states' },
              ...(Object.keys(EVIDENCE_AVAILABILITY_LABELS) as EvidenceAvailability[]).map(
                (key) => ({ value: key, label: EVIDENCE_AVAILABILITY_LABELS[key] }),
              ),
            ]}
          />
        </div>

        <div className="flex flex-wrap items-end justify-between gap-2 pt-1 text-xs text-[#94A3B8]">
          <div className="flex flex-wrap items-end gap-3">
            <span className="pb-2">
              Showing <strong className="font-mono text-[#F1F5F9]">{filteredRecords.length}</strong>{' '}
              of <strong className="font-mono text-[#F1F5F9]">{allRecords.length}</strong> records
            </span>
            <Select
              label="Provenance"
              value={filters.provenance}
              onChange={(e) =>
                updateFilter('provenance', e.target.value as DataProvenance | 'all')
              }
              options={[
                { value: 'all', label: 'All provenance' },
                { value: DataProvenance.BACKEND_VERIFIED, label: 'Backend verified' },
                { value: DataProvenance.DEMO_FIXTURE, label: 'DEMO_FIXTURE' },
              ]}
              className="h-8 py-0 text-xs w-auto"
            />
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setPage(0);
              onResetFilters();
            }}
            leadingIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Clear Filters
          </Button>
        </div>
      </div>

      {pageRecords.length === 0 ? (
        <div className="p-6">
          <EmptyState
            title="No records match the active filters"
            description="Adjust search terms or clear filters to inspect recorded evidence cases."
            action={
              <Button variant="secondary" size="sm" onClick={onResetFilters}>
                Clear Filters
              </Button>
            }
          />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-xs">
            <thead className="border-b border-[#252C38] bg-[#11151D] text-[#94A3B8]">
              <tr>
                <th className="px-3.5 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('caseId')}
                    className="inline-flex items-center gap-1 hover:text-[#F1F5F9] cursor-pointer"
                  >
                    Case ID <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="px-3.5 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('experimentId')}
                    className="inline-flex items-center gap-1 hover:text-[#F1F5F9] cursor-pointer"
                  >
                    Experiment <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="px-3.5 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('modelId')}
                    className="inline-flex items-center gap-1 hover:text-[#F1F5F9] cursor-pointer"
                  >
                    Model <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="px-3.5 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('mutationCategory')}
                    className="inline-flex items-center gap-1 hover:text-[#F1F5F9] cursor-pointer"
                  >
                    Mutation <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="px-3.5 py-2.5 font-medium">Classification</th>
                <th className="px-3.5 py-2.5 font-medium">Model Decision</th>
                <th className="px-3.5 py-2.5 font-medium">Formal Verdict</th>
                <th className="px-3.5 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('evaluationStatus')}
                    className="inline-flex items-center gap-1 hover:text-[#F1F5F9] cursor-pointer"
                  >
                    Evaluation <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="px-3.5 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('evidenceAvailability')}
                    className="inline-flex items-center gap-1 hover:text-[#F1F5F9] cursor-pointer"
                  >
                    Evidence <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="px-3.5 py-2.5 font-medium">Provenance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#252C38] bg-[#090B10]">
              {pageRecords.map((rec) => {
                const isSelected = rec.caseId === selectedCaseId;
                const primaryClass =
                  rec.reasoningFailureClasses[0] ?? rec.executionOutcomeClasses[0] ?? null;
                const extraCount =
                  rec.reasoningFailureClasses.length +
                  rec.executionOutcomeClasses.length -
                  (primaryClass ? 1 : 0);

                return (
                  <tr
                    key={rec.caseId}
                    tabIndex={0}
                    role="button"
                    aria-pressed={isSelected}
                    onClick={() => onSelectCase(rec.caseId)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectCase(rec.caseId);
                      }
                    }}
                    className={
                      isSelected
                        ? 'bg-[#181428] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#8B5CF6]'
                        : 'hover:bg-[#11151D] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#8B5CF6]'
                    }
                  >
                    <td className="px-3.5 py-3 font-mono font-semibold text-[#F1F5F9] whitespace-nowrap">
                      {rec.caseId}
                    </td>
                    <td className="px-3.5 py-3 font-mono text-[#CBD5E1] whitespace-nowrap">
                      {rec.experimentId}
                    </td>
                    <td className="px-3.5 py-3 font-mono text-[#CBD5E1] whitespace-nowrap">
                      {rec.modelId}
                    </td>
                    <td className="px-3.5 py-3 text-[#E2E8F0] whitespace-nowrap">
                      {mutationLabelMap.get(rec.mutationCategory) ?? rec.mutationCategory}
                    </td>
                    <td className="px-3.5 py-3">
                      {primaryClass ? (
                        <div className="flex flex-wrap items-center gap-1">
                          <StatusBadge
                            tone={
                              rec.reasoningFailureClasses.length > 0 ? 'failure' : 'info'
                            }
                            label={ALL_CLASSIFICATION_META[primaryClass].label}
                          />
                          {extraCount > 0 && (
                            <span className="font-mono text-[11px] text-[#94A3B8]">
                              +{extraCount}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-[#8294AD]">—</span>
                      )}
                    </td>
                    <td className="px-3.5 py-3">
                      <StatusBadge
                        tone={getVerdictTone(rec.modelVerdict)}
                        label={rec.modelVerdict ?? 'Not recorded'}
                        mono
                      />
                    </td>
                    <td className="px-3.5 py-3">
                      {rec.formalVerdict !== null ? (
                        <StatusBadge
                          tone={getVerdictTone(rec.formalVerdict)}
                          label={rec.formalVerdict}
                          mono
                        />
                      ) : (
                        <div className="space-y-0.5">
                          <StatusBadge tone="neutral" label="Not verified" />
                          {rec.expectedVerdict !== null && (
                            <div className="font-mono text-[10px] text-[#FBBF24]">
                              exp: {rec.expectedVerdict}
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-3">
                      <StatusBadge
                        tone={getEvalTone(rec.evaluationStatus)}
                        label={EVALUATION_STATUS_LABELS[rec.evaluationStatus]}
                      />
                    </td>
                    <td className="px-3.5 py-3 text-[#CBD5E1] whitespace-nowrap">
                      {EVIDENCE_AVAILABILITY_LABELS[rec.evidenceAvailability]}
                    </td>
                    <td className="px-3.5 py-3">
                      <StatusBadge
                        tone={
                          rec.provenance === DataProvenance.DEMO_FIXTURE
                            ? 'uncertainty'
                            : rec.provenance === DataProvenance.BACKEND_VERIFIED
                              ? 'verified'
                              : 'neutral'
                        }
                        label={
                          rec.provenance === DataProvenance.DEMO_FIXTURE
                            ? 'DEMO_FIXTURE'
                            : rec.provenance === DataProvenance.BACKEND_VERIFIED
                              ? 'Verified'
                              : 'Unavailable'
                        }
                        mono={rec.provenance === DataProvenance.DEMO_FIXTURE}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-[#252C38] bg-[#11151D] px-4 py-2.5 text-xs text-[#94A3B8]">
          <span>
            Page {safePage + 1} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              leadingIcon={<ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Previous
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              trailingIcon={<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
