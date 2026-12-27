import {
  DataProvenance,
  EXECUTION_DEFAULTS_STORAGE_KEY,
  type ExecutionDefaultsConfig,
  type ExperimentConfig,
  type LocalStorageInventoryItem,
  type ProviderId,
  type RegistryEntryStatus,
  type RegistryExperimentRecord,
  type RegistryFilterOptions,
} from '../types';
import { EXPERIMENT_DRAFTS_STORAGE_KEY } from './experimentDraftStorage';
import { POLICY_DRAFTS_STORAGE_KEY, type StorageLike } from './policyDraftStorage';

export const PREFERENCES_STORAGE_KEY_CONST = 'faultline.preferences.v1';

export const DEFAULT_EXECUTION_DEFAULTS: ExecutionDefaultsConfig = {
  defaultProviderId: 'ollama',
  defaultModelId: 'llama3.2:3b',
  defaultTemperature: 0,
  defaultMaxOutputTokens: 512,
  defaultRequestTimeoutSeconds: 60,
  defaultSolverTimeoutMs: 5000,
  defaultMaxRetries: 1,
  defaultMaxConcurrency: 1,
  defaultMaxTargetModelCalls: 80,
  defaultMaxGeneratedCases: 60,
};

export const REGISTRY_STATUS_META: Record<
  RegistryEntryStatus,
  { label: string; tone: 'verified' | 'failure' | 'uncertainty' | 'info' | 'neutral' }
> = {
  completed: { label: 'Completed', tone: 'verified' },
  failed: { label: 'Failed', tone: 'failure' },
  running: { label: 'Running', tone: 'info' },
  pending: { label: 'Pending', tone: 'neutral' },
  local_draft: { label: 'Local draft', tone: 'info' },
  demo_fixture: { label: 'Demo fixture', tone: 'uncertainty' },
};

const STRATEGY_LABELS: Record<RegistryExperimentRecord['strategyId'], string> = {
  fixed_suite: 'Fixed Suite',
  random_testing: 'Random Testing',
  adaptive_testing: 'Adaptive Testing',
  unknown: 'Unspecified',
};

export function mapLocalDraftToRegistryRecord(
  draft: ExperimentConfig,
): RegistryExperimentRecord {
  const strategyId =
    draft.strategy.strategyId === 'fixed_suite' ||
    draft.strategy.strategyId === 'random_testing' ||
    draft.strategy.strategyId === 'adaptive_testing'
      ? draft.strategy.strategyId
      : 'unknown';

  return {
    id: draft.localDraftId,
    title: draft.name,
    description: draft.description || 'Browser-local experiment draft (not executed).',
    source: 'local_draft',
    status: 'local_draft',
    provenance: DataProvenance.UNAVAILABLE,
    modelId: draft.modelConfig.modelId || null,
    strategyId,
    strategyLabel: STRATEGY_LABELS[strategyId],
    seed: draft.dataset.generationSeed,
    tags: [...draft.tags],
    configSnapshot: {
      policyTitle: draft.policySnapshot?.policy.title ?? 'No policy snapshot attached',
      policyVersion: draft.policySnapshot?.policy.policyVersion ?? null,
      providerId: draft.modelConfig.providerId,
      modelId: draft.modelConfig.modelId || null,
      temperature: draft.modelConfig.temperature,
      maxOutputTokens: draft.modelConfig.maxOutputTokens,
      strategyLabel: STRATEGY_LABELS[strategyId],
      requestedCaseCount: draft.dataset.requestedCaseCount,
      maxTargetModelCalls: draft.budget.maxTargetModelCalls,
      maxRetries: draft.budget.maxRetries,
      maxConcurrency: draft.budget.maxConcurrency,
      solverTimeoutMs: draft.budget.solverTimeoutMs,
    },
    reproducibility: {
      seed: draft.dataset.generationSeed,
      heldOutSeed: draft.dataset.heldOutEnabled ? draft.dataset.heldOutSeed : null,
      policySchemaVersion: draft.policySnapshot?.policy.schemaVersion ?? null,
      solverVersion: null,
      backendCommitSha: null,
      createdAtIso: null,
      updatedAtIso: draft.updatedAtIso || null,
    },
    relatedLinks: [
      { label: 'Stress Test Lab', path: '/stress-test' },
      { label: 'Policy Studio', path: '/policies' },
    ],
    notes: [
      'Saved locally in browser storage only. No backend run, model call, or Z3 verification has occurred.',
    ],
  };
}

