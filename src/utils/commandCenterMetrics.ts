import {
  CommandCenterSummary,
  FailureFilterOptions,
  MetricDatum,
  RecentFailureRecord,
} from '../types';

/**
 * Computes percentage strictly when denominator is a positive finite number.
 * Returns null rather than 0 when denominator is missing or zero so unavailable
 * values are never conflated with genuine 0%.
 */
export function computeRatePercent(
  numerator: number | null,
  denominator: number | null,
  decimals = 1,
): number | null {
  if (numerator === null || denominator === null || denominator <= 0) {
    return null;
  }
  const raw = (numerator / denominator) * 100;
  const factor = 10 ** decimals;
  return Math.round(raw * factor) / factor;
}

/**
 * Computes percentage-point difference (after minus before).
 */
export function computePercentagePointDelta(
  afterPercent: number | null,
  beforePercent: number | null,
  decimals = 1,
): number | null {
  if (afterPercent === null || beforePercent === null) {
    return null;
  }
  const factor = 10 ** decimals;
  return Math.round((afterPercent - beforePercent) * factor) / factor;
}

/**
 * Formats a metric value preserving the distinction between null (unavailable -> '—')
 * and a genuine numeric 0 ('0' / '0.0').
 */
export function formatMetricValue(
  value: number | null,
  decimals = 0,
  signed = false,
): string {
  if (value === null || Number.isNaN(value)) {
    return '—';
  }
  const formatted = decimals > 0 ? value.toFixed(decimals) : Math.round(value).toString();
  if (signed && value > 0) {
    return `+${formatted}`;
  }
  return formatted;
}

export function formatRatio(numerator: number | null, denominator: number | null): string {
  if (numerator === null || denominator === null) {
    return '—';
  }
  return `${numerator} / ${denominator}`;
}

export function formatCompactTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

export function getMetricById(
  summary: CommandCenterSummary,
  id: MetricDatum['id'],
): MetricDatum | undefined {
  return summary.metrics.find((metric) => metric.id === id);
}

export interface SummaryValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Validates arithmetic and denominator consistency across a CommandCenterSummary.
 */
