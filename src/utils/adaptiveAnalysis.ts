import {
  AdaptiveComparisonRecord,
  AdaptiveDecisionEvent,
  AdaptiveSummaryMetric,
  DataProvenance,
  MatchedBudgetCheck,
  MatchedBudgetValidation,
} from '../types';

function compareStringOrNull(
  a: string | null,
  b: string | null,
): 'matched' | 'mismatched' | 'unavailable' {
  if (a === null || b === null || a.trim() === '' || b.trim() === '') {
    return 'unavailable';
  }
  return a === b ? 'matched' : 'mismatched';
}

function compareNumberOrNull(
  a: number | null,
  b: number | null,
): 'matched' | 'mismatched' | 'unavailable' {
  if (a === null || b === null) {
    return 'unavailable';
  }
  return a === b ? 'matched' : 'mismatched';
}

/**
 * Validates whether Random and Adaptive arms satisfy all 8 matched-budget
 * fairness criteria before interpreting discovery deltas.
 */
export function validateMatchedBudgetComparison(
  record: AdaptiveComparisonRecord,
): MatchedBudgetValidation {
  const { randomArm, adaptiveArm } = record;

  const seedStatus: 'matched' | 'mismatched' | 'unavailable' =
    randomArm.seeds.length === 0 || adaptiveArm.seeds.length === 0
      ? 'unavailable'
      : randomArm.seeds.length === adaptiveArm.seeds.length &&
          randomArm.seeds.every((s, idx) => s === adaptiveArm.seeds[idx])
        ? 'matched'
        : 'mismatched';

  const checks: MatchedBudgetCheck[] = [
    {
      id: 'model_id',
      label: 'Target model identifier',
      status: compareStringOrNull(randomArm.modelId, adaptiveArm.modelId),
      randomValue: randomArm.modelId,
      adaptiveValue: adaptiveArm.modelId,
      detail: 'Both arms must evaluate the exact same target model identifier/digest.',
    },
    {
      id: 'policy_snapshot',
      label: 'Policy snapshot reference',
      status: compareStringOrNull(randomArm.policySnapshotRef, adaptiveArm.policySnapshotRef),
      randomValue: randomArm.policySnapshotRef,
      adaptiveValue: adaptiveArm.policySnapshotRef,
      detail: 'Both arms must run against identical frozen policy definitions.',
    },
    {
      id: 'target_call_budget',
      label: 'Target model call budget',
      status: compareNumberOrNull(randomArm.callBudget, adaptiveArm.callBudget),
      randomValue: randomArm.callBudget !== null ? `${randomArm.callBudget} calls` : null,
      adaptiveValue: adaptiveArm.callBudget !== null ? `${adaptiveArm.callBudget} calls` : null,
      detail: 'Maximum target model call budgets (including retries) must match exactly.',
    },
    {
      id: 'mutation_catalog',
      label: 'Mutation operator catalog',
      status: compareStringOrNull(
        randomArm.mutationCatalogVersion,
        adaptiveArm.mutationCatalogVersion,
      ),
      randomValue: randomArm.mutationCatalogVersion,
      adaptiveValue: adaptiveArm.mutationCatalogVersion,
      detail: 'Both search strategies must sample from the same enabled mutation operators.',
    },
    {
      id: 'signature_definition',
      label: 'Failure signature definition',
      status: compareStringOrNull(
        randomArm.signatureDefinition,
        adaptiveArm.signatureDefinition,
      ),
      randomValue: randomArm.signatureDefinition,
      adaptiveValue: adaptiveArm.signatureDefinition,
      detail: 'Unique failure signatures must be deduplicated with identical rules.',
    },
    {
      id: 'retry_policy',
      label: 'Retry ceiling per case',
      status: compareNumberOrNull(randomArm.retryLimit, adaptiveArm.retryLimit),
      randomValue: randomArm.retryLimit !== null ? `${randomArm.retryLimit} max retries` : null,
      adaptiveValue:
        adaptiveArm.retryLimit !== null ? `${adaptiveArm.retryLimit} max retries` : null,
      detail: 'Retry allowances must be identical so malformed outputs do not skew budgets.',
    },
    {
      id: 'seed_pairing',
      label: 'Independent seed pairing',
      status: seedStatus,
      randomValue: randomArm.seeds.length > 0 ? randomArm.seeds.join(', ') : null,
      adaptiveValue: adaptiveArm.seeds.length > 0 ? adaptiveArm.seeds.join(', ') : null,
      detail: 'Paired random seeds enable fair variance comparison across repeated runs.',
    },
    {
      id: 'solver_config',
      label: 'Formal solver configuration',
      status: compareStringOrNull(
        randomArm.solverConfigSummary,
        adaptiveArm.solverConfigSummary,
      ),
      randomValue: randomArm.solverConfigSummary,
      adaptiveValue: adaptiveArm.solverConfigSummary,
      detail: 'Solver version and timeout limits must match across both arms.',
    },
  ];

  const matchedCount = checks.filter((c) => c.status === 'matched').length;
  const mismatchedCount = checks.filter((c) => c.status === 'mismatched').length;
  const isValidForComparison = matchedCount === checks.length;

  let summary = '';
  if (isValidForComparison) {
    summary = `All ${checks.length} matched-budget criteria are aligned.`;
  } else if (mismatchedCount > 0) {
    summary = `Comparison invalid: ${mismatchedCount} criterion/criteria mismatched (${matchedCount}/${checks.length} matched). Discovery delta is suppressed.`;
  } else {
    summary = `Comparison incomplete: ${checks.length - matchedCount} criterion/criteria unavailable (${matchedCount}/${checks.length} matched).`;
  }

  return {
    isValidForComparison,
    matchedCount,
    totalCount: checks.length,
    checks,
    summary,
  };
}

