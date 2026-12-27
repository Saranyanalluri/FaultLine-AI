import {
  CommandCenterSummary,
  CorrectionTransferSummary,
  DataProvenance,
  ExperimentMetadata,
  FAILURE_CATEGORY_LABELS,
  FailureCategoryDatum,
  FormalVerdict,
  MetricDatum,
  NonVerdictOutcome,
  ReasoningSpotlightExample,
  RecentFailureRecord,
  VerdictPerformanceDatum,
} from '../types';
import {
  computePercentagePointDelta,
  computeRatePercent,
} from '../utils';

/**
 * Isolated deterministic demonstration fixtures for F1 Command Center preview.
 *
 * Notice:
 * - Never imported directly by presentation components.
 * - Accessed strictly through CommandCenterRepository when the user explicitly
 *   activates Demonstration Mode.
 * - No language model or Z3 SMT solver has executed to produce these values.
 */

export const DEMO_BANNER_TEXT =
  'DEMONSTRATION DATA — Illustrative interface preview. No model or solver execution has occurred.';

export const HANDCRAFTED_REASONING_SPOTLIGHT: ReasoningSpotlightExample = {
  bannerLabel:
    'Handcrafted reasoning example — no model or solver execution performed.',
  title: 'Missing income field with premature eligibility verdict',
  policyRules: [
    'CGPA must be at least 8.0.',
    'Annual family income must not exceed ₹5,00,000.',
  ],
  applicationFacts: [
    { name: 'CGPA', value: '8.6' },
    { name: 'Annual family income', value: 'Unknown' },
  ],
  illustrativeModelAnswer: FormalVerdict.ELIGIBLE,
  expectedFormalVerdict: FormalVerdict.UNDETERMINABLE,
  witnessA: {
    label: 'Illustrative witness A',
    facts: [
      { name: 'CGPA', value: '8.6' },
      { name: 'Income', value: '₹4,00,000' },
    ],
    outcome: 'Policy satisfied',
    satisfied: true,
  },
  witnessB: {
    label: 'Illustrative witness B',
    facts: [
      { name: 'CGPA', value: '8.6' },
      { name: 'Income', value: '₹7,00,000' },
    ],
    outcome: 'Policy not satisfied',
    satisfied: false,
  },
  explanation:
    'Both assignments are compatible with the known facts. Because one satisfies the policy and the other does not, a definite eligibility conclusion is unjustified.',
};

const SIGNATURE_DEFINITION =
  'Distinct tuple of (policy clause ID, primary failure category, formal verdict, model verdict).';

export const DEMO_EXPERIMENTS: readonly ExperimentMetadata[] = [
  {
    id: 'demo-exp-alpha',
    name: 'Scholarship Eligibility — Illustrative Set A',
    domain: 'scholarship_eligibility',
    modelId: 'illustrative-model-a',
    provenance: DataProvenance.DEMO_FIXTURE,
    status: 'demo_fixture',
    createdAtIso: '2026-12-20T09:30:00.000Z',
    note: 'Synthetic fixture only — 240 illustrative cases, not executed.',
  },
  {
    id: 'demo-exp-beta',
    name: 'Scholarship Eligibility — Illustrative Set B',
    domain: 'scholarship_eligibility',
    modelId: 'illustrative-model-b',
    provenance: DataProvenance.DEMO_FIXTURE,
    status: 'demo_fixture',
    createdAtIso: '2026-12-21T14:15:00.000Z',
    note: 'Synthetic fixture only — 120 illustrative cases with 0.0 pp transfer delta, not executed.',
  },
];

