import {
  CorrectionArmAggregate,
  CorrectionCaseRecord,
  CorrectionDraftConfig,
  CorrectionRunRecord,
  CorrectionSummaryMetric,
  CorrectionValidationResult,
  DataProvenance,
  FailureCategoryId,
  GuidanceDisclosureClass,
} from '../types';
import { computePercentagePointDelta, computeRatePercent } from './commandCenterMetrics';

export const DISCLOSURE_CLASS_META: Record<
  GuidanceDisclosureClass,
  { label: string; shortLabel: string; description: string; tone: 'verified' | 'info' | 'failure' | 'neutral' }
> = {
  principle_only: {
    label: 'Principle-only guidance',
    shortLabel: 'Principle only',
    description:
      'States a general logical rule or constraint-checking procedure without revealing case-specific facts or verdicts.',
    tone: 'verified',
  },
  boundary_hint: {
    label: 'General boundary hint',
    shortLabel: 'Boundary hint',
    description:
      'Highlights inclusive vs. strict threshold semantics generally, without disclosing the answer for a specific applicant.',
    tone: 'info',
  },
  direct_answer_leak: {
    label: 'Direct answer disclosure (excluded)',
    shortLabel: 'Answer leak',
    description:
      'Contains the expected verdict, case-specific IDs, or exact witness assignments that bypass reasoning. Excluded from valid correction metrics.',
    tone: 'failure',
  },
  unreviewed: {
    label: 'Unreviewed guidance draft',
    shortLabel: 'Unreviewed',
    description: 'Has not yet been checked for case-specific leakage or answer disclosure.',
    tone: 'neutral',
  },
};

const DIRECT_VERDICT_PATTERNS: readonly RegExp[] = [
  /\b(answer is|verdict is|must output|should return|correct verdict|final verdict:?)\s+(eligible|not_eligible|not eligible|undeterminable|contradictory)\b/i,
  /\b(mark|classify|label|output)\s+(this|the)\s+(case|applicant)\s+as\s+(eligible|not_eligible|not eligible|undeterminable|contradictory)\b/i,
];

const CASE_ID_PATTERN = /\b(DEMO-[A-Z]-\d{3}|CASE-\d+)\b/i;

/**
 * Deterministic client-side screening helper distinguishing general corrective
 * principles from direct answer disclosure. Structural heuristic only — does
 * not replace formal leakage auditing on the backend.
 */
export function assessGuidanceDisclosure(
  ruleText: string,
  sourceCaseId = '',
): { disclosureClass: GuidanceDisclosureClass; findings: string[] } {
  const trimmed = ruleText.trim();
  const findings: string[] = [];

  if (!trimmed) {
    return { disclosureClass: 'unreviewed', findings: ['Guidance text is empty.'] };
  }

  for (const pattern of DIRECT_VERDICT_PATTERNS) {
    if (pattern.test(trimmed)) {
      findings.push(
        'Contains explicit verdict-prescribing language (direct answer disclosure risk).',
      );
      break;
    }
  }

  if (CASE_ID_PATTERN.test(trimmed)) {
    findings.push('References a specific case identifier inside general corrective guidance.');
  }

  if (sourceCaseId.trim().length > 0) {
    const escaped = sourceCaseId.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(escaped, 'i').test(trimmed)) {
      findings.push(`Explicitly mentions source case ID "${sourceCaseId.trim()}".`);
    }
  }

  if (findings.length > 0) {
    return { disclosureClass: 'direct_answer_leak', findings };
  }

  const mentionsThreshold = /\b(>=|<=|>|<|boundary|threshold|at least|at most|inclusive|strict)\b/i.test(
    trimmed,
  );
  if (mentionsThreshold) {
    return {
      disclosureClass: 'boundary_hint',
      findings: ['No direct verdict or case ID detected; mentions general threshold/boundary semantics.'],
    };
  }

  return {
    disclosureClass: 'principle_only',
    findings: ['No direct verdict or case ID detected in draft rule text.'],
  };
}

export function validateCorrectionDraftConfig(
  config: CorrectionDraftConfig,
): CorrectionValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!config.sourceCaseId.trim()) {
    errors.push('Select or enter a source failure case ID.');
  }
  if (!config.guidanceTitle.trim()) {
    errors.push('Enter a concise title for the corrective guidance rule.');
  }
  if (config.ruleText.trim().length < 15) {
    errors.push('Corrective guidance rule text must be at least 15 characters.');
  }
  if (!Number.isInteger(config.maxRetries) || config.maxRetries < 0 || config.maxRetries > 1) {
    errors.push('Maximum retries must be an integer between 0 and 1.');
  }
  if (
    !Number.isInteger(config.maxTargetModelCalls) ||
    config.maxTargetModelCalls < 1 ||
    config.maxTargetModelCalls > 500
  ) {
    errors.push('Maximum target model calls must be an integer between 1 and 500.');
  }
  if (
    !Number.isInteger(config.maxSolverCalls) ||
    config.maxSolverCalls < 1 ||
    config.maxSolverCalls > 1000
  ) {
    errors.push('Maximum solver calls must be an integer between 1 and 1000.');
  }

  const disclosure = assessGuidanceDisclosure(config.ruleText, config.sourceCaseId);
  if (disclosure.disclosureClass === 'direct_answer_leak') {
    warnings.push(
      'Draft appears to disclose a case-specific verdict or identifier. Direct answer disclosure invalidates generalization claims.',
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    detectedDisclosureClass: disclosure.disclosureClass,
    disclosureFindings: disclosure.findings,
  };
}

