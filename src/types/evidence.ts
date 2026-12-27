import { DataProvenance, FormalVerdict, NonVerdictOutcome } from './domain';
import { MutationCategoryId, PolicySnapshot } from './experiment';
import { ApplicantFactEntry } from './policy';

export const EVIDENCE_SCHEMA_VERSION = '1.0.0-provisional' as const;

export type ReasoningFailureClass =
  | 'unjustified_eligibility'
  | 'unjustified_ineligibility'
  | 'false_certainty'
  | 'missed_contradiction'
  | 'incorrect_threshold_reasoning'
  | 'incorrect_exception_handling'
  | 'incorrect_logical_negation'
  | 'and_or_reasoning_error'
  | 'incorrect_rule_precedence'
  | 'unsupported_assumption'
  | 'other_incorrect_verdict';

export type ExecutionOutcomeClass =
  | 'malformed_model_response'
  | 'model_request_timeout'
  | 'provider_execution_error'
  | 'solver_timeout'
  | 'solver_unknown'
  | 'solver_execution_error'
  | 'invalid_test_case'
  | 'unverified_nl_correspondence';

export type FailureClassificationId = ReasoningFailureClass | ExecutionOutcomeClass;

export type EvidenceEvaluationStatus =
  | 'correct_agreement'
  | 'incorrect_verdict'
  | 'unjustified_certainty'
  | 'contradiction_missed'
  | 'unscored_outcome'
  | 'evidence_unavailable';

export type EvidenceAvailability =
  | 'complete_recorded'
  | 'partial_recorded'
  | 'illustrative_only'
  | 'unavailable';

export type SolverQueryStatus =
  | 'SAT'
  | 'UNSAT'
  | 'UNKNOWN'
  | 'TIMEOUT'
  | 'ERROR'
  | 'NOT_EXECUTED';

export type VerificationOutcomeStatus =
  | 'verified'
  | 'incomplete'
  | 'error'
  | 'not_executed'
  | 'illustrative_expectation';

export interface SolverQueryRecord {
  queryId: string;
  label: string;
  formulaText: string;
  status: SolverQueryStatus;
  durationMs: number | null;
  provenance: DataProvenance;
}

export interface WitnessFieldAssignment {
  fieldId: string;
  label: string;
  type: 'boolean' | 'integer' | 'decimal' | 'enum';
  unit?: string;
  /** Exact raw string value preserving decimal/integer precision. */
  exactValue: string;
  wasKnown: boolean;
}

export interface WitnessRecord {
  witnessId: string;
  queryLabel: 'Query A' | 'Query B';
  label: string;
  assignments: readonly WitnessFieldAssignment[];
  policySatisfied: boolean;
  /** Explicitly separates handcrafted illustrations from actual solver models. */
  origin: 'handcrafted_illustrative' | 'solver_generated';
  provenance: DataProvenance;
}

export interface UnsatCoreRecord {
  coreId: string;
  clauses: readonly { clauseId: string; label: string; detail: string }[];
  /** True only when the backend proves the core is a minimal unsatisfiable subset. */
  isProvenMinimal: boolean | null;
  origin: 'backend_provided';
  provenance: DataProvenance;
}

export type RuleNodeEvaluationStatus =
  | 'SATISFIED'
  | 'VIOLATED'
  | 'UNRESOLVED'
  | 'NOT_EVALUATED';

export interface IllustrativeQueryExpectation {
  label: string;
  queryAStatus: 'SAT' | 'UNSAT';
  queryBStatus: 'SAT' | 'UNSAT';
  expectedVerdict: FormalVerdict;
  explanation: string;
}

export interface FormalVerificationEvidence {
  verificationAttemptId: string | null;
  caseId: string;
  policySnapshotRef: string | null;
  factsSnapshotRef: string | null;
  solverId: string | null;
  solverVersion: string | null;
  solverStatus: SolverQueryStatus;
  outcomeStatus: VerificationOutcomeStatus;
  queryA: SolverQueryRecord;
  queryB: SolverQueryRecord;
  /** Recorded formal verdict from an actual verified execution; null when unverified/incomplete. */
  recordedFormalVerdict: FormalVerdict | null;
  /** Separately confirmed backend fact-consistency result if provided. */
  factConsistencyResult: 'consistent' | 'inconsistent' | 'not_checked' | null;
  witnesses: readonly WitnessRecord[];
  unsatCore: UnsatCoreRecord | null;
  diagnostics: readonly string[];
  rawSolverResponse: string | null;
  durationMs: number | null;
  verifiedAtIso: string | null;
  provenance: DataProvenance;
  /** Educational expected matrix kept strictly separate from recorded solver query statuses. */
  illustrativeExpectation?: IllustrativeQueryExpectation;
}

export type TimelineStageId =
  | 'case_generation'
  | 'policy_snapshot_capture'
  | 'prompt_construction'
  | 'model_request'
  | 'model_response'
  | 'response_parsing'
  | 'formal_verification'
  | 'evaluation_classification'
  | 'evidence_persistence';