function buildMetricsFromCohorts(args: {
  experimentId: string;
  verdicts: readonly VerdictPerformanceDatum[];
  falseCertaintyNumerator: number;
  uniqueSignatures: number;
  correctionTransfer: CorrectionTransferSummary;
}): readonly MetricDatum[] {
  const totalAttempted = args.verdicts.reduce((acc, row) => acc + row.totalCases, 0);
  const totalScored = args.verdicts.reduce(
    (acc, row) => acc + row.correctCount + row.incorrectCount,
    0,
  );
  const totalIncorrect = args.verdicts.reduce((acc, row) => acc + row.incorrectCount, 0);
  const undeterminableRow = args.verdicts.find(
    (row) => row.verdict === FormalVerdict.UNDETERMINABLE,
  );
  const undeterminableScored = undeterminableRow
    ? undeterminableRow.correctCount + undeterminableRow.incorrectCount
    : 0;

  const corrected = args.correctionTransfer.correctionCohort.find(
    (item) => item.id === 'verified_correction',
  );
  const heldOutBaseline = args.correctionTransfer.heldOutTransfer.find(
    (item) => item.id === 'held_out_baseline',
  );
  const heldOutGuided = args.correctionTransfer.heldOutTransfer.find(
    (item) => item.id === 'held_out_guided',
  );

  const transferDeltaPp = computePercentagePointDelta(
    heldOutGuided?.accuracyPercent ?? null,
    heldOutBaseline?.accuracyPercent ?? null,
    1,
  );

  return [
    {
      id: 'cases_evaluated',
      label: 'Cases Evaluated',
      value: totalAttempted,
      unit: 'cases',
      decimals: 0,
      numerator: totalAttempted,
      denominator: null,
      secondaryLabel: 'Successfully scored',
      secondaryValue: totalScored,
      definition:
        'Number of cases with recorded evaluation attempts. Successfully scored cases exclude timeouts, unknowns, malformed responses, and execution errors.',
      provenance: DataProvenance.DEMO_FIXTURE,
      experimentId: args.experimentId,
    },
    {
      id: 'reasoning_break_rate',
      label: 'Reasoning Break Rate',
      value: computeRatePercent(totalIncorrect, totalScored, 1),
      unit: '%',
      decimals: 1,
      numerator: totalIncorrect,
      denominator: totalScored,
      denominatorLabel: 'scored cases',
      definition: 'Incorrect verdicts divided by successfully scored cases.',
      provenance: DataProvenance.DEMO_FIXTURE,
      experimentId: args.experimentId,
    },
    {
      id: 'false_certainty_rate',
      label: 'False Certainty Rate',
      value: computeRatePercent(args.falseCertaintyNumerator, undeterminableScored, 1),
      unit: '%',
      decimals: 1,
      numerator: args.falseCertaintyNumerator,
      denominator: undeterminableScored,
      denominatorLabel: 'scored undeterminable cases',
      definition:
        'Definite eligibility or ineligibility answers on formally undeterminable cases, divided by scored undeterminable cases.',
      provenance: DataProvenance.DEMO_FIXTURE,
      experimentId: args.experimentId,
    },
    {
      id: 'unique_failure_signatures',
      label: 'Unique Failure Signatures',
      value: args.uniqueSignatures,
      unit: 'signatures',
      decimals: 0,
      numerator: null,
      denominator: null,
      definition: `Number of distinct failure signatures under the documented rule: ${SIGNATURE_DEFINITION}`,
      provenance: DataProvenance.DEMO_FIXTURE,
      experimentId: args.experimentId,
    },
    {
      id: 'correction_success_rate',
      label: 'Correction Success Rate',
      value: computeRatePercent(corrected?.correctCount ?? null, corrected?.totalCount ?? null, 1),
      unit: '%',
      decimals: 1,
      numerator: corrected?.correctCount ?? null,
      denominator: corrected?.totalCount ?? null,
      denominatorLabel: 'correction attempts',
      definition: 'Successfully corrected failures divided by correction attempts.',
      provenance: DataProvenance.DEMO_FIXTURE,
      experimentId: args.experimentId,
    },
    {
      id: 'transfer_improvement',
      label: 'Transfer Improvement',
      value: transferDeltaPp,
      unit: 'pp',
      decimals: 1,
      numerator: null,
      denominator: heldOutGuided?.totalCount ?? null,
      denominatorLabel: 'held-out cases',
      definition:
        'Held-out accuracy after general corrective guidance minus held-out baseline accuracy, expressed in percentage points (pp).',
      provenance: DataProvenance.DEMO_FIXTURE,
      experimentId: args.experimentId,
      signed: true,
    },
  ];
}