export function validateCommandCenterSummary(
  summary: CommandCenterSummary,
): SummaryValidationResult {
  const errors: string[] = [];

  for (const metric of summary.metrics) {
    if (metric.numerator !== null && metric.denominator !== null) {
      if (metric.denominator < 0) {
        errors.push(`Metric ${metric.id} has negative denominator.`);
      }
      if (metric.numerator < 0 || metric.numerator > metric.denominator) {
        errors.push(`Metric ${metric.id} numerator ${metric.numerator} out of bounds for ${metric.denominator}.`);
      }
      if (metric.unit === '%' && metric.denominator > 0 && metric.value !== null) {
        const expected = computeRatePercent(metric.numerator, metric.denominator, metric.decimals);
        if (expected !== metric.value) {
          errors.push(`Metric ${metric.id} value ${metric.value} does not match ${expected}.`);
        }
      }
    }
  }

  const casesMetric = getMetricById(summary, 'cases_evaluated');
  const breakMetric = getMetricById(summary, 'reasoning_break_rate');
  const falseCertMetric = getMetricById(summary, 'false_certainty_rate');

  if (summary.verdictPerformance) {
    let totalCases = 0;
    let totalScored = 0;
    let totalIncorrect = 0;
    let undeterminableScored = 0;

    for (const row of summary.verdictPerformance.items) {
      const rowSum = row.correctCount + row.incorrectCount + row.unscoredCount;
      if (rowSum !== row.totalCases) {
        errors.push(`Verdict ${row.verdict} total ${row.totalCases} != sum ${rowSum}.`);
      }
      totalCases += row.totalCases;
      totalScored += row.correctCount + row.incorrectCount;
      totalIncorrect += row.incorrectCount;
      if (row.verdict === 'UNDETERMINABLE') {
        undeterminableScored = row.correctCount + row.incorrectCount;
        if (
          falseCertMetric &&
          falseCertMetric.numerator !== null &&
          falseCertMetric.numerator > row.incorrectCount
        ) {
          errors.push('False certainty numerator exceeds UNDETERMINABLE incorrect count.');
        }
      }
    }

    if (casesMetric?.value !== null && casesMetric?.value !== totalCases) {
      errors.push(`Cases evaluated (${casesMetric?.value}) != verdict totals (${totalCases}).`);
    }
    if (
      casesMetric?.secondaryValue !== null &&
      casesMetric?.secondaryValue !== undefined &&
      casesMetric.secondaryValue !== totalScored
    ) {
      errors.push(`Scored cases (${casesMetric.secondaryValue}) != verdict scored sum (${totalScored}).`);
    }
    if (breakMetric?.denominator !== null && breakMetric?.denominator !== totalScored) {
      errors.push(`Break rate denominator (${breakMetric?.denominator}) != scored sum (${totalScored}).`);
    }
    if (breakMetric?.numerator !== null && breakMetric?.numerator !== totalIncorrect) {
      errors.push(`Break rate numerator (${breakMetric?.numerator}) != incorrect sum (${totalIncorrect}).`);
    }
    if (
      falseCertMetric?.denominator !== null &&
      falseCertMetric?.denominator !== undeterminableScored
    ) {
      errors.push(
        `False certainty denominator (${falseCertMetric?.denominator}) != undeterminable scored (${undeterminableScored}).`,
      );
    }
  }

  if (summary.failureDistribution) {
    for (const item of summary.failureDistribution.items) {
      if (item.failureCount < 0) {
        errors.push(`Failure category ${item.id} has negative count.`);
      }
      if (item.evaluatedCount !== null && item.failureCount > item.evaluatedCount) {
        errors.push(`Failure category ${item.id} count exceeds evaluated denominator.`);
      }
    }
  }

  if (summary.discoveryComparison) {
    const { points, callBudget } = summary.discoveryComparison;
    let prevCalls = -1;
    let prevRand = 0;
    let prevAdapt = 0;
    for (const point of points) {
      if (point.modelCalls <= prevCalls) {
        errors.push('Discovery curve modelCalls must strictly increase.');
      }
      if (point.modelCalls > callBudget) {
        errors.push('Discovery curve exceeds declared callBudget.');
      }
      if (point.randomCumulativeSignatures < prevRand) {
        errors.push('Random discovery curve is not monotonically non-decreasing.');
      }
      if (point.adaptiveCumulativeSignatures < prevAdapt) {
        errors.push('Adaptive discovery curve is not monotonically non-decreasing.');
      }
      prevCalls = point.modelCalls;
      prevRand = point.randomCumulativeSignatures;
      prevAdapt = point.adaptiveCumulativeSignatures;
    }
  }

  if (summary.correctionTransfer) {
    const { correctionCohort, heldOutTransfer } = summary.correctionTransfer;
    for (const entry of correctionCohort) {
      if (entry.population !== 'correction_cohort') {
        errors.push(`Correction cohort entry ${entry.id} has wrong population tag.`);
      }
    }
    for (const entry of heldOutTransfer) {
      if (entry.population !== 'held_out_transfer') {
        errors.push(`Transfer entry ${entry.id} has wrong population tag.`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Pure filter and sort helper for the Recent Failure Explorer table.
 */
export function filterAndSortFailures(
  records: readonly RecentFailureRecord[],
  options: FailureFilterOptions,
): RecentFailureRecord[] {
  const query = options.search.trim().toLowerCase();

  const filtered = records.filter((record) => {
    if (options.category !== 'all' && record.failureCategoryId !== options.category) {
      return false;
    }
    if (options.verdict !== 'all' && record.formalVerdict !== options.verdict) {
      return false;
    }
    if (query.length > 0) {
      const hay = `${record.caseId} ${record.model}`.toLowerCase();
      if (!hay.includes(query)) {
        return false;
      }
    }
    return true;
  });

  const factor = options.sortDirection === 'asc' ? 1 : -1;
  return [...filtered].sort((a, b) => {
    const aVal = a[options.sortKey];
    const bVal = b[options.sortKey];
    return aVal.localeCompare(bVal) * factor;
  });
}
