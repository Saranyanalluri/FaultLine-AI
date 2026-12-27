import {
  DuplicateHandlingMode,
  EXPERIMENT_LIMITS,
  EXPERIMENT_SCHEMA_VERSION,
  ExperimentConfig,
  ExperimentExportEnvelope,
  ExperimentStrategyId,
  FormalVerdict,
  MutationCategoryConfig,
  MutationCategoryId,
  PolicyDocument,
  PolicySnapshot,
  ProviderId,
} from '../types';
import { MUTATION_CATEGORY_CATALOG } from './experimentCatalog';
import { importPolicyJson, serializePolicyExport } from './policySerialization';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const CREDENTIAL_KEY_PATTERNS = [
  'apikey',
  'api_key',
  'secret',
  'token',
  'password',
  'authorization',
  'bearer',
  'credential',
  'private_key',
  'privatekey',
];

const ALLOWED_PROVIDERS = new Set<ProviderId>([
  'ollama',
  'openai_compatible',
  'gemini_api',
  'custom_adapter',
]);
const ALLOWED_STRATEGIES = new Set<ExperimentStrategyId>([
  'fixed_suite',
  'random_testing',
  'adaptive_testing',
]);
const ALLOWED_DUPLICATES = new Set<DuplicateHandlingMode>([
  'skip_duplicates',
  'allow_duplicates',
  'record_only',
]);
const ALLOWED_CATEGORIES = new Set<MutationCategoryId>(
  MUTATION_CATEGORY_CATALOG.map((item) => item.id),
);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function getUtf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function isCredentialKey(key: string): boolean {
  const lowered = key.toLowerCase();
  return CREDENTIAL_KEY_PATTERNS.some((pattern) => lowered.includes(pattern));
}