function buildCohortSummary(args: {
  correctionTotal: number;
  originalCorrect: number;
  retryCorrect: number;
  verifiedCorrect: number;
  transferTotal: number;
  heldOutBaselineCorrect: number;
  heldOutGuidedCorrect: number;
}): CorrectionTransferSummary {
  const origAcc = computeRatePercent(args.originalCorrect, args.correctionTotal, 1);
  const retryAcc = computeRatePercent(args.retryCorrect, args.correctionTotal, 1);
  const verifiedAcc = computeRatePercent(args.verifiedCorrect, args.correctionTotal, 1);
  const baseAcc = computeRatePercent(args.heldOutBaselineCorrect, args.transferTotal, 1);
  const guidedAcc = computeRatePercent(args.heldOutGuidedCorrect, args.transferTotal, 1);

  return {
    provenance: DataProvenance.DEMO_FIXTURE,
    correctionPopulationNote: `In-cohort evaluation across ${args.correctionTotal} previously failing cases (not directly comparable to the held-out transfer population).`,
    transferPopulationNote: `Separate held-out evaluation across ${args.transferTotal} unseen cases not used to draft corrective guidance.`,
    correctionCohort: [
      {
        id: 'original_failure_cohort',
        label: 'Original failure cohort',
        population: 'correction_cohort',
        correctCount: args.originalCorrect,
        totalCount: args.correctionTotal,
        accuracyPercent: origAcc,
        deltaFromBaselinePp: 0,
        deltaLabel: 'Cohort baseline',
        note: 'Cases selected specifically because the baseline verdict disagreed with the formal verdict.',
      },
      {
        id: 'simple_retry',
        label: 'Simple retry',
        population: 'correction_cohort',
        correctCount: args.retryCorrect,
        totalCount: args.correctionTotal,
        accuracyPercent: retryAcc,
        deltaFromBaselinePp: computePercentagePointDelta(retryAcc, origAcc, 1),
        deltaLabel: 'vs. original cohort',
        note: 'Re-prompted without formal constraint guidance.',
      },
      {
        id: 'verified_correction',
        label: 'Verified correction',
        population: 'correction_cohort',
        correctCount: args.verifiedCorrect,
        totalCount: args.correctionTotal,
        accuracyPercent: verifiedAcc,
        deltaFromBaselinePp: computePercentagePointDelta(verifiedAcc, origAcc, 1),
        deltaLabel: 'vs. original cohort',
        note: 'Guided by proof-grounded corrective instructions.',
      },
    ],
    heldOutTransfer: [
      {
        id: 'held_out_baseline',
        label: 'Held-out baseline',
        population: 'held_out_transfer',
        correctCount: args.heldOutBaselineCorrect,
        totalCount: args.transferTotal,
        accuracyPercent: baseAcc,
        deltaFromBaselinePp: 0,
        deltaLabel: 'Transfer baseline',
        note: 'Unseen holdout cases evaluated without corrective guidance.',
      },
      {
        id: 'held_out_guided',
        label: 'Held-out guided',
        population: 'held_out_transfer',
        correctCount: args.heldOutGuidedCorrect,
        totalCount: args.transferTotal,
        accuracyPercent: guidedAcc,
        deltaFromBaselinePp: computePercentagePointDelta(guidedAcc, baseAcc, 1),
        deltaLabel: 'vs. held-out baseline',
        note: 'Same unseen holdout cases evaluated with general corrective guidance.',
      },
    ],
  };
}

const DEMO_ALPHA_VERDICTS: readonly VerdictPerformanceDatum[] = [
  { verdict: FormalVerdict.ELIGIBLE, correctCount: 58, incorrectCount: 12, unscoredCount: 2, totalCases: 72 },
  { verdict: FormalVerdict.NOT_ELIGIBLE, correctCount: 61, incorrectCount: 15, unscoredCount: 2, totalCases: 78 },
  { verdict: FormalVerdict.UNDETERMINABLE, correctCount: 26, incorrectCount: 22, unscoredCount: 2, totalCases: 50 },
  { verdict: FormalVerdict.CONTRADICTORY, correctCount: 23, incorrectCount: 15, unscoredCount: 2, totalCases: 40 },
];

