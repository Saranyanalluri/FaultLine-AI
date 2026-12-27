import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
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
import { loadTransferRuns } from '../../services';
import { useAppState } from '../../state';
import { DataProvenance, WorkspaceMode, type TransferRunRecord } from '../../types';
import {
  computeTransferMetrics,
  validateTransferCategoryConsistency,
} from '../../utils';
import { LeakageAndStatsPanel } from './components/LeakageAndStatsPanel';
import { PairedOutcomeMatrix } from './components/PairedOutcomeMatrix';
import { TransferAccuracyChart } from './components/TransferAccuracyChart';
import { TransferCategoryPanel } from './components/TransferCategoryPanel';
import { TransferExportDialog } from './components/TransferExportDialog';
import { TransferMetricsRow } from './components/TransferMetricsRow';
import { TransferRegressionsPanel } from './components/TransferRegressionsPanel';

export function TransferAnalysisPage() {
  const { workspaceMode, preferences, enterDemoMode } = useAppState();
  const [loading, setLoading] = useState(true);
  const [runs, setRuns] = useState<readonly TransferRunRecord[]>([]);
  const [selectedRunId, setSelectedRunId] = useState('');
  const [provenance, setProvenance] = useState<DataProvenance>(DataProvenance.UNAVAILABLE);
  const [message, setMessage] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setMessage(null);

    void loadTransferRuns({
      workspaceMode,
      apiBaseUrl: preferences.apiBaseUrlDraft,
    }).then((res) => {
      if (cancelled) return;
      setRuns(res.runs);
      setProvenance(res.provenance);
      setMessage(res.message ?? null);
      setSelectedRunId((curr) =>
        curr && res.runs.some((r) => r.transferRunId === curr)
          ? curr
          : (res.runs[0]?.transferRunId ?? ''),
      );
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [workspaceMode, preferences.apiBaseUrlDraft]);

  const activeRun = useMemo(
    () => runs.find((r) => r.transferRunId === selectedRunId) ?? null,
    [runs, selectedRunId],
  );

  const metrics = useMemo(
    () => (activeRun ? computeTransferMetrics(activeRun) : null),
    [activeRun],
  );

  const categoryValidation = useMemo(
    () => (activeRun ? validateTransferCategoryConsistency(activeRun) : null),
    [activeRun],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        sectionLabel="POPULATION B · UNSEEN GENERALIZATION"
        title="Transfer Analysis"
        description="Evaluate whether general corrective guidance improves, ties, or regresses performance on strictly held-out unseen policy cases with paired outcome matrices, leakage checks, and honest statistical availability."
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
                  : 'Transfer service disconnected'
            }
          />
        }
        actions={
          <>
            {runs.length > 0 && (
              <Select
                label="Held-out evaluation run"
                value={selectedRunId}
                onChange={(e) => setSelectedRunId(e.target.value)}
                options={runs.map((r) => ({ value: r.transferRunId, label: r.title }))}
                className="h-9 w-auto max-w-[340px] text-xs"
              />
            )}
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
              disabled={!activeRun}
              onClick={() => setExportOpen(true)}
              leadingIcon={<Download className="h-4 w-4" aria-hidden="true" />}
            >
              Export Analysis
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
              <strong>DEMONSTRATION DATA</strong> — Illustrative Population B held-out comparisons
              only (positive +16.3 pp, zero 0.0 pp, and negative -5.2 pp scenarios). No models, Z3
              checks, or statistical hypothesis tests executed.
            </span>
          </div>
          <StatusBadge tone="uncertainty" label="DEMO_FIXTURE" mono />
        </div>
      )}

      <div className="rounded-[8px] border border-[#252C38] bg-[#11151D] px-4 py-3 text-xs text-[#CBD5E1] flex flex-wrap items-center gap-2">
        <ShieldCheck className="h-4 w-4 shrink-0 text-[#34D399]" aria-hidden="true" />
        <span>
          <strong className="text-[#F1F5F9]">Strict population boundary:</strong> Held-out metrics
          are never pooled with{' '}
          <Link to="/correction" className="text-[#C4B5FD] hover:underline">
            Correction Lab (Population A)
          </Link>
          .
        </span>
      </div>

      {loading ? (
        <LoadingState label="Loading held-out transfer runs..." />
      ) : !activeRun || !metrics ? (
        <Card padding="lg">
          <EmptyState
            title="No transfer evaluation runs available"
            description={
              message ??
              'Connect a FastAPI backend with separated held-out baseline and guided runs, or explicitly activate Demonstration Mode to inspect illustrative positive, zero, and negative scenarios.'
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
          <Card padding="md" className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
                {activeRun.title}
              </h2>
              <span className="font-mono text-xs text-[#94A3B8]">{activeRun.transferRunId}</span>
            </div>
            <p className="text-xs text-[#CBD5E1] leading-relaxed">{activeRun.description}</p>
            {categoryValidation && !categoryValidation.valid && (
              <div className="rounded-[6px] border border-[#5A2224] bg-[#211011] px-3 py-2 text-xs text-[#FCA5A5]">
                Category consistency warning: {categoryValidation.errors.join(' ')}
              </div>
            )}
          </Card>

          <TransferMetricsRow run={activeRun} metrics={metrics} />

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <TransferAccuracyChart run={activeRun} metrics={metrics} />
            <PairedOutcomeMatrix matrix={activeRun.pairedMatrix} metrics={metrics} />
          </div>

          <LeakageAndStatsPanel
            sourceCohortId={activeRun.sourceCorrectionCohortId}
            sourceCohortSize={activeRun.sourceCorrectionCohortSize}
            heldOutSplitId={activeRun.heldOutSplitId}
            heldOutSize={activeRun.pairedMatrix.totalHeldOutCases}
            leakageChecks={activeRun.leakageChecks}
            overallLeakageStatus={metrics.leakageOverallStatus}
            statisticalEvidence={activeRun.statisticalEvidence}
          />

          <TransferCategoryPanel categories={activeRun.categoryBreakdown} />

          <TransferRegressionsPanel
            regressions={activeRun.regressions}
            totalRegressedCount={activeRun.pairedMatrix.regressedByGuidance}
          />

          {activeRun.notes.length > 0 && (
            <Card padding="md" className="space-y-2">
              <div className="font-mono text-[11px] uppercase tracking-wider text-[#94A3B8]">
                Methodological Notes
              </div>
              <ul className="list-disc pl-4 space-y-1 text-xs text-[#CBD5E1]">
                {activeRun.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      <TransferExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        run={activeRun}
      />
    </div>
  );
}
