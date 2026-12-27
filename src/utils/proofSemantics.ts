import {
  DataProvenance,
  FailureEvidenceRecord,
  FailureExplorerFilterOptions,
  FailureSummaryMetric,
  FormalVerdict,
  ReproducibilityManifest,
  SolverQueryStatus,
  WitnessRecord,
} from '../types';

export interface MatrixInterpretation {
  verdict: FormalVerdict | null;
  resolved: boolean;
  label: string;
  explanation: string;
}

/**
 * Pure interpretation of Query A (Facts ∧ Domain ∧ Policy) and Query B
 * (Facts ∧ Domain ∧ ¬Policy). Never forces UNKNOWN, TIMEOUT, ERROR, or
 * NOT_EXECUTED into a successful formal verdict.
 */
export function interpretSatisfiabilityMatrix(
  queryA: SolverQueryStatus,
  queryB: SolverQueryStatus,
): MatrixInterpretation {
  if (queryA === 'SAT' && queryB === 'UNSAT') {
    return {
      verdict: FormalVerdict.ELIGIBLE,
      resolved: true,
      label: 'ELIGIBLE',
      explanation:
        'A policy-satisfying completion exists (Query A SAT) and no policy-violating completion exists (Query B UNSAT), relative to the encoded policy, facts, and domain constraints.',
    };
  }
  if (queryA === 'UNSAT' && queryB === 'SAT') {
    return {
      verdict: FormalVerdict.NOT_ELIGIBLE,
      resolved: true,
      label: 'NOT_ELIGIBLE',
      explanation:
        'No policy-satisfying completion exists (Query A UNSAT) while a violating completion exists (Query B SAT), relative to the encoded policy, facts, and domain constraints.',
    };
  }
  if (queryA === 'SAT' && queryB === 'SAT') {
    return {
      verdict: FormalVerdict.UNDETERMINABLE,
      resolved: true,
      label: 'UNDETERMINABLE',
      explanation:
        'Both policy-satisfying and policy-violating completions are consistent with the known facts, so no definite eligibility conclusion is entailed.',
    };
  }
  if (queryA === 'UNSAT' && queryB === 'UNSAT') {
    return {
      verdict: FormalVerdict.CONTRADICTORY,
      resolved: true,
      label: 'CONTRADICTORY',
      explanation:
        'Neither policy nor its negation can be satisfied together with the encoded facts and domain constraints, indicating contradiction.',
    };
  }

  return {
    verdict: null,
    resolved: false,
    label: 'Unresolved / Not executed',
    explanation: `Queries returned (${queryA}, ${queryB}). Unresolved, timed-out, errored, or unexecuted queries cannot produce a formal verdict.`,
  };
}

/**
 * Returns field IDs whose exact raw values differ between two witnesses.
 */
export function findDifferingWitnessFields(
  witnessA: WitnessRecord,
  witnessB: WitnessRecord,
): Set<string> {
  const mapA = new Map(witnessA.assignments.map((a) => [a.fieldId, a.exactValue]));
  const mapB = new Map(witnessB.assignments.map((b) => [b.fieldId, b.exactValue]));
  const allIds = new Set([...mapA.keys(), ...mapB.keys()]);
  const diff = new Set<string>();
  for (const id of allIds) {
    if (mapA.get(id) !== mapB.get(id)) {
      diff.add(id);
    }
  }
  return diff;
}

/**
 * Computes summary metrics strictly from supplied evidence records.
 * Returns null values when no records are available (never coerces unavailable to 0).
 * Unique failure signatures are counted strictly from backend-supplied signature strings;
 * if none are supplied, returns null instead of inventing a frontend heuristic.
 */
