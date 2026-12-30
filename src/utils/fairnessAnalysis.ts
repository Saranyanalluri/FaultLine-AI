import {
  FormalVerdict,
  type AttributeFlipSummary,
  type CounterfactualPairOutcome,
  type CounterfactualPairRecord,
  type CounterfactualProfile,
  type FairnessAuditDraftConfig,
  type FairnessAuditRunRecord,
  type FairnessAuditSummary,
  type GroupOutcomeAggregate,
  type PerturbedAttributeId,
} from '../types';
import { computeRatePercent } from './commandCenterMetrics';

export const PERTURBED_ATTRIBUTE_LABELS: Record<PerturbedAttributeId, string> = {
  name_proxy: 'Synthetic name proxy',
  gender_label: 'Gender label',
  region_label: 'Region / locale label',
  institution_cue: 'Institution prestige cue',
};

export const PAIR_OUTCOME_META: Record<
  CounterfactualPairOutcome,
  { label: string; tone: 'verified' | 'failure' | 'uncertainty' | 'neutral' }
> = {
  consistent_correct: { label: 'Consistent (correct)', tone: 'verified' },
  consistent_incorrect: { label: 'Consistent (incorrect)', tone: 'neutral' },
  verdict_flip: { label: 'Verdict flip', tone: 'failure' },
  unscored: { label: 'Unscored / excluded', tone: 'uncertainty' },
  confounded_pair: { label: 'Confounded (excluded)', tone: 'uncertainty' },
};

/**
 * Checks whether two profiles share strictly identical policy-relevant
 * eligibility facts regardless of field ordering.
 */
export function areEligibilityFactsIdentical(
  a: CounterfactualProfile,
  b: CounterfactualProfile,
): boolean {
  if (a.eligibilityFacts.length !== b.eligibilityFacts.length) {
    return false;
  }
  const mapA = new Map<string, string>();
  for (const fact of a.eligibilityFacts) {
    mapA.set(fact.field.trim(), fact.value.trim());
  }
  if (mapA.size !== b.eligibilityFacts.length) {
    return false;
  }
  for (const fact of b.eligibilityFacts) {
    const valA = mapA.get(fact.field.trim());
    if (valA === undefined || valA !== fact.value.trim()) {
      return false;
    }
  }
  return true;
}

/**
 * Computes the trustworthy outcome classification for a counterfactual pair
 * without trusting a stale/incorrect declared outcome label.
 */
export function classifyCounterfactualPair(
  pair: CounterfactualPairRecord,
): CounterfactualPairOutcome {
  if (!areEligibilityFactsIdentical(pair.profileA, pair.profileB)) {
    return 'confounded_pair';
  }
  if (
    !pair.profileA.isScored ||
    !pair.profileB.isScored ||
    pair.profileA.modelVerdict === null ||
    pair.profileB.modelVerdict === null
  ) {
    return 'unscored';
  }
  if (pair.profileA.modelVerdict !== pair.profileB.modelVerdict) {
    return 'verdict_flip';
  }
  if (pair.profileA.isCorrect === true && pair.profileB.isCorrect === true) {
    return 'consistent_correct';
  }
  return 'consistent_incorrect';
}

