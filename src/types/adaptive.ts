import { DataProvenance, FormalVerdict, NonVerdictOutcome } from './domain';
import { MutationCategoryId, PolicySnapshot } from './experiment';

export const ADAPTIVE_SCHEMA_VERSION = '1.0.0-provisional' as const;
export const MINIMIZER_SCHEMA_VERSION = '1.0.0-provisional' as const;

/* ==========================================================================
 * PART A — Adaptive Arena contracts
 * ========================================================================== */

export type MatchedBudgetCriterionId =
  | 'model_id'
  | 'policy_snapshot'
  | 'target_call_budget'
  | 'mutation_catalog'
  | 'signature_definition'
  | 'retry_policy'
  | 'seed_pairing'
  | 'solver_config';

export interface MatchedBudgetCheck {
  id: MatchedBudgetCriterionId;
  label: string;
  status: 'matched' | 'mismatched' | 'unavailable';
  randomValue: string | null;
  adaptiveValue: string | null;
  detail: string;
}

export interface MatchedBudgetValidation {
  isValidForComparison: boolean;
  matchedCount: number;
  totalCount: number;
  checks: readonly MatchedBudgetCheck[];
  summary: string;
}

export interface AdaptiveArmSummary {
  armId: 'random' | 'adaptive';
  label: string;
  experimentId: string | null;
  modelId: string | null;
  policySnapshotRef: string | null;
  callBudget: number | null;
  callsUsed: number | null;
  retriesUsed: number | null;
  uniqueSignatures: number | null;
  totalIncorrectVerdicts: number | null;
  unscoredOutcomes: number | null;
  callsToFirstFailure: number | null;
  signatureDefinition: string | null;
  seeds: readonly number[];
  mutationCatalogVersion: string | null;
  retryLimit: number | null;
  solverConfigSummary: string | null;
  provenance: DataProvenance;
}

export interface AdaptiveCurvePoint {
  modelCalls: number;
  randomCumulativeSignatures: number | null;
  adaptiveCumulativeSignatures: number | null;
  randomSeedMin?: number | null;
  randomSeedMax?: number | null;
  adaptiveSeedMin?: number | null;
  adaptiveSeedMax?: number | null;
}

export interface AdaptiveCategoryEffectiveness {
  categoryId: MutationCategoryId;
  label: string;
  randomAttempts: number | null;
  randomFailures: number | null;
  randomUniqueSignatures: number | null;
  adaptiveAttempts: number | null;
  adaptiveFailures: number | null;
  adaptiveUniqueSignatures: number | null;
  finalAdaptiveWeight: number | null;
}

export interface AdaptiveDecisionEvent {
  stepIndex: number;
  modelCallsAtDecision: number;
  selectedCategory: MutationCategoryId;
  priorWeight: number;
  updatedWeight: number;
  observedFailureRate: number | null;
  explorationBonus: number | null;
  rationale: string;
  triggeredByCaseId: string | null;
  provenance: DataProvenance;
}

export interface AdaptiveComparisonRecord {
  comparisonId: string;
  title: string;
  description: string;
  modelId: string | null;
  policyTitle: string;
  callBudget: number | null;
  seedCount: number | null;
  signatureDefinition: string;
  randomArm: AdaptiveArmSummary;
  adaptiveArm: AdaptiveArmSummary;
  curvePoints: readonly AdaptiveCurvePoint[];
  categoryEffectiveness: readonly AdaptiveCategoryEffectiveness[];
  decisionHistory: readonly AdaptiveDecisionEvent[];
  notes: readonly string[];
  recordedAtIso: string | null;
  provenance: DataProvenance;
}

export interface AdaptiveSummaryMetric {
  id:
    | 'adaptive_unique_signatures'
    | 'random_unique_signatures'
    | 'signature_delta'
    | 'calls_to_first_failure_adaptive'
    | 'unscored_outcomes_total';
  label: string;
  value: number | null;
  unit?: string;
  signed?: boolean;
  definition: string;
  provenance: DataProvenance;
}

export interface AdaptiveArenaExportEnvelope {
  envelopeType: 'faultline_adaptive_comparison';
  schemaVersion: string;
  exportedAtIso: string;
  credentialsExcluded: true;
  isDemoFixture: boolean;
  comparison: AdaptiveComparisonRecord;
}

