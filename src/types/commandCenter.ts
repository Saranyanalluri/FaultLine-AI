import { DataProvenance, FormalVerdict, NonVerdictOutcome } from './domain';

export type FailureCategoryId =
  | 'missing_information'
  | 'contradictory_facts'
  | 'boundary_conditions'
  | 'logical_negation'
  | 'nested_conditions'
  | 'exceptions'
  | 'and_or_confusion'
  | 'irrelevant_information'
  | 'rule_precedence'
  | 'paraphrasing';

export const FAILURE_CATEGORY_LABELS: Record<FailureCategoryId, string> = {
  missing_information: 'Missing information',
  contradictory_facts: 'Contradictory facts',
  boundary_conditions: 'Boundary conditions',
  logical_negation: 'Logical negation',
  nested_conditions: 'Nested conditions',
  exceptions: 'Exceptions',
  and_or_confusion: 'AND/OR confusion',
  irrelevant_information: 'Irrelevant information',
  rule_precedence: 'Rule precedence',
  paraphrasing: 'Paraphrasing',
};

export interface MetricDatum {
  id:
    | 'cases_evaluated'
    | 'reasoning_break_rate'
    | 'false_certainty_rate'
    | 'unique_failure_signatures'
    | 'correction_success_rate'
    | 'transfer_improvement';
  label: string;
  /** Numeric value; null means unavailable and must never be coerced to 0. */
  value: number | null;
  unit: string;
  decimals: number;
  numerator: number | null;
  denominator: number | null;
  denominatorLabel?: string;
  secondaryLabel?: string;
  secondaryValue?: number | null;
  definition: string;
  provenance: DataProvenance;
  experimentId: string | null;
  signed?: boolean;
}

export interface FailureCategoryDatum {
  id: FailureCategoryId;
  label: string;
  failureCount: number;
  evaluatedCount: number | null;
  description: string;
}

export interface FailureDistribution {
  exclusive: boolean;
  exclusivityNote: string;
  provenance: DataProvenance;
  items: readonly FailureCategoryDatum[];
}

export interface VerdictPerformanceDatum {
  verdict: FormalVerdict;
  correctCount: number;
  incorrectCount: number;
  unscoredCount: number;
  totalCases: number;
}

export interface VerdictPerformanceSummary {
  provenance: DataProvenance;
  items: readonly VerdictPerformanceDatum[];
}

export interface DiscoveryCurvePoint {
  modelCalls: number;
  randomCumulativeSignatures: number;
  adaptiveCumulativeSignatures: number;
}

export interface DiscoveryComparison {
  modelId: string;
  callBudget: number;
  seedCount: number | null;
  signatureDefinition: string;
  provenance: DataProvenance;
  points: readonly DiscoveryCurvePoint[];
}

export interface CohortMetricDatum {
  id:
    | 'original_failure_cohort'
    | 'simple_retry'
    | 'verified_correction'
    | 'held_out_baseline'
    | 'held_out_guided';
  label: string;
  population: 'correction_cohort' | 'held_out_transfer';
  correctCount: number | null;
  totalCount: number | null;
  accuracyPercent: number | null;
  deltaFromBaselinePp: number | null;
  deltaLabel?: string;
  note: string;
}

export interface CorrectionTransferSummary {
  correctionPopulationNote: string;
  transferPopulationNote: string;
  correctionCohort: readonly CohortMetricDatum[];
  heldOutTransfer: readonly CohortMetricDatum[];
  provenance: DataProvenance;
}

export type FailureEvaluationStatus =
  | 'scored_mismatch'
  | 'unscored_error'
  | 'illustrative_not_executed';

export interface RecentFailureRecord {
  caseId: string;
  model: string;
  failureCategoryId: FailureCategoryId;
  failureCategoryLabel: string;
  modelVerdict: FormalVerdict | NonVerdictOutcome;
  formalVerdict: FormalVerdict;
  evaluationStatus: FailureEvaluationStatus;
  verificationLabel: string;
  provenance: DataProvenance;
  recordedAtIso: string;
  policyTitle: string;
  summary: string;
}

export interface ExperimentMetadata {
  id: string;
  name: string;
  domain: string;
  modelId: string | null;
  provenance: DataProvenance;
  status: 'unavailable' | 'demo_fixture' | 'completed' | 'pending' | 'failed';
  createdAtIso: string | null;
  note: string;
}

export type SystemCapabilityStatus =
  | 'available'
  | 'unavailable'
  | 'disconnected'
  | 'unverified';

export interface SystemCapabilityItem {
  id:
    | 'frontend_runtime'
    | 'fastapi_backend'
    | 'z3_engine'
    | 'model_provider'
    | 'experiment_storage'
    | 'dataset_availability';
  label: string;
  status: SystemCapabilityStatus;
  detail: string;
}

export interface ReasoningWitness {
  label: string;
  facts: readonly { name: string; value: string }[];
  outcome: string;
  satisfied: boolean;
}

export interface ReasoningSpotlightExample {
  bannerLabel: string;
  title: string;
  policyRules: readonly string[];
  applicationFacts: readonly { name: string; value: string }[];
  illustrativeModelAnswer: FormalVerdict;
  expectedFormalVerdict: FormalVerdict;
  witnessA: ReasoningWitness;
  witnessB: ReasoningWitness;
  explanation: string;
}

export interface CommandCenterSummary {
  experiment: ExperimentMetadata | null;
  provenance: DataProvenance;
  dataOriginNotice: string;
  signatureDefinition: string;
  metrics: readonly MetricDatum[];
  failureDistribution: FailureDistribution | null;
  verdictPerformance: VerdictPerformanceSummary | null;
  discoveryComparison: DiscoveryComparison | null;
  correctionTransfer: CorrectionTransferSummary | null;
  recentFailures: readonly RecentFailureRecord[];
}

export type CommandCenterLoadState = 'idle' | 'loading' | 'ready' | 'error';

export type FailureSortKey =
  | 'caseId'
  | 'model'
  | 'failureCategoryLabel'
  | 'modelVerdict'
  | 'formalVerdict'
  | 'recordedAtIso';

export type SortDirection = 'asc' | 'desc';

export interface FailureFilterOptions {
  search: string;
  category: FailureCategoryId | 'all';
  verdict: FormalVerdict | 'all';
  sortKey: FailureSortKey;
  sortDirection: SortDirection;
}
