import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Download } from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  LoadingState,
  PageHeader,
  Select,
  StatusBadge,
} from '../../components/ui';
import { HANDCRAFTED_PROOF_EXAMPLE } from '../../fixtures';
import { resolveEvidenceByCaseId } from '../../services';
import { useAppState } from '../../state';
import {
  DataProvenance,
  FailureEvidenceRecord,
  WorkspaceMode,
} from '../../types';
import {
  ContradictionInspector,
  EvidenceExportDialog,
  EvidenceTimeline,
  RawEvidenceTabs,
  ReproducibilityManifestPanel,
  RuleEvaluationTree,
  SatisfiabilityMatrix,
  VerdictComparisonCard,
  WitnessViewer,
} from '../shared/evidence';

export function ProofInspectorPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { workspaceMode, preferences, enterDemoMode } = useAppState();
  const requestedCaseId = searchParams.get('case');

  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState<readonly FailureEvidenceRecord[]>([]);
  const [selectedRecord, setSelectedRecord] = useState<FailureEvidenceRecord | null>(null);
  const [provenance, setProvenance] = useState<DataProvenance>(DataProvenance.UNAVAILABLE);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [notFoundCaseId, setNotFoundCaseId] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setNotFoundCaseId(null);
    setStatusMessage(null);

    void resolveEvidenceByCaseId({
      workspaceMode,
      caseId: requestedCaseId,
      apiBaseUrl: preferences.apiBaseUrlDraft,
    }).then((res) => {
      if (cancelled) return;
      setRecords(res.records);
      setProvenance(res.provenance);
      if (res.status === 'found' && res.record) {
        setSelectedRecord(res.record);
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

  return (
    <div className="space-y-6">
      <PageHeader
        sectionLabel="FORMAL VERIFICATION"
        title="Proof Inspector"
        description="Inspect the formal evidence behind reasoning verdicts."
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
                ? 'DEMO_FIXTURE — not solver-executed'
                : provenance === DataProvenance.BACKEND_VERIFIED
                  ? 'Backend verified'
                  : 'Solver disconnected'
            }
          />
        }
        actions={
          <>
            {records.length > 0 && (
              <Select
                label="Case ID"
                value={selectedRecord?.caseId ?? ''}
                onChange={(e) => {
                  const nextId = e.target.value;
                  if (nextId) {
                    setSearchParams({ case: nextId });
                  }
                }}
                options={[
                  ...(!selectedRecord ? [{ value: '', label: 'Select case...' }] : []),
                  ...records.map((rec) => ({ value: rec.caseId, label: rec.caseId })),
                ]}
                className="h-9 w-auto font-mono text-xs"
              />
            )}
            <Link
              to={
                selectedRecord
                  ? `/failures?case=${encodeURIComponent(selectedRecord.caseId)}`
                  : '/failures'
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[#252C38] bg-[#11151D] px-3 text-xs font-medium text-[#F1F5F9] hover:bg-[#171C26] transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Failure Explorer
            </Link>
            <Button
              variant="secondary"
              size="sm"
              disabled={!selectedRecord}
              onClick={() => setExportOpen(true)}
              leadingIcon={<Download className="h-4 w-4" aria-hidden="true" />}
            >
              Export Evidence
            </Button>
          </>
        }
      />

      {/* Handcrafted educational spotlight always accessible */}
      <Card className="border-[#4D3B18] bg-[#1D180F]/60 space-y-5" padding="md">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#4D3B18] pb-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#FBBF24]">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{HANDCRAFTED_PROOF_EXAMPLE.bannerLabel}</span>
          </div>
          <StatusBadge tone="uncertainty" label="Educational spotlight" />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-4 space-y-2">
            <div className="font-mono text-[11px] uppercase tracking-wider text-[#94A3B8]">
              Policy & Facts
            </div>
            <p className="text-sm font-semibold text-[#F1F5F9]">
              {HANDCRAFTED_PROOF_EXAMPLE.title}
            </p>
            <ul className="list-disc pl-4 space-y-1 text-xs text-[#CBD5E1]">
              {HANDCRAFTED_PROOF_EXAMPLE.policyRules.map((rule) => (
                <li key={rule} className="font-mono">
                  {rule}
                </li>
              ))}
            </ul>
            <ul className="pt-2 border-t border-[#252C38] space-y-1 text-xs">
              {HANDCRAFTED_PROOF_EXAMPLE.applicantFacts.map((fact) => (
                <li key={fact.name} className="flex items-center justify-between gap-2">
                  <span className="text-[#94A3B8]">{fact.name}</span>
                  <span
                    className={
                      fact.state === 'MISSING'
                        ? 'font-mono font-semibold text-[#FBBF24]'
                        : 'font-mono text-[#F1F5F9]'
                    }
                  >
                    {fact.value}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-2 space-y-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="text-[#CBD5E1]">
                Illustrative model answer:{' '}
                <StatusBadge
                  tone="verified"
                  label={HANDCRAFTED_PROOF_EXAMPLE.illustrativeModelAnswer}
                  mono
                />
              </span>
              <span className="text-[#CBD5E1]">
                Expected formal verdict:{' '}
                <StatusBadge
                  tone="uncertainty"
                  label={HANDCRAFTED_PROOF_EXAMPLE.expectedFormalVerdict}
                  mono
                />
              </span>
            </div>
            <p className="text-xs text-[#E2E8F0] leading-relaxed">
              {HANDCRAFTED_PROOF_EXAMPLE.explanation}
            </p>
            <WitnessViewer
              witnesses={[
                HANDCRAFTED_PROOF_EXAMPLE.witnessA,
                HANDCRAFTED_PROOF_EXAMPLE.witnessB,
              ]}
            />
          </div>
        </div>
      </Card>

      {loading ? (
        <LoadingState label="Resolving case proof artifacts..." />
      ) : notFoundCaseId ? (
        <Card padding="lg">
          <EmptyState
            title={`Case "${notFoundCaseId}" not found`}
            description="No proof record matches the requested case identifier in the active workspace. No substitute case was silently loaded."
            action={
              <Button variant="secondary" size="sm" onClick={() => setSearchParams({})}>
                Clear case parameter
              </Button>
            }
          />
        </Card>
      ) : !selectedRecord ? (
        <Card padding="lg">
          <EmptyState
            title="No case proof artifacts available"
            description={
              statusMessage ??
              'No Z3 verification backend is connected. Activate Demonstration Mode to inspect illustrative case records alongside the handcrafted spotlight above.'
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
          <VerdictComparisonCard
            modelVerdict={selectedRecord.modelVerdict}
            formalVerdict={selectedRecord.formalVerdict}
            expectedVerdict={selectedRecord.expectedVerdict}
            evaluationStatus={selectedRecord.evaluationStatus}
            explanation={selectedRecord.mismatchSummary}
            provenance={selectedRecord.provenance}
          />

          <SatisfiabilityMatrix verification={selectedRecord.verificationEvidence} />

          <WitnessViewer witnesses={selectedRecord.verificationEvidence.witnesses} />

          <ContradictionInspector
            policy={selectedRecord.policySnapshot.policy}
            facts={selectedRecord.applicantFacts}
            unsatCore={selectedRecord.verificationEvidence.unsatCore}
          />

          <RuleEvaluationTree
            policy={selectedRecord.policySnapshot.policy}
            witnessNodeEvaluations={selectedRecord.witnessNodeEvaluations}
          />

          <RawEvidenceTabs record={selectedRecord} />

          <EvidenceTimeline stages={selectedRecord.timeline} />

          <ReproducibilityManifestPanel manifest={selectedRecord.reproducibility} />
        </div>
      )}

      <EvidenceExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        record={selectedRecord}
      />
    </div>
  );
}
