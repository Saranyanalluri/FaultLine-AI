import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Download, GitCompareArrows, ShieldCheck } from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  LoadingState,
  PageHeader,
  Select,
  StatusBadge,
} from '../../components/ui';
import { createApiClient, loadCorrectionRuns } from '../../services';
import { useAppState } from '../../state';
import {
  DataProvenance,
  WorkspaceMode,
  type CorrectionDraftConfig,
  type CorrectionRunRecord,
} from '../../types';
import {
  computeCorrectionSummaryMetrics,
  DISCLOSURE_CLASS_META,
  validateCorrectionRunAggregates,
} from '../../utils';
import { CorrectionAttemptHistory } from './components/CorrectionAttemptHistory';
import { CorrectionExportDialog } from './components/CorrectionExportDialog';
import { CorrectionMetricsRow } from './components/CorrectionMetricsRow';
import { CorrectionRateChart } from './components/CorrectionRateChart';
import { GuidanceComposerPanel } from './components/GuidanceComposerPanel';

const DEFAULT_DRAFT: CorrectionDraftConfig = {
  sourceCaseId: '',
  guidanceTitle: 'Handle missing required attributes without guessing',
  targetCategoryId: 'missing_information',
  ruleText:
    'When a required policy attribute is unknown, verify whether qualifying and disqualifying assignments both satisfy the known facts before choosing a definite verdict.',
  maxRetries: 1,
  maxTargetModelCalls: 40,
  maxSolverCalls: 80,
  includeWitnessPrinciple: true,
};