export function filterAndSortRegistryRecords(
  records: readonly RegistryExperimentRecord[],
  options: RegistryFilterOptions,
): RegistryExperimentRecord[] {
  const q = options.search.trim().toLowerCase();

  const filtered = records.filter((rec) => {
    if (options.status !== 'all' && rec.status !== options.status) return false;
    if (options.strategy !== 'all' && rec.strategyId !== options.strategy) return false;
    if (options.source !== 'all' && rec.source !== options.source) return false;
    if (q.length > 0) {
      const hay = [
        rec.id,
        rec.title,
        rec.description,
        rec.modelId ?? '',
        rec.configSnapshot.policyTitle,
        ...rec.tags,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    if (options.sortBy === 'title_asc') {
      return a.title.localeCompare(b.title);
    }
    const ta = a.reproducibility.updatedAtIso ?? a.reproducibility.createdAtIso ?? '';
    const tb = b.reproducibility.updatedAtIso ?? b.reproducibility.createdAtIso ?? '';
    return options.sortBy === 'updated_asc' ? ta.localeCompare(tb) : tb.localeCompare(ta);
  });
}

const VALID_PROVIDERS: readonly ProviderId[] = [
  'ollama',
  'openai_compatible',
  'gemini_api',
  'custom_adapter',
];

export function validateExecutionDefaults(config: ExecutionDefaultsConfig): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!VALID_PROVIDERS.includes(config.defaultProviderId)) {
    errors.push('Select a supported model provider adapter.');
  }
  if (!config.defaultModelId.trim()) {
    errors.push('Enter a default model identifier (e.g., llama3.2:3b).');
  }
  if (
    !Number.isFinite(config.defaultTemperature) ||
    config.defaultTemperature < 0 ||
    config.defaultTemperature > 2
  ) {
    errors.push('Temperature must be between 0 and 2.');
  }
  if (
    !Number.isInteger(config.defaultMaxOutputTokens) ||
    config.defaultMaxOutputTokens < 16 ||
    config.defaultMaxOutputTokens > 16384
  ) {
    errors.push('Max output tokens must be an integer between 16 and 16384.');
  }
  if (
    !Number.isInteger(config.defaultRequestTimeoutSeconds) ||
    config.defaultRequestTimeoutSeconds < 5 ||
    config.defaultRequestTimeoutSeconds > 600
  ) {
    errors.push('Request timeout must be an integer between 5 and 600 seconds.');
  }
  if (
    !Number.isInteger(config.defaultSolverTimeoutMs) ||
    config.defaultSolverTimeoutMs < 100 ||
    config.defaultSolverTimeoutMs > 60000
  ) {
    errors.push('Solver timeout must be an integer between 100 and 60000 ms.');
  }
  if (
    !Number.isInteger(config.defaultMaxRetries) ||
    config.defaultMaxRetries < 0 ||
    config.defaultMaxRetries > 5
  ) {
    errors.push('Max retries must be an integer between 0 and 5.');
  }
  if (
    !Number.isInteger(config.defaultMaxConcurrency) ||
    config.defaultMaxConcurrency < 1 ||
    config.defaultMaxConcurrency > 16
  ) {
    errors.push('Max concurrency must be an integer between 1 and 16.');
  }
  if (
    !Number.isInteger(config.defaultMaxTargetModelCalls) ||
    config.defaultMaxTargetModelCalls < 1 ||
    config.defaultMaxTargetModelCalls > 10000
  ) {
    errors.push('Max target model calls must be an integer between 1 and 10000.');
  }
  if (
    !Number.isInteger(config.defaultMaxGeneratedCases) ||
    config.defaultMaxGeneratedCases < 1 ||
    config.defaultMaxGeneratedCases > 10000
  ) {
    errors.push('Max generated cases must be an integer between 1 and 10000.');
  }
  return { valid: errors.length === 0, errors };
}

