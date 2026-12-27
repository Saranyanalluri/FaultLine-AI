import { AlertTriangle, CheckCircle2, CircleSlash, Info, Scale, XCircle } from 'lucide-react';
import { Card, StatusBadge } from '../../../components/ui';
import {
  FormalVerdict,
  FormalVerificationEvidence,
  IllustrativeQueryExpectation,
  SolverQueryStatus,
} from '../../../types';
import { interpretSatisfiabilityMatrix, SemanticTone } from '../../../utils';

export interface SatisfiabilityMatrixProps {
  verification?: FormalVerificationEvidence;
  /** Allows standalone rendering in the handcrafted spotlight panel. */
  standaloneExpectation?: IllustrativeQueryExpectation;
}

const REFERENCE_ROWS: readonly {
  queryA: SolverQueryStatus;
  queryB: SolverQueryStatus;
  verdict: FormalVerdict;
  tone: SemanticTone;
}[] = [
  { queryA: 'SAT', queryB: 'UNSAT', verdict: FormalVerdict.ELIGIBLE, tone: 'verified' },
  { queryA: 'UNSAT', queryB: 'SAT', verdict: FormalVerdict.NOT_ELIGIBLE, tone: 'failure' },
  { queryA: 'SAT', queryB: 'SAT', verdict: FormalVerdict.UNDETERMINABLE, tone: 'uncertainty' },
  { queryA: 'UNSAT', queryB: 'UNSAT', verdict: FormalVerdict.CONTRADICTORY, tone: 'accent' },
];

function getQueryTone(status: SolverQueryStatus): SemanticTone {
  switch (status) {
    case 'SAT':
      return 'verified';
    case 'UNSAT':
      return 'failure';
    case 'UNKNOWN':
    case 'TIMEOUT':
      return 'uncertainty';
    case 'ERROR':
      return 'failure';
    default:
      return 'neutral';
  }
}