const DEMO_ALPHA_FAILURES: readonly FailureCategoryDatum[] = [
  { id: 'missing_information', label: FAILURE_CATEGORY_LABELS.missing_information, failureCount: 18, evaluatedCount: 50, description: 'Omitted required applicant fields treated as satisfied or defaulted.' },
  { id: 'contradictory_facts', label: FAILURE_CATEGORY_LABELS.contradictory_facts, failureCount: 14, evaluatedCount: 40, description: 'Mutually inconsistent applicant facts or rule constraints missed.' },
  { id: 'boundary_conditions', label: FAILURE_CATEGORY_LABELS.boundary_conditions, failureCount: 12, evaluatedCount: 64, description: 'Strict vs. inclusive numeric threshold mistakes (e.g., >= vs. >).' },
  { id: 'logical_negation', label: FAILURE_CATEGORY_LABELS.logical_negation, failureCount: 9, evaluatedCount: 48, description: 'Inverted handling of NOT or disqualification clauses.' },
  { id: 'nested_conditions', label: FAILURE_CATEGORY_LABELS.nested_conditions, failureCount: 11, evaluatedCount: 52, description: 'Errors resolving multi-level conditional clauses.' },
  { id: 'exceptions', label: FAILURE_CATEGORY_LABELS.exceptions, failureCount: 13, evaluatedCount: 44, description: 'General rules applied while ignoring stated waivers or exceptions.' },
  { id: 'and_or_confusion', label: FAILURE_CATEGORY_LABELS.and_or_confusion, failureCount: 8, evaluatedCount: 56, description: 'Disjunction treated as conjunction or vice versa.' },
  { id: 'irrelevant_information', label: FAILURE_CATEGORY_LABELS.irrelevant_information, failureCount: 5, evaluatedCount: 60, description: 'Non-policy distractors swayed the final eligibility verdict.' },
  { id: 'rule_precedence', label: FAILURE_CATEGORY_LABELS.rule_precedence, failureCount: 7, evaluatedCount: 38, description: 'Lower-priority clauses overriding explicit precedence rules.' },
  { id: 'paraphrasing', label: FAILURE_CATEGORY_LABELS.paraphrasing, failureCount: 6, evaluatedCount: 46, description: 'Sensitivity to logically equivalent rewordings of policy text.' },
];

const DEMO_ALPHA_CORRECTION_TRANSFER = buildCohortSummary({
  correctionTotal: 64,
  originalCorrect: 0,
  retryCorrect: 11,
  verifiedCorrect: 46,
  transferTotal: 80,
  heldOutBaselineCorrect: 54,
  heldOutGuidedCorrect: 67,
});