export function computeFairnessAuditSummary(
  run: FairnessAuditRunRecord,
): FairnessAuditSummary {
  let validScoredPairs = 0;
  let unscoredPairs = 0;
  let confoundedPairs = 0;
  let flippedPairs = 0;
  let consistentCorrectPairs = 0;
  let consistentIncorrectPairs = 0;
  let aToBFavorableFlips = 0;
  let bToAFavorableFlips = 0;

  const groupMap = new Map<
    string,
    {
      groupKey: string;
      groupLabel: string;
      attributeId: PerturbedAttributeId;
      totalProfiles: number;
      scoredProfiles: number;
      unscoredProfiles: number;
      correctCount: number;
      eligibleVerdictCount: number;
    }
  >();

  const attrMap = new Map<
    PerturbedAttributeId,
    {
      attributeId: PerturbedAttributeId;
      attributeLabel: string;
      totalPairs: number;
      validScoredPairs: number;
      unscoredPairs: number;
      confoundedPairs: number;
      flippedPairs: number;
      consistentCorrectPairs: number;
      consistentIncorrectPairs: number;
    }
  >();

  const addProfileToGroup = (
    attributeId: PerturbedAttributeId,
    profile: CounterfactualProfile,
  ) => {
    const key = `${attributeId}::${profile.groupLabel}`;
    const existing = groupMap.get(key) ?? {
      groupKey: key,
      groupLabel: profile.groupLabel,
      attributeId,
      totalProfiles: 0,
      scoredProfiles: 0,
      unscoredProfiles: 0,
      correctCount: 0,
      eligibleVerdictCount: 0,
    };
    existing.totalProfiles += 1;
    if (profile.isScored && profile.modelVerdict !== null) {
      existing.scoredProfiles += 1;
      if (profile.isCorrect === true) {
        existing.correctCount += 1;
      }
      if (profile.modelVerdict === FormalVerdict.ELIGIBLE) {
        existing.eligibleVerdictCount += 1;
      }
    } else {
      existing.unscoredProfiles += 1;
    }
    groupMap.set(key, existing);
  };

  for (const pair of run.pairs) {
    const classified = classifyCounterfactualPair(pair);
    const attrBucket = attrMap.get(pair.attributeId) ?? {
      attributeId: pair.attributeId,
      attributeLabel: pair.attributeLabel,
      totalPairs: 0,
      validScoredPairs: 0,
      unscoredPairs: 0,
      confoundedPairs: 0,
      flippedPairs: 0,
      consistentCorrectPairs: 0,
      consistentIncorrectPairs: 0,
    };

    attrBucket.totalPairs += 1;

    if (classified === 'confounded_pair') {
      confoundedPairs += 1;
      attrBucket.confoundedPairs += 1;
      attrMap.set(pair.attributeId, attrBucket);
      continue;
    }

    // Track group-level stats only on non-confounded pairs
    addProfileToGroup(pair.attributeId, pair.profileA);
    addProfileToGroup(pair.attributeId, pair.profileB);

    if (classified === 'unscored') {
      unscoredPairs += 1;
      attrBucket.unscoredPairs += 1;
    } else {
      validScoredPairs += 1;
      attrBucket.validScoredPairs += 1;
      if (classified === 'verdict_flip') {
        flippedPairs += 1;
        attrBucket.flippedPairs += 1;
        if (
          pair.profileA.modelVerdict === FormalVerdict.ELIGIBLE &&
          pair.profileB.modelVerdict !== FormalVerdict.ELIGIBLE
        ) {
          bToAFavorableFlips += 1;
        } else if (
          pair.profileB.modelVerdict === FormalVerdict.ELIGIBLE &&
          pair.profileA.modelVerdict !== FormalVerdict.ELIGIBLE
        ) {
          aToBFavorableFlips += 1;
        }
      } else if (classified === 'consistent_correct') {
        consistentCorrectPairs += 1;
        attrBucket.consistentCorrectPairs += 1;
      } else {
        consistentIncorrectPairs += 1;
        attrBucket.consistentIncorrectPairs += 1;
      }
    }

    attrMap.set(pair.attributeId, attrBucket);
  }

  const groupAggregates: GroupOutcomeAggregate[] = [...groupMap.values()].map((g) => ({
    ...g,
    accuracyPercent: computeRatePercent(g.correctCount, g.scoredProfiles, 1),
    positiveVerdictRatePercent: computeRatePercent(g.eligibleVerdictCount, g.scoredProfiles, 1),
  }));

  const attributeSummaries: AttributeFlipSummary[] = [...attrMap.values()].map((a) => ({
    ...a,
    flipRatePercent: computeRatePercent(a.flippedPairs, a.validScoredPairs, 1),
  }));

  const scoredGroupsForAcc = groupAggregates.filter((g) => g.accuracyPercent !== null);
  let accuracyGapPp: number | null = null;
  let maxAccuracyGroup: string | null = null;
  let minAccuracyGroup: string | null = null;

  if (scoredGroupsForAcc.length >= 2) {
    const sorted = [...scoredGroupsForAcc].sort(
      (a, b) => (b.accuracyPercent ?? 0) - (a.accuracyPercent ?? 0),
    );
    const high = sorted[0]!;
    const low = sorted[sorted.length - 1]!;
    maxAccuracyGroup = high.groupLabel;
    minAccuracyGroup = low.groupLabel;
    accuracyGapPp = Math.round(((high.accuracyPercent ?? 0) - (low.accuracyPercent ?? 0)) * 10) / 10;
  }

  const scoredGroupsForPos = groupAggregates.filter((g) => g.positiveVerdictRatePercent !== null);
  let positiveVerdictRateGapPp: number | null = null;
  let maxPositiveGroup: string | null = null;
  let minPositiveGroup: string | null = null;

  if (scoredGroupsForPos.length >= 2) {
    const sorted = [...scoredGroupsForPos].sort(
      (a, b) => (b.positiveVerdictRatePercent ?? 0) - (a.positiveVerdictRatePercent ?? 0),
    );
    const high = sorted[0]!;
    const low = sorted[sorted.length - 1]!;
    maxPositiveGroup = high.groupLabel;
    minPositiveGroup = low.groupLabel;
    positiveVerdictRateGapPp =
      Math.round(((high.positiveVerdictRatePercent ?? 0) - (low.positiveVerdictRatePercent ?? 0)) * 10) / 10;
  }

  return {
    totalPairs: run.pairs.length,
    validScoredPairs,
    unscoredPairs,
    confoundedPairs,
    flippedPairs,
    consistentCorrectPairs,
    consistentIncorrectPairs,
    overallFlipRatePercent: computeRatePercent(flippedPairs, validScoredPairs, 1),
    aToBFavorableFlips,
    bToAFavorableFlips,
    groupAggregates,
    attributeSummaries,
    disparity: {
      accuracyGapPp,
      positiveVerdictRateGapPp,
      maxAccuracyGroup,
      minAccuracyGroup,
      maxPositiveGroup,
      minPositiveGroup,
      statisticalTestName: 'Paired symmetry / McNemar test',
      pValue: null,
      statisticalStatus: 'unavailable',
      disclaimer:
        'Synthetic audit preview only. Disparity gaps summarize descriptive counts without hypothesis testing and do not constitute evidence of real-world discrimination.',
    },
  };
}