function getQueryIcon(status: SolverQueryStatus) {
  switch (status) {
    case 'SAT':
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'UNSAT':
      return <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'UNKNOWN':
    case 'TIMEOUT':
      return <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'ERROR':
      return <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    default:
      return <CircleSlash className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

export function SatisfiabilityMatrix({
  verification,
  standaloneExpectation,
}: SatisfiabilityMatrixProps) {
  const expectation = standaloneExpectation ?? verification?.illustrativeExpectation;
  const recordedInterpretation = verification
    ? interpretSatisfiabilityMatrix(verification.queryA.status, verification.queryB.status)
    : null;

  return (
    <Card padding="md" className="space-y-5">
      <div className="space-y-1">
        <h3 className="font-display text-base font-semibold text-[#F1F5F9]">
          Dual-Query Satisfiability Matrix
        </h3>
        <p className="text-xs text-[#94A3B8] leading-relaxed">
          Formal entailment checks two queries against the encoded policy, applicant facts, and
          domain constraints. Unexecuted, timed-out, errored, or unknown queries never produce a
          formal verdict.
        </p>
      </div>

      {verification && (
        <div className="overflow-x-auto rounded-[6px] border border-[#252C38]">
          <table className="w-full min-w-[540px] text-left text-xs">
            <thead className="border-b border-[#252C38] bg-[#171C26] text-[#94A3B8]">
              <tr>
                <th className="px-3.5 py-2.5 font-medium">Query</th>
                <th className="px-3.5 py-2.5 font-medium">Encoded check</th>
                <th className="px-3.5 py-2.5 font-medium">Recorded status</th>
                <th className="px-3.5 py-2.5 font-medium">Duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#252C38] bg-[#090B10]">
              {[verification.queryA, verification.queryB].map((q) => (
                <tr key={q.queryId}>
                  <td className="px-3.5 py-3 font-medium text-[#F1F5F9] whitespace-nowrap">
                    {q.label}
                  </td>
                  <td className="px-3.5 py-3 font-mono text-[11px] text-[#CBD5E1]">
                    {q.formulaText}
                  </td>
                  <td className="px-3.5 py-3">
                    <StatusBadge
                      tone={getQueryTone(q.status)}
                      label={q.status}
                      icon={getQueryIcon(q.status)}
                      mono
                    />
                  </td>
                  <td className="px-3.5 py-3 font-mono text-[#94A3B8] tabular-nums">
                    {q.durationMs !== null ? `${q.durationMs} ms` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {recordedInterpretation && (
        <div className="flex flex-wrap items-start gap-2.5 rounded-[6px] border border-[#252C38] bg-[#171C26] p-3 text-xs">
          <Info className="h-4 w-4 shrink-0 text-[#60A5FA] mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <span className="font-medium text-[#F1F5F9]">
              Recorded matrix interpretation: {recordedInterpretation.label}
            </span>
            <p className="text-[#94A3B8]">{recordedInterpretation.explanation}</p>
          </div>
        </div>
      )}

      {expectation && (
        <div className="rounded-[6px] border border-[#4D3B18] bg-[#1D180F] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#FBBF24]">{expectation.label}</span>
            <StatusBadge
              tone="uncertainty"
              label="Not solver-executed"
              icon={<AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#E2E8F0]">
            <span className="flex items-center gap-1.5">
              Query A expected:{' '}
              <StatusBadge
                tone={getQueryTone(expectation.queryAStatus)}
                label={expectation.queryAStatus}
                icon={getQueryIcon(expectation.queryAStatus)}
                mono
              />
            </span>
            <span className="flex items-center gap-1.5">
              Query B expected:{' '}
              <StatusBadge
                tone={getQueryTone(expectation.queryBStatus)}
                label={expectation.queryBStatus}
                icon={getQueryIcon(expectation.queryBStatus)}
                mono
              />
            </span>
            <span className="flex items-center gap-1.5">
              Expected verdict:{' '}
              <StatusBadge
                tone={
                  expectation.expectedVerdict === FormalVerdict.ELIGIBLE
                    ? 'verified'
                    : expectation.expectedVerdict === FormalVerdict.NOT_ELIGIBLE
                      ? 'failure'
                      : expectation.expectedVerdict === FormalVerdict.CONTRADICTORY
                        ? 'accent'
                        : 'uncertainty'
                }
                label={expectation.expectedVerdict}
                icon={<Scale className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                mono
              />
            </span>
          </div>
          <p className="text-xs text-[#CBD5E1] leading-relaxed">{expectation.explanation}</p>
        </div>
      )}

      <div className="space-y-2">
        <div className="font-mono text-[11px] uppercase tracking-wider text-[#94A3B8]">
          Documented 4-Row Interpretation Rule
        </div>
        <div className="overflow-x-auto rounded-[6px] border border-[#252C38]">
          <table className="w-full min-w-[440px] text-left text-xs">
            <thead className="border-b border-[#252C38] bg-[#171C26] text-[#94A3B8]">
              <tr>
                <th className="px-3 py-2 font-medium">Query A</th>
                <th className="px-3 py-2 font-medium">Query B</th>
                <th className="px-3 py-2 font-medium">Entailed Verdict</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#252C38] bg-[#090B10]">
              {REFERENCE_ROWS.map((row) => {
                const isExpectedRow =
                  expectation?.queryAStatus === row.queryA &&
                  expectation?.queryBStatus === row.queryB;
                const isRecordedRow =
                  verification?.queryA.status === row.queryA &&
                  verification?.queryB.status === row.queryB;
                return (
                  <tr
                    key={`${row.queryA}-${row.queryB}`}
                    className={
                      isRecordedRow
                        ? 'bg-[#101A27]'
                        : isExpectedRow
                          ? 'bg-[#1D180F]/60'
                          : undefined
                    }
                  >
                    <td className="px-3 py-2 font-mono text-[#E2E8F0]">{row.queryA}</td>
                    <td className="px-3 py-2 font-mono text-[#E2E8F0]">{row.queryB}</td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge tone={row.tone} label={row.verdict} mono />
                        {isRecordedRow && (
                          <span className="text-[11px] text-[#60A5FA]">(recorded)</span>
                        )}
                        {!isRecordedRow && isExpectedRow && (
                          <span className="text-[11px] text-[#FBBF24]">
                            (illustrative expectation)
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Card>
  );
}