export function CorrectionLabPage() {
  const { workspaceMode, preferences, enterDemoMode } = useAppState();
  const [loading, setLoading] = useState(true);
  const [runs, setRuns] = useState<readonly CorrectionRunRecord[]>([]);
  const [selectedRunId, setSelectedRunId] = useState('');
  const [selectedCaseId, setSelectedCaseId] = useState('');
  const [provenance, setProvenance] = useState<DataProvenance>(DataProvenance.UNAVAILABLE);
  const [message, setMessage] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [draft, setDraft] = useState<CorrectionDraftConfig>(DEFAULT_DRAFT);
  const [providerConnected, setProviderConnected] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setMessage(null);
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

    void loadCorrectionRuns({
      workspaceMode,
      apiBaseUrl: preferences.apiBaseUrlDraft,
    }).then((res) => {
      if (cancelled) return;
      setRuns(res.runs);
      setProvenance(res.provenance);
      setMessage(res.message ?? null);
      const nextRunId =
        res.runs.some((r) => r.runId === selectedRunId)
          ? selectedRunId
          : (res.runs[0]?.runId ?? '');
      setSelectedRunId(nextRunId);
      const nextRun = res.runs.find((r) => r.runId === nextRunId);
      setSelectedCaseId(nextRun?.cases[0]?.caseId ?? '');
      if (nextRun?.cases[0]?.caseId && !draft.sourceCaseId) {
        setDraft((prev) => ({ ...prev, sourceCaseId: nextRun.cases[0]!.caseId }));
      }
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [workspaceMode, preferences.apiBaseUrlDraft]);

  const activeRun = useMemo(
    () => runs.find((r) => r.runId === selectedRunId) ?? null,
    [runs, selectedRunId],
  );

  const metrics = useMemo(
    () => (activeRun ? computeCorrectionSummaryMetrics(activeRun) : []),
    [activeRun],
  );

  const validation = useMemo(
    () => (activeRun ? validateCorrectionRunAggregates(activeRun) : null),
    [activeRun],
  );

  const availableCaseIds = useMemo(
    () => activeRun?.cases.map((c) => c.caseId) ?? [],
    [activeRun],
  );

  const handleSubmitCorrection = async () => {
    if (workspaceMode !== WorkspaceMode.LIVE_BACKEND || !providerConnected) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const client = createApiClient(preferences.apiBaseUrlDraft);
      const res = await client.startCorrectionRun(draft);
      if (!res.ok) {
        setSubmitError(res.error.message);
        return;
      }
      setRuns((prev) => [res.data, ...prev.filter((r) => r.runId !== res.data.runId)]);
      setSelectedRunId(res.data.runId);
      setSelectedCaseId(res.data.cases[0]?.caseId ?? '');
      setProvenance(res.provenance);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        sectionLabel="POPULATION A · IN-COHORT REPAIR"
        title="Correction Lab"
        description="Compare original baseline responses, simple retries, and evidence-guided corrective guidance on previously failing cases while separating general reasoning principles from direct answer disclosure."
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
                  : 'Correction service disconnected'
            }
          />
        }
        actions={
          <>
            {runs.length > 0 && (
              <Select
                label="Correction cohort run"
                value={selectedRunId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedRunId(id);
                  const found = runs.find((r) => r.runId === id);
                  setSelectedCaseId(found?.cases[0]?.caseId ?? '');
                }}
                options={runs.map((r) => ({ value: r.runId, label: r.title }))}
                className="h-9 w-auto max-w-[320px] text-xs"
              />
            )}
            <Link
              to="/transfer"
              className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[#252C38] bg-[#11151D] px-3 text-xs font-medium text-[#F1F5F9] hover:bg-[#171C26] transition-colors"
            >
              <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" />
              Transfer Analysis
            </Link>
            <Button
              variant="secondary"
              size="sm"
              disabled={!activeRun}
              onClick={() => setExportOpen(true)}
              leadingIcon={<Download className="h-4 w-4" aria-hidden="true" />}
            >
              Export Run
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
              <strong>DEMONSTRATION DATA</strong> — Illustrative Population A correction traces
              only. No LLM retries, Z3 verifications, or backend leakage audits executed.
            </span>
          </div>
          <StatusBadge tone="uncertainty" label="DEMO_FIXTURE" mono />
        </div>
      )}

      <div className="rounded-[8px] border border-[#252C38] bg-[#11151D] px-4 py-3 text-xs text-[#CBD5E1] flex flex-wrap items-center gap-2">
        <ShieldCheck className="h-4 w-4 shrink-0 text-[#C4B5FD]" aria-hidden="true" />
        <span>
          <strong className="text-[#F1F5F9]">Population separation:</strong> Correction Lab measures
          in-cohort repair on previously failing cases only (Population A). Generalization to unseen
          cases is evaluated separately in{' '}
          <Link to="/transfer" className="text-[#C4B5FD] hover:underline">
            Transfer Analysis (Population B)
          </Link>
          .
        </span>
      </div>

      <GuidanceComposerPanel
        config={draft}
        availableCaseIds={availableCaseIds}
        workspaceMode={workspaceMode}
        providerConnected={providerConnected}
        submitting={submitting}
        submitError={submitError}
        onChange={setDraft}
        onSubmit={() => void handleSubmitCorrection()}
      />

      {loading ? (
        <LoadingState label="Loading correction runs..." />
      ) : !activeRun ? (
        <Card padding="lg">
          <EmptyState
            title="No correction evaluation runs available"
            description={
              message ??
              'Connect a FastAPI backend with paired baseline/retry/guided evaluations, or activate Demonstration Mode to inspect illustrative cohorts.'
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
              <span className="font-mono text-xs text-[#94A3B8]">{activeRun.runId}</span>
            </div>
            <p className="text-xs text-[#CBD5E1] leading-relaxed">{activeRun.description}</p>
            {validation && !validation.valid && (
              <div className="rounded-[6px] border border-[#5A2224] bg-[#211011] px-3 py-2 text-xs text-[#FCA5A5]">
                Denominator validation warning: {validation.errors.join(' ')}
              </div>
            )}
          </Card>

          <CorrectionMetricsRow metrics={metrics} />

          <CorrectionRateChart run={activeRun} />

          <Card padding="md" className="space-y-3">
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
                Active Corrective Guidance Artifacts
              </h2>
              <p className="text-xs text-[#94A3B8]">
                Distinguishes general reasoning principles from direct answer disclosure. Items
                classified as answer leaks are excluded from valid correction rates.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {activeRun.guidanceArtifacts.map((art) => {
                const meta = DISCLOSURE_CLASS_META[art.disclosureClass];
                return (
                  <div
                    key={art.guidanceId}
                    className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium text-[#F1F5F9]">{art.title}</p>
                        <p className="font-mono text-[11px] text-[#94A3B8]">
                          {art.guidanceId} · sources: {art.sourceCaseIds.join(', ')}
                        </p>
                      </div>
                      <StatusBadge tone={meta.tone} label={meta.shortLabel} />
                    </div>
                    <p className="text-xs text-[#CBD5E1] leading-relaxed">{art.ruleText}</p>
                    <p className="text-[11px] text-[#94A3B8]">{art.rationale}</p>
                  </div>
                );
              })}
            </div>
          </Card>

          <CorrectionAttemptHistory
            cases={activeRun.cases}
            selectedCaseId={selectedCaseId}
            onSelectCaseId={setSelectedCaseId}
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

      <CorrectionExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        run={activeRun}
      />
    </div>
  );
}