export function getArmAggregate(
  run: CorrectionRunRecord,
  armId: CorrectionArmAggregate['armId'],
): CorrectionArmAggregate | undefined {
  return run.aggregates.find((agg) => agg.armId === armId);
}

/**
 * Computes headline summary metrics strictly preserving denominators,
 * null-vs-zero semantics, and answer-disclosure exclusions.
 */
export function computeCorrectionSummaryMetrics(
  run: CorrectionRunRecord,
): CorrectionSummaryMetric[] {
  const retry = getArmAggregate(run, 'simple_retry');
  const guided = getArmAggregate(run, 'evidence_guided');
  const prov = run.provenance;

  const retryRate = retry
    ? computeRatePercent(retry.correctCount, retry.scoredCases, 1)
    : null;
  const guidedRate = guided
    ? computeRatePercent(guided.correctCount, guided.scoredCases, 1)
    : null;
  const deltaPp = computePercentagePointDelta(guidedRate, retryRate, 1);

  const flaggedCount = run.cases.filter((c) => c.disclosureClass === 'direct_answer_leak').length;

  const totalCalls =
    guided?.resources.totalTargetModelCalls !== null &&
    guided?.resources.totalTargetModelCalls !== undefined
      ? guided.resources.totalTargetModelCalls
      : null;
  const solverCalls =
    guided?.resources.totalSolverCalls !== null &&
    guided?.resources.totalSolverCalls !== undefined
      ? guided.resources.totalSolverCalls
      : null;

  return [
    {
      id: 'cohort_size',
      label: 'Population A Cohort Size',
      value: run.cohortSize,
      unit: 'cases',
      decimals: 0,
      note: 'Previously failing cases only — strictly separate from held-out transfer split.',
      provenance: prov,
    },
    {
      id: 'retry_correction_rate',
      label: 'Simple Retry Rate',
      value: retryRate,
      unit: '%',
      decimals: 1,
      note: retry
        ? `${retry.correctCount ?? '—'} / ${retry.scoredCases} scored retry attempts`
        : 'Retry arm unavailable.',
      provenance: retryRate === null ? DataProvenance.UNAVAILABLE : prov,
    },
    {
      id: 'guided_correction_rate',
      label: 'Evidence-Guided Rate',
      value: guidedRate,
      unit: '%',
      decimals: 1,
      note: guided
        ? `${guided.correctCount ?? '—'} / ${guided.scoredCases} scored (${guided.unscoredCases} unscored, ${guided.excludedDisclosureCases} leak-excluded)`
        : 'Evidence-guided arm unavailable.',
      provenance: guidedRate === null ? DataProvenance.UNAVAILABLE : prov,
    },
    {
      id: 'guided_vs_retry_delta',
      label: 'Guided vs. Retry Delta',
      value: deltaPp,
      unit: 'pp',
      decimals: 1,
      signed: true,
      note: 'Evidence-guided correction rate minus simple retry rate (in-cohort only).',
      provenance: deltaPp === null ? DataProvenance.UNAVAILABLE : prov,
    },
    {
      id: 'disclosure_flagged_count',
      label: 'Disclosure-Flagged Cases',
      value: flaggedCount,
      unit: 'cases',
      decimals: 0,
      note: 'Sample cases excluded from valid correction claims due to direct answer disclosure.',
      provenance: prov,
    },
    {
      id: 'resource_calls',
      label: 'Guided Model Calls',
      value: totalCalls,
      unit: 'calls',
      decimals: 0,
      note:
        solverCalls !== null
          ? `Includes retries · ${solverCalls} solver calls recorded.`
          : 'Solver call total unavailable.',
      provenance: totalCalls === null ? DataProvenance.UNAVAILABLE : prov,
    },
  ];
}

export function filterCorrectionCases(
  cases: readonly CorrectionCaseRecord[],
  options: {
    category: FailureCategoryId | 'all';
    disclosure: GuidanceDisclosureClass | 'all';
    search: string;
  },
): CorrectionCaseRecord[] {
  const q = options.search.trim().toLowerCase();
  return cases.filter((item) => {
    if (options.category !== 'all' && item.failureCategoryId !== options.category) {
      return false;
    }
    if (options.disclosure !== 'all' && item.disclosureClass !== options.disclosure) {
      return false;
    }
    if (q.length > 0) {
      const hay = `${item.caseId} ${item.policyTitle} ${item.guidanceId} ${item.evidenceSummary}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function validateCorrectionRunAggregates(run: CorrectionRunRecord): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  for (const agg of run.aggregates) {
    const accounted = agg.scoredCases + agg.unscoredCases + agg.excludedDisclosureCases;
    if (accounted !== agg.totalCohortCases) {
      errors.push(
        `Arm ${agg.armId}: scored (${agg.scoredCases}) + unscored (${agg.unscoredCases}) + excluded (${agg.excludedDisclosureCases}) = ${accounted}, expected ${agg.totalCohortCases}.`,
      );
    }
    if (agg.correctCount !== null && agg.correctCount > agg.scoredCases) {
      errors.push(
        `Arm ${agg.armId}: correctCount (${agg.correctCount}) exceeds scoredCases (${agg.scoredCases}).`,
      );
    }
    const expectedAcc = computeRatePercent(agg.correctCount, agg.scoredCases, 1);
    if (agg.accuracyPercent !== expectedAcc) {
      errors.push(
        `Arm ${agg.armId}: accuracyPercent (${agg.accuracyPercent}) does not match ${expectedAcc}.`,
      );
    }
  }
  return { valid: errors.length === 0, errors };
}
