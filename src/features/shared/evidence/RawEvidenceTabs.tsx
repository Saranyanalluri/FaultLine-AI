import { useState } from 'react';
import { Card, CodeBlock, Tabs, TabItem } from '../../../components/ui';
import { FailureEvidenceRecord } from '../../../types';

export interface RawEvidenceTabsProps {
  record: FailureEvidenceRecord;
}

export function RawEvidenceTabs({ record }: RawEvidenceTabsProps) {
  const [activeTab, setActiveTab] = useState('metadata');
  const v = record.verificationEvidence;

  const metadataJson = JSON.stringify(
    {
      caseId: record.caseId,
      experimentId: record.experimentId,
      providerId: record.providerId,
      modelId: record.modelId,
      mutationCategory: record.mutationCategory,
      reasoningFailureClasses: record.reasoningFailureClasses,
      executionOutcomeClasses: record.executionOutcomeClasses,
      failureSignature: record.failureSignature,
      evaluationStatus: record.evaluationStatus,
      evidenceAvailability: record.evidenceAvailability,
      provenance: record.provenance,
      recordedAtIso: record.recordedAtIso,
      verificationAttemptId: v.verificationAttemptId,
      solverId: v.solverId,
      solverVersion: v.solverVersion,
      solverStatus: v.solverStatus,
      outcomeStatus: v.outcomeStatus,
    },
    null,
    2,
  );

  const queriesJson = JSON.stringify(
    {
      queryA: v.queryA,
      queryB: v.queryB,
      illustrativeExpectation: v.illustrativeExpectation ?? null,
    },
    null,
    2,
  );

  const solverResponseText =
    v.rawSolverResponse ?? 'Unavailable — no raw solver output was recorded for this case.';

  const witnessJson = JSON.stringify(v.witnesses, null, 2);
  const unsatCoreJson =
    v.unsatCore !== null
      ? JSON.stringify(v.unsatCore, null, 2)
      : 'null  // Unsatisfiable core unavailable — formal verification has not been performed.';

  const diagnosticsText =
    v.diagnostics.length > 0
      ? v.diagnostics.join('\n')
      : 'No verification diagnostics recorded.';

  const items: readonly TabItem[] = [
    {
      id: 'metadata',
      label: 'Metadata',
      content: (
        <CodeBlock
          title={`${record.caseId} metadata`}
          language="json"
          code={metadataJson}
          showLineNumbers
        />
      ),
    },
    {
      id: 'queries',
      label: 'Queries',
      content: (
        <CodeBlock
          title="Query A & Query B records"
          language="json"
          code={queriesJson}
          showLineNumbers
        />
      ),
    },
    {
      id: 'solver_response',
      label: 'Solver Response',
      content: (
        <CodeBlock
          title="Raw solver response"
          language="text"
          code={solverResponseText}
        />
      ),
    },
    {
      id: 'witness_json',
      label: 'Witness JSON',
      content: (
        <CodeBlock
          title="Witness records"
          language="json"
          code={witnessJson}
          showLineNumbers
        />
      ),
    },
    {
      id: 'unsat_core',
      label: 'Unsat Core JSON',
      content: (
        <CodeBlock
          title="Unsatisfiable core"
          language="json"
          code={unsatCoreJson}
        />
      ),
    },
    {
      id: 'diagnostics',
      label: 'Diagnostics',
      content: (
        <CodeBlock
          title="Diagnostics log (plain text)"
          language="text"
          code={diagnosticsText}
        />
      ),
    },
  ];

  return (
    <Card padding="md" className="space-y-4">
      <div className="space-y-1">
        <h3 className="font-display text-base font-semibold text-[#F1F5F9]">
          Raw Formal Evidence Artifacts
        </h3>
        <p className="text-xs text-[#94A3B8]">
          All recorded payloads and diagnostic text are rendered strictly as escaped plain text.
          No SMT-LIB scripts are fabricated when absent.
        </p>
      </div>
      <Tabs
        items={items}
        activeId={activeTab}
        onChange={setActiveTab}
        ariaLabel="Raw formal evidence tabs"
      />
    </Card>
  );
}