function getBrowserStorageSafe(): StorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

export function probeLocalStorageAvailability(
  storage: StorageLike | null = getBrowserStorageSafe(),
): { available: boolean; detail: string } {
  if (!storage) {
    return {
      available: false,
      detail: 'Browser localStorage is unavailable or blocked in this environment.',
    };
  }
  const probeKey = '__faultline_storage_probe__';
  try {
    storage.setItem(probeKey, '1');
    const val = storage.getItem(probeKey);
    storage.removeItem(probeKey);
    return val === '1'
      ? {
          available: true,
          detail: 'Browser localStorage read/write succeeded. Used solely for non-secret drafts and UI preferences.',
        }
      : { available: false, detail: 'Browser localStorage read-back verification failed.' };
  } catch {
    return {
      available: false,
      detail: 'Browser localStorage denied write access (quota exceeded or privacy restriction).',
    };
  }
}

export function loadExecutionDefaults(
  storage: StorageLike | null = getBrowserStorageSafe(),
): ExecutionDefaultsConfig {
  if (!storage) {
    return { ...DEFAULT_EXECUTION_DEFAULTS };
  }
  try {
    const raw = storage.getItem(EXECUTION_DEFAULTS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_EXECUTION_DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<ExecutionDefaultsConfig>;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_EXECUTION_DEFAULTS };
    }
    const merged: ExecutionDefaultsConfig = {
      defaultProviderId:
        parsed.defaultProviderId && VALID_PROVIDERS.includes(parsed.defaultProviderId)
          ? parsed.defaultProviderId
          : DEFAULT_EXECUTION_DEFAULTS.defaultProviderId,
      defaultModelId:
        typeof parsed.defaultModelId === 'string' && parsed.defaultModelId.trim()
          ? parsed.defaultModelId.trim()
          : DEFAULT_EXECUTION_DEFAULTS.defaultModelId,
      defaultTemperature:
        typeof parsed.defaultTemperature === 'number'
          ? parsed.defaultTemperature
          : DEFAULT_EXECUTION_DEFAULTS.defaultTemperature,
      defaultMaxOutputTokens:
        typeof parsed.defaultMaxOutputTokens === 'number'
          ? parsed.defaultMaxOutputTokens
          : DEFAULT_EXECUTION_DEFAULTS.defaultMaxOutputTokens,
      defaultRequestTimeoutSeconds:
        typeof parsed.defaultRequestTimeoutSeconds === 'number'
          ? parsed.defaultRequestTimeoutSeconds
          : DEFAULT_EXECUTION_DEFAULTS.defaultRequestTimeoutSeconds,
      defaultSolverTimeoutMs:
        typeof parsed.defaultSolverTimeoutMs === 'number'
          ? parsed.defaultSolverTimeoutMs
          : DEFAULT_EXECUTION_DEFAULTS.defaultSolverTimeoutMs,
      defaultMaxRetries:
        typeof parsed.defaultMaxRetries === 'number'
          ? parsed.defaultMaxRetries
          : DEFAULT_EXECUTION_DEFAULTS.defaultMaxRetries,
      defaultMaxConcurrency:
        typeof parsed.defaultMaxConcurrency === 'number'
          ? parsed.defaultMaxConcurrency
          : DEFAULT_EXECUTION_DEFAULTS.defaultMaxConcurrency,
      defaultMaxTargetModelCalls:
        typeof parsed.defaultMaxTargetModelCalls === 'number'
          ? parsed.defaultMaxTargetModelCalls
          : DEFAULT_EXECUTION_DEFAULTS.defaultMaxTargetModelCalls,
      defaultMaxGeneratedCases:
        typeof parsed.defaultMaxGeneratedCases === 'number'
          ? parsed.defaultMaxGeneratedCases
          : DEFAULT_EXECUTION_DEFAULTS.defaultMaxGeneratedCases,
    };
    return validateExecutionDefaults(merged).valid ? merged : { ...DEFAULT_EXECUTION_DEFAULTS };
  } catch {
    return { ...DEFAULT_EXECUTION_DEFAULTS };
  }
}

