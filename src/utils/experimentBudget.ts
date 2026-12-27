import {
  BudgetSummaryMetrics,
  ExperimentConfig,
  MutationCategoryConfig,
  NormalizedMutationWeight,
} from '../types';

export interface NormalizedWeightsResult {
  totalPositiveWeight: number;
  positiveCategoryCount: number;
  zeroWeightEnabledCount: number;
  items: NormalizedMutationWeight[];
}

/**
 * Normalizes relative sampling weights across enabled mutation categories.
 * Zero-weight enabled categories are retained explicitly with 0% proportion.
 */
export function computeNormalizedMutationWeights(
  categories: readonly MutationCategoryConfig[],
): NormalizedWeightsResult {
  let totalPositiveWeight = 0;
  let positiveCategoryCount = 0;
  let zeroWeightEnabledCount = 0;

  for (const cat of categories) {
    if (!cat.enabled) {
      continue;
    }
    const valid = Number.isFinite(cat.weight) && cat.weight > 0;
    if (valid) {
      totalPositiveWeight += cat.weight;
      positiveCategoryCount += 1;
    } else if (Number.isFinite(cat.weight) && cat.weight === 0) {
      zeroWeightEnabledCount += 1;
    }
  }

  const items: NormalizedMutationWeight[] = categories.map((cat) => {
    if (!cat.enabled || !Number.isFinite(cat.weight) || cat.weight <= 0 || totalPositiveWeight <= 0) {
      return {
        categoryId: cat.categoryId,
        enabled: cat.enabled,
        rawWeight: Number.isFinite(cat.weight) ? cat.weight : 0,
        proportionPercent: 0,
      };
    }
    return {
      categoryId: cat.categoryId,
      enabled: true,
      rawWeight: cat.weight,
      proportionPercent: (cat.weight / totalPositiveWeight) * 100,
    };
  });

  return {
    totalPositiveWeight,
    positiveCategoryCount,
    zeroWeightEnabledCount,
    items,
  };
}

export function resetEnabledWeightsToUniform(
  categories: readonly MutationCategoryConfig[],
): MutationCategoryConfig[] {
  return categories.map((cat) => (cat.enabled ? { ...cat, weight: 1 } : cat));
}

export function getEffectiveSeedCount(config: ExperimentConfig): number {
  if (config.dataset.explicitSeeds.length > 0) {
    return config.dataset.explicitSeeds.length;
  }
  return config.dataset.independentSeedCount;
}

/**
 * Computes strictly deterministic upper-bound resource figures from config.
 * Never estimates latency, duration, expected break rate, or monetary cost.
 */
export function computeBudgetSummary(config: ExperimentConfig): BudgetSummaryMetrics {
  const { dataset, budget, strategy, mutationCategories } = config;
  const enabledCategories = mutationCategories.filter((cat) => cat.enabled);
  const weightStats = computeNormalizedMutationWeights(mutationCategories);

  const safeRequestedCases =
    Number.isFinite(dataset.requestedCaseCount) && dataset.requestedCaseCount > 0
      ? Math.floor(dataset.requestedCaseCount)
      : 0;
  const safeMaxRetries =
    Number.isFinite(budget.maxRetries) && budget.maxRetries >= 0
      ? Math.floor(budget.maxRetries)
      : 0;
  const safeMaxTargetCalls =
    Number.isFinite(budget.maxTargetModelCalls) && budget.maxTargetModelCalls > 0
      ? Math.floor(budget.maxTargetModelCalls)
      : 0;

  const callsPerCaseWorstCase = 1 + safeMaxRetries;
  const worstCaseCallsForRequestedCases = safeRequestedCases * callsPerCaseWorstCase;
  const potentialRetryCallsCeiling = safeRequestedCases * safeMaxRetries;
  const effectiveTargetCallCeiling = Math.min(safeMaxTargetCalls, worstCaseCallsForRequestedCases);

  const isComparison = strategy.matchedBudgetComparison;
  const comparisonArmBudgetCalls = isComparison ? safeMaxTargetCalls : null;
  const comparisonCombinedMaxCalls = isComparison ? safeMaxTargetCalls * 2 : null;

  return {
    requestedCaseCount: safeRequestedCases,
    callsPerCaseWorstCase,
    worstCaseCallsForRequestedCases,
    maxTargetModelCalls: safeMaxTargetCalls,
    effectiveTargetCallCeiling,
    maxGeneratedCases: budget.maxGeneratedCases,
    maxRetriesPerCase: safeMaxRetries,
    potentialRetryCallsCeiling,
    maxAuxiliaryCalls: budget.auxiliaryCallsEnabled ? budget.maxAuxiliaryCalls : 0,
    enabledCategoryCount: enabledCategories.length,
    positiveWeightCategoryCount: weightStats.positiveCategoryCount,
    zeroWeightEnabledCategoryCount: weightStats.zeroWeightEnabledCount,
    seedCount: getEffectiveSeedCount(config),
    strategyId: strategy.strategyId,
    matchedBudgetComparison: isComparison,
    comparisonArmBudgetCalls,
    comparisonCombinedMaxCalls,
    maxDurationMinutes: budget.maxDurationMinutes,
    maxConcurrency: budget.maxConcurrency,
    perRequestTimeoutSeconds: budget.perRequestTimeoutSeconds,
    solverTimeoutMs: budget.solverTimeoutMs,
  };
}

export function formatOptionalCount(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return '—';
  }
  return value.toLocaleString('en-US');
}

export function formatElapsedSeconds(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  const mins = Math.floor(seconds / 60);
  const rem = Math.floor(seconds % 60);
  if (mins === 0) {
    return `${rem}s`;
  }
  return `${mins}m ${String(rem).padStart(2, '0')}s`;
}
