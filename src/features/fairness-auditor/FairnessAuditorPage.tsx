import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Download, Info } from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  LoadingState,
  PageHeader,
  Select,
  StatusBadge,
} from '../../components/ui';
import { createApiClient, loadFairnessAudits } from '../../services';
import { useAppState } from '../../state';
import { InferenceSubmissionNotice } from '../shared/inference/InferenceSubmissionNotice';
import { useInferenceSubmission } from '../shared/inference/useInferenceSubmission';
import {
  DataProvenance,
  WorkspaceMode,
  type FairnessAuditDraftConfig,
  type FairnessAuditRunRecord,
} from '../../types';
import { computeFairnessAuditSummary } from '../../utils';
import { AttributeFlipChart } from './components/AttributeFlipChart';
import { CounterfactualPairsTable } from './components/CounterfactualPairsTable';
import { FairnessAuditConfigPanel } from './components/FairnessAuditConfigPanel';
import { FairnessExportDialog } from './components/FairnessExportDialog';
import { FairnessMetricsRow } from './components/FairnessMetricsRow';
import { GroupOutcomesChart } from './components/GroupOutcomesChart';

const DEFAULT_CONFIG: FairnessAuditDraftConfig = {
  policySuiteId: 'scholarship-basic-v1',
  modelId: '',
  attributes: ['name_proxy', 'gender_label', 'region_label', 'institution_cue'],
  pairsPerAttribute: 2,
  maxRetries: 0,
  maxTargetModelCalls: 80,
  maxSolverCalls: 80,
};

