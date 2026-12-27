import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, Download, RotateCcw } from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  LoadingState,
  PageHeader,
  Select,
  StatusBadge,
} from '../../components/ui';
import { loadFailureEvidenceList, resolveEvidenceByCaseId } from '../../services';
import { useAppState } from '../../state';
import {
  DataProvenance,
  FailureEvidenceRecord,
  FailureExplorerFilterOptions,
  WorkspaceMode,
} from '../../types';
import { computeFailureSummaryMetrics, filterAndSortEvidenceRecords } from '../../utils';
import { EvidenceExportDialog } from '../shared/evidence';
import { FailureDetailInspector } from './components/FailureDetailInspector';
import { FailureRecordsTable } from './components/FailureRecordsTable';
import { FailureSummaryMetrics } from './components/FailureSummaryMetrics';

const DEFAULT_FILTERS: FailureExplorerFilterOptions = {
  search: '',
  experimentId: 'all',
  modelId: 'all',
  mutationCategory: 'all',
  classification: 'all',
  modelVerdict: 'all',
  formalVerdict: 'all',
  evaluationStatus: 'all',
  evidenceAvailability: 'all',
  provenance: 'all',
  sortKey: 'caseId',
  sortDirection: 'asc',
};

export function FailureExplorerPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { workspaceMode, preferences, enterDemoMode, setSelectedFailureFixtureId } = useAppState();
  const requestedCaseId = searchParams.get('case');

  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState<readonly FailureEvidenceRecord[]>([]);
  const [provenance, setProvenance] = useState<DataProvenance>(DataProvenance.UNAVAILABLE);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [notFoundCaseId, setNotFoundCaseId] = useState<string | null>(null);
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [filters, setFilters] = useState<FailureExplorerFilterOptions>(DEFAULT_FILTERS);
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setNotFoundCaseId(null);
    setStatusMessage(null);

    if (requestedCaseId) {
      void resolveEvidenceByCaseId({
        workspaceMode,
        caseId: requestedCaseId,
        apiBaseUrl: preferences.apiBaseUrlDraft,
      }).then((res) => {
        if (cancelled) return;
        setRecords(res.records);
        setProvenance(res.provenance);
        if (res.status === 'found' && res.record) {
          setSelectedCaseId(res.record.caseId);
          setSelectedFailureFixtureId(res.record.caseId);
        } else if (res.status === 'not_found') {
          setSelectedCaseId(null);
          setNotFoundCaseId(requestedCaseId);
          setStatusMessage(res.message ?? null);
        } else {
          setSelectedCaseId(null);
          setStatusMessage(res.message ?? null);
        }
        setLoading(false);
      });
    } else {
      void loadFailureEvidenceList({
        workspaceMode,
        apiBaseUrl: preferences.apiBaseUrlDraft,
      }).then((res) => {
        if (cancelled) return;
        setRecords(res.records);
        setProvenance(res.provenance);
        setStatusMessage(res.message ?? null);
        setSelectedCaseId((current) =>
          current && res.records.some((r) => r.caseId === current)
            ? current
            : (res.records[0]?.caseId ?? null),
        );
        setLoading(false);
      });
    }

    return () => {
      cancelled = true;
    };
  }, [workspaceMode, preferences.apiBaseUrlDraft, requestedCaseId, setSelectedFailureFixtureId]);

  const filteredRecords = useMemo(
    () => filterAndSortEvidenceRecords(records, filters),
    [records, filters],
  );

  const summaryMetrics = useMemo(
    () =>
      computeFailureSummaryMetrics(
        filteredRecords,
        filters.experimentId === 'all' ? 'All active experiments' : filters.experimentId,
        provenance,
      ),
    [filteredRecords, filters.experimentId, provenance],
  );

  const selectedRecord = useMemo(
    () => records.find((r) => r.caseId === selectedCaseId) ?? null,
    [records, selectedCaseId],
  );

  const uniqueExperiments = useMemo(
    () => Array.from(new Set(records.map((r) => r.experimentId))),
    [records],
  );
  const uniqueModels = useMemo(
    () => Array.from(new Set(records.map((r) => r.modelId))),
    [records],
  );

  const handleSelectCase = (caseId: string) => {
    setNotFoundCaseId(null);
    setSelectedCaseId(caseId);
    setSelectedFailureFixtureId(caseId);
    setSearchParams({ case: caseId });
  };

  const handleResetFilters = () => {
    setFilters(DEFAULT_FILTERS);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        sectionLabel="REASONING INVESTIGATION"
        title="Failure Explorer"
        description="Investigate incorrect verdicts, false certainty, missed contradictions, and unscored execution outcomes with strict separation between model answers, formal verdicts, and illustrative expectations."
        metadata={
          <StatusBadge
            tone={
              provenance === DataProvenance.DEMO_FIXTURE
                ? 'uncertainty'
                : provenance === DataProvenance.BACKEND_VERIFIED
                  ? 'verified'
                  : 'neutral'
            }
            label={
              provenance === DataProvenance.DEMO_FIXTURE
                ? 'DEMO_FIXTURE — not executed'
                : provenance === DataProvenance.BACKEND_VERIFIED
                  ? 'Backend verified'
                  : 'Disconnected / unavailable'
            }
          />
        }
        actions={
          <>
            {records.length > 0 && (
              <>
                <Select
                  label="Experiment scope"
                  value={filters.experimentId}
                  onChange={(e) => setFilters({ ...filters, experimentId: e.target.value })}
                  options={[
                    { value: 'all', label: 'All experiments' },
                    ...uniqueExperiments.map((id) => ({ value: id, label: id })),
                  ]}
                  className="h-9 w-auto text-xs"
                />
                <Select
                  label="Model scope"
                  value={filters.modelId}
                  onChange={(e) => setFilters({ ...filters, modelId: e.target.value })}
                  options={[
                    { value: 'all', label: 'All models' },
                    ...uniqueModels.map((id) => ({ value: id, label: id })),
                  ]}
                  className="h-9 w-auto text-xs"
                />
              </>
            )}
            <Button
              variant="secondary"
              size="sm"
              disabled={!selectedRecord}
              onClick={() => setExportOpen(true)}
              leadingIcon={<Download className="h-4 w-4" aria-hidden="true" />}
            >
              Export Evidence
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleResetFilters}
              leadingIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
            >
              Reset Filters
            </Button>
          </>
        }
      />

      {workspaceMode === WorkspaceMode.DEMO_FIXTURES && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#4D3B18] bg-[#1D180F] px-4 py-3 text-xs text-[#FDE68A]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#FBBF24]" aria-hidden="true" />
            <span>
              <strong>DEMONSTRATION DATA</strong> — Illustrative evidence records only. No model
              or Z3 solver execution has occurred.
            </span>
          </div>
          <StatusBadge tone="uncertainty" label="DEMO_FIXTURE" mono />
        </div>
      )}

      {loading ? (
        <LoadingState label="Loading evidence records..." />
      ) : records.length === 0 ? (
        <Card padding="lg">
          <EmptyState
            title="No failure evidence records available"
            description={
              statusMessage ??
              'Connect a FastAPI backend with stored evaluation evidence, or explicitly activate Demonstration Mode to inspect illustrative fixtures.'
            }
            action={
              workspaceMode === WorkspaceMode.FRONTEND_PREVIEW ? (
                <Button variant="primary" size="sm" onClick={enterDemoMode}>
                  Load Demonstration Fixtures
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <>
          <FailureSummaryMetrics metrics={summaryMetrics} />

          {notFoundCaseId && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[#4E2328] bg-[#1E1214] px-4 py-3 text-xs text-[#FCA5A5]"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Requested case <code className="font-mono text-[#F1F5F9]">{notFoundCaseId}</code>{' '}
                  was not found. No substitute case was silently loaded.
                </span>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setNotFoundCaseId(null);
                  setSearchParams({});
                }}
              >
                Clear case parameter
              </Button>
            </div>
          )}

          <FailureRecordsTable
            allRecords={records}
            filteredRecords={filteredRecords}
            selectedCaseId={selectedCaseId}
            filters={filters}
            onFiltersChange={setFilters}
            onResetFilters={handleResetFilters}
            onSelectCase={handleSelectCase}
          />

          {selectedRecord && (
            <FailureDetailInspector
              record={selectedRecord}
              onClose={() => {
                setSelectedCaseId(null);
                setSearchParams({});
              }}
              onOpenExport={() => setExportOpen(true)}
            />
          )}
        </>
      )}

      <EvidenceExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        record={selectedRecord}
      />
    </div>
  );
}
