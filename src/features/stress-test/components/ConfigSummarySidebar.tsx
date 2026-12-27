import { Play, ShieldAlert } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  StatusBadge,
} from '../../../components/ui';
import {
  BudgetSummaryMetrics,
  ExecutionReadinessItem,
  ExperimentValidationIssue,
  ExperimentValidationReport,
} from '../../../types';
import { STRATEGY_LABELS } from '../../../utils';

export interface ConfigSummarySidebarProps {
  summary: BudgetSummaryMetrics;
  validation: ExperimentValidationReport;
  readiness: readonly ExecutionReadinessItem[];
  onJumpToSection: (section: ExperimentValidationIssue['fieldSection']) => void;
}

export function ConfigSummarySidebar({
  summary,
  validation,
  readiness,
  onJumpToSection,
}: ConfigSummarySidebarProps) {
  const canRun = validation.readyToExecute;
  const disabledReason = !validation.configStructurallyValid
    ? `Cannot run: resolve ${validation.errorCount} configuration error(s) first.`
    : 'Execution unavailable: FastAPI backend, Z3 oracle, and target model provider are disconnected or unverified.';

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>Budget & Config Summary</CardTitle>
          <CardDescription>
            Deterministically derived upper bounds only — no estimated latency or monetary cost.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <dl className="grid grid-cols-2 gap-2.5 text-xs">
            <SummaryRow label="Requested cases" value={String(summary.requestedCaseCount)} mono />
            <SummaryRow label="Max target calls" value={String(summary.maxTargetModelCalls)} mono />
            <SummaryRow
              label="Worst-case w/ retries"
              value={String(summary.worstCaseCallsForRequestedCases)}
              mono
            />
            <SummaryRow label="Retry ceiling" value={String(summary.maxRetriesPerCase)} mono />
            <SummaryRow
              label="Auxiliary calls cap"
              value={summary.maxAuxiliaryCalls > 0 ? String(summary.maxAuxiliaryCalls) : '0 (off)'}
              mono
            />
            <SummaryRow label="Enabled categories" value={String(summary.enabledCategoryCount)} mono />
            <SummaryRow label="Experiment seeds" value={String(summary.seedCount)} mono />
            <SummaryRow label="Max concurrency" value={String(summary.maxConcurrency)} mono />
            <SummaryRow label="Max runtime" value={`${summary.maxDurationMinutes} min`} mono />
            <SummaryRow label="Solver timeout" value={`${summary.solverTimeoutMs} ms`} mono />
          </dl>

          <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3 text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[#94A3B8]">Strategy</span>
              <span className="font-medium text-[#F1F5F9]">
                {STRATEGY_LABELS[summary.strategyId]}
              </span>
            </div>
            {summary.matchedBudgetComparison && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-[#94A3B8]">Adaptive arm max calls</span>
                  <span className="font-mono text-[#CBD5E1] tabular-nums">
                    {summary.comparisonArmBudgetCalls}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#94A3B8]">Random arm max calls</span>
                  <span className="font-mono text-[#CBD5E1] tabular-nums">
                    {summary.comparisonArmBudgetCalls}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-[#252C38] pt-1.5">
                  <span className="text-[#CBD5E1] font-medium">Combined max calls</span>
                  <span className="font-mono text-[#F1F5F9] tabular-nums">
                    {summary.comparisonCombinedMaxCalls}
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="space-y-2">
            <Button
              variant="primary"
              size="md"
              className="w-full justify-center"
              disabled={!canRun}
              aria-describedby="run-experiment-disabled-reason"
              leadingIcon={<Play className="h-4 w-4" aria-hidden="true" />}
              onClick={() => {
                // Intentionally no fake execution path in F3 preview.
              }}
            >
              Run Experiment
            </Button>
            <p
              id="run-experiment-disabled-reason"
              className="flex items-start gap-2 rounded-[6px] border border-[#252C38] bg-[#090B10] p-2.5 text-xs text-[#94A3B8] leading-relaxed"
            >
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#FBBF24]" aria-hidden="true" />
              <span>{disabledReason}</span>
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Execution Readiness</CardTitle>
          <CardDescription>
            Local structural checks are separated from backend and provider availability.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2.5">
            {readiness.map((item) => (
              <li
                key={item.id}
                className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-2.5 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#F1F5F9]">{item.label}</span>
                  <StatusBadge
                    tone={
                      item.status === 'passed'
                        ? 'verified'
                        : item.status === 'failed'
                          ? 'failure'
                          : item.status === 'warning' || item.status === 'unverified'
                            ? 'uncertainty'
                            : 'neutral'
                    }
                    label={
                      item.status === 'passed'
                        ? 'Passed'
                        : item.status === 'failed'
                          ? 'Failed'
                          : item.status === 'unverified'
                            ? 'Unverified'
                            : item.status === 'warning'
                              ? 'Warning'
                              : 'Unavailable'
                    }
                  />
                </div>
                <p className="text-[11px] text-[#94A3B8] leading-snug">{item.detail}</p>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Validation Findings</CardTitle>
          <CardDescription>
            {validation.errorCount} error(s) · {validation.warningCount} warning(s) ·{' '}
            {validation.missingBackendCount} backend gap(s) · {validation.unverifiedProviderCount}{' '}
            unverified provider
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 max-h-[340px] overflow-y-auto">
          {validation.issues.length === 0 ? (
            <p className="text-xs text-[#34D399]">All checks passed.</p>
          ) : (
            validation.issues.map((issue, idx) => (
              <div
                key={`${issue.code}-${idx}`}
                className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-2.5 space-y-1.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <StatusBadge
                    tone={
                      issue.severity === 'error'
                        ? 'failure'
                        : issue.severity === 'warning'
                          ? 'uncertainty'
                          : issue.severity === 'unverified_provider'
                            ? 'info'
                            : 'neutral'
                    }
                    label={
                      issue.severity === 'error'
                        ? 'Error'
                        : issue.severity === 'warning'
                          ? 'Warning'
                          : issue.severity === 'unverified_provider'
                            ? 'Provider'
                            : 'Backend'
                    }
                  />
                  {issue.fieldSection !== 'backend' && (
                    <button
                      type="button"
                      onClick={() => onJumpToSection(issue.fieldSection)}
                      className="text-[11px] font-medium text-[#C4B5FD] hover:underline cursor-pointer"
                    >
                      Go to {issue.fieldSection}
                    </button>
                  )}
                </div>
                <p className="text-[#CBD5E1] leading-snug">{issue.message}</p>
                {issue.suggestion && (
                  <p className="text-[11px] text-[#94A3B8]">{issue.suggestion}</p>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function SummaryRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="rounded-[4px] border border-[#252C38] bg-[#090B10] p-2">
      <dt className="text-[11px] text-[#94A3B8]">{label}</dt>
      <dd
        className={`mt-0.5 text-sm text-[#F1F5F9] tabular-nums ${mono ? 'font-mono' : 'font-medium'}`}
      >
        {value}
      </dd>
    </div>
  );
}
