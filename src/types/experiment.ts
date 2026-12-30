import { DataProvenance, FormalVerdict, NonVerdictOutcome } from './domain';
import { PolicyDocument, ValidationReport } from './policy';

export const EXPERIMENT_SCHEMA_VERSION = '1.0.0-provisional' as const;

export const EXPERIMENT_LIMITS = {
  maxImportBytes: 512 * 1024, // 512 KiB
  maxCaseCount: 10000,
  maxCallBudget: 50000,
  maxDurationMinutes: 1440,
  maxTimeoutSeconds: 600,
  maxSolverTimeoutMs: 60000,
  maxTokensLimit: 32768,
  maxRetries: 10,
  maxConcurrency: 16,
  maxIndependentSeeds: 32,
  maxExplicitSeeds: 32,
  maxTags: 12,
  maxExpressionComplexity: 64,
  maxFactsPerCase: 32,
} as const;

export type ExperimentProvenance =
  | 'local_draft'
  | 'imported_unverified'
  | 'demo_fixture'
  | 'backend_verified';

export enum ExperimentLifecycleState {
  DRAFT = 'DRAFT',
  QUEUED = 'QUEUED',
  RUNNING = 'RUNNING',
  PAUSE_REQUESTED = 'PAUSE_REQUESTED',
  PAUSED = 'PAUSED',
  CANCEL_REQUESTED = 'CANCEL_REQUESTED',
  CANCELLED = 'CANCELLED',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
}

export type ProviderId =
  | 'ollama'
  | 'openai_compatible'
  | 'gemini_api'
  | 'custom_adapter';

export interface ProviderModelConfig {
  providerId: ProviderId;
  /** User-supplied model identifier; never assumed installed without backend confirmation. */
  modelId: string;
  temperature: number;
  maxOutputTokens: number;
  requestTimeoutSeconds: number;
  /** Optional integer seed; provider support varies and does not guarantee determinism. */
  seed: number | null;
}

export type ExperimentStrategyId =
  | 'fixed_suite'
  | 'random_testing'
  | 'adaptive_testing';

export interface AdaptiveStrategyParams {
  explorationWeight: number;
  minObservationsPerCategory: number;
  reweightIntervalCases: number;
}

export interface StrategyConfig {
  strategyId: ExperimentStrategyId;
  /** Enable matched-budget adaptive-vs-random comparison in future backend runs. */
  matchedBudgetComparison: boolean;
  adaptiveParams: AdaptiveStrategyParams;
}

export type MutationCategoryId =
  | 'missing_information'
  | 'contradictory_facts'
  | 'boundary_conditions'
  | 'logical_negation'
  | 'exceptions'
  | 'nested_conditions'
  | 'and_or_confusion'
  | 'irrelevant_information'
  | 'demographic_counterfactuals'
  | 'paraphrasing'
  | 'unit_conversion'
  | 'rule_precedence'
  | 'fact_ordering'
  | 'increasing_complexity';

export interface MutationCategoryConfig {
  categoryId: MutationCategoryId;
  enabled: boolean;
  /** Non-negative relative sampling weight (0 means enabled with zero sampling priority). */
  weight: number;
}

export type DuplicateHandlingMode = 'skip_duplicates' | 'allow_duplicates' | 'record_only';

export interface VerdictTargetDistribution {
  [FormalVerdict.ELIGIBLE]: number;
  [FormalVerdict.NOT_ELIGIBLE]: number;
  [FormalVerdict.UNDETERMINABLE]: number;
  [FormalVerdict.CONTRADICTORY]: number;
}

export interface DatasetConfig {
  requestedCaseCount: number;
  generationSeed: number;
  independentSeedCount: number;
  /** Optional explicit comma-separated/array seed list; must be unique non-negative integers. */
  explicitSeeds: readonly number[];
  maxExpressionComplexity: number;
  maxFactsPerCase: number;
  duplicateHandling: DuplicateHandlingMode;
  verdictTargets: VerdictTargetDistribution;
  /** Held-out transfer dataset is kept conceptually separate from adaptive discovery data. */
  heldOutEnabled: boolean;
  heldOutCaseCount: number;
  heldOutSeed: number;
  heldOutDatasetLabel: string;
}