export function saveExecutionDefaults(
  config: ExecutionDefaultsConfig,
  storage: StorageLike | null = getBrowserStorageSafe(),
): { ok: boolean; error?: string } {
  const validation = validateExecutionDefaults(config);
  if (!validation.valid) {
    return { ok: false, error: validation.errors[0] ?? 'Invalid execution defaults.' };
  }
  if (!storage) {
    return { ok: false, error: 'Browser localStorage is unavailable.' };
  }
  try {
    // Store explicit non-secret allowlisted fields only (never credentials).
    const clean: ExecutionDefaultsConfig = {
      defaultProviderId: config.defaultProviderId,
      defaultModelId: config.defaultModelId.trim(),
      defaultTemperature: config.defaultTemperature,
      defaultMaxOutputTokens: config.defaultMaxOutputTokens,
      defaultRequestTimeoutSeconds: config.defaultRequestTimeoutSeconds,
      defaultSolverTimeoutMs: config.defaultSolverTimeoutMs,
      defaultMaxRetries: config.defaultMaxRetries,
      defaultMaxConcurrency: config.defaultMaxConcurrency,
      defaultMaxTargetModelCalls: config.defaultMaxTargetModelCalls,
      defaultMaxGeneratedCases: config.defaultMaxGeneratedCases,
    };
    storage.setItem(EXECUTION_DEFAULTS_STORAGE_KEY, JSON.stringify(clean));
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to save execution defaults to browser storage.' };
  }
}

export function inspectLocalStorageInventory(
  storage: StorageLike | null = getBrowserStorageSafe(),
): LocalStorageInventoryItem[] {
  const defs = [
    {
      key: PREFERENCES_STORAGE_KEY_CONST,
      label: 'UI & Accessibility Preferences',
      description: 'Sidebar layout, reduced motion override, and backend endpoint URL draft.',
      isArray: false,
    },
    {
      key: EXECUTION_DEFAULTS_STORAGE_KEY,
      label: 'Execution Defaults & Resource Limits',
      description: 'Default provider adapter, model ID draft, timeouts, retries, and concurrency.',
      isArray: false,
    },
    {
      key: POLICY_DRAFTS_STORAGE_KEY,
      label: 'Local Policy Drafts',
      description: 'Custom policy specifications authored inside Policy Studio.',
      isArray: true,
    },
    {
      key: EXPERIMENT_DRAFTS_STORAGE_KEY,
      label: 'Local Experiment Drafts',
      description: 'Draft experiment configurations saved from Stress Test Lab.',
      isArray: true,
    },
  ];

  return defs.map((def) => {
    if (!storage) {
      return {
        key: def.key,
        label: def.label,
        description: def.description,
        present: false,
        bytes: null,
        recordCount: null,
        containsCredentials: false,
      };
    }
    try {
      const raw = storage.getItem(def.key);
      if (raw === null) {
        return {
          key: def.key,
          label: def.label,
          description: def.description,
          present: false,
          bytes: 0,
          recordCount: def.isArray ? 0 : null,
          containsCredentials: false,
        };
      }
      let recordCount: number | null = null;
      if (def.isArray) {
        try {
          const parsed: unknown = JSON.parse(raw);
          recordCount = Array.isArray(parsed) ? parsed.length : null;
        } catch {
          recordCount = null;
        }
      }
      return {
        key: def.key,
        label: def.label,
        description: def.description,
        present: true,
        bytes: new TextEncoder().encode(raw).length,
        recordCount,
        containsCredentials: false,
      };
    } catch {
      return {
        key: def.key,
        label: def.label,
        description: def.description,
        present: false,
        bytes: null,
        recordCount: null,
        containsCredentials: false,
      };
    }
  });
}