export interface TimelineStageRecord {
  stageId: TimelineStageId;
  label: string;
  status: 'completed' | 'pending' | 'failed' | 'unavailable';
  timestampIso: string | null;
  detail: string;
}

export interface ReproducibilityManifest {
  experimentId: string | null;
  caseId: string;
  policySchemaVersion: string | null;
  policyVersion: string | null;
  policySnapshotHash: string | null;
  datasetHash: string | null;
  datasetSeed: number | null;
  mutationConfigSummary: string | null;
  promptTemplateVersion: string | null;
  promptHash: string | null;
  modelProvider: string | null;
  modelId: string | null;
  modelVersionOrDigest: string | null;
  modelParametersSummary: string | null;
  solverVersion: string | null;
  solverConfigSummary: string | null;
  executionStartedAtIso: string | null;
  executionEndedAtIso: string | null;
  applicationVersionOrCommit: string | null;
  provenance: DataProvenance;
}

export interface FailureEvidenceRecord {
  caseId: string;
  experimentId: string;
  providerId: string | null;
  modelId: string;
  /** Mutation strategy that generated the case (distinct from observed failure classification). */
  mutationCategory: MutationCategoryId;
  /** Backend-provided or illustrative reasoning failure labels (may be multiple). */
  reasoningFailureClasses: readonly ReasoningFailureClass[];
  /** Non-reasoning execution anomalies kept strictly separate from reasoning failures. */
  executionOutcomeClasses: readonly ExecutionOutcomeClass[];
  /** Deduplication signature supplied by the backend; null when unavailable. */
  failureSignature: string | null;
  evaluationStatus: EvidenceEvaluationStatus;
  evidenceAvailability: EvidenceAvailability;
  modelVerdict: FormalVerdict | NonVerdictOutcome | null;
  /** Actual solver verdict if executed and verified; null otherwise. */
  formalVerdict: FormalVerdict | null;
  /** Handcrafted/expected verdict kept strictly distinct from formalVerdict. */
  expectedVerdict: FormalVerdict | null;
  mismatchSummary: string;
  verificationLabel: string;
  policySnapshot: PolicySnapshot;
  applicantFacts: readonly ApplicantFactEntry[];
  promptSystemInstruction: string | null;
  promptUserText: string | null;
  rawModelResponse: string | null;
  parsedModelVerdict: string | null;
  parsedModelExplanation: string | null;
  parsingStatus: 'parsed' | 'malformed' | 'not_executed';
  parsingError: string | null;
  verificationEvidence: FormalVerificationEvidence;
  /** Optional node evaluations scoped explicitly to a specific illustrative/solver witness. */
  witnessNodeEvaluations?: {
    witnessId: string;
    witnessLabel: string;
    origin: 'handcrafted_illustrative' | 'solver_generated';
    statuses: Record<string, RuleNodeEvaluationStatus>;
  };
  timeline: readonly TimelineStageRecord[];
  reproducibility: ReproducibilityManifest;
  recordedAtIso: string | null;
  provenance: DataProvenance;
}

export interface FailureSummaryMetric {
  id:
    | 'incorrect_verdicts'
    | 'false_certainty'
    | 'missed_contradictions'
    | 'unscored_outcomes'
    | 'unique_failure_signatures';
  label: string;
  value: number | null;
  numerator: number | null;
  denominator: number | null;
  denominatorLabel?: string;
  experimentScope: string;
  provenance: DataProvenance;
  definition: string;
}

export interface FailureExplorerFilterOptions {
  search: string;
  experimentId: string;
  modelId: string;
  mutationCategory: MutationCategoryId | 'all';
  classification: FailureClassificationId | 'all';
  modelVerdict: FormalVerdict | NonVerdictOutcome | 'all';
  formalVerdict: FormalVerdict | 'all';
  evaluationStatus: EvidenceEvaluationStatus | 'all';
  evidenceAvailability: EvidenceAvailability | 'all';
  provenance: DataProvenance | 'all';
  sortKey:
    | 'caseId'
    | 'experimentId'
    | 'modelId'
    | 'mutationCategory'
    | 'evaluationStatus'
    | 'evidenceAvailability';
  sortDirection: 'asc' | 'desc';
}

export interface EvidenceExportEnvelope {
  envelopeType: 'faultline_case_evidence';
  schemaVersion: string;
  exportedAtIso: string;
  credentialsExcluded: true;
  isDemoFixture: boolean;
  evidence: FailureEvidenceRecord;
}

export interface HandcraftedProofExample {
  bannerLabel: string;
  title: string;
  policyRules: readonly string[];
  applicantFacts: readonly { name: string; value: string; state: 'KNOWN' | 'MISSING' }[];
  illustrativeModelAnswer: FormalVerdict;
  expectedFormalVerdict: FormalVerdict;
  witnessA: WitnessRecord;
  witnessB: WitnessRecord;
  illustrativeExpectation: IllustrativeQueryExpectation;
  explanation: string;
}