export interface ExecutionBudgetConfig {
  maxTargetModelCalls: number;
  maxGeneratedCases: number;
  maxDurationMinutes: number;
  perRequestTimeoutSeconds: number;
  maxRetries: number;
  /** Defaults conservatively to 1 for local CPU-based inference. */
  maxConcurrency: number;
  solverTimeoutMs: number;
  auxiliaryCallsEnabled: boolean;
  maxAuxiliaryCalls: number;
  totalBudgetNotes: string;
}

/**
 * Immutable snapshot of the selected policy captured at configuration time so
 * later Policy Studio edits do not silently mutate saved experiments.
 */
export interface PolicySnapshot {
  snapshotAtIso: string;
  snapshotSchemaVersion: string;
  policy: PolicyDocument;
}

export interface ExperimentConfig {
  schemaVersion: string;
  /** Client-generated draft ID; never presented as a backend-assigned experiment ID. */
  localDraftId: string;
  /** Always null until assigned/confirmed by the backend service. */
  backendExperimentId: string | null;
  name: string;
  description: string;
  researchObjective: string;
  tags: readonly string[];
  provenance: ExperimentProvenance;
  policySnapshot: PolicySnapshot | null;
  modelConfig: ProviderModelConfig;
  strategy: StrategyConfig;
  mutationCategories: readonly MutationCategoryConfig[];
  dataset: DatasetConfig;
  budget: ExecutionBudgetConfig;
  updatedAtIso: string;
}

export type ExperimentValidationSeverity =
  | 'error'
  | 'warning'
  | 'missing_backend'
  | 'unverified_provider';

export interface ExperimentValidationIssue {
  severity: ExperimentValidationSeverity;
  code: string;
  message: string;
  fieldSection:
    | 'identity'
    | 'policy'
    | 'model'
    | 'strategy'
    | 'mutations'
    | 'dataset'
    | 'budget'
    | 'backend';
  targetField?: string;
  suggestion?: string;
}

export interface ExperimentValidationReport {
  configStructurallyValid: boolean;
  readyToExecute: boolean;
  errorCount: number;
  warningCount: number;
  missingBackendCount: number;
  unverifiedProviderCount: number;
  issues: readonly ExperimentValidationIssue[];
}

export type ReadinessStatus =
  | 'passed'
  | 'failed'
  | 'unavailable'
  | 'unverified'
  | 'warning';

export interface ExecutionReadinessItem {
  id:
    | 'policy_structure'
    | 'experiment_config'
    | 'fastapi_backend'
    | 'model_provider'
    | 'z3_oracle'
    | 'experiment_storage'
    | 'execution_strategy';
  label: string;
  status: ReadinessStatus;
  detail: string;
}

export interface NormalizedMutationWeight {
  categoryId: MutationCategoryId;
  enabled: boolean;
  rawWeight: number;
  proportionPercent: number;
}

export interface BudgetSummaryMetrics {
  requestedCaseCount: number;
  callsPerCaseWorstCase: number;
  worstCaseCallsForRequestedCases: number;
  maxTargetModelCalls: number;
  effectiveTargetCallCeiling: number;
  maxGeneratedCases: number;
  maxRetriesPerCase: number;
  potentialRetryCallsCeiling: number;
  maxAuxiliaryCalls: number;
  enabledCategoryCount: number;
  positiveWeightCategoryCount: number;
  zeroWeightEnabledCategoryCount: number;
  seedCount: number;
  strategyId: ExperimentStrategyId;
  matchedBudgetComparison: boolean;
  comparisonArmBudgetCalls: number | null;
  comparisonCombinedMaxCalls: number | null;
  maxDurationMinutes: number;
  maxConcurrency: number;
  perRequestTimeoutSeconds: number;
  solverTimeoutMs: number;
}

export type CaseQueueStatus =
  | 'queued'
  | 'running'
  | 'scored'
  | 'retry_scheduled'
  | 'unscored'
  | 'failed';

export type CaseEvaluationStatus =
  | 'match'
  | 'mismatch'
  | 'unscored'
  | 'pending'
  | 'illustrative_not_executed';