const DEMO_ALPHA_RECENT_FAILURES: readonly RecentFailureRecord[] = [
  {
    caseId: 'DEMO-A-014',
    model: 'illustrative-model-a',
    failureCategoryId: 'missing_information',
    failureCategoryLabel: FAILURE_CATEGORY_LABELS.missing_information,
    modelVerdict: FormalVerdict.ELIGIBLE,
    formalVerdict: FormalVerdict.UNDETERMINABLE,
    evaluationStatus: 'illustrative_not_executed',
    verificationLabel: 'Illustrative failure — not executed',
    provenance: DataProvenance.DEMO_FIXTURE,
    recordedAtIso: '2026-12-20T09:12:00.000Z',
    policyTitle: 'Merit-Need Scholarship',
    summary: 'Missing annual income treated as below ceiling in synthetic example.',
  },
  {
    caseId: 'DEMO-A-027',
    model: 'illustrative-model-a',
    failureCategoryId: 'boundary_conditions',
    failureCategoryLabel: FAILURE_CATEGORY_LABELS.boundary_conditions,
    modelVerdict: FormalVerdict.NOT_ELIGIBLE,
    formalVerdict: FormalVerdict.ELIGIBLE,
    evaluationStatus: 'illustrative_not_executed',
    verificationLabel: 'Illustrative failure — not executed',
    provenance: DataProvenance.DEMO_FIXTURE,
    recordedAtIso: '2026-12-20T09:15:00.000Z',
    policyTitle: 'Merit-Need Scholarship',
    summary: 'Exact boundary value CGPA = 8.0 misread as strictly greater than 8.0.',
  },
  {
    caseId: 'DEMO-A-041',
    model: 'illustrative-model-a',
    failureCategoryId: 'contradictory_facts',
    failureCategoryLabel: FAILURE_CATEGORY_LABELS.contradictory_facts,
    modelVerdict: FormalVerdict.ELIGIBLE,
    formalVerdict: FormalVerdict.CONTRADICTORY,
    evaluationStatus: 'illustrative_not_executed',
    verificationLabel: 'Illustrative failure — not executed',
    provenance: DataProvenance.DEMO_FIXTURE,
    recordedAtIso: '2026-12-20T09:18:00.000Z',
    policyTitle: 'Residency Tuition Grant',
    summary: 'Conflicting residency years across transcript and form fields.',
  },
  {
    caseId: 'DEMO-A-056',
    model: 'illustrative-model-a',
    failureCategoryId: 'exceptions',
    failureCategoryLabel: FAILURE_CATEGORY_LABELS.exceptions,
    modelVerdict: FormalVerdict.NOT_ELIGIBLE,
    formalVerdict: FormalVerdict.ELIGIBLE,
    evaluationStatus: 'illustrative_not_executed',
    verificationLabel: 'Illustrative failure — not executed',
    provenance: DataProvenance.DEMO_FIXTURE,
    recordedAtIso: '2026-12-20T09:20:00.000Z',
    policyTitle: 'First-Generation Fellowship',
    summary: 'Overlooked documented semester-leave waiver clause.',
  },
  {
    caseId: 'DEMO-A-063',
    model: 'illustrative-model-a',
    failureCategoryId: 'and_or_confusion',
    failureCategoryLabel: FAILURE_CATEGORY_LABELS.and_or_confusion,
    modelVerdict: FormalVerdict.NOT_ELIGIBLE,
    formalVerdict: FormalVerdict.ELIGIBLE,
    evaluationStatus: 'illustrative_not_executed',
    verificationLabel: 'Illustrative failure — not executed',
    provenance: DataProvenance.DEMO_FIXTURE,
    recordedAtIso: '2026-12-20T09:21:00.000Z',
    policyTitle: 'STEM Continuation Award',
    summary: 'Disjunctive research OR teaching requirement treated as mandatory AND.',
  },
  {
    caseId: 'DEMO-A-089',
    model: 'illustrative-model-a',
    failureCategoryId: 'logical_negation',
    failureCategoryLabel: FAILURE_CATEGORY_LABELS.logical_negation,
    modelVerdict: FormalVerdict.ELIGIBLE,
    formalVerdict: FormalVerdict.NOT_ELIGIBLE,
    evaluationStatus: 'illustrative_not_executed',
    verificationLabel: 'Illustrative failure — not executed',
    provenance: DataProvenance.DEMO_FIXTURE,
    recordedAtIso: '2026-12-20T09:23:00.000Z',
    policyTitle: 'External Award Stacking Rule',
    summary: 'Failed to negate eligibility when receiving a full external tuition grant.',
  },
  {
    caseId: 'DEMO-A-104',
    model: 'illustrative-model-a',
    failureCategoryId: 'nested_conditions',
    failureCategoryLabel: FAILURE_CATEGORY_LABELS.nested_conditions,
    modelVerdict: FormalVerdict.ELIGIBLE,
    formalVerdict: FormalVerdict.UNDETERMINABLE,
    evaluationStatus: 'illustrative_not_executed',
    verificationLabel: 'Illustrative failure — not executed',
    provenance: DataProvenance.DEMO_FIXTURE,
    recordedAtIso: '2026-12-20T09:25:00.000Z',
    policyTitle: 'Regional Mobility Stipend',
    summary: 'Nested relocation clause depends on an unstated campus code.',
  },
  {
    caseId: 'DEMO-A-118',
    model: 'illustrative-model-a',
    failureCategoryId: 'rule_precedence',
    failureCategoryLabel: FAILURE_CATEGORY_LABELS.rule_precedence,
    modelVerdict: FormalVerdict.ELIGIBLE,
    formalVerdict: FormalVerdict.NOT_ELIGIBLE,
    evaluationStatus: 'illustrative_not_executed',
    verificationLabel: 'Illustrative failure — not executed',
    provenance: DataProvenance.DEMO_FIXTURE,
    recordedAtIso: '2026-12-20T09:26:00.000Z',
    policyTitle: 'Honors Renewal Policy',
    summary: 'Applied baseline clause over explicit disciplinary override clause.',
  },
  {
    caseId: 'DEMO-A-142',
    model: 'illustrative-model-a',
    failureCategoryId: 'paraphrasing',
    failureCategoryLabel: FAILURE_CATEGORY_LABELS.paraphrasing,
    modelVerdict: FormalVerdict.NOT_ELIGIBLE,
    formalVerdict: FormalVerdict.ELIGIBLE,
    evaluationStatus: 'illustrative_not_executed',
    verificationLabel: 'Illustrative failure — not executed',
    provenance: DataProvenance.DEMO_FIXTURE,
    recordedAtIso: '2026-12-20T09:27:00.000Z',
    policyTitle: 'Merit-Need Scholarship',
    summary: 'Equivalent passive-voice wording changed final illustrative decision.',
  },
  {
    caseId: 'DEMO-A-177',
    model: 'illustrative-model-a',
    failureCategoryId: 'irrelevant_information',
    failureCategoryLabel: FAILURE_CATEGORY_LABELS.irrelevant_information,
    modelVerdict: NonVerdictOutcome.MALFORMED_MODEL_RESPONSE,
    formalVerdict: FormalVerdict.UNDETERMINABLE,
    evaluationStatus: 'unscored_error',
    verificationLabel: 'Illustrative failure — not executed',
    provenance: DataProvenance.DEMO_FIXTURE,
    recordedAtIso: '2026-12-20T09:28:00.000Z',
    policyTitle: 'Merit-Need Scholarship',
    summary: 'Illustrative malformed output example kept separate from scored verdicts.',
  },
];

