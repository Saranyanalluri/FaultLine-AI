import { FailureCategoryId } from './commandCenter';
import { DataProvenance, FormalVerdict, NonVerdictOutcome } from './domain';

export const CORRECTION_SCHEMA_VERSION = '0.1.0-provisional' as const;
export const TRANSFER_SCHEMA_VERSION = '0.1.0-provisional' as const;

/**
 * Classifies how corrective guidance relates to the target failing case.
 * Only 'principle_only' and reviewed 'boundary_hint' items qualify as
 * general evidence-guided correction; 'direct_answer_leak' must be flagged
 * and excluded from valid generalization claims.
 */
export type GuidanceDisclosureClass =
  | 'principle_only'
  | 'boundary_hint'
  | 'direct_answer_leak'
  | 'unreviewed';

export type CorrectionArmId =
  | 'original_response'
  | 'simple_retry'
  | 'evidence_guided';

export type CorrectionAttemptOutcome =
  | 'corrected'
  | 'still_incorrect'
  | 'unscored'
  | 'excluded_disclosure'
  | 'illustrative_not_executed';

export interface GuidanceRuleDraft {
  guidanceId: string;
  title: string;
  targetCategoryId: FailureCategoryId;
  ruleText: string;
  disclosureClass: GuidanceDisclosureClass;
  sourceCaseIds: readonly string[];
  includesExpectedVerdict: boolean;
  includesCaseSpecificValues: boolean;
  derivedFromEvidenceType: 'handcrafted_example' | 'formal_unsat_core' | 'witness_pair' | 'manual_draft';
  rationale: string;
}

export interface CorrectionArmAttempt {
  armId: CorrectionArmId;
  label: string;
  responseVerdict: FormalVerdict | NonVerdictOutcome | null;
  responseSummary: string | null;
  isCorrect: boolean | null;
  isScored: boolean;
  targetModelCalls: number | null;
  solverCalls: number | null;
  promptChars: number | null;
  estimatedTokens: number | null;
  latencyMs: number | null;
  recordedAtIso: string | null;
}

export interface CorrectionCaseRecord {
  caseId: string;
  policyTitle: string;
  failureCategoryId: FailureCategoryId;
  modelId: string;
  /** Live backend-verified formal verdict. Must remain null when solver did not run. */
  formalVerdict: FormalVerdict | null;
  /** Illustrative/handcrafted reference expectation only when formalVerdict is null. */
  expectedReferenceVerdict: FormalVerdict | null;
  evidenceSummary: string;
  guidanceId: string;
  disclosureClass: GuidanceDisclosureClass;
  disclosureNote: string;
  original: CorrectionArmAttempt;
  simpleRetry: CorrectionArmAttempt;
  evidenceGuided: CorrectionArmAttempt;
  outcomeStatus: CorrectionAttemptOutcome;
  hasMinimizedCounterexample: boolean;
  provenance: DataProvenance;
}

export interface CorrectionResourceSummary {
  totalTargetModelCalls: number | null;
  totalSolverCalls: number | null;
  totalPromptChars: number | null;
  totalEstimatedTokens: number | null;
  note: string;
}

export interface CorrectionArmAggregate {
  armId: CorrectionArmId;
  label: string;
  totalCohortCases: number;
  scoredCases: number;
  unscoredCases: number;
  excludedDisclosureCases: number;
  correctCount: number | null;
  /** Denominator strictly equals scoredCases (excluding unscored & answer-leaked items). */
  accuracyPercent: number | null;
  resources: CorrectionResourceSummary;
}

export interface CorrectionRunRecord {
  runId: string;
  experimentId: string;
  title: string;
  description: string;
  populationTag: 'correction_cohort';
  cohortSize: number;
  modelId: string;
  policySuiteTitle: string;
  guidanceArtifacts: readonly GuidanceRuleDraft[];
  aggregates: readonly CorrectionArmAggregate[];
  cases: readonly CorrectionCaseRecord[];
  provenance: DataProvenance;
  status: 'illustrative_only' | 'unavailable' | 'completed';
  notes: readonly string[];
  createdAtIso: string | null;
}

export interface CorrectionDraftConfig {
  modelId?: string;
  sourceCaseId: string;
  guidanceTitle: string;
  targetCategoryId: FailureCategoryId;
  ruleText: string;
  maxRetries: number;
  maxTargetModelCalls: number;
  maxSolverCalls: number;
  includeWitnessPrinciple: boolean;
}

export interface CorrectionValidationResult {
  valid: boolean;
  errors: readonly string[];
  warnings: readonly string[];
  detectedDisclosureClass: GuidanceDisclosureClass;
  disclosureFindings: readonly string[];
}

export interface CorrectionSummaryMetric {
  id:
    | 'cohort_size'
    | 'retry_correction_rate'
    | 'guided_correction_rate'
    | 'guided_vs_retry_delta'
    | 'disclosure_flagged_count'
    | 'resource_calls';
  label: string;
  value: number | null;
  unit: string;
  decimals: number;
  signed?: boolean;
  note: string;
  provenance: DataProvenance;
}

