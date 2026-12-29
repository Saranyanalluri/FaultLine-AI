import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Download, ShieldCheck, Wrench } from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  LoadingState,
  PageHeader,
  Select,
  StatusBadge,
} from '../../components/ui';
import { createApiClient, resolveMinimizationByCaseId } from '../../services';
import { useAppState } from '../../state';
import {
  DataProvenance,
  FailureMinimizationRecord,
  MinimizerDraftConfig,
  WorkspaceMode,
} from '../../types';
import { computeMinimizationMetrics } from '../../utils';
import { FactDiffViewer } from './components/FactDiffViewer';
import { MinimizationSummaryMetrics } from './components/MinimizationSummaryMetrics';
import { MinimizerConfigPanel } from './components/MinimizerConfigPanel';
import { MinimizerExportDialog } from './components/MinimizerExportDialog';
import { ReductionTracePanel } from './components/ReductionTracePanel';

export function FailureMinimizerPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { workspaceMode, preferences, enterDemoMode } = useAppState();
  const requestedCaseId = searchParams.get('case');

  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState<readonly FailureMinimizationRecord[]>([]);
  const [selectedRecord, setSelectedRecord] = useState<FailureMinimizationRecord | null>(null);
  const [provenance, setProvenance] = useState<DataProvenance>(DataProvenance.UNAVAILABLE);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [notFoundCaseId, setNotFoundCaseId] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  const [draftConfig, setDraftConfig] = useState<MinimizerDraftConfig>({
    sourceCaseId: requestedCaseId ?? '',
    predicateId: 'false_certainty_preserved',
    strategyId: 'delta_debugging',
    maxTargetModelCalls: 10,
    maxSolverCalls: 20,
    solverTimeoutMs: 5000,
    preserveKnownConflicts: true,
  });
  const [providerConnected, setProviderConnected] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setNotFoundCaseId(null);
    setStatusMessage(null);
    setSubmitError(null);

    if (workspaceMode === WorkspaceMode.LIVE_BACKEND) {
      const client = createApiClient(preferences.apiBaseUrlDraft);
      void client.listProviders().then((pRes) => {
        if (cancelled) return;
        setProviderConnected(pRes.ok && pRes.data.some((p) => p.connected));
      });
    } else {
      setProviderConnected(false);
    }

    void resolveMinimizationByCaseId({
      workspaceMode,
      caseId: requestedCaseId,
      apiBaseUrl: preferences.apiBaseUrlDraft,
    }).then((res) => {
      if (cancelled) return;
      setRecords(res.records);
      setProvenance(res.provenance);
      if (res.status === 'found' && res.record) {
        setSelectedRecord(res.record);
        setDraftConfig((prev) => ({
          ...prev,
          sourceCaseId: res.record!.sourceCaseId,
          predicateId: res.record!.predicateId,
        }));
      } else if (res.status === 'not_found') {
        setSelectedRecord(null);
        setNotFoundCaseId(requestedCaseId);
        setStatusMessage(res.message ?? null);
      } else {
        setSelectedRecord(null);
        setStatusMessage(res.message ?? null);
      }
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [workspaceMode, preferences.apiBaseUrlDraft, requestedCaseId]);

  const metrics = useMemo(
    () => (selectedRecord ? computeMinimizationMetrics(selectedRecord) : null),
    [selectedRecord],
  );

  const availableCaseIds = useMemo(
    () => records.map((r) => r.sourceCaseId),
    [records],
  );

  const handleSubmitMinimization = async () => {
    if (workspaceMode !== WorkspaceMode.LIVE_BACKEND || !providerConnected) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const client = createApiClient(preferences.apiBaseUrlDraft);
      const res = await client.startMinimizationRun(draftConfig);
      if (!res.ok) {
        setSubmitError(res.error.message);
        return;
      }
      setRecords((prev) => [
        res.data,
        ...prev.filter((r) => r.minimizationId !== res.data.minimizationId),
      ]);
      setSelectedRecord(res.data);
      setNotFoundCaseId(null);
      setProvenance(res.provenance);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        sectionLabel="COUNTEREXAMPLE REDUCTION"
        title="Failure Minimizer"
        description="Reduce failing policy cases to minimal distinguishing fact sets while strictly preserving the chosen failure predicate and solver evidence."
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
                  : 'Minimizer disconnected'
            }
          />
        }
        actions={
          <>
            {records.length > 0 && (
              <Select
                label="Case ID"
                value={selectedRecord?.sourceCaseId ?? ''}
                onChange={(e) => {
                  if (e.target.value) setSearchParams({ case: e.target.value });
                }}
                options={[
                  ...(!selectedRecord ? [{ value: '', label: 'Select case...' }] : []),
                  ...records.map((r) => ({ value: r.sourceCaseId, label: r.sourceCaseId })),
                ]}
                className="h-9 w-auto font-mono text-xs"
              />
            )}
            <Link
              to={
                selectedRecord
                  ? `/proofs?case=${encodeURIComponent(selectedRecord.sourceCaseId)}`
                  : '/proofs'
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[#252C38] bg-[#11151D] px-3 text-xs font-medium text-[#F1F5F9] hover:bg-[#171C26] transition-colors"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Proof Inspector
            </Link>
            <Link
              to="/correction"
              className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[#252C38] bg-[#11151D] px-3 text-xs font-medium text-[#F1F5F9] hover:bg-[#171C26] transition-colors"
            >
              <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
              Correction Lab
            </Link>
            <Button
              variant="secondary"
              size="sm"
              disabled={!selectedRecord}
              onClick={() => setExportOpen(true)}
              leadingIcon={<Download className="h-4 w-4" aria-hidden="true" />}
            >
              Export Reduction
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
              <strong>DEMONSTRATION DATA</strong> — Illustrative counterexample reduction traces
              only. No delta-debugging worker or Z3 solver executed.
            </span>
          </div>
          <StatusBadge tone="uncertainty" label="DEMO_FIXTURE" mono />
        </div>
      )}

      <MinimizerConfigPanel
        config={draftConfig}
        availableCaseIds={availableCaseIds}
        workspaceMode={workspaceMode}
        providerConnected={providerConnected}
        submitting={submitting}
        submitError={submitError}
        onChange={setDraftConfig}
        onSubmit={() => void handleSubmitMinimization()}
      />

      {loading ? (
        <LoadingState label="Loading minimization records..." />
      ) : notFoundCaseId ? (
        <Card padding="lg">
          <EmptyState
            title={`No minimization record for "${notFoundCaseId}"`}
            description="No reduction run matches the requested case ID in the active workspace. No substitute case was silently loaded."
            action={
              <Button variant="secondary" size="sm" onClick={() => setSearchParams({})}>
                Clear case parameter
              </Button>
            }
          />
        </Card>
      ) : !selectedRecord || !metrics ? (
        <Card padding="lg">
          <EmptyState
            title="No failure minimization runs available"
            description={
              statusMessage ??
              'Connect the Python delta-debugging & Z3 verification backend, or explicitly activate Demonstration Mode to inspect illustrative reduction examples.'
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
        <div className="space-y-6">
          <MinimizationSummaryMetrics record={selectedRecord} metrics={metrics} />

          <Card padding="md" className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
            <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 space-y-1.5">
              <div className="font-mono text-[11px] uppercase tracking-wider text-[#94A3B8]">
                Original Case Verdict
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge
                  tone="info"
                  label={`Model: ${selectedRecord.originalModelVerdict ?? '—'}`}
                  mono
                />
                <StatusBadge
                  tone={selectedRecord.originalFormalVerdict ? 'verified' : 'neutral'}
                  label={`Formal: ${selectedRecord.originalFormalVerdict ?? 'Not verified'}`}
                  mono
                />
              </div>
              {selectedRecord.originalExpectedVerdict && !selectedRecord.originalFormalVerdict && (
                <div className="font-mono text-[11px] text-[#FBBF24]">
                  Expected (handcrafted): {selectedRecord.originalExpectedVerdict}
                </div>
              )}
            </div>

            <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 space-y-1.5">
              <div className="font-mono text-[11px] uppercase tracking-wider text-[#94A3B8]">
                Minimized Case Verdict
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge
                  tone="info"
                  label={`Model: ${selectedRecord.minimizedModelVerdict ?? '—'}`}
                  mono
                />
                <StatusBadge
                  tone={selectedRecord.minimizedFormalVerdict ? 'verified' : 'neutral'}
                  label={`Formal: ${selectedRecord.minimizedFormalVerdict ?? 'Not verified'}`}
                  mono
                />
              </div>
              {selectedRecord.minimizedExpectedVerdict &&
                !selectedRecord.minimizedFormalVerdict && (
                  <div className="font-mono text-[11px] text-[#FBBF24]">
                    Expected (handcrafted): {selectedRecord.minimizedExpectedVerdict}
                  </div>
                )}
            </div>
          </Card>

          <FactDiffViewer
            factDiffs={selectedRecord.factDiffs}
            clauseDiffs={selectedRecord.clauseDiffs}
          />

          <ReductionTracePanel steps={selectedRecord.steps} />
        </div>
      )}

      <MinimizerExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        record={selectedRecord}
      />
    </div>
  );
}