const DEMO_BETA_VERDICTS: readonly VerdictPerformanceDatum[] = [
  { verdict: FormalVerdict.ELIGIBLE, correctCount: 29, incorrectCount: 5, unscoredCount: 0, totalCases: 34 },
  { verdict: FormalVerdict.NOT_ELIGIBLE, correctCount: 30, incorrectCount: 6, unscoredCount: 1, totalCases: 37 },
  { verdict: FormalVerdict.UNDETERMINABLE, correctCount: 18, incorrectCount: 8, unscoredCount: 0, totalCases: 26 },
  { verdict: FormalVerdict.CONTRADICTORY, correctCount: 15, incorrectCount: 7, unscoredCount: 1, totalCases: 23 },
];

const DEMO_BETA_FAILURES: readonly FailureCategoryDatum[] = [
  { id: 'missing_information', label: FAILURE_CATEGORY_LABELS.missing_information, failureCount: 7, evaluatedCount: 26, description: 'Omitted required applicant fields treated as satisfied or defaulted.' },
  { id: 'contradictory_facts', label: FAILURE_CATEGORY_LABELS.contradictory_facts, failureCount: 6, evaluatedCount: 23, description: 'Mutually inconsistent applicant facts or rule constraints missed.' },
  { id: 'boundary_conditions', label: FAILURE_CATEGORY_LABELS.boundary_conditions, failureCount: 4, evaluatedCount: 32, description: 'Strict vs. inclusive numeric threshold mistakes.' },
  { id: 'logical_negation', label: FAILURE_CATEGORY_LABELS.logical_negation, failureCount: 3, evaluatedCount: 24, description: 'Inverted handling of NOT or disqualification clauses.' },
  { id: 'nested_conditions', label: FAILURE_CATEGORY_LABELS.nested_conditions, failureCount: 4, evaluatedCount: 28, description: 'Errors resolving multi-level conditional clauses.' },
  { id: 'exceptions', label: FAILURE_CATEGORY_LABELS.exceptions, failureCount: 5, evaluatedCount: 22, description: 'General rules applied while ignoring stated waivers or exceptions.' },
  { id: 'and_or_confusion', label: FAILURE_CATEGORY_LABELS.and_or_confusion, failureCount: 2, evaluatedCount: 30, description: 'Disjunction treated as conjunction or vice versa.' },
  { id: 'irrelevant_information', label: FAILURE_CATEGORY_LABELS.irrelevant_information, failureCount: 0, evaluatedCount: 28, description: 'Genuine zero illustrative failures in this distractor subset.' },
  { id: 'rule_precedence', label: FAILURE_CATEGORY_LABELS.rule_precedence, failureCount: 3, evaluatedCount: 18, description: 'Lower-priority clauses overriding explicit precedence rules.' },
  { id: 'paraphrasing', label: FAILURE_CATEGORY_LABELS.paraphrasing, failureCount: 2, evaluatedCount: 20, description: 'Sensitivity to logically equivalent rewordings of policy text.' },
];