export interface CorrectionLabExportEnvelope {
  envelopeType: 'faultline_correction_run';
  schemaVersion: typeof CORRECTION_SCHEMA_VERSION;
  exportedAtIso: string;
  credentialsExcluded: true;
  isDemoFixture: boolean;
  populationTag: 'correction_cohort';
  correctionRun: CorrectionRunRecord;
}

// ---------------------------------------------------------------------------
// Transfer Analysis (/transfer) — strictly separated Population B
// ---------------------------------------------------------------------------

export type TransferDirection = 'improved' | 'no_change' | 'regressed' | 'unavailable';

export interface PairedOutcomeMatrix {
  /** Total cases in the held-out transfer evaluation split. */
  totalHeldOutCases: number;
  /** Cases successfully scored in BOTH baseline and guided arms. */
  pairedScoredCases: number;
  /** Correct under baseline AND correct under guided. */
  bothCorrect: number;
  /** Incorrect under baseline AND correct under guided. */
  fixedByGuidance: number;
  /** Correct under baseline AND incorrect under guided (regressions). */
  regressedByGuidance: number;
  /** Incorrect under baseline AND incorrect under guided. */
  bothIncorrect: number;
  /** Excluded because either baseline or guided was unscored/timed-out/malformed. */
  unscoredOrExcluded: number;
}

export interface TransferCategoryDatum {
  categoryId: FailureCategoryId;
  label: string;
  evaluatedCount: number;
  unscoredCount: number;
  baselineCorrect: number | null;
  guidedCorrect: number | null;
  baselineAccuracyPercent: number | null;
  guidedAccuracyPercent: number | null;
  deltaPp: number | null;
  fixedCount: number;
  regressedCount: number;
}

export interface TransferRegressionRecord {
  caseId: string;
  policyTitle: string;
  categoryId: FailureCategoryId;
  baselineVerdict: FormalVerdict;
  guidedVerdict: FormalVerdict;
  /** Live backend-verified formal verdict. Null when solver did not run. */
  formalVerdict: FormalVerdict | null;
  /** Handcrafted reference expectation when formalVerdict is null. */
  expectedReferenceVerdict: FormalVerdict | null;
  note: string;
  provenance: DataProvenance;
}

export type LeakageCheckStatus = 'clear' | 'warning' | 'failed' | 'unavailable';

export interface LeakageCheckItem {
  id:
    | 'exact_case_id_overlap'
    | 'normalized_fact_overlap'
    | 'guidance_source_separation'
    | 'direct_answer_disclosure'
    | 'paraphrase_proximity';
  label: string;
  status: LeakageCheckStatus;
  detail: string;
  overlapCount: number | null;
}

export interface StoredLeakageChecks {
  mode: 'stored';
  checks: readonly LeakageCheckItem[];
}

export interface TransferStatisticalEvidence {
  status: 'available' | 'unavailable' | 'insufficient_sample';
  testName: string | null;
  pValue: number | null;
  confidenceLevelPercent: number | null;
  ciLowerPp: number | null;
  ciUpperPp: number | null;
  effectSizeLabel: string | null;
  note: string;
}

export interface TransferRunRecord {
  transferRunId: string;
  linkedExperimentId: string;
  title: string;
  description: string;
  populationTag: 'held_out_transfer';
  sourceCorrectionCohortId: string;
  sourceCorrectionCohortSize: number;
  heldOutSplitId: string;
  modelId: string;
  guidanceId: string;
  guidanceTitle: string;
  guidanceDisclosureClass: GuidanceDisclosureClass;
  pairedMatrix: PairedOutcomeMatrix;
  categoryBreakdown: readonly TransferCategoryDatum[];
  regressions: readonly TransferRegressionRecord[];
  leakageChecks: readonly LeakageCheckItem[];
  statisticalEvidence: TransferStatisticalEvidence;
  provenance: DataProvenance;
  status: 'illustrative_only' | 'unavailable' | 'completed';
  notes: readonly string[];
  createdAtIso: string | null;
}

export interface TransferComputedMetrics {
  baselineCorrect: number | null;
  guidedCorrect: number | null;
  pairedScoredCases: number;
  baselineAccuracyPercent: number | null;
  guidedAccuracyPercent: number | null;
  deltaPp: number | null;
  direction: TransferDirection;
  matrixReconciles: boolean;
  matrixSum: number;
  matrixDiscrepancyNote: string | null;
  netFlippedCases: number;
  regressionRatePercent: number | null;
  leakageOverallStatus: LeakageCheckStatus;
}

export interface TransferAnalysisExportEnvelope {
  envelopeType: 'faultline_transfer_analysis';
  schemaVersion: typeof TRANSFER_SCHEMA_VERSION;
  exportedAtIso: string;
  credentialsExcluded: true;
  isDemoFixture: boolean;
  populationTag: 'held_out_transfer';
  transferRun: TransferRunRecord;
}
