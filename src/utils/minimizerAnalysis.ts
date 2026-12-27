import {
  FailureMinimizationRecord,
  FailurePredicateId,
  MinimizationSummaryMetrics,
  MinimizerDraftConfig,
  MinimizerStrategyId,
} from '../types';

export interface FailurePredicateDescriptor {
  id: FailurePredicateId;
  label: string;
  description: string;
}

export interface MinimizerStrategyDescriptor {
  id: MinimizerStrategyId;
  label: string;
  description: string;
}

export const FAILURE_PREDICATE_CATALOG: readonly FailurePredicateDescriptor[] = [
  {
    id: 'exact_verdict_mismatch',
    label: 'Exact verdict mismatch',
    description:
      'Preserves the exact pair (modelVerdict, formalVerdict) observed on the original failing case.',
  },
  {
    id: 'same_reasoning_failure_class',
    label: 'Same reasoning failure class',
    description:
      'Allows verdict values to change as long as the same classified failure mechanism persists.',
  },
  {
    id: 'false_certainty_preserved',
    label: 'False certainty preserved',
    description:
      'Requires formal verdict to remain UNDETERMINABLE while model returns a definite answer.',
  },
  {
    id: 'contradiction_missed_preserved',
    label: 'Contradiction missed preserved',
    description:
      'Requires formal verdict to remain CONTRADICTORY while model fails to report contradiction.',
  },
];

export const MINIMIZER_STRATEGY_CATALOG: readonly MinimizerStrategyDescriptor[] = [
  {
    id: 'delta_debugging',
    label: 'Delta debugging (ddmin)',
    description:
      'Binary-splits fact subsets and policy clauses to isolate a 1-minimal failure trigger.',
  },
  {
    id: 'greedy_fact_drop',
    label: 'Greedy fact dropping',
    description:
      'Iteratively removes non-essential known assertions while re-checking the failure predicate.',
  },
  {
    id: 'clause_ablation',
    label: 'Policy clause ablation',
    description:
      'Tests simplifying AST branches alongside fact removal to surface minimal rule interactions.',
  },
];

export function computeMinimizationMetrics(
  record: FailureMinimizationRecord,
): MinimizationSummaryMetrics {
  const retainedCount = record.factDiffs.filter(
    (d) => d.status === 'retained' || d.status === 'unchanged',
  ).length;
  const removedCount = record.factDiffs.filter((d) => d.status === 'removed').length;
  const relaxedCount = record.factDiffs.filter((d) => d.status === 'relaxed').length;

  const acceptedSteps = record.steps.filter((s) => s.decision === 'accepted').length;
  const revertedSteps = record.steps.filter((s) => s.decision === 'reverted').length;

  let factReductionPercent: number | null = null;
  if (record.minimizedFactCount !== null && record.originalFactCount > 0) {
    const raw =
      ((record.originalFactCount - record.minimizedFactCount) / record.originalFactCount) * 100;
    factReductionPercent = Math.round(raw * 10) / 10;
  }

  let promptReductionPercent: number | null = null;
  if (
    record.originalPromptChars !== null &&
    record.minimizedPromptChars !== null &&
    record.originalPromptChars > 0
  ) {
    const raw =
      ((record.originalPromptChars - record.minimizedPromptChars) / record.originalPromptChars) *
      100;
    promptReductionPercent = Math.round(raw * 10) / 10;
  }

  return {
    originalFactCount: record.originalFactCount,
    minimizedFactCount: record.minimizedFactCount,
    factReductionPercent,
    promptReductionPercent,
    retainedCount,
    removedCount,
    relaxedCount,
    acceptedSteps,
    revertedSteps,
  };
}

export interface MinimizerConfigValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateMinimizerDraftConfig(
  config: MinimizerDraftConfig,
): MinimizerConfigValidationResult {
  const errors: string[] = [];
  if (!config.sourceCaseId.trim()) {
    errors.push('Select a valid source failing case ID before submitting a minimization request.');
  }
  if (!Number.isInteger(config.maxTargetModelCalls) || config.maxTargetModelCalls < 1 || config.maxTargetModelCalls > 500) {
    errors.push('Max target model calls must be an integer between 1 and 500.');
  }
  if (!Number.isInteger(config.maxSolverCalls) || config.maxSolverCalls < 1 || config.maxSolverCalls > 1000) {
    errors.push('Max solver calls must be an integer between 1 and 1000.');
  }
  if (!Number.isInteger(config.solverTimeoutMs) || config.solverTimeoutMs < 100 || config.solverTimeoutMs > 60000) {
    errors.push('Solver timeout must be an integer between 100 ms and 60000 ms.');
  }
  return {
    valid: errors.length === 0,
    errors,
  };
}