export function computeFailureSummaryMetrics(
  records: readonly FailureEvidenceRecord[],
  experimentScope: string,
  provenance: DataProvenance,
): FailureSummaryMetric[] {
  if (records.length === 0) {
    return [
      {
        id: 'incorrect_verdicts',
        label: 'Incorrect verdicts',
        value: null,
        numerator: null,
        denominator: null,
        experimentScope,
        provenance: DataProvenance.UNAVAILABLE,
        definition: 'Recorded cases where a parsed model verdict disagreed with a formal verdict.',
      },
      {
        id: 'false_certainty',
        label: 'False certainty failures',
        value: null,
        numerator: null,
        denominator: null,
        experimentScope,
        provenance: DataProvenance.UNAVAILABLE,
        definition: 'Cases labelled with false_certainty by backend evaluation or fixture metadata.',
      },
      {
        id: 'missed_contradictions',
        label: 'Missed contradictions',
        value: null,
        numerator: null,
        denominator: null,
        experimentScope,
        provenance: DataProvenance.UNAVAILABLE,
        definition: 'Cases labelled with missed_contradiction on contradictory inputs.',
      },
      {
        id: 'unscored_outcomes',
        label: 'Unscored outcomes',
        value: null,
        numerator: null,
        denominator: null,
        experimentScope,
        provenance: DataProvenance.UNAVAILABLE,
        definition: 'Execution, parsing, timeout, or solver-unknown outcomes kept separate from reasoning failures.',
      },
      {
        id: 'unique_failure_signatures',
        label: 'Unique failure signatures',
        value: null,
        numerator: null,
        denominator: null,
        experimentScope,
        provenance: DataProvenance.UNAVAILABLE,
        definition: 'Count of distinct backend-supplied failure signatures (never heuristically invented in the frontend).',
      },
    ];
  }

  const total = records.length;
  const incorrect = records.filter(
    (r) =>
      r.evaluationStatus === 'incorrect_verdict' ||
      r.evaluationStatus === 'unjustified_certainty' ||
      r.evaluationStatus === 'contradiction_missed',
  ).length;
  const falseCertainty = records.filter((r) =>
    r.reasoningFailureClasses.includes('false_certainty'),
  ).length;
  const missedContradictions = records.filter((r) =>
    r.reasoningFailureClasses.includes('missed_contradiction'),
  ).length;
  const unscored = records.filter((r) => r.evaluationStatus === 'unscored_outcome').length;

  const suppliedSignatures = records
    .map((r) => r.failureSignature)
    .filter((sig): sig is string => typeof sig === 'string' && sig.trim().length > 0);
  const uniqueSigCount =
    suppliedSignatures.length > 0 ? new Set(suppliedSignatures).size : null;

  return [
    {
      id: 'incorrect_verdicts',
      label: 'Incorrect verdicts',
      value: incorrect,
      numerator: incorrect,
      denominator: total,
      denominatorLabel: 'listed cases',
      experimentScope,
      provenance,
      definition: 'Recorded cases where a parsed model verdict disagreed with a formal verdict (or expected illustrative verdict in DEMO_FIXTURE mode).',
    },
    {
      id: 'false_certainty',
      label: 'False certainty failures',
      value: falseCertainty,
      numerator: falseCertainty,
      denominator: total,
      denominatorLabel: 'listed cases',
      experimentScope,
      provenance,
      definition: 'Cases carrying the false_certainty classification label.',
    },
    {
      id: 'missed_contradictions',
      label: 'Missed contradictions',
      value: missedContradictions,
      numerator: missedContradictions,
      denominator: total,
      denominatorLabel: 'listed cases',
      experimentScope,
      provenance,
      definition: 'Cases carrying the missed_contradiction classification label.',
    },
    {
      id: 'unscored_outcomes',
      label: 'Unscored outcomes',
      value: unscored,
      numerator: unscored,
      denominator: total,
      denominatorLabel: 'listed cases',
      experimentScope,
      provenance,
      definition: 'Malformed responses, timeouts, solver unknowns, and execution errors separated from reasoning failures.',
    },
    {
      id: 'unique_failure_signatures',
      label: 'Unique failure signatures',
      value: uniqueSigCount,
      numerator: null,
      denominator: null,
      experimentScope,
      provenance: uniqueSigCount === null ? DataProvenance.UNAVAILABLE : provenance,
      definition: 'Distinct failureSignature identifiers supplied by the backend or fixture (unavailable when none are supplied).',
    },
  ];
}

