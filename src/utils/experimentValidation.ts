import {
  BackendConnectionStatus,
  EXPERIMENT_LIMITS,
  EXPERIMENT_SCHEMA_VERSION,
  ExperimentConfig,
  ExperimentValidationIssue,
  ExperimentValidationReport,
  ExecutionReadinessItem,
  FormalVerdict,
  SystemCapabilityItem,
} from '../types';
import {
  computeBudgetSummary,
  computeNormalizedMutationWeights,
} from './experimentBudget';
import { checkMutationCategoryCompatibility } from './experimentCatalog';
import { validatePolicyStructure } from './policyValidation';

const VERDICT_KEYS: readonly FormalVerdict[] = [
  FormalVerdict.ELIGIBLE,
  FormalVerdict.NOT_ELIGIBLE,
  FormalVerdict.UNDETERMINABLE,
  FormalVerdict.CONTRADICTORY,
];

export interface ValidationContext {
  backendStatus: BackendConnectionStatus;
  systemCapabilities?: readonly SystemCapabilityItem[];
}

export function validateExperimentConfig(
  config: ExperimentConfig,
  context: ValidationContext = { backendStatus: BackendConnectionStatus.NOT_CONNECTED },
): ExperimentValidationReport {
  const issues: ExperimentValidationIssue[] = [];

  if (config.schemaVersion !== EXPERIMENT_SCHEMA_VERSION) {
    issues.push({
      severity: 'error',
      code: 'EXPERIMENT_SCHEMA_UNSUPPORTED',
      message: `Unsupported configuration schema version "${config.schemaVersion}". Expected "${EXPERIMENT_SCHEMA_VERSION}".`,
      fieldSection: 'identity',
      targetField: 'schemaVersion',
    });
  }

  if (!config.name.trim()) {
    issues.push({
      severity: 'error',
      code: 'EXPERIMENT_NAME_MISSING',
      message: 'Experiment name is required.',
      fieldSection: 'identity',
      targetField: 'name',
      suggestion: 'Provide a concise descriptive name for this experiment draft.',
    });
  }

  // Policy selection and structural check
  let policyValid = false;
  if (!config.policySnapshot) {
    issues.push({
      severity: 'error',
      code: 'POLICY_MISSING',
      message: 'Select a policy template or structurally valid local policy draft.',
      fieldSection: 'policy',
      targetField: 'policySnapshot',
    });
  } else {
    const policyReport = validatePolicyStructure(config.policySnapshot.policy);
    policyValid = policyReport.valid;
    if (!policyReport.valid) {
      issues.push({
        severity: 'error',
        code: 'POLICY_INVALID',
        message: `Selected policy snapshot has ${policyReport.errorCount} structural error(s).`,
        fieldSection: 'policy',
        targetField: 'policySnapshot',
        suggestion: 'Fix the policy in Policy Studio or select a valid bundled template.',
      });
    }
  }

  // Model configuration
  if (!config.modelConfig.providerId.trim()) {
    issues.push({
      severity: 'error',
      code: 'PROVIDER_ID_MISSING',
      message: 'Target provider identifier is required.',
      fieldSection: 'model',
      targetField: 'providerId',
    });
  }

  if (!config.modelConfig.modelId.trim()) {
    issues.push({
      severity: 'error',
      code: 'MODEL_ID_MISSING',
      message: 'Target model identifier is required.',
      fieldSection: 'model',
      targetField: 'modelId',
      suggestion: 'Specify an identifier such as llama3.2:3b or qwen2.5:3b.',
    });
  }

  if (
    !Number.isFinite(config.modelConfig.temperature) ||
    config.modelConfig.temperature < 0 ||
    config.modelConfig.temperature > 2
  ) {
    issues.push({
      severity: 'error',
      code: 'TEMPERATURE_INVALID',
      message: 'Temperature must be a finite number between 0.0 and 2.0.',
      fieldSection: 'model',
      targetField: 'temperature',
    });
  }

  if (
    !Number.isInteger(config.modelConfig.maxOutputTokens) ||
    config.modelConfig.maxOutputTokens < 16 ||
    config.modelConfig.maxOutputTokens > EXPERIMENT_LIMITS.maxTokensLimit
  ) {
    issues.push({
      severity: 'error',
      code: 'MAX_TOKENS_INVALID',
      message: `Maximum output tokens must be an integer between 16 and ${EXPERIMENT_LIMITS.maxTokensLimit}.`,
      fieldSection: 'model',
      targetField: 'maxOutputTokens',
    });
  }

  if (
    !Number.isInteger(config.modelConfig.requestTimeoutSeconds) ||
    config.modelConfig.requestTimeoutSeconds < 1 ||
    config.modelConfig.requestTimeoutSeconds > EXPERIMENT_LIMITS.maxTimeoutSeconds
  ) {
    issues.push({
      severity: 'error',
      code: 'MODEL_TIMEOUT_INVALID',
      message: `Request timeout must be an integer between 1 and ${EXPERIMENT_LIMITS.maxTimeoutSeconds} seconds.`,
      fieldSection: 'model',
      targetField: 'requestTimeoutSeconds',
    });
  }

  if (
    config.modelConfig.seed !== null &&
    (!Number.isInteger(config.modelConfig.seed) || config.modelConfig.seed < 0)
  ) {
    issues.push({
      severity: 'error',
      code: 'MODEL_SEED_INVALID',
      message: 'Optional model seed must be a non-negative integer.',
      fieldSection: 'model',
      targetField: 'seed',
    });
  }

  // Mutation categories & weights
  const enabledCategories = config.mutationCategories.filter((cat) => cat.enabled);
  if (enabledCategories.length === 0) {
    issues.push({
      severity: 'error',
      code: 'MUTATIONS_EMPTY',
      message: 'Enable at least one mutation category.',
      fieldSection: 'mutations',
      targetField: 'mutationCategories',
    });
  }

  for (const cat of config.mutationCategories) {
    if (!Number.isFinite(cat.weight) || cat.weight < 0) {
      issues.push({
        severity: 'error',
        code: 'MUTATION_WEIGHT_INVALID',
        message: `Weight for mutation category "${cat.categoryId}" must be a non-negative finite number.`,
        fieldSection: 'mutations',
        targetField: `weight_${cat.categoryId}`,
      });
    }
    if (cat.enabled && policyValid && config.policySnapshot) {
      const compat = checkMutationCategoryCompatibility(cat.categoryId, config.policySnapshot.policy);
      if (compat.status === 'incompatible') {
        issues.push({
          severity: 'warning',
          code: 'MUTATION_POLICY_INCOMPATIBLE',
          message: `Enabled category "${cat.categoryId}" is incompatible with the selected policy: ${compat.reason}`,
          fieldSection: 'mutations',
          targetField: `cat_${cat.categoryId}`,
        });
      }
    }
  }

  const weightStats = computeNormalizedMutationWeights(config.mutationCategories);
  if (enabledCategories.length > 0 && weightStats.positiveCategoryCount === 0) {
    issues.push({
      severity: 'error',
      code: 'MUTATION_WEIGHT_ALL_ZERO',
      message: 'At least one enabled mutation category must have a positive sampling weight.',
      fieldSection: 'mutations',
      targetField: 'mutationCategories',
    });
  }

  // Dataset & seeds
  if (
    !Number.isInteger(config.dataset.requestedCaseCount) ||
    config.dataset.requestedCaseCount < 1 ||
    config.dataset.requestedCaseCount > EXPERIMENT_LIMITS.maxCaseCount
  ) {
    issues.push({
      severity: 'error',
      code: 'CASE_COUNT_INVALID',
      message: `Requested case count must be an integer between 1 and ${EXPERIMENT_LIMITS.maxCaseCount}.`,
      fieldSection: 'dataset',
      targetField: 'requestedCaseCount',
    });
  }

  if (!Number.isInteger(config.dataset.generationSeed) || config.dataset.generationSeed < 0) {
    issues.push({
      severity: 'error',
      code: 'GENERATION_SEED_INVALID',
      message: 'Dataset generation seed must be a non-negative integer.',
      fieldSection: 'dataset',
      targetField: 'generationSeed',
    });
  }

  if (
    !Number.isInteger(config.dataset.independentSeedCount) ||
    config.dataset.independentSeedCount < 1 ||
    config.dataset.independentSeedCount > EXPERIMENT_LIMITS.maxIndependentSeeds
  ) {
    issues.push({
      severity: 'error',
      code: 'SEED_COUNT_INVALID',
      message: `Independent seed count must be an integer between 1 and ${EXPERIMENT_LIMITS.maxIndependentSeeds}.`,
      fieldSection: 'dataset',
      targetField: 'independentSeedCount',
    });
  }

  if (config.dataset.explicitSeeds.length > EXPERIMENT_LIMITS.maxExplicitSeeds) {
    issues.push({
      severity: 'error',
      code: 'EXPLICIT_SEEDS_TOO_MANY',
      message: `Explicit seed list cannot exceed ${EXPERIMENT_LIMITS.maxExplicitSeeds} entries.`,
      fieldSection: 'dataset',
      targetField: 'explicitSeeds',
    });
  }

  const seenSeeds = new Set<number>();
  for (const seed of config.dataset.explicitSeeds) {
    if (!Number.isInteger(seed) || seed < 0) {
      issues.push({
        severity: 'error',
        code: 'EXPLICIT_SEED_INVALID',
        message: `Explicit seed "${String(seed)}" must be a non-negative integer.`,
        fieldSection: 'dataset',
        targetField: 'explicitSeeds',
      });
    } else if (seenSeeds.has(seed)) {
      issues.push({
        severity: 'error',
        code: 'EXPLICIT_SEED_DUPLICATE',
        message: `Duplicate explicit seed "${seed}" detected. Each seed must be unique.`,
        fieldSection: 'dataset',
        targetField: 'explicitSeeds',
      });
    } else {
      seenSeeds.add(seed);
    }
  }

  // Held-out separation check
  if (config.dataset.heldOutEnabled) {
    if (!Number.isInteger(config.dataset.heldOutCaseCount) || config.dataset.heldOutCaseCount < 1) {
      issues.push({
        severity: 'error',
        code: 'HELDOUT_CASE_COUNT_INVALID',
        message: 'Held-out dataset case count must be a positive integer.',
        fieldSection: 'dataset',
        targetField: 'heldOutCaseCount',
      });
    }
    if (!Number.isInteger(config.dataset.heldOutSeed) || config.dataset.heldOutSeed < 0) {
      issues.push({
        severity: 'error',
        code: 'HELDOUT_SEED_INVALID',
        message: 'Held-out dataset seed must be a non-negative integer.',
        fieldSection: 'dataset',
        targetField: 'heldOutSeed',
      });
    } else if (
      config.dataset.heldOutSeed === config.dataset.generationSeed ||
      seenSeeds.has(config.dataset.heldOutSeed)
    ) {
      issues.push({
        severity: 'error',
        code: 'HELDOUT_SEED_OVERLAP',
        message:
          'Held-out transfer dataset seed must differ from discovery generation seed(s) to preserve population separation.',
        fieldSection: 'dataset',
        targetField: 'heldOutSeed',
      });
    }
  }

  // Verdict target distribution
  let targetSum = 0;
  let invalidTarget = false;
  for (const key of VERDICT_KEYS) {
    const val = config.dataset.verdictTargets[key];
    if (!Number.isFinite(val) || val < 0 || val > 100) {
      invalidTarget = true;
      issues.push({
        severity: 'error',
        code: 'VERDICT_TARGET_INVALID',
        message: `Verdict target percentage for ${key} must be between 0 and 100.`,
        fieldSection: 'dataset',
        targetField: `target_${key}`,
      });
    } else {
      targetSum += val;
    }
  }
  if (!invalidTarget && Math.abs(targetSum - 100) > 0.01) {
    issues.push({
      severity: 'error',
      code: 'VERDICT_TARGET_SUM_INVALID',
      message: `Verdict target distribution must sum to 100% (currently ${targetSum.toFixed(1)}%).`,
      fieldSection: 'dataset',
      targetField: 'verdictTargets',
      suggestion: 'Adjust requested percentages so they total exactly 100%.',
    });
  }

  // Budget & concurrency
  if (
    !Number.isInteger(config.budget.maxTargetModelCalls) ||
    config.budget.maxTargetModelCalls < 1 ||
    config.budget.maxTargetModelCalls > EXPERIMENT_LIMITS.maxCallBudget
  ) {
    issues.push({
      severity: 'error',
      code: 'CALL_BUDGET_INVALID',
      message: `Maximum target model calls must be an integer between 1 and ${EXPERIMENT_LIMITS.maxCallBudget}.`,
      fieldSection: 'budget',
      targetField: 'maxTargetModelCalls',
    });
  }

  if (
    !Number.isInteger(config.budget.maxGeneratedCases) ||
    config.budget.maxGeneratedCases < 1 ||
    config.budget.maxGeneratedCases > EXPERIMENT_LIMITS.maxCaseCount
  ) {
    issues.push({
      severity: 'error',
      code: 'MAX_GENERATED_CASES_INVALID',
      message: `Maximum generated cases must be an integer between 1 and ${EXPERIMENT_LIMITS.maxCaseCount}.`,
      fieldSection: 'budget',
      targetField: 'maxGeneratedCases',
    });
  } else if (config.budget.maxGeneratedCases < config.dataset.requestedCaseCount) {
    issues.push({
      severity: 'error',
      code: 'MAX_GENERATED_BELOW_REQUESTED',
      message: 'Maximum generated cases cannot be lower than requested case count.',
      fieldSection: 'budget',
      targetField: 'maxGeneratedCases',
    });
  }

  if (
    !Number.isInteger(config.budget.maxDurationMinutes) ||
    config.budget.maxDurationMinutes < 1 ||
    config.budget.maxDurationMinutes > EXPERIMENT_LIMITS.maxDurationMinutes
  ) {
    issues.push({
      severity: 'error',
      code: 'DURATION_INVALID',
      message: `Maximum duration must be between 1 and ${EXPERIMENT_LIMITS.maxDurationMinutes} minutes.`,
      fieldSection: 'budget',
      targetField: 'maxDurationMinutes',
    });
  }

  if (
    !Number.isInteger(config.budget.perRequestTimeoutSeconds) ||
    config.budget.perRequestTimeoutSeconds < 1 ||
    config.budget.perRequestTimeoutSeconds > EXPERIMENT_LIMITS.maxTimeoutSeconds
  ) {
    issues.push({
      severity: 'error',
      code: 'REQUEST_TIMEOUT_INVALID',
      message: `Per-request timeout must be between 1 and ${EXPERIMENT_LIMITS.maxTimeoutSeconds} seconds.`,
      fieldSection: 'budget',
      targetField: 'perRequestTimeoutSeconds',
    });
  }

  if (
    !Number.isInteger(config.budget.maxRetries) ||
    config.budget.maxRetries < 0 ||
    config.budget.maxRetries > EXPERIMENT_LIMITS.maxRetries
  ) {
    issues.push({
      severity: 'error',
      code: 'RETRY_LIMIT_INVALID',
      message: `Maximum retry attempts must be an integer between 0 and ${EXPERIMENT_LIMITS.maxRetries}.`,
      fieldSection: 'budget',
      targetField: 'maxRetries',
    });
  }

  if (
    !Number.isInteger(config.budget.maxConcurrency) ||
    config.budget.maxConcurrency < 1 ||
    config.budget.maxConcurrency > EXPERIMENT_LIMITS.maxConcurrency
  ) {
    issues.push({
      severity: 'error',
      code: 'CONCURRENCY_INVALID',
      message: `Maximum concurrency must be an integer between 1 and ${EXPERIMENT_LIMITS.maxConcurrency}.`,
      fieldSection: 'budget',
      targetField: 'maxConcurrency',
    });
  } else if (config.budget.maxConcurrency > 1 && config.modelConfig.providerId === 'ollama') {
    issues.push({
      severity: 'warning',
      code: 'CONCURRENCY_LOCAL_WARNING',
      message:
        'Concurrency above 1 can increase memory contention on local CPU-based Ollama inference.',
      fieldSection: 'budget',
      targetField: 'maxConcurrency',
    });
  }

  if (
    !Number.isInteger(config.budget.solverTimeoutMs) ||
    config.budget.solverTimeoutMs < 100 ||
    config.budget.solverTimeoutMs > EXPERIMENT_LIMITS.maxSolverTimeoutMs
  ) {
    issues.push({
      severity: 'error',
      code: 'SOLVER_TIMEOUT_INVALID',
      message: `Solver timeout must be an integer between 100 and ${EXPERIMENT_LIMITS.maxSolverTimeoutMs} ms.`,
      fieldSection: 'budget',
      targetField: 'solverTimeoutMs',
    });
  }

  const budgetSummary = computeBudgetSummary(config);
  if (budgetSummary.maxTargetModelCalls < config.dataset.requestedCaseCount) {
    issues.push({
      severity: 'error',
      code: 'CALL_BUDGET_BELOW_REQUESTED',
      message:
        'Maximum target model calls cannot be less than requested case count (each case needs at least 1 call).',
      fieldSection: 'budget',
      targetField: 'maxTargetModelCalls',
    });
  } else if (budgetSummary.maxTargetModelCalls < budgetSummary.worstCaseCallsForRequestedCases) {
    issues.push({
      severity: 'warning',
      code: 'CALL_BUDGET_BELOW_RETRY_WORST_CASE',
      message: `Call budget (${budgetSummary.maxTargetModelCalls}) is below worst-case calls with retries (${budgetSummary.worstCaseCallsForRequestedCases}). Retries may exhaust the budget before all cases complete.`,
      fieldSection: 'budget',
      targetField: 'maxTargetModelCalls',
    });
  }

  // Matched-budget comparison validation
  if (
    config.strategy.matchedBudgetComparison &&
    config.strategy.strategyId === 'fixed_suite'
  ) {
    issues.push({
      severity: 'error',
      code: 'COMPARISON_REQUIRES_DYNAMIC_STRATEGY',
      message:
        'Matched-budget adaptive-vs-random comparison requires selecting Adaptive Testing or Random Testing.',
      fieldSection: 'strategy',
      targetField: 'matchedBudgetComparison',
    });
  }

  if (config.strategy.strategyId === 'adaptive_testing') {
    issues.push({
      severity: 'missing_backend',
      code: 'ADAPTIVE_ENGINE_UNAVAILABLE',
      message:
        'Adaptive failure-guided testing requires the future Python backend search scheduler.',
      fieldSection: 'backend',
    });
  }

  // Backend & provider honest capability states
  const backendConnected = context.backendStatus === BackendConnectionStatus.CONNECTED;
  if (!backendConnected) {
    issues.push({
      severity: 'missing_backend',
      code: 'BACKEND_DISCONNECTED',
      message:
        'FastAPI execution backend is not connected. Experiments cannot be submitted or run.',
      fieldSection: 'backend',
    });
    issues.push({
      severity: 'missing_backend',
      code: 'Z3_ORACLE_UNAVAILABLE',
      message: 'Z3 SMT solver verification is unavailable while backend is disconnected.',
      fieldSection: 'backend',
    });
    issues.push({
      severity: 'missing_backend',
      code: 'STORAGE_UNAVAILABLE',
      message: 'Backend experiment storage is unavailable; drafts persist locally in browser only.',
      fieldSection: 'backend',
    });
  }

  const providerCap = context.systemCapabilities?.find((c) => c.id === 'model_provider');
  if (!providerCap || providerCap.status !== 'available') {
    issues.push({
      severity: 'unverified_provider',
      code: 'PROVIDER_UNVERIFIED',
      message: `Target provider "${config.modelConfig.providerId}" and model "${config.modelConfig.modelId || 'unset'}" are unverified. Availability is not confirmed.`,
      fieldSection: 'model',
    });
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const missingBackendCount = issues.filter((i) => i.severity === 'missing_backend').length;
  const unverifiedProviderCount = issues.filter((i) => i.severity === 'unverified_provider').length;

  return {
    configStructurallyValid: errorCount === 0,
    readyToExecute:
      errorCount === 0 && missingBackendCount === 0 && unverifiedProviderCount === 0,
    errorCount,
    warningCount,
    missingBackendCount,
    unverifiedProviderCount,
    issues,
  };
}

export function buildExecutionReadiness(
  config: ExperimentConfig,
  validation: ExperimentValidationReport,
  context: ValidationContext,
): ExecutionReadinessItem[] {
  const policyOk = config.policySnapshot
    ? validatePolicyStructure(config.policySnapshot.policy).valid
    : false;
  const backendConnected = context.backendStatus === BackendConnectionStatus.CONNECTED;
  const z3Cap = context.systemCapabilities?.find((c) => c.id === 'z3_engine');
  const providerCap = context.systemCapabilities?.find((c) => c.id === 'model_provider');
  const storageCap = context.systemCapabilities?.find((c) => c.id === 'experiment_storage');

  return [
    {
      id: 'policy_structure',
      label: 'Policy structure',
      status: policyOk ? 'passed' : 'failed',
      detail: policyOk
        ? `Snapshot "${config.policySnapshot?.policy.policyId}" passed structural checks (not Z3-verified).`
        : 'Select a structurally valid policy snapshot.',
    },
    {
      id: 'experiment_config',
      label: 'Experiment configuration',
      status: validation.configStructurallyValid ? 'passed' : 'failed',
      detail: validation.configStructurallyValid
        ? 'All local configuration fields passed deterministic validation.'
        : `${validation.errorCount} configuration error(s) must be resolved.`,
    },
    {
      id: 'fastapi_backend',
      label: 'FastAPI backend',
      status: backendConnected ? 'passed' : 'unavailable',
      detail: backendConnected
        ? 'Health endpoint responded.'
        : 'Not connected — operating in frontend preview.',
    },
    {
      id: 'model_provider',
      label: 'Model provider',
      status: providerCap?.status === 'available' ? 'passed' : 'unverified',
      detail:
        providerCap?.status === 'available'
          ? 'Provider adapter confirmed available.'
          : `${config.modelConfig.providerId} / ${config.modelConfig.modelId || 'unset'} not confirmed installed or reachable.`,
    },
    {
      id: 'z3_oracle',
      label: 'Z3 oracle',
      status: z3Cap?.status === 'available' ? 'passed' : 'unverified',
      detail:
        z3Cap?.status === 'available'
          ? 'Z3 solver service confirmed available.'
          : 'Unavailable until verified by the Python backend.',
    },
    {
      id: 'experiment_storage',
      label: 'Experiment storage',
      status: storageCap?.status === 'available' ? 'passed' : 'unavailable',
      detail:
        storageCap?.status === 'available'
          ? 'Persistent backend storage confirmed.'
          : 'Browser-local drafts only — remote persistence unavailable.',
    },
    {
      id: 'execution_strategy',
      label: 'Required execution strategy',
      status:
        config.strategy.strategyId === 'adaptive_testing'
          ? 'unavailable'
          : backendConnected
            ? 'passed'
            : 'unverified',
      detail:
        config.strategy.strategyId === 'adaptive_testing'
          ? 'Adaptive failure-guided scheduler is not implemented in F3.'
          : `Strategy "${config.strategy.strategyId}" requires backend runner confirmation.`,
    },
  ];
}
