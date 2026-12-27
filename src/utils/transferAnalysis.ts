import {
  LeakageCheckItem,
  LeakageCheckStatus,
  TransferComputedMetrics,
  TransferDirection,
  TransferRunRecord,
} from '../types';
import { computePercentagePointDelta, computeRatePercent } from './commandCenterMetrics';

export function classifyTransferDirection(deltaPp: number | null): TransferDirection {
  if (deltaPp === null || Number.isNaN(deltaPp)) {
    return 'unavailable';
  }
  if (deltaPp > 0) {
    return 'improved';
  }
  if (deltaPp < 0) {
    return 'regressed';
  }
  return 'no_change';
}

export function summarizeLeakageStatus(
  checks: readonly LeakageCheckItem[],
): LeakageCheckStatus {
  if (checks.length === 0) {
    return 'unavailable';
  }
  if (checks.some((c) => c.status === 'failed')) {
    return 'failed';
  }
  if (checks.some((c) => c.status === 'warning')) {
    return 'warning';
  }
  if (checks.some((c) => c.status === 'unavailable')) {
    return 'unavailable';
  }
  return 'clear';
}

/**
 * Reconciles paired baseline vs. guided outcomes on the held-out transfer split.
 * Preserves positive, zero, and negative deltas honestly without clamping or
 * fabricating statistical significance.
 */
export function computeTransferMetrics(run: TransferRunRecord): TransferComputedMetrics {
  const m = run.pairedMatrix;
  const pairedSum = m.bothCorrect + m.fixedByGuidance + m.regressedByGuidance + m.bothIncorrect;
  const totalSum = pairedSum + m.unscoredOrExcluded;
  const matrixReconciles =
    pairedSum === m.pairedScoredCases && totalSum === m.totalHeldOutCases;

  const matrixDiscrepancyNote = matrixReconciles
    ? null
    : `Paired counts sum to ${pairedSum} (declared ${m.pairedScoredCases}); total incl. unscored sums to ${totalSum} (declared ${m.totalHeldOutCases}).`;

  const baselineCorrect = m.pairedScoredCases > 0 ? m.bothCorrect + m.regressedByGuidance : null;
  const guidedCorrect = m.pairedScoredCases > 0 ? m.bothCorrect + m.fixedByGuidance : null;

  const baselineAccuracyPercent = computeRatePercent(baselineCorrect, m.pairedScoredCases, 1);
  const guidedAccuracyPercent = computeRatePercent(guidedCorrect, m.pairedScoredCases, 1);
  const deltaPp = computePercentagePointDelta(guidedAccuracyPercent, baselineAccuracyPercent, 1);
  const direction = classifyTransferDirection(deltaPp);

  const netFlippedCases = m.fixedByGuidance - m.regressedByGuidance;
  const regressionRatePercent = computeRatePercent(
    m.regressedByGuidance,
    m.pairedScoredCases,
    1,
  );

  return {
    baselineCorrect,
    guidedCorrect,
    pairedScoredCases: m.pairedScoredCases,
    baselineAccuracyPercent,
    guidedAccuracyPercent,
    deltaPp,
    direction,
    matrixReconciles,
    matrixSum: totalSum,
    matrixDiscrepancyNote,
    netFlippedCases,
    regressionRatePercent,
    leakageOverallStatus: summarizeLeakageStatus(run.leakageChecks),
  };
}

export function validateTransferCategoryConsistency(run: TransferRunRecord): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  for (const cat of run.categoryBreakdown) {
    if (cat.evaluatedCount === 0 && (cat.baselineAccuracyPercent !== null || cat.guidedAccuracyPercent !== null)) {
      errors.push(`Category ${cat.categoryId} has zero evaluated cases but non-null accuracy.`);
    }
    const expBase = computeRatePercent(cat.baselineCorrect, cat.evaluatedCount, 1);
    const expGuided = computeRatePercent(cat.guidedCorrect, cat.evaluatedCount, 1);
    const expDelta = computePercentagePointDelta(expGuided, expBase, 1);
    if (cat.baselineAccuracyPercent !== expBase) {
      errors.push(`Category ${cat.categoryId}: baselineAccuracyPercent mismatch (${cat.baselineAccuracyPercent} vs ${expBase}).`);
    }
    if (cat.guidedAccuracyPercent !== expGuided) {
      errors.push(`Category ${cat.categoryId}: guidedAccuracyPercent mismatch (${cat.guidedAccuracyPercent} vs ${expGuided}).`);
    }
    if (cat.deltaPp !== expDelta) {
      errors.push(`Category ${cat.categoryId}: deltaPp mismatch (${cat.deltaPp} vs ${expDelta}).`);
    }
  }
  return { valid: errors.length === 0, errors };
}

export function getDirectionMeta(direction: TransferDirection): {
  label: string;
  tone: 'verified' | 'neutral' | 'failure';
} {
  switch (direction) {
    case 'improved':
      return { label: 'Positive transfer delta', tone: 'verified' };
    case 'no_change':
      return { label: 'Zero net change (tie)', tone: 'neutral' };
    case 'regressed':
      return { label: 'Negative transfer delta (regression)', tone: 'failure' };
    case 'unavailable':
      return { label: 'Delta unavailable', tone: 'neutral' };
  }
}