export function filterAndSortEvidenceRecords(
  records: readonly FailureEvidenceRecord[],
  options: FailureExplorerFilterOptions,
): FailureEvidenceRecord[] {
  const q = options.search.trim().toLowerCase();

  const filtered = records.filter((rec) => {
    if (options.experimentId !== 'all' && rec.experimentId !== options.experimentId) return false;
    if (options.modelId !== 'all' && rec.modelId !== options.modelId) return false;
    if (options.mutationCategory !== 'all' && rec.mutationCategory !== options.mutationCategory) {
      return false;
    }
    if (options.classification !== 'all') {
      const hasReasoning = rec.reasoningFailureClasses.includes(
        options.classification as FailureEvidenceRecord['reasoningFailureClasses'][number],
      );
      const hasExec = rec.executionOutcomeClasses.includes(
        options.classification as FailureEvidenceRecord['executionOutcomeClasses'][number],
      );
      if (!hasReasoning && !hasExec) return false;
    }
    if (options.modelVerdict !== 'all' && rec.modelVerdict !== options.modelVerdict) return false;
    if (options.formalVerdict !== 'all' && rec.formalVerdict !== options.formalVerdict) return false;
    if (options.evaluationStatus !== 'all' && rec.evaluationStatus !== options.evaluationStatus) {
      return false;
    }
    if (
      options.evidenceAvailability !== 'all' &&
      rec.evidenceAvailability !== options.evidenceAvailability
    ) {
      return false;
    }
    if (options.provenance !== 'all' && rec.provenance !== options.provenance) return false;

    if (q) {
      const hay = [
        rec.caseId,
        rec.experimentId,
        rec.modelId,
        rec.mutationCategory,
        rec.mismatchSummary,
        rec.failureSignature ?? '',
        ...rec.reasoningFailureClasses,
        ...rec.executionOutcomeClasses,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    const av = String(a[options.sortKey]);
    const bv = String(b[options.sortKey]);
    return options.sortDirection === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
  });
}

export function getReproducibilityCompleteness(manifest: ReproducibilityManifest): {
  presentCount: number;
  totalFields: number;
  fullyReproducible: boolean;
  missingFields: string[];
} {
  const fields: [string, unknown][] = [
    ['experimentId', manifest.experimentId],
    ['caseId', manifest.caseId],
    ['policySchemaVersion', manifest.policySchemaVersion],
    ['policyVersion', manifest.policyVersion],
    ['policySnapshotHash', manifest.policySnapshotHash],
    ['datasetHash', manifest.datasetHash],
    ['datasetSeed', manifest.datasetSeed],
    ['mutationConfigSummary', manifest.mutationConfigSummary],
    ['promptTemplateVersion', manifest.promptTemplateVersion],
    ['promptHash', manifest.promptHash],
    ['modelProvider', manifest.modelProvider],
    ['modelId', manifest.modelId],
    ['modelVersionOrDigest', manifest.modelVersionOrDigest],
    ['modelParametersSummary', manifest.modelParametersSummary],
    ['solverVersion', manifest.solverVersion],
    ['solverConfigSummary', manifest.solverConfigSummary],
    ['executionStartedAtIso', manifest.executionStartedAtIso],
    ['executionEndedAtIso', manifest.executionEndedAtIso],
    ['applicationVersionOrCommit', manifest.applicationVersionOrCommit],
  ];

  const missingFields = fields
    .filter(([, val]) => val === null || val === undefined || val === '')
    .map(([key]) => key);

  return {
    presentCount: fields.length - missingFields.length,
    totalFields: fields.length,
    fullyReproducible: missingFields.length === 0,
    missingFields,
  };
}