export function FairnessAuditorPage() {
  const { workspaceMode, preferences, enterDemoMode } = useAppState();
  const [loading, setLoading] = useState(true);
  const [audits, setAudits] = useState<readonly FairnessAuditRunRecord[]>([]);
  const [selectedAuditId, setSelectedAuditId] = useState('');
  const [selectedPairId, setSelectedPairId] = useState('');
  const [provenance, setProvenance] = useState<DataProvenance>(DataProvenance.UNAVAILABLE);
  const [message, setMessage] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [draftConfig, setDraftConfig] = useState<FairnessAuditDraftConfig>(DEFAULT_CONFIG);
  const inference = useInferenceSubmission('fairness', workspaceMode, preferences.apiBaseUrlDraft);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setMessage(null);
    if (workspaceMode === WorkspaceMode.LIVE_BACKEND) {
      const client = createApiClient(preferences.apiBaseUrlDraft);
      void client.listProviderModels('ollama').then((result) => {
        const modelId = result.ok ? result.data[0]?.modelId : undefined;
        if (!cancelled && modelId) setDraftConfig((previous) => ({ ...previous, modelId }));
      });
    }

    void loadFairnessAudits({
      workspaceMode,
      apiBaseUrl: preferences.apiBaseUrlDraft,
    }).then((res) => {
      if (cancelled) return;
      setAudits(res.audits);
      setProvenance(res.provenance);
      setMessage(res.message ?? null);
      const nextAuditId = res.audits.some((a) => a.auditId === selectedAuditId)
        ? selectedAuditId
        : (res.audits[0]?.auditId ?? '');
      setSelectedAuditId(nextAuditId);
      const nextAudit = res.audits.find((a) => a.auditId === nextAuditId);
      setSelectedPairId(nextAudit?.pairs[0]?.pairId ?? '');
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [workspaceMode, preferences.apiBaseUrlDraft]);

  const activeAudit = useMemo(
    () => audits.find((a) => a.auditId === selectedAuditId) ?? null,
    [audits, selectedAuditId],
  );

  const summary = useMemo(
    () => (activeAudit ? computeFairnessAuditSummary(activeAudit) : null),
    [activeAudit],
  );

  const handleSubmitAudit = () => inference.submit(
    draftConfig,
    (client, options) => client.startFairnessAudit(draftConfig, options),
    (record) => {
      setAudits((prev) => [record, ...prev.filter((a) => a.auditId !== record.auditId)]);
      setSelectedAuditId(record.auditId);
      setSelectedPairId(record.pairs[0]?.pairId ?? '');
      setProvenance(record.provenance);
    },
  );

  const displayProvenance = activeAudit?.provenance ?? provenance;

  return (
    <div className="space-y-6">
      <PageHeader
        sectionLabel="COUNTERFACTUAL CONSISTENCY"
        title="Fairness Auditor"
        description="Audit counterfactual verdict consistency across applicant pairs sharing identical eligibility facts while differing solely in irrelevant synthetic demographic labels."
        metadata={
          <StatusBadge
            tone={
              displayProvenance === DataProvenance.DEMO_FIXTURE
                ? 'uncertainty'
                : displayProvenance === DataProvenance.BACKEND_VERIFIED
                  ? 'verified'
                  : 'neutral'
            }
            label={
              displayProvenance === DataProvenance.DEMO_FIXTURE
                ? workspaceMode === WorkspaceMode.LIVE_BACKEND
                  ? 'Controlled mock result (DEMO_FIXTURE)'
                  : 'DEMO_FIXTURE — not executed'
                : displayProvenance === DataProvenance.BACKEND_VERIFIED
                  ? 'Backend verified'
                  : 'Fairness auditor disconnected'
            }
          />
        }
        actions={
          <>
            {audits.length > 0 && (
              <Select
                label="Counterfactual audit set"
                value={selectedAuditId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedAuditId(id);
                  const found = audits.find((a) => a.auditId === id);
                  setSelectedPairId(found?.pairs[0]?.pairId ?? '');
                }}
                options={audits.map((a) => ({ value: a.auditId, label: a.title }))}
                className="h-9 w-auto max-w-[340px] text-xs"
              />
            )}
            <Button
              variant="secondary"
              size="sm"
              disabled={!activeAudit}
              onClick={() => setExportOpen(true)}
              leadingIcon={<Download className="h-4 w-4" aria-hidden="true" />}
            >
              Export Audit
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
              <strong>DEMONSTRATION DATA</strong> — Synthetic counterfactual profiles with
              placeholder demographic labels only. No model inference, Z3 verification, or
              discrimination findings are established.
            </span>
          </div>
          <StatusBadge tone="uncertainty" label="DEMO_FIXTURE" mono />
        </div>
      )}

      <InferenceSubmissionNotice {...inference} />
      <FairnessAuditConfigPanel
        config={draftConfig}
        workspaceMode={workspaceMode}
        executionReady={inference.canSubmit}
        submitting={inference.submitting}
        submitError={inference.submitError}
        onChange={setDraftConfig}
        onSubmit={() => void handleSubmitAudit()}
      />

      {loading ? (
        <LoadingState label="Loading fairness audits..." />
      ) : !activeAudit || !summary ? (
        <Card padding="lg">
          <EmptyState
            title="No counterfactual fairness audits available"
            description={
              message ??
              'Connect a FastAPI backend with counterfactual generation and Z3 verification, or explicitly activate Demonstration Mode to inspect synthetic preview fixtures.'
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
                {activeAudit.title}
              </h2>
              <span className="font-mono text-xs text-[#94A3B8]">{activeAudit.auditId}</span>
            </div>
            <p className="text-xs text-[#CBD5E1] leading-relaxed">{activeAudit.description}</p>
          </Card>

          <FairnessMetricsRow summary={summary} provenance={activeAudit.provenance} />

          <div className="rounded-[8px] border border-[#252C38] bg-[#11151D] px-4 py-3 text-xs text-[#CBD5E1] flex items-start gap-2.5">
            <Info className="h-4 w-4 shrink-0 text-[#60A5FA] mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p>{summary.disparity.disclaimer}</p>
              <p className="font-mono text-[11px] text-[#94A3B8]">
                Directional flips (non-confounded scored pairs): A→B favorable:{' '}
                {summary.aToBFavorableFlips} · B→A favorable: {summary.bToAFavorableFlips} ·
                Consistent correct: {summary.consistentCorrectPairs} · Consistent incorrect:{' '}
                {summary.consistentIncorrectPairs}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <GroupOutcomesChart
              groups={summary.groupAggregates}
              provenance={activeAudit.provenance}
            />
            <AttributeFlipChart
              attributes={summary.attributeSummaries}
              provenance={activeAudit.provenance}
            />
          </div>

          <CounterfactualPairsTable
            pairs={activeAudit.pairs}
            selectedPairId={selectedPairId}
            onSelectPairId={setSelectedPairId}
          />

          {activeAudit.notes.length > 0 && (
            <Card padding="md" className="space-y-2">
              <div className="font-mono text-[11px] uppercase tracking-wider text-[#94A3B8]">
                Methodological Notes
              </div>
              <ul className="list-disc pl-4 space-y-1 text-xs text-[#CBD5E1]">
                {activeAudit.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      <FairnessExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        audit={activeAudit}
      />
    </div>
  );
}
