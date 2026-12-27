import { Input, Textarea } from '../../../components/ui';
import { EXPERIMENT_LIMITS, ExecutionBudgetConfig } from '../../../types';

export interface BudgetControllerSectionProps {
  budget: ExecutionBudgetConfig;
  requestedCaseCount: number;
  matchedBudgetComparison: boolean;
  onChange: (patch: Partial<ExecutionBudgetConfig>) => void;
}

export function BudgetControllerSection({
  budget,
  requestedCaseCount,
  matchedBudgetComparison,
  onChange,
}: BudgetControllerSectionProps) {
  const worstCaseCalls = requestedCaseCount * (1 + Math.max(0, budget.maxRetries));

  return (
    <div className="space-y-4">
      <p className="text-xs text-[#94A3B8] leading-relaxed">
        Target model call budgets include retry attempts ({requestedCaseCount} cases × (1 +{' '}
        {budget.maxRetries} retries) ={' '}
        <span className="font-mono text-[#CBD5E1] tabular-nums">{worstCaseCalls}</span> worst-case
        target calls). No monetary cost estimates are shown without confirmed provider pricing.
        Local inference still incurs CPU, memory, and energy cost.
      </p>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Input
          label="Max target model calls"
          type="number"
          min={1}
          max={EXPERIMENT_LIMITS.maxCallBudget}
          mono
          value={String(budget.maxTargetModelCalls)}
          onChange={(e) => onChange({ maxTargetModelCalls: Math.trunc(Number(e.target.value)) })}
          helperText={
            matchedBudgetComparison
              ? `Per arm (${budget.maxTargetModelCalls * 2} combined max)`
              : 'Hard ceiling including retries'
          }
        />
        <Input
          label="Max generated cases"
          type="number"
          min={1}
          max={EXPERIMENT_LIMITS.maxCaseCount}
          mono
          value={String(budget.maxGeneratedCases)}
          onChange={(e) => onChange({ maxGeneratedCases: Math.trunc(Number(e.target.value)) })}
          helperText="Separate from target model calls"
        />
        <Input
          label="Max duration (minutes)"
          type="number"
          min={1}
          max={EXPERIMENT_LIMITS.maxDurationMinutes}
          mono
          value={String(budget.maxDurationMinutes)}
          onChange={(e) => onChange({ maxDurationMinutes: Math.trunc(Number(e.target.value)) })}
        />
        <Input
          label="Per-request timeout (sec)"
          type="number"
          min={1}
          max={EXPERIMENT_LIMITS.maxTimeoutSeconds}
          mono
          value={String(budget.perRequestTimeoutSeconds)}
          onChange={(e) =>
            onChange({ perRequestTimeoutSeconds: Math.trunc(Number(e.target.value)) })
          }
        />
        <Input
          label="Max retry attempts / case"
          type="number"
          min={0}
          max={EXPERIMENT_LIMITS.maxRetries}
          mono
          value={String(budget.maxRetries)}
          onChange={(e) => onChange({ maxRetries: Math.trunc(Number(e.target.value)) })}
        />
        <Input
          label="Max concurrency"
          type="number"
          min={1}
          max={EXPERIMENT_LIMITS.maxConcurrency}
          mono
          value={String(budget.maxConcurrency)}
          onChange={(e) => onChange({ maxConcurrency: Math.trunc(Number(e.target.value)) })}
          helperText="Default 1 (conservative for local CPU)"
        />
        <Input
          label="Solver timeout (ms)"
          type="number"
          min={100}
          max={EXPERIMENT_LIMITS.maxSolverTimeoutMs}
          mono
          value={String(budget.solverTimeoutMs)}
          onChange={(e) => onChange({ solverTimeoutMs: Math.trunc(Number(e.target.value)) })}
          helperText="Future Z3 per-case verification cap"
        />
      </div>

      <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-4 space-y-3">
        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={budget.auxiliaryCallsEnabled}
            onChange={(e) =>
              onChange({
                auxiliaryCallsEnabled: e.target.checked,
                maxAuxiliaryCalls: e.target.checked ? Math.max(10, budget.maxAuxiliaryCalls) : 0,
              })
            }
            className="mt-0.5 h-4 w-4 accent-[#8B5CF6]"
          />
          <span className="text-xs text-[#CBD5E1] leading-relaxed">
            <strong className="text-[#F1F5F9]">Track auxiliary GenAI calls separately</strong>
            <br />
            For future paraphrasing or explanation-check models; never mixed into target model call
            budgets.
          </span>
        </label>
        {budget.auxiliaryCallsEnabled && (
          <div className="max-w-xs">
            <Input
              label="Max auxiliary calls"
              type="number"
              min={0}
              max={EXPERIMENT_LIMITS.maxCallBudget}
              mono
              value={String(budget.maxAuxiliaryCalls)}
              onChange={(e) => onChange({ maxAuxiliaryCalls: Math.trunc(Number(e.target.value)) })}
            />
          </div>
        )}
      </div>

      <Textarea
        label="Total experiment budget metadata (optional)"
        value={budget.totalBudgetNotes}
        onChange={(e) => onChange({ totalBudgetNotes: e.target.value })}
        placeholder="Document compute environment or manual budget constraints."
      />
    </div>
  );
}