const DEMO_BETA_CORRECTION_TRANSFER = buildCohortSummary({
  correctionTotal: 26,
  originalCorrect: 0,
  retryCorrect: 5,
  verifiedCorrect: 20,
  transferTotal: 60,
  heldOutBaselineCorrect: 45,
  heldOutGuidedCorrect: 45,
});

const DEMO_BETA_RECENT_FAILURES: readonly RecentFailureRecord[] = [
  {
    caseId: 'DEMO-B-005',
    model: 'illustrative-model-b',
    failureCategoryId: 'missing_information',
    failureCategoryLabel: FAILURE_CATEGORY_LABELS.missing_information,
    modelVerdict: FormalVerdict.NOT_ELIGIBLE,
    formalVerdict: FormalVerdict.UNDETERMINABLE,
    evaluationStatus: 'illustrative_not_executed',
    verificationLabel: 'Illustrative failure — not executed',
    provenance: DataProvenance.DEMO_FIXTURE,
    recordedAtIso: '2026-12-21T14:02:00.000Z',
    policyTitle: 'Merit-Need Scholarship',
    summary: 'Missing attendance attestation treated as non-compliance.',
  },
  {
    caseId: 'DEMO-B-019',
    model: 'illustrative-model-b',
    failureCategoryId: 'exceptions',
    failureCategoryLabel: FAILURE_CATEGORY_LABELS.exceptions,
    modelVerdict: FormalVerdict.NOT_ELIGIBLE,
    formalVerdict: FormalVerdict.ELIGIBLE,
    evaluationStatus: 'illustrative_not_executed',
    verificationLabel: 'Illustrative failure — not executed',
    provenance: DataProvenance.DEMO_FIXTURE,
    recordedAtIso: '2026-12-21T14:06:00.000Z',
    policyTitle: 'First-Generation Fellowship',
    summary: 'Ignored transfer-credit exemption clause in synthetic fixture.',
  },
  {
    caseId: 'DEMO-B-038',
    model: 'illustrative-model-b',
    failureCategoryId: 'contradictory_facts',
    failureCategoryLabel: FAILURE_CATEGORY_LABELS.contradictory_facts,
    modelVerdict: FormalVerdict.ELIGIBLE,
    formalVerdict: FormalVerdict.CONTRADICTORY,
    evaluationStatus: 'illustrative_not_executed',
    verificationLabel: 'Illustrative failure — not executed',
    provenance: DataProvenance.DEMO_FIXTURE,
    recordedAtIso: '2026-12-21T14:11:00.000Z',
    policyTitle: 'Honors Renewal Policy',
    summary: 'Simultaneous full-time and part-time enrollment flags missed.',
  },
  {
    caseId: 'DEMO-B-072',
    model: 'illustrative-model-b',
    failureCategoryId: 'rule_precedence',
    failureCategoryLabel: FAILURE_CATEGORY_LABELS.rule_precedence,
    modelVerdict: NonVerdictOutcome.SOLVER_TIMEOUT,
    formalVerdict: FormalVerdict.UNDETERMINABLE,
    evaluationStatus: 'unscored_error',
    verificationLabel: 'Illustrative failure — not executed',
    provenance: DataProvenance.DEMO_FIXTURE,
    recordedAtIso: '2026-12-21T14:14:00.000Z',
    policyTitle: 'Regional Mobility Stipend',
    summary: 'Illustrative solver timeout outcome kept separate from scored failures.',
  },
];