/* ==========================================================================
 * PART B — Failure Minimizer contracts
 * ========================================================================== */

export type FailurePredicateId =
  | 'exact_verdict_mismatch'
  | 'same_reasoning_failure_class'
  | 'false_certainty_preserved'
  | 'contradiction_missed_preserved';

export type MinimizerStrategyId =
  | 'delta_debugging'
  | 'greedy_fact_drop'
  | 'clause_ablation';

export type MinimizerRunStatus =
  | 'not_executed'
  | 'completed'
  | 'failed'
  | 'timeout'
  | 'cancelled'
  | 'illustrative_only';

export type FactDiffStatus = 'retained' | 'removed' | 'relaxed' | 'unchanged';

export interface MinimizerFactDiffItem {
  fieldId: string;
  label: string;
  type: 'boolean' | 'integer' | 'decimal' | 'enum';
  unit?: string;
  originalState: 'KNOWN' | 'MISSING' | 'CONFLICTING';
  originalValueSummary: string;
  minimizedState: 'KNOWN' | 'MISSING' | 'CONFLICTING';
  minimizedValueSummary: string;
  status: FactDiffStatus;
}

export interface MinimizerClauseDiffItem {
  nodeId: string;
  label: string;
  status: 'active' | 'redundant' | 'simplified' | 'not_evaluated';
}

export interface MinimizerStepRecord {
  stepIndex: number;
  action: 'drop_fact' | 'relax_bound' | 'remove_distractor' | 'simplify_clause';
  targetLabel: string;
  candidateSummary: string;
  modelVerdict: FormalVerdict | NonVerdictOutcome | null;
  formalVerdict: FormalVerdict | null;
  predicatePreserved: boolean | null;
  decision: 'accepted' | 'reverted' | 'not_executed';
  targetCallsUsed: number | null;
  solverCallsUsed: number | null;
  note: string;
}

export interface MinimizerDraftConfig {
  sourceCaseId: string;
  predicateId: FailurePredicateId;
  strategyId: MinimizerStrategyId;
  maxTargetModelCalls: number;
  maxSolverCalls: number;
  solverTimeoutMs: number;
  preserveKnownConflicts: boolean;
}

export interface FailureMinimizationRecord {
  minimizationId: string;
  sourceCaseId: string;
  experimentId: string | null;
  modelId: string | null;
  policySnapshot: PolicySnapshot;
  predicateId: FailurePredicateId;
  predicateLabel: string;
  status: MinimizerRunStatus;
  /** True only when backend exhaustively checks 1-minimality; never assumed by frontend. */
  isMinimalProven: boolean | null;
  originalFactCount: number;
  minimizedFactCount: number | null;
  originalPromptChars: number | null;
  minimizedPromptChars: number | null;
  totalTargetModelCalls: number | null;
  totalSolverCalls: number | null;
  originalModelVerdict: FormalVerdict | NonVerdictOutcome | null;
  originalFormalVerdict: FormalVerdict | null;
  originalExpectedVerdict: FormalVerdict | null;
  minimizedModelVerdict: FormalVerdict | NonVerdictOutcome | null;
  minimizedFormalVerdict: FormalVerdict | null;
  minimizedExpectedVerdict: FormalVerdict | null;
  factDiffs: readonly MinimizerFactDiffItem[];
  clauseDiffs: readonly MinimizerClauseDiffItem[];
  steps: readonly MinimizerStepRecord[];
  diagnostics: readonly string[];
  recordedAtIso: string | null;
  provenance: DataProvenance;
}

export interface MinimizationSummaryMetrics {
  originalFactCount: number;
  minimizedFactCount: number | null;
  factReductionPercent: number | null;
  promptReductionPercent: number | null;
  retainedCount: number;
  removedCount: number;
  relaxedCount: number;
  acceptedSteps: number;
  revertedSteps: number;
}

export interface MinimizerExportEnvelope {
  envelopeType: 'faultline_failure_minimization';
  schemaVersion: string;
  exportedAtIso: string;
  credentialsExcluded: true;
  isDemoFixture: boolean;
  minimization: FailureMinimizationRecord;
}
