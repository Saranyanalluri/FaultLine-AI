import { CheckCircle2, CircleSlash, RotateCcw } from 'lucide-react';
import { Card, EmptyState, StatusBadge } from '../../../components/ui';
import { MinimizerStepRecord } from '../../../types';
import { SemanticTone } from '../../../utils';

export interface ReductionTracePanelProps {
  steps: readonly MinimizerStepRecord[];
}

function getDecisionMeta(decision: MinimizerStepRecord['decision']): {
  tone: SemanticTone;
  label: string;
  icon: typeof CheckCircle2;
} {
  switch (decision) {
    case 'accepted':
      return { tone: 'verified', label: 'Accepted', icon: CheckCircle2 };
    case 'reverted':
      return { tone: 'uncertainty', label: 'Reverted', icon: RotateCcw };
    default:
      return { tone: 'neutral', label: 'Not executed', icon: CircleSlash };
  }
}

export function ReductionTracePanel({ steps }: ReductionTracePanelProps) {
  return (
    <Card padding="md" className="space-y-4">
      <div className="space-y-1">
        <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
          Reduction Search Trace
        </h2>
        <p className="text-xs text-[#94A3B8]">
          Step-by-step audit log showing accepted reductions and reverted candidates where the
          failure predicate stopped holding.
        </p>
      </div>

      {steps.length === 0 ? (
        <EmptyState
          title="No reduction steps recorded"
          description="Candidate mutation attempts will appear once a minimization run executes on the backend."
        />
      ) : (
        <ol className="space-y-2.5">
          {steps.map((step) => {
            const meta = getDecisionMeta(step.decision);
            const Icon = meta.icon;
            return (
              <li
                key={step.stepIndex}
                className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono text-[#94A3B8]">#{step.stepIndex}</span>
                      <span className="font-semibold text-[#F1F5F9]">{step.targetLabel}</span>
                      <StatusBadge tone="info" label={step.action} mono />
                    </div>
                    <p className="text-xs text-[#CBD5E1]">{step.candidateSummary}</p>
                  </div>
                  <StatusBadge
                    tone={meta.tone}
                    label={meta.label}
                    icon={<Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[#252C38] pt-2 text-[11px] text-[#94A3B8]">
                  <span>
                    Model:{' '}
                    <strong className="font-mono text-[#E2E8F0]">
                      {step.modelVerdict ?? '—'}
                    </strong>
                  </span>
                  <span>
                    Formal:{' '}
                    <strong className="font-mono text-[#E2E8F0]">
                      {step.formalVerdict ?? 'Not verified'}
                    </strong>
                  </span>
                  <span>
                    Predicate preserved:{' '}
                    <strong className="font-mono text-[#E2E8F0]">
                      {step.predicatePreserved === null
                        ? '—'
                        : step.predicatePreserved
                          ? 'Yes'
                          : 'No'}
                    </strong>
                  </span>
                  <span>
                    Calls (target / solver):{' '}
                    <strong className="font-mono text-[#E2E8F0]">
                      {step.targetCallsUsed ?? '—'} / {step.solverCallsUsed ?? '—'}
                    </strong>
                  </span>
                </div>

                <p className="text-xs text-[#94A3B8] leading-relaxed">{step.note}</p>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