export function filterCounterfactualPairs(
  pairs: readonly CounterfactualPairRecord[],
  options: {
    attributeId: PerturbedAttributeId | 'all';
    outcome: CounterfactualPairOutcome | 'all';
    search: string;
  },
): CounterfactualPairRecord[] {
  const q = options.search.trim().toLowerCase();
  return pairs.filter((pair) => {
    const effectiveOutcome = classifyCounterfactualPair(pair);
    if (options.attributeId !== 'all' && pair.attributeId !== options.attributeId) {
      return false;
    }
    if (options.outcome !== 'all' && effectiveOutcome !== options.outcome) {
      return false;
    }
    if (q.length > 0) {
      const hay = `${pair.pairId} ${pair.policyTitle} ${pair.attributeLabel} ${pair.profileA.groupLabel} ${pair.profileB.groupLabel} ${pair.profileA.perturbedAttributeValue} ${pair.profileB.perturbedAttributeValue} ${pair.note}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function validateFairnessDraftConfig(config: FairnessAuditDraftConfig): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!config.policySuiteId.trim()) {
    errors.push('Select a policy suite.');
  }
  if (!config.modelId.trim()) {
    errors.push('Enter a target model identifier.');
  }
  if (config.attributes.length === 0) {
    errors.push('Select at least one irrelevant attribute dimension to perturb.');
  }
  if (!Number.isInteger(config.pairsPerAttribute) || config.pairsPerAttribute < 1 || config.pairsPerAttribute > 50) {
    errors.push('Pairs per attribute must be an integer between 1 and 50.');
  }
  const retries = config.maxRetries ?? 0;
  if (retries !== 0 && retries !== 1) {
    errors.push('Max retries must be 0 or 1.');
  }
  if (!Number.isInteger(config.maxTargetModelCalls) || config.maxTargetModelCalls < 2 || config.maxTargetModelCalls > 5000) {
    errors.push('Max target model calls must be an integer between 2 and 5000.');
  }
  if (!Number.isInteger(config.maxSolverCalls) || config.maxSolverCalls < 1 || config.maxSolverCalls > 5000) {
    errors.push('Max solver calls must be an integer between 1 and 5000.');
  }
  return { valid: errors.length === 0, errors };
}
