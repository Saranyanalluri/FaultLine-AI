import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, ShieldCheck, Unplug, XCircle } from 'lucide-react';
import {
  Button,
  CodeBlock,
  StatusBadge,
  Tabs,
} from '../../../components/ui';
import {
  ApplicantCase,
  BackendConnectionStatus,
  POLICY_SCHEMA_VERSION,
  PolicyDocument,
  ValidationReport,
} from '../../../types';
import {
  serializeApplicantCaseExport,
  serializePolicyExport,
} from '../../../utils';
import { ExpressionTreeView } from './ExpressionTreeView';

export interface PolicyInspectorPanelProps {
  policy: PolicyDocument;
  applicantCase: ApplicantCase;
  policyValidation: ValidationReport;
  caseValidation: ValidationReport;
  backendStatus: BackendConnectionStatus;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
}

function downloadJsonFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function PolicyInspectorPanel({
  policy,
  applicantCase,
  policyValidation,
  caseValidation,
  backendStatus,
  selectedNodeId,
  onSelectNode,
}: PolicyInspectorPanelProps) {
  const [activeTab, setActiveTab] = useState('validation');
  const policyJson = serializePolicyExport(policy);
  const caseJson = serializeApplicantCaseExport(applicantCase);
  const combinedErrors = policyValidation.errorCount + caseValidation.errorCount;
  const combinedWarnings = policyValidation.warningCount + caseValidation.warningCount;
  const isBackendConnected = backendStatus === BackendConnectionStatus.CONNECTED;

  const tabs = [
    {
      id: 'validation',
      label: `Validation (${combinedErrors})`,
      content: (
        <div className="space-y-4">
          <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F1F5F9]">Policy structure</span>
              <StatusBadge
                tone={policyValidation.valid ? 'verified' : 'failure'}
                label={policyValidation.valid ? 'Structure valid' : `${policyValidation.errorCount} error(s)`}
                icon={
                  policyValidation.valid ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )
                }
              />
            </div>
            <p className="text-xs text-[#94A3B8]">{policyValidation.statusLabel}</p>
          </div>

          <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F1F5F9]">Applicant facts</span>
              <StatusBadge
                tone={
                  caseValidation.valid
                    ? caseValidation.warningCount > 0
                      ? 'uncertainty'
                      : 'verified'
                    : 'failure'
                }
                label={
                  caseValidation.valid
                    ? caseValidation.warningCount > 0
                      ? `${caseValidation.warningCount} warning(s)`
                      : 'Structure valid'
                    : `${caseValidation.errorCount} error(s)`
                }
              />
            </div>
            <p className="text-xs text-[#94A3B8]">{caseValidation.statusLabel}</p>
          </div>

          {(policyValidation.issues.length > 0 || caseValidation.issues.length > 0) && (
            <ul className="space-y-2" role="list">
              {[...policyValidation.issues, ...caseValidation.issues].map((issue, idx) => (
                <li
                  key={`${issue.code}-${issue.targetId ?? idx}`}
                  className={`rounded-[6px] border p-3 text-xs space-y-1 ${
                    issue.severity === 'error'
                      ? 'border-[#4E2328] bg-[#1E1214]'
                      : 'border-[#4D3B18] bg-[#1D180F]'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    {issue.severity === 'error' ? (
                      <XCircle className="h-3.5 w-3.5 shrink-0 text-[#F87171]" aria-hidden="true" />
                    ) : (
                      <AlertTriangle
                        className="h-3.5 w-3.5 shrink-0 text-[#FBBF24]"
                        aria-hidden="true"
                      />
                    )}
                    <code className="font-mono font-semibold text-[#F1F5F9]">{issue.code}</code>
                    {issue.targetId && (
                      <span className="font-mono text-[10px] text-[#94A3B8]">
                        ({issue.targetId})
                      </span>
                    )}
                  </div>
                  <p className="text-[#E2E8F0] leading-snug">{issue.message}</p>
                  {issue.suggestion && (
                    <p className="text-[11px] text-[#94A3B8]">{issue.suggestion}</p>
                  )}
                </li>
              ))}
            </ul>
          )}

          <p className="text-[11px] text-[#94A3B8] leading-relaxed">
            Summary: {combinedErrors} error(s), {combinedWarnings} warning(s). Frontend structural
            validation never checks logical satisfiability or replaces Z3 verification.
          </p>
        </div>
      ),
    },
    {
      id: 'tree',
      label: 'Logical Expression',
      content: (
        <div className="space-y-3">
          <p className="text-xs text-[#94A3B8]">
            Generated directly from the canonical policy AST. Select any node to highlight it in the
            expression builder.
          </p>
          <ExpressionTreeView
            expression={policy.expression}
            fields={policy.fields}
            selectedNodeId={selectedNodeId}
            onSelectNode={onSelectNode}
          />
        </div>
      ),
    },
    {
      id: 'policy-json',
      label: 'Policy JSON',
      content: (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-[#94A3B8]">
              schema {POLICY_SCHEMA_VERSION}
            </span>
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => downloadJsonFile(`${policy.policyId}.policy.json`, policyJson)}
            >
              Download JSON
            </Button>
          </div>
          <CodeBlock
            title={`${policy.policyId}.policy.json`}
            language="json"
            code={policyJson}
            showLineNumbers
          />
        </div>
      ),
    },
    {
      id: 'facts-json',
      label: 'Applicant Facts JSON',
      content: (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-[#94A3B8]">
              schema {POLICY_SCHEMA_VERSION}
            </span>
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => downloadJsonFile(`${applicantCase.caseId}.case.json`, caseJson)}
            >
              Download JSON
            </Button>
          </div>
          <CodeBlock
            title={`${applicantCase.caseId}.case.json`}
            language="json"
            code={caseJson}
            showLineNumbers
          />
        </div>
      ),
    },
    {
      id: 'solver',
      label: 'Solver Status',
      content: (
        <div className="space-y-4">
          <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-[#94A3B8]">
              <Unplug className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="text-sm font-semibold text-[#F1F5F9]">
                Formal verification unavailable — Z3 backend not connected.
              </span>
            </div>
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              No solver expressions, satisfiability checks, witness assignments, or unsatisfiable
              cores are generated in the browser. Formal verification runs only in the separate
              Python / FastAPI / Z3 backend via provisional endpoint{' '}
              <code className="font-mono text-[#CBD5E1]">POST /oracle/verify</code>.
            </p>
          </div>

          <Button
            variant="primary"
            size="sm"
            disabled={!isBackendConnected}
            title={
              isBackendConnected
                ? 'Oracle verification endpoint is provisional and implemented in future backend phase.'
                : 'Formal verification disabled: Z3 backend is not connected.'
            }
            aria-describedby="verify-disabled-note"
            leadingIcon={<ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Run Formal Verification (Z3)
          </Button>
          <p id="verify-disabled-note" className="text-[11px] text-[#94A3B8]">
            Disabled while Z3 backend is disconnected. Do not confuse structural validation with
            formal verification.
          </p>
        </div>
      ),
    },
  ];

  return (
    <aside
      aria-label="Policy inspector"
      className="flex flex-col rounded-[8px] border border-[#252C38] bg-[#11151D] p-4 min-w-0"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-display text-sm font-semibold text-[#F1F5F9]">Policy Inspector</h2>
        <span className="font-mono text-[10px] text-[#8294AD]">{POLICY_SCHEMA_VERSION}</span>
      </div>
      <Tabs
        ariaLabel="Policy inspector views"
        items={tabs}
        activeId={activeTab}
        onChange={setActiveTab}
      />
    </aside>
  );
}
