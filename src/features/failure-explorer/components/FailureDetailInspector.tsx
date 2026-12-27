import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Download, ShieldCheck, X } from 'lucide-react';
import {
  Button,
  Card,
  CodeBlock,
  IconButton,
  StatusBadge,
  Tabs,
  TabItem,
} from '../../../components/ui';
import { FailureEvidenceRecord } from '../../../types';
import {
  ALL_CLASSIFICATION_META,
  MUTATION_CATEGORY_CATALOG,
  renderApplicantCaseNaturalLanguage,
  renderPolicyNaturalLanguage,
} from '../../../utils';
import {
  ContradictionInspector,
  EvidenceTimeline,
  ReproducibilityManifestPanel,
  SatisfiabilityMatrix,
  VerdictComparisonCard,
  WitnessViewer,
} from '../../shared/evidence';

export interface FailureDetailInspectorProps {
  record: FailureEvidenceRecord;
  onClose?: () => void;
  onOpenExport: () => void;
}

export function FailureDetailInspector({
  record,
  onClose,
  onOpenExport,
}: FailureDetailInspectorProps) {
  const [activeTab, setActiveTab] = useState('overview');

  const mutationMeta = MUTATION_CATEGORY_CATALOG.find(
    (m) => m.id === record.mutationCategory,
  );

  const policyText = renderPolicyNaturalLanguage(record.policySnapshot.policy);
  const factsText = renderApplicantCaseNaturalLanguage(record.policySnapshot.policy, {
    schemaVersion: record.policySnapshot.policy.schemaVersion,
    caseId: record.caseId,
    policyId: record.policySnapshot.policy.policyId,
    policyVersion: record.policySnapshot.policy.policyVersion,
    label: `Snapshot facts for ${record.caseId}`,
    description: record.mismatchSummary,
    facts: record.applicantFacts,
    provenance: 'handcrafted_reference',
  });

  const tabs: readonly TabItem[] = [
    {
      id: 'overview',
      label: 'Overview',
      content: (
        <div className="space-y-4">
          <VerdictComparisonCard
            modelVerdict={record.modelVerdict}
            formalVerdict={record.formalVerdict}
            expectedVerdict={record.expectedVerdict}
            evaluationStatus={record.evaluationStatus}
            explanation={record.mismatchSummary}
            provenance={record.provenance}
          />

          <Card padding="md" className="space-y-3">
            <div className="font-mono text-[11px] uppercase tracking-wider text-[#94A3B8]">
              Classification Taxonomy Separation
            </div>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
              <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3 space-y-1.5">
                <dt className="text-[#94A3B8]">Mutation category (generation)</dt>
                <dd className="font-medium text-[#F1F5F9]">
                  {mutationMeta?.label ?? record.mutationCategory}
                </dd>
              </div>
              <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3 space-y-1.5">
                <dt className="text-[#94A3B8]">Observed classification</dt>
                <dd className="flex flex-wrap gap-1.5">
                  {record.reasoningFailureClasses.map((cls) => (
                    <StatusBadge
                      key={cls}
                      tone="failure"
                      label={ALL_CLASSIFICATION_META[cls].label}
                    />
                  ))}
                  {record.executionOutcomeClasses.map((cls) => (
                    <StatusBadge
                      key={cls}
                      tone="info"
                      label={ALL_CLASSIFICATION_META[cls].label}
                    />
                  ))}
                  {record.reasoningFailureClasses.length === 0 &&
                    record.executionOutcomeClasses.length === 0 && (
                      <span className="text-[#8294AD]">—</span>
                    )}
                </dd>
              </div>
              <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3 space-y-1.5">
                <dt className="text-[#94A3B8]">Failure signature</dt>
                <dd className="font-mono text-[#F1F5F9] break-all">
                  {record.failureSignature ?? 'Unavailable (backend-assigned)'}
                </dd>
              </div>
            </dl>
          </Card>
        </div>
      ),
    },
    {
      id: 'policy_facts',
      label: 'Policy and Facts',
      content: (
        <div className="space-y-4">
          <CodeBlock
            title={`Policy snapshot — ${record.policySnapshot.policy.title} (v${record.policySnapshot.policy.policyVersion})`}
            language="text"
            code={policyText}
          />
          <CodeBlock
            title={`Applicant facts — ${record.caseId}`}
            language="text"
            code={factsText}
          />
        </div>
      ),
    },
    {
      id: 'prompt_response',
      label: 'Prompt and Response',
      content: (
        <div className="space-y-4">
          <CodeBlock
            title="System instruction"
            language="text"
            code={record.promptSystemInstruction ?? 'Not recorded.'}
          />
          <CodeBlock
            title="User prompt"
            language="text"
            code={record.promptUserText ?? 'Not recorded.'}
          />
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#F1F5F9]">
                Raw model response (rendered strictly as plain text)
              </span>
              <StatusBadge
                tone={
                  record.parsingStatus === 'parsed'
                    ? 'verified'
                    : record.parsingStatus === 'malformed'
                      ? 'failure'
                      : 'neutral'
                }
                label={`Parsing: ${record.parsingStatus}`}
              />
            </div>
            <CodeBlock
              title="Raw response payload"
              language="text"
              code={record.rawModelResponse ?? 'No model response recorded.'}
            />
            {record.parsingError && (
              <div className="flex items-start gap-2 rounded-[6px] border border-[#4E2328] bg-[#1E1214] p-3 text-xs text-[#FCA5A5]">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{record.parsingError}</span>
              </div>
            )}
          </div>
          {record.parsedModelExplanation && (
            <Card padding="sm" className="space-y-1 text-xs">
              <div className="font-medium text-[#94A3B8]">Parsed model explanation</div>
              <p className="text-[#E2E8F0] leading-relaxed">{record.parsedModelExplanation}</p>
            </Card>
          )}
        </div>
      ),
    },
    {
      id: 'formal_evidence',
      label: 'Formal Evidence',
      content: (
        <div className="space-y-4">
          <SatisfiabilityMatrix verification={record.verificationEvidence} />
          <WitnessViewer witnesses={record.verificationEvidence.witnesses} />
          <ContradictionInspector
            policy={record.policySnapshot.policy}
            facts={record.applicantFacts}
            unsatCore={record.verificationEvidence.unsatCore}
          />
        </div>
      ),
    },
    {
      id: 'execution_metadata',
      label: 'Execution Metadata',
      content: (
        <div className="space-y-4">
          <Card padding="md">
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
              <div className="rounded-[4px] border border-[#252C38] bg-[#090B10] p-3">
                <dt className="text-[#94A3B8]">Experiment ID</dt>
                <dd className="mt-0.5 font-mono text-[#F1F5F9]">{record.experimentId}</dd>
              </div>
              <div className="rounded-[4px] border border-[#252C38] bg-[#090B10] p-3">
                <dt className="text-[#94A3B8]">Provider / Model</dt>
                <dd className="mt-0.5 font-mono text-[#F1F5F9]">
                  {record.providerId ?? '—'} / {record.modelId}
                </dd>
              </div>
              <div className="rounded-[4px] border border-[#252C38] bg-[#090B10] p-3">
                <dt className="text-[#94A3B8]">Recorded at (ISO)</dt>
                <dd className="mt-0.5 font-mono text-[#F1F5F9]">
                  {record.recordedAtIso ?? '—'}
                </dd>
              </div>
              <div className="rounded-[4px] border border-[#252C38] bg-[#090B10] p-3">
                <dt className="text-[#94A3B8]">Verification label</dt>
                <dd className="mt-0.5 text-[#E2E8F0]">{record.verificationLabel}</dd>
              </div>
            </dl>
          </Card>
          <EvidenceTimeline stages={record.timeline} />
        </div>
      ),
    },
    {
      id: 'reproducibility',
      label: 'Reproducibility',
      content: <ReproducibilityManifestPanel manifest={record.reproducibility} />,
    },
  ];

  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#252C38] pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-lg font-semibold text-[#F1F5F9]">
              {record.caseId}
            </span>
            <StatusBadge tone="neutral" label={record.experimentId} mono />
          </div>
          <p className="text-xs text-[#94A3B8]">{record.verificationLabel}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`/proofs?case=${encodeURIComponent(record.caseId)}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[#43306E] bg-[#181428] px-3 text-xs font-medium text-[#E9D5FF] hover:bg-[#231B3B] transition-colors"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Open in Proof Inspector
          </Link>
          <Button
            variant="secondary"
            size="sm"
            onClick={onOpenExport}
            leadingIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Export Evidence
          </Button>
          {onClose && (
            <IconButton
              label="Close detail inspector"
              size="sm"
              icon={<X className="h-4 w-4" aria-hidden="true" />}
              onClick={onClose}
            />
          )}
        </div>
      </div>

      <Tabs
        items={tabs}
        activeId={activeTab}
        onChange={setActiveTab}
        ariaLabel="Failure case detail tabs"
      />
    </Card>
  );
}