export interface ExperimentCaseRecord {
  caseId: string;
  mutationCategory: MutationCategoryId;
  status: CaseQueueStatus;
  modelVerdict: FormalVerdict | NonVerdictOutcome | null;
  formalVerdict: FormalVerdict | null;
  evaluationStatus: CaseEvaluationStatus;
  targetModelCalls: number | null;
  retryCount: number | null;
  provenance: DataProvenance;
  applicantFactsSummary: readonly { fieldId: string; state: string; valueSummary: string }[];
  policySnapshotTitle: string;
  promptPreview: string | null;
  modelResponseText: string | null;
  executionMetadata: {
    providerId: string | null;
    modelId: string | null;
    recordedAtIso: string | null;
    solverStatus: string | null;
  };
  linkedFailureCaseId?: string;
}

export type ExperimentEventSeverity = 'info' | 'warning' | 'error' | 'success';

export type ExperimentEventType =
  | 'experiment_queued'
  | 'experiment_started'
  | 'case_generated'
  | 'model_request_started'
  | 'model_response_received'
  | 'solver_verification_completed'
  | 'case_scored'
  | 'retry_scheduled'
  | 'budget_exhausted'
  | 'cancellation_requested'
  | 'experiment_completed'
  | 'execution_error';

export interface ExperimentEventRecord {
  eventId: string;
  timestampIso: string;
  severity: ExperimentEventSeverity;
  eventType: ExperimentEventType;
  /** Rendered strictly as plain untrusted text; never interpreted as HTML. */
  message: string;
  caseId: string | null;
  provenance: DataProvenance;
}

export interface ExecutionMonitorSnapshot {
  experimentId: string | null;
  lifecycleState: ExperimentLifecycleState;
  startedAtIso: string | null;
  endedAtIso: string | null;
  generatedCaseCount: number | null;
  targetModelCalls: number | null;
  auxiliaryModelCalls: number | null;
  solverInvocations: number | null;
  scoredCaseCount: number | null;
  incorrectVerdictCount: number | null;
  unscoredOutcomeCount: number | null;
  retryCount: number | null;
  remainingCallBudget: number | null;
  elapsedSeconds: number | null;
  provenance: DataProvenance;
  supportsPauseResume: boolean | null;
}

export interface DemoExperimentRunFixture {
  id: string;
  title: string;
  description: string;
  provenance: DataProvenance.DEMO_FIXTURE;
  monitor: ExecutionMonitorSnapshot;
  cases: readonly ExperimentCaseRecord[];
  events: readonly ExperimentEventRecord[];
  playbackSteps?: readonly {
    label: string;
    monitor: ExecutionMonitorSnapshot;
    visibleCaseCount: number;
    visibleEventCount: number;
  }[];
}

export interface ExperimentExportEnvelope {
  envelopeType: 'faultline_experiment_config';
  schemaVersion: string;
  exportedAtIso: string;
  /** Credentials and API keys are always excluded from exported envelopes. */
  credentialsExcluded: true;
  config: ExperimentConfig;
}

/** Provisional FastAPI backend contracts (proposed; not implemented yet). */
export type InferenceOperation = 'minimization' | 'correction' | 'fairness';

export interface InferenceCapability {
  mode: 'unavailable' | 'mock' | 'approved_manifest';
  reason: string;
  requestTimeoutMs?: number;
  solverTimeoutMs?: number;
}

export interface ProviderDescriptor {
  providerId: ProviderId;
  label: string;
  connected: boolean;
  supportsSeed: boolean;
  supportsPauseResume: boolean;
  executionCapabilities?: Partial<Record<InferenceOperation, InferenceCapability>>;
  message?: string;
}

export interface ProviderModelDescriptor {
  modelId: string;
  providerId: ProviderId;
  installed: boolean;
  loaded: boolean;
}

export interface RemoteExperimentValidationResponse {
  valid: boolean;
  configValidation: ExperimentValidationReport;
  policyValidation?: ValidationReport;
}

export interface ExperimentCreateRequest {
  schemaVersion: string;
  config: ExperimentConfig;
}

export interface ExperimentCreateResponse {
  experimentId: string;
  lifecycleState: ExperimentLifecycleState;
  createdAtIso: string;
}

export interface ExperimentLifecycleActionResponse {
  experimentId: string;
  lifecycleState: ExperimentLifecycleState;
  message: string;
}