export function createLocalDraftId(prefix = 'draft'): string {
  const timePart = Date.now().toString(36);
  const randPart = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${timePart}-${randPart}`;
}

export function createPolicySnapshot(policy: PolicyDocument): PolicySnapshot {
  const deepCopy = JSON.parse(JSON.stringify(policy)) as PolicyDocument;
  return {
    snapshotAtIso: new Date().toISOString(),
    snapshotSchemaVersion: policy.schemaVersion,
    policy: deepCopy,
  };
}

/**
 * Produces a credential-free, deterministic export envelope for an experiment
 * configuration. Excludes API keys, secrets, and backend-assigned IDs.
 */
export function serializeExperimentConfigExport(
  config: ExperimentConfig,
  exportedAtIso = new Date().toISOString(),
): string {
  const cleanConfig: ExperimentConfig = {
    schemaVersion: EXPERIMENT_SCHEMA_VERSION,
    localDraftId: config.localDraftId,
    backendExperimentId: null,
    name: config.name,
    description: config.description,
    researchObjective: config.researchObjective,
    tags: [...config.tags],
    provenance: config.provenance === 'demo_fixture' ? 'local_draft' : config.provenance,
    policySnapshot: config.policySnapshot
      ? {
          snapshotAtIso: config.policySnapshot.snapshotAtIso,
          snapshotSchemaVersion: config.policySnapshot.snapshotSchemaVersion,
          policy: JSON.parse(JSON.stringify(config.policySnapshot.policy)) as PolicyDocument,
        }
      : null,
    modelConfig: {
      providerId: config.modelConfig.providerId,
      modelId: config.modelConfig.modelId,
      temperature: config.modelConfig.temperature,
      maxOutputTokens: config.modelConfig.maxOutputTokens,
      requestTimeoutSeconds: config.modelConfig.requestTimeoutSeconds,
      seed: config.modelConfig.seed,
    },
    strategy: {
      strategyId: config.strategy.strategyId,
      matchedBudgetComparison: config.strategy.matchedBudgetComparison,
      adaptiveParams: {
        explorationWeight: config.strategy.adaptiveParams.explorationWeight,
        minObservationsPerCategory: config.strategy.adaptiveParams.minObservationsPerCategory,
        reweightIntervalCases: config.strategy.adaptiveParams.reweightIntervalCases,
      },
    },
    mutationCategories: config.mutationCategories.map((cat) => ({
      categoryId: cat.categoryId,
      enabled: cat.enabled,
      weight: cat.weight,
    })),
    dataset: {
      requestedCaseCount: config.dataset.requestedCaseCount,
      generationSeed: config.dataset.generationSeed,
      independentSeedCount: config.dataset.independentSeedCount,
      explicitSeeds: [...config.dataset.explicitSeeds],
      maxExpressionComplexity: config.dataset.maxExpressionComplexity,
      maxFactsPerCase: config.dataset.maxFactsPerCase,
      duplicateHandling: config.dataset.duplicateHandling,
      verdictTargets: { ...config.dataset.verdictTargets },
      heldOutEnabled: config.dataset.heldOutEnabled,
      heldOutCaseCount: config.dataset.heldOutCaseCount,
      heldOutSeed: config.dataset.heldOutSeed,
      heldOutDatasetLabel: config.dataset.heldOutDatasetLabel,
    },
    budget: {
      maxTargetModelCalls: config.budget.maxTargetModelCalls,
      maxGeneratedCases: config.budget.maxGeneratedCases,
      maxDurationMinutes: config.budget.maxDurationMinutes,
      perRequestTimeoutSeconds: config.budget.perRequestTimeoutSeconds,
      maxRetries: config.budget.maxRetries,
      maxConcurrency: config.budget.maxConcurrency,
      solverTimeoutMs: config.budget.solverTimeoutMs,
      auxiliaryCallsEnabled: config.budget.auxiliaryCallsEnabled,
      maxAuxiliaryCalls: config.budget.maxAuxiliaryCalls,
      totalBudgetNotes: config.budget.totalBudgetNotes,
    },
    updatedAtIso: config.updatedAtIso,
  };

  const envelope: ExperimentExportEnvelope = {
    envelopeType: 'faultline_experiment_config',
    schemaVersion: EXPERIMENT_SCHEMA_VERSION,
    exportedAtIso,
    credentialsExcluded: true,
    config: cleanConfig,
  };

  return JSON.stringify(envelope, null, 2);
}

export type ExperimentImportResult =
  | { ok: true; config: ExperimentConfig }
  | { ok: false; errors: string[] };

/**
 * Safely parses and validates untrusted experiment configuration JSON.
 * Rejects oversized payloads, prototype keys, embedded credentials, unknown
 * schema versions, and malformed policy snapshots.
 */
export function importExperimentConfigJson(rawText: string): ExperimentImportResult {
  const bytes = getUtf8ByteLength(rawText);
  if (bytes > EXPERIMENT_LIMITS.maxImportBytes) {
    return {
      ok: false,
      errors: [
        `Import size (${bytes} bytes) exceeds maximum allowed limit of ${EXPERIMENT_LIMITS.maxImportBytes} bytes (512 KiB).`,
      ],
    };
  }

  if (!rawText.trim()) {
    return { ok: false, errors: ['Import payload is empty.'] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText, (key, value) => {
      if (FORBIDDEN_KEYS.has(key)) {
        throw new Error(`Forbidden object key "${key}" rejected.`);
      }
      if (key !== 'credentialsExcluded' && key !== 'maxOutputTokens' && isCredentialKey(key)) {
        throw new Error(`Credential/secret key "${key}" is not permitted in configuration files.`);
      }
      return value;
    });
  } catch (err) {
    return {
      ok: false,
      errors: [`Invalid JSON: ${err instanceof Error ? err.message : 'Malformed syntax.'}`],
    };
  }

  // Note: re-check excluding safe structural field names like maxOutputTokens & credentialsExcluded.
  const scan = scanNonSafeDisallowedKeys(parsed);
  if (scan.forbidden) {
    return { ok: false, errors: [`Forbidden key "${scan.forbidden}" detected and rejected.`] };
  }
  if (scan.credential) {
    return {
      ok: false,
      errors: [`Credential/secret field "${scan.credential}" rejected for security.`],
    };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, errors: ['Root JSON payload must be an object.'] };
  }

  let candidate: Record<string, unknown>;
  if (parsed.envelopeType === 'faultline_experiment_config') {
    if (parsed.schemaVersion !== EXPERIMENT_SCHEMA_VERSION) {
      return {
        ok: false,
        errors: [
          `Unsupported envelope schemaVersion "${String(parsed.schemaVersion)}". Expected "${EXPERIMENT_SCHEMA_VERSION}".`,
        ],
      };
    }
    if (!isPlainObject(parsed.config)) {
      return { ok: false, errors: ['Export envelope is missing the "config" object.'] };
    }
    candidate = parsed.config;
  } else if (parsed.envelopeType !== undefined) {
    return {
      ok: false,
      errors: [`Unexpected envelopeType "${String(parsed.envelopeType)}".`],
    };
  } else {
    candidate = parsed;
  }

  if (candidate.schemaVersion !== EXPERIMENT_SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [
        `Unsupported config schemaVersion "${String(candidate.schemaVersion)}". Expected "${EXPERIMENT_SCHEMA_VERSION}".`,
      ],
    };
  }

  if (typeof candidate.name !== 'string') {
    return { ok: false, errors: ['Experiment config requires string "name".'] };
  }

  if (!isPlainObject(candidate.modelConfig)) {
    return { ok: false, errors: ['Experiment config requires object "modelConfig".'] };
  }
  const mc = candidate.modelConfig;
  if (
    typeof mc.providerId !== 'string' ||
    !ALLOWED_PROVIDERS.has(mc.providerId as ProviderId) ||
    typeof mc.modelId !== 'string' ||
    typeof mc.temperature !== 'number' ||
    typeof mc.maxOutputTokens !== 'number' ||
    typeof mc.requestTimeoutSeconds !== 'number'
  ) {
    return { ok: false, errors: ['modelConfig fields are missing or invalid.'] };
  }
  if (mc.seed !== null && mc.seed !== undefined && typeof mc.seed !== 'number') {
    return { ok: false, errors: ['modelConfig.seed must be a number or null.'] };
  }

  if (!isPlainObject(candidate.strategy)) {
    return { ok: false, errors: ['Experiment config requires object "strategy".'] };
  }
  const st = candidate.strategy;
  if (
    typeof st.strategyId !== 'string' ||
    !ALLOWED_STRATEGIES.has(st.strategyId as ExperimentStrategyId) ||
    typeof st.matchedBudgetComparison !== 'boolean'
  ) {
    return { ok: false, errors: ['strategy fields are missing or invalid.'] };
  }
  const ap = isPlainObject(st.adaptiveParams) ? st.adaptiveParams : {};

  if (!Array.isArray(candidate.mutationCategories)) {
    return { ok: false, errors: ['mutationCategories must be an array.'] };
  }
  const mutationCategories: MutationCategoryConfig[] = [];
  for (const item of candidate.mutationCategories) {
    if (
      !isPlainObject(item) ||
      typeof item.categoryId !== 'string' ||
      !ALLOWED_CATEGORIES.has(item.categoryId as MutationCategoryId) ||
      typeof item.enabled !== 'boolean' ||
      typeof item.weight !== 'number'
    ) {
      return { ok: false, errors: ['Invalid mutationCategories entry detected.'] };
    }
    mutationCategories.push({
      categoryId: item.categoryId as MutationCategoryId,
      enabled: item.enabled,
      weight: item.weight,
    });
  }

  if (!isPlainObject(candidate.dataset)) {
    return { ok: false, errors: ['Experiment config requires object "dataset".'] };
  }
  const ds = candidate.dataset;
  if (
    typeof ds.requestedCaseCount !== 'number' ||
    typeof ds.generationSeed !== 'number' ||
    typeof ds.independentSeedCount !== 'number' ||
    !Array.isArray(ds.explicitSeeds) ||
    !ds.explicitSeeds.every((s) => typeof s === 'number') ||
    typeof ds.duplicateHandling !== 'string' ||
    !ALLOWED_DUPLICATES.has(ds.duplicateHandling as DuplicateHandlingMode) ||
    !isPlainObject(ds.verdictTargets)
  ) {
    return { ok: false, errors: ['dataset fields are missing or invalid.'] };
  }

  const vt = ds.verdictTargets;
  if (
    typeof vt[FormalVerdict.ELIGIBLE] !== 'number' ||
    typeof vt[FormalVerdict.NOT_ELIGIBLE] !== 'number' ||
    typeof vt[FormalVerdict.UNDETERMINABLE] !== 'number' ||
    typeof vt[FormalVerdict.CONTRADICTORY] !== 'number'
  ) {
    return { ok: false, errors: ['dataset.verdictTargets must specify numeric percentages for all 4 verdicts.'] };
  }

  if (!isPlainObject(candidate.budget)) {
    return { ok: false, errors: ['Experiment config requires object "budget".'] };
  }
  const bg = candidate.budget;
  if (
    typeof bg.maxTargetModelCalls !== 'number' ||
    typeof bg.maxGeneratedCases !== 'number' ||
    typeof bg.maxDurationMinutes !== 'number' ||
    typeof bg.perRequestTimeoutSeconds !== 'number' ||
    typeof bg.maxRetries !== 'number' ||
    typeof bg.maxConcurrency !== 'number' ||
    typeof bg.solverTimeoutMs !== 'number'
  ) {
    return { ok: false, errors: ['budget fields are missing or invalid.'] };
  }

  let policySnapshot: PolicySnapshot | null = null;
  if (candidate.policySnapshot !== null && candidate.policySnapshot !== undefined) {
    if (!isPlainObject(candidate.policySnapshot) || !isPlainObject(candidate.policySnapshot.policy)) {
      return { ok: false, errors: ['policySnapshot must contain a valid policy object.'] };
    }
    const serialized = serializePolicyExport(candidate.policySnapshot.policy as unknown as PolicyDocument);
    const policyRes = importPolicyJson(serialized);
    if (!policyRes.ok) {
      return {
        ok: false,
        errors: policyRes.errors.map((err) => `Policy snapshot error: ${err}`),
      };
    }
    policySnapshot = {
      snapshotAtIso:
        typeof candidate.policySnapshot.snapshotAtIso === 'string'
          ? candidate.policySnapshot.snapshotAtIso
          : new Date().toISOString(),
      snapshotSchemaVersion: policyRes.policy.schemaVersion,
      policy: policyRes.policy,
    };
  }

  const tags = Array.isArray(candidate.tags)
    ? candidate.tags.filter((item): item is string => typeof item === 'string').slice(0, EXPERIMENT_LIMITS.maxTags)
    : [];

  const importedConfig: ExperimentConfig = {
    schemaVersion: EXPERIMENT_SCHEMA_VERSION,
    localDraftId:
      typeof candidate.localDraftId === 'string' && candidate.localDraftId.trim()
        ? candidate.localDraftId.trim()
        : createLocalDraftId('imported'),
    // Never accept a remote backend experiment ID from an untrusted import.
    backendExperimentId: null,
    name: candidate.name.trim(),
    description: typeof candidate.description === 'string' ? candidate.description : '',
    researchObjective:
      typeof candidate.researchObjective === 'string' ? candidate.researchObjective : '',
    tags,
    provenance: 'imported_unverified',
    policySnapshot,
    modelConfig: {
      providerId: mc.providerId as ProviderId,
      modelId: mc.modelId,
      temperature: mc.temperature,
      maxOutputTokens: mc.maxOutputTokens,
      requestTimeoutSeconds: mc.requestTimeoutSeconds,
      seed: typeof mc.seed === 'number' ? mc.seed : null,
    },
    strategy: {
      strategyId: st.strategyId as ExperimentStrategyId,
      matchedBudgetComparison: st.matchedBudgetComparison,
      adaptiveParams: {
        explorationWeight:
          typeof ap.explorationWeight === 'number' ? ap.explorationWeight : 0.25,
        minObservationsPerCategory:
          typeof ap.minObservationsPerCategory === 'number' ? ap.minObservationsPerCategory : 5,
        reweightIntervalCases:
          typeof ap.reweightIntervalCases === 'number' ? ap.reweightIntervalCases : 10,
      },
    },
    mutationCategories,
    dataset: {
      requestedCaseCount: ds.requestedCaseCount,
      generationSeed: ds.generationSeed,
      independentSeedCount: ds.independentSeedCount,
      explicitSeeds: [...(ds.explicitSeeds as number[])],
      maxExpressionComplexity:
        typeof ds.maxExpressionComplexity === 'number' ? ds.maxExpressionComplexity : 16,
      maxFactsPerCase: typeof ds.maxFactsPerCase === 'number' ? ds.maxFactsPerCase : 12,
      duplicateHandling: ds.duplicateHandling as DuplicateHandlingMode,
      verdictTargets: {
        [FormalVerdict.ELIGIBLE]: vt[FormalVerdict.ELIGIBLE],
        [FormalVerdict.NOT_ELIGIBLE]: vt[FormalVerdict.NOT_ELIGIBLE],
        [FormalVerdict.UNDETERMINABLE]: vt[FormalVerdict.UNDETERMINABLE],
        [FormalVerdict.CONTRADICTORY]: vt[FormalVerdict.CONTRADICTORY],
      },
      heldOutEnabled: Boolean(ds.heldOutEnabled),
      heldOutCaseCount: typeof ds.heldOutCaseCount === 'number' ? ds.heldOutCaseCount : 20,
      heldOutSeed: typeof ds.heldOutSeed === 'number' ? ds.heldOutSeed : 9001,
      heldOutDatasetLabel:
        typeof ds.heldOutDatasetLabel === 'string'
          ? ds.heldOutDatasetLabel
          : 'Held-out transfer set',
    },
    budget: {
      maxTargetModelCalls: bg.maxTargetModelCalls,
      maxGeneratedCases: bg.maxGeneratedCases,
      maxDurationMinutes: bg.maxDurationMinutes,
      perRequestTimeoutSeconds: bg.perRequestTimeoutSeconds,
      maxRetries: bg.maxRetries,
      maxConcurrency: bg.maxConcurrency,
      solverTimeoutMs: bg.solverTimeoutMs,
      auxiliaryCallsEnabled: Boolean(bg.auxiliaryCallsEnabled),
      maxAuxiliaryCalls: typeof bg.maxAuxiliaryCalls === 'number' ? bg.maxAuxiliaryCalls : 0,
      totalBudgetNotes: typeof bg.totalBudgetNotes === 'string' ? bg.totalBudgetNotes : '',
    },
    updatedAtIso: new Date().toISOString(),
  };

  return { ok: true, config: importedConfig };
}

function scanNonSafeDisallowedKeys(
  raw: unknown,
  depth = 0,
): { forbidden?: string; credential?: string } {
  if (depth > 24 || raw === null || typeof raw !== 'object') {
    return {};
  }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const hit = scanNonSafeDisallowedKeys(item, depth + 1);
      if (hit.forbidden || hit.credential) return hit;
    }
    return {};
  }
  for (const key of Object.keys(raw as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) {
      return { forbidden: key };
    }
    if (key !== 'credentialsExcluded' && key !== 'maxOutputTokens' && isCredentialKey(key)) {
      return { credential: key };
    }
    const hit = scanNonSafeDisallowedKeys((raw as Record<string, unknown>)[key], depth + 1);
    if (hit.forbidden || hit.credential) return hit;
  }
  return {};
}