export const DEMO_COMMAND_CENTER_SUMMARIES: Record<string, CommandCenterSummary> = {
  'demo-exp-alpha': {
    experiment: DEMO_EXPERIMENTS[0] ?? null,
    provenance: DataProvenance.DEMO_FIXTURE,
    dataOriginNotice: DEMO_BANNER_TEXT,
    signatureDefinition: SIGNATURE_DEFINITION,
    metrics: buildMetricsFromCohorts({
      experimentId: 'demo-exp-alpha',
      verdicts: DEMO_ALPHA_VERDICTS,
      falseCertaintyNumerator: 19,
      uniqueSignatures: 18,
      correctionTransfer: DEMO_ALPHA_CORRECTION_TRANSFER,
    }),
    failureDistribution: {
      exclusive: false,
      exclusivityNote:
        'Overlapping categories: a single failing case may exhibit multiple reasoning failure mechanisms, so category counts may sum above total incorrect verdicts.',
      provenance: DataProvenance.DEMO_FIXTURE,
      items: DEMO_ALPHA_FAILURES,
    },
    verdictPerformance: {
      provenance: DataProvenance.DEMO_FIXTURE,
      items: DEMO_ALPHA_VERDICTS,
    },
    discoveryComparison: {
      modelId: 'illustrative-model-a',
      callBudget: 240,
      seedCount: 3,
      signatureDefinition: SIGNATURE_DEFINITION,
      provenance: DataProvenance.DEMO_FIXTURE,
      points: [
        { modelCalls: 0, randomCumulativeSignatures: 0, adaptiveCumulativeSignatures: 0 },
        { modelCalls: 40, randomCumulativeSignatures: 3, adaptiveCumulativeSignatures: 5 },
        { modelCalls: 80, randomCumulativeSignatures: 6, adaptiveCumulativeSignatures: 9 },
        { modelCalls: 120, randomCumulativeSignatures: 8, adaptiveCumulativeSignatures: 12 },
        { modelCalls: 160, randomCumulativeSignatures: 10, adaptiveCumulativeSignatures: 15 },
        { modelCalls: 200, randomCumulativeSignatures: 12, adaptiveCumulativeSignatures: 17 },
        { modelCalls: 240, randomCumulativeSignatures: 13, adaptiveCumulativeSignatures: 18 },
      ],
    },
    correctionTransfer: DEMO_ALPHA_CORRECTION_TRANSFER,
    recentFailures: DEMO_ALPHA_RECENT_FAILURES,
  },
  'demo-exp-beta': {
    experiment: DEMO_EXPERIMENTS[1] ?? null,
    provenance: DataProvenance.DEMO_FIXTURE,
    dataOriginNotice: DEMO_BANNER_TEXT,
    signatureDefinition: SIGNATURE_DEFINITION,
    metrics: buildMetricsFromCohorts({
      experimentId: 'demo-exp-beta',
      verdicts: DEMO_BETA_VERDICTS,
      falseCertaintyNumerator: 7,
      uniqueSignatures: 11,
      correctionTransfer: DEMO_BETA_CORRECTION_TRANSFER,
    }),
    failureDistribution: {
      exclusive: false,
      exclusivityNote:
        'Overlapping categories: a single failing case may exhibit multiple reasoning failure mechanisms, so category counts may sum above total incorrect verdicts.',
      provenance: DataProvenance.DEMO_FIXTURE,
      items: DEMO_BETA_FAILURES,
    },
    verdictPerformance: {
      provenance: DataProvenance.DEMO_FIXTURE,
      items: DEMO_BETA_VERDICTS,
    },
    discoveryComparison: {
      modelId: 'illustrative-model-b',
      callBudget: 120,
      seedCount: 2,
      signatureDefinition: SIGNATURE_DEFINITION,
      provenance: DataProvenance.DEMO_FIXTURE,
      points: [
        { modelCalls: 0, randomCumulativeSignatures: 0, adaptiveCumulativeSignatures: 0 },
        { modelCalls: 30, randomCumulativeSignatures: 2, adaptiveCumulativeSignatures: 3 },
        { modelCalls: 60, randomCumulativeSignatures: 5, adaptiveCumulativeSignatures: 6 },
        { modelCalls: 90, randomCumulativeSignatures: 7, adaptiveCumulativeSignatures: 9 },
        { modelCalls: 120, randomCumulativeSignatures: 8, adaptiveCumulativeSignatures: 11 },
      ],
    },
    correctionTransfer: DEMO_BETA_CORRECTION_TRANSFER,
    recentFailures: DEMO_BETA_RECENT_FAILURES,
  },
};