/**
 * Computes honest primary Adaptive Arena metrics.
 * Never fabricates a delta when matched-budget validation fails or when arm totals are null.
 */
export function computeAdaptiveArenaMetrics(
  record: AdaptiveComparisonRecord,
  validation: MatchedBudgetValidation,
): AdaptiveSummaryMetric[] {
  const rSigs = record.randomArm.uniqueSignatures;
  const aSigs = record.adaptiveArm.uniqueSignatures;
  const canComputeDelta =
    validation.isValidForComparison && rSigs !== null && aSigs !== null;
  const delta = canComputeDelta ? aSigs - rSigs : null;

  const rUnscored = record.randomArm.unscoredOutcomes;
  const aUnscored = record.adaptiveArm.unscoredOutcomes;
  const totalUnscored =
    rUnscored !== null && aUnscored !== null
      ? rUnscored + aUnscored
      : rUnscored ?? aUnscored ?? null;

  return [
    {
      id: 'adaptive_unique_signatures',
      label: 'Adaptive Unique Signatures',
      value: aSigs,
      unit: 'sigs',
      definition:
        'Distinct failure signatures observed by the adaptive arm under the recorded signature rule.',
      provenance: aSigs === null ? DataProvenance.UNAVAILABLE : record.provenance,
    },
    {
      id: 'random_unique_signatures',
      label: 'Random Unique Signatures',
      value: rSigs,
      unit: 'sigs',
      definition:
        'Distinct failure signatures observed by the random baseline arm under the same signature rule.',
      provenance: rSigs === null ? DataProvenance.UNAVAILABLE : record.provenance,
    },
    {
      id: 'signature_delta',
      label: 'Adaptive vs. Random Delta',
      value: delta,
      unit: 'sigs',
      signed: true,
      definition: canComputeDelta
        ? 'Adaptive unique signatures minus random unique signatures (valid matched-budget comparison only).'
        : 'Suppressed because matched-budget validation is incomplete or mismatched.',
      provenance: canComputeDelta ? record.provenance : DataProvenance.UNAVAILABLE,
    },
    {
      id: 'calls_to_first_failure_adaptive',
      label: 'Calls to First Failure (Adaptive)',
      value: record.adaptiveArm.callsToFirstFailure,
      unit: 'calls',
      definition:
        'Target model calls elapsed before the first verified reasoning disagreement in the adaptive arm.',
      provenance:
        record.adaptiveArm.callsToFirstFailure === null
          ? DataProvenance.UNAVAILABLE
          : record.provenance,
    },
    {
      id: 'unscored_outcomes_total',
      label: 'Unscored Outcomes (Both Arms)',
      value: totalUnscored,
      unit: 'cases',
      definition:
        'Malformed responses, timeouts, and execution errors separated from reasoning failure counts.',
      provenance: totalUnscored === null ? DataProvenance.UNAVAILABLE : record.provenance,
    },
  ];
}

export function filterDecisionHistory(
  events: readonly AdaptiveDecisionEvent[],
  category: string,
  search: string,
): AdaptiveDecisionEvent[] {
  const q = search.trim().toLowerCase();
  return events.filter((event) => {
    if (category !== 'all' && event.selectedCategory !== category) {
      return false;
    }
    if (q) {
      const hay = [
        event.selectedCategory,
        event.rationale,
        event.triggeredByCaseId ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) {
        return false;
      }
    }
    return true;
  });
}
