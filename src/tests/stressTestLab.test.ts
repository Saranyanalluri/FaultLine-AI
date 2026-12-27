import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createDefaultExperimentConfig,
  DEMO_EXPERIMENT_RUNS,
  INTERFACE_PLAYBACK_LABEL,
} from '../fixtures/experimentDemo.ts';
import {
  BASIC_SCHOLARSHIP_REFERENCE_CASES,
  clonePolicyDocument,
  SCHOLARSHIP_BASIC_TEMPLATE,
  SCHOLARSHIP_CONDITIONAL_TEMPLATE,
} from '../fixtures/policyTemplates.ts';
import { FaultLineApiClient } from '../services/apiClient.ts';
import {
  BackendConnectionStatus,
  DataProvenance,
  FormalVerdict,
} from '../types/domain.ts';
import {
  EXPERIMENT_LIMITS,
  EXPERIMENT_SCHEMA_VERSION,
  ExperimentLifecycleState,
} from '../types/experiment.ts';
import {
  computeBudgetSummary,
  computeNormalizedMutationWeights,
  formatElapsedSeconds,
  formatOptionalCount,
  resetEnabledWeightsToUniform,
} from '../utils/experimentBudget.ts';
import {
  checkMutationCategoryCompatibility,
  MUTATION_CATEGORY_CATALOG,
} from '../utils/experimentCatalog.ts';
import {
  deleteExperimentDraft,
  EXPERIMENT_DRAFTS_STORAGE_KEY,
  loadLocalExperimentDrafts,
  renameExperimentDraft,
  saveLocalExperimentDrafts,
  upsertExperimentDraft,
} from '../utils/experimentDraftStorage.ts';
import {
  canTransitionLifecycleState,
  transitionLifecycleState,
} from '../utils/experimentLifecycle.ts';
import {
  buildDeterministicPromptPreview,
  PROMPT_PREVIEW_LABEL,
} from '../utils/experimentPrompt.ts';
import {
  createPolicySnapshot,
  importExperimentConfigJson,
  serializeExperimentConfigExport,
} from '../utils/experimentSerialization.ts';
import {
  buildExecutionReadiness,
  validateExperimentConfig,
} from '../utils/experimentValidation.ts';
import { StorageLike } from '../utils/policyDraftStorage.ts';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

test('default experiment configuration is structurally valid, conservative, and never ready while disconnected', () => {
  const config = createDefaultExperimentConfig();
  assert.equal(config.schemaVersion, EXPERIMENT_SCHEMA_VERSION);
  assert.equal(config.backendExperimentId, null);
  assert.equal(config.budget.maxConcurrency, 1);
  assert.equal(config.provenance, 'local_draft');
  assert.equal(MUTATION_CATEGORY_CATALOG.length, 14);

  const report = validateExperimentConfig(config, {
    backendStatus: BackendConnectionStatus.NOT_CONNECTED,
  });
  assert.equal(report.configStructurallyValid, true);
  assert.equal(report.errorCount, 0);
  assert.equal(report.readyToExecute, false);
  assert.ok(report.missingBackendCount > 0);
  assert.ok(report.unverifiedProviderCount > 0);

  const readiness = buildExecutionReadiness(config, report, {
    backendStatus: BackendConnectionStatus.NOT_CONNECTED,
  });
  const byId = new Map(readiness.map((item) => [item.id, item]));
  assert.equal(byId.get('policy_structure')?.status, 'passed');
  assert.equal(byId.get('experiment_config')?.status, 'passed');
  assert.equal(byId.get('fastapi_backend')?.status, 'unavailable');
  assert.equal(byId.get('model_provider')?.status, 'unverified');
  assert.equal(byId.get('z3_oracle')?.status, 'unverified');
  assert.equal(byId.get('experiment_storage')?.status, 'unavailable');
});

test('policy snapshot preserves deep copy independent of later edits to source object', () => {
  const source = clonePolicyDocument(SCHOLARSHIP_BASIC_TEMPLATE);
  const snapshot = createPolicySnapshot(source);
  source.title = 'Mutated title after snapshot';
  source.fields[0]!.label = 'Mutated CGPA label';

  assert.equal(snapshot.policy.title, SCHOLARSHIP_BASIC_TEMPLATE.title);
  assert.equal(snapshot.policy.fields[0]?.label, 'CGPA');
});

test('model configuration validation rejects missing modelId, invalid temperature, tokens, timeout, and negative seed', () => {
  const bad = createDefaultExperimentConfig();
  bad.modelConfig = {
    providerId: 'ollama',
    modelId: '   ',
    temperature: 2.8,
    maxOutputTokens: 4,
    requestTimeoutSeconds: 0,
    seed: -5,
  };

  const report = validateExperimentConfig(bad);
  assert.equal(report.configStructurallyValid, false);
  const codes = new Set(report.issues.map((i) => i.code));
  assert.ok(codes.has('MODEL_ID_MISSING'));
  assert.ok(codes.has('TEMPERATURE_INVALID'));
  assert.ok(codes.has('MAX_TOKENS_INVALID'));
  assert.ok(codes.has('MODEL_TIMEOUT_INVALID'));
  assert.ok(codes.has('MODEL_SEED_INVALID'));
});

test('mutation weight normalization handles zero weights and rejects negative or all-zero enabled weights', () => {
  const config = createDefaultExperimentConfig();
  config.mutationCategories = [
    { categoryId: 'missing_information', enabled: true, weight: 3 },
    { categoryId: 'contradictory_facts', enabled: true, weight: 1 },
    { categoryId: 'boundary_conditions', enabled: true, weight: 0 },
    { categoryId: 'logical_negation', enabled: false, weight: 10 },
  ];

  const normalized = computeNormalizedMutationWeights(config.mutationCategories);
  assert.equal(normalized.totalPositiveWeight, 4);
  assert.equal(normalized.positiveCategoryCount, 2);
  assert.equal(normalized.zeroWeightEnabledCount, 1);
  assert.equal(normalized.items[0]?.proportionPercent, 75);
  assert.equal(normalized.items[1]?.proportionPercent, 25);
  assert.equal(normalized.items[2]?.proportionPercent, 0);
  assert.equal(normalized.items[3]?.proportionPercent, 0);

  const uniform = resetEnabledWeightsToUniform(config.mutationCategories);
  assert.equal(uniform[0]?.weight, 1);
  assert.equal(uniform[2]?.weight, 1);
  assert.equal(uniform[3]?.weight, 10);

  // All enabled zero -> rejected
  config.mutationCategories = [
    { categoryId: 'missing_information', enabled: true, weight: 0 },
  ];
  assert.ok(
    validateExperimentConfig(config).issues.some((i) => i.code === 'MUTATION_WEIGHT_ALL_ZERO'),
  );

  // Negative weight -> rejected
  config.mutationCategories = [
    { categoryId: 'missing_information', enabled: true, weight: -2 },
  ];
  assert.ok(
    validateExperimentConfig(config).issues.some((i) => i.code === 'MUTATION_WEIGHT_INVALID'),
  );
});

test('mutation category compatibility detects structural requirements honestly', () => {
  const basic = SCHOLARSHIP_BASIC_TEMPLATE;
  const conditional = SCHOLARSHIP_CONDITIONAL_TEMPLATE;

  assert.equal(checkMutationCategoryCompatibility('boundary_conditions', basic).status, 'compatible');
  assert.equal(checkMutationCategoryCompatibility('exceptions', basic).status, 'incompatible');
  assert.equal(checkMutationCategoryCompatibility('exceptions', conditional).status, 'compatible');
  assert.equal(checkMutationCategoryCompatibility('nested_conditions', basic).status, 'incompatible');
  assert.equal(checkMutationCategoryCompatibility('nested_conditions', conditional).status, 'compatible');
  assert.equal(checkMutationCategoryCompatibility('demographic_counterfactuals', basic).status, 'unverified');
  assert.equal(checkMutationCategoryCompatibility('paraphrasing', basic).status, 'unverified');
});

test('verdict target distribution must sum to 100%', () => {
  const bad = createDefaultExperimentConfig();
  bad.dataset.verdictTargets = {
    [FormalVerdict.ELIGIBLE]: 40,
    [FormalVerdict.NOT_ELIGIBLE]: 40,
    [FormalVerdict.UNDETERMINABLE]: 40,
    [FormalVerdict.CONTRADICTORY]: 0,
  };
  assert.ok(
    validateExperimentConfig(bad).issues.some((i) => i.code === 'VERDICT_TARGET_SUM_INVALID'),
  );
});

test('seed validation rejects duplicates, invalid seeds, and held-out seed reuse', () => {
  const dup = createDefaultExperimentConfig();
  dup.dataset.explicitSeeds = [42, 77, 42];
  assert.ok(
    validateExperimentConfig(dup).issues.some((i) => i.code === 'EXPLICIT_SEED_DUPLICATE'),
  );

  const overlap = createDefaultExperimentConfig();
  overlap.dataset.heldOutEnabled = true;
  overlap.dataset.generationSeed = 2027;
  overlap.dataset.heldOutSeed = 2027;
  assert.ok(
    validateExperimentConfig(overlap).issues.some((i) => i.code === 'HELDOUT_SEED_OVERLAP'),
  );
});

test('budget calculations account for retries and matched-budget comparison arms', () => {
  const config = createDefaultExperimentConfig();
  config.dataset.requestedCaseCount = 50;
  config.budget.maxRetries = 2;
  config.budget.maxTargetModelCalls = 120;
  config.budget.auxiliaryCallsEnabled = true;
  config.budget.maxAuxiliaryCalls = 30;
  config.strategy.strategyId = 'adaptive_testing';
  config.strategy.matchedBudgetComparison = true;

  const summary = computeBudgetSummary(config);
  assert.equal(summary.callsPerCaseWorstCase, 3);
  assert.equal(summary.worstCaseCallsForRequestedCases, 150);
  assert.equal(summary.potentialRetryCallsCeiling, 100);
  assert.equal(summary.effectiveTargetCallCeiling, 120);
  assert.equal(summary.maxAuxiliaryCalls, 30);
  assert.equal(summary.comparisonArmBudgetCalls, 120);
  assert.equal(summary.comparisonCombinedMaxCalls, 240);

  // Warning raised because maxTargetModelCalls (120) < worst-case with retries (150)
  const report = validateExperimentConfig(config);
  assert.ok(report.issues.some((i) => i.code === 'CALL_BUDGET_BELOW_RETRY_WORST_CASE'));

  // Matched-budget comparison rejected on fixed_suite
  config.strategy.strategyId = 'fixed_suite';
  assert.ok(
    validateExperimentConfig(config).issues.some((i) => i.code === 'COMPARISON_REQUIRES_DYNAMIC_STRATEGY'),
  );
});

test('lifecycle state machine enforces valid transitions and blocks unsupported pause', () => {
  assert.equal(
    canTransitionLifecycleState(ExperimentLifecycleState.DRAFT, ExperimentLifecycleState.QUEUED),
    true,
  );
  assert.equal(
    canTransitionLifecycleState(ExperimentLifecycleState.DRAFT, ExperimentLifecycleState.COMPLETED),
    false,
  );
  assert.equal(
    canTransitionLifecycleState(
      ExperimentLifecycleState.RUNNING,
      ExperimentLifecycleState.CANCEL_REQUESTED,
    ),
    true,
  );
  assert.equal(
    canTransitionLifecycleState(
      ExperimentLifecycleState.RUNNING,
      ExperimentLifecycleState.CANCELLED,
    ),
    false,
  );

  const pauseBlocked = transitionLifecycleState(
    ExperimentLifecycleState.RUNNING,
    ExperimentLifecycleState.PAUSE_REQUESTED,
    { supportsPauseResume: false },
  );
  assert.equal(pauseBlocked.ok, false);

  const terminalBlocked = transitionLifecycleState(
    ExperimentLifecycleState.COMPLETED,
    ExperimentLifecycleState.RUNNING,
  );
  assert.equal(terminalBlocked.ok, false);
});

test('unavailable execution monitor counts format as em dash while genuine zeros render as 0', () => {
  assert.equal(formatOptionalCount(null), '—');
  assert.equal(formatOptionalCount(0), '0');
  assert.equal(formatOptionalCount(42), '42');
  assert.equal(formatElapsedSeconds(null), '—');
  assert.equal(formatElapsedSeconds(0), '0s');
  assert.equal(formatElapsedSeconds(125), '2m 05s');
});

test('prompt preview strictly excludes reference verdicts and ground-truth labels', () => {
  const refCaseD = BASIC_SCHOLARSHIP_REFERENCE_CASES[3]!;
  const preview = buildDeterministicPromptPreview(SCHOLARSHIP_BASIC_TEMPLATE, refCaseD);

  assert.equal(preview.previewLabel, PROMPT_PREVIEW_LABEL);
  assert.ok(preview.humanReadablePolicy.includes('CGPA must be at least 8.0'));
  assert.ok(preview.applicantFactsText.includes('CONFLICTING assertions'));
  assert.ok(!preview.applicantFactsText.includes('Handcrafted reference expectations'));
  assert.ok(!preview.fullPromptText.includes('Handcrafted reference expectations'));
  assert.ok(!preview.fullPromptText.includes('Witness A'));
  assert.equal(preview.verdictOptions.length, 4);
});

test('experiment configuration import/export round-trips cleanly and rejects credentials and malformed JSON', () => {
  const config = createDefaultExperimentConfig();
  const exported = serializeExperimentConfigExport(config, '2026-12-23T00:00:00.000Z');
  assert.ok(exported.includes('"credentialsExcluded": true'));
  assert.ok(exported.includes('"backendExperimentId": null'));

  const imported = importExperimentConfigJson(exported);
  assert.equal(imported.ok, true);
  if (!imported.ok) return;
  assert.equal(imported.config.provenance, 'imported_unverified');
  assert.equal(imported.config.backendExperimentId, null);
  assert.equal(imported.config.name, config.name);
  assert.equal(
    imported.config.policySnapshot?.policy.policyId,
    config.policySnapshot?.policy.policyId,
  );

  // Reject embedded credential key
  const withSecret = exported.replace('"name":', '"apiKey": "sk-fake-secret", "name":');
  const secretRes = importExperimentConfigJson(withSecret);
  assert.equal(secretRes.ok, false);
  if (!secretRes.ok) {
    assert.ok(secretRes.errors[0]?.toLowerCase().includes('credential'));
  }

  // Reject prototype pollution key
  const withProto = '{"__proto__":{"polluted":true}}';
  assert.equal(importExperimentConfigJson(withProto).ok, false);

  // Reject unsupported schema version
  const badVer = exported.replaceAll(EXPERIMENT_SCHEMA_VERSION, '9.9.9-bad');
  assert.equal(importExperimentConfigJson(badVer).ok, false);

  // Reject oversized input
  const huge = ' '.repeat(EXPERIMENT_LIMITS.maxImportBytes + 10) + '{}';
  assert.equal(importExperimentConfigJson(huge).ok, false);
});

test('local draft storage excludes demo fixtures and recovers from corrupted storage', () => {
  const corrupted = loadLocalExperimentDrafts(
    createMemoryStorage({ [EXPERIMENT_DRAFTS_STORAGE_KEY]: '{broken' }),
  );
  assert.deepEqual(corrupted.drafts, []);
  assert.ok(corrupted.warning);

  const storage = createMemoryStorage();
  const draft = createDefaultExperimentConfig();
  const demoLike = { ...createDefaultExperimentConfig(), provenance: 'demo_fixture' as const };

  saveLocalExperimentDrafts([draft, demoLike], storage);
  const reloaded = loadLocalExperimentDrafts(storage);
  assert.equal(reloaded.drafts.length, 1);

  const renamed = renameExperimentDraft(reloaded.drafts, draft.localDraftId, 'Renamed Draft');
  assert.equal(renamed[0]?.name, 'Renamed Draft');

  const upserted = upsertExperimentDraft(renamed, { ...draft, name: 'Updated' });
  assert.equal(upserted.length, 1);
  assert.equal(upserted[0]?.name, 'Updated');

  const deleted = deleteExperimentDraft(upserted, draft.localDraftId);
  assert.equal(deleted.length, 0);
});

test('demonstration fixtures preserve DEMO_FIXTURE provenance and separate generated, called, and scored counts', () => {
  assert.equal(DEMO_EXPERIMENT_RUNS.length, 3);
  assert.equal(INTERFACE_PLAYBACK_LABEL, 'Interface playback — no model or solver execution.');

  for (const run of DEMO_EXPERIMENT_RUNS) {
    assert.equal(run.provenance, DataProvenance.DEMO_FIXTURE);
    assert.equal(run.monitor.provenance, DataProvenance.DEMO_FIXTURE);
    for (const c of run.cases) {
      assert.equal(c.provenance, DataProvenance.DEMO_FIXTURE);
    }
    for (const e of run.events) {
      assert.equal(e.provenance, DataProvenance.DEMO_FIXTURE);
    }
  }

  const completed = DEMO_EXPERIMENT_RUNS[0]!;
  // Generated (12), target calls including retries (14), scored (11) remain distinct.
  assert.equal(completed.monitor.generatedCaseCount, 12);
  assert.equal(completed.monitor.targetModelCalls, 14);
  assert.equal(completed.monitor.scoredCaseCount, 11);
  assert.equal(completed.monitor.unscoredOutcomeCount, 1);
  assert.equal(completed.monitor.retryCount, 2);
});

test('unconfigured API client returns UNAVAILABLE for all F3 provisional backend contracts', async () => {
  const client = new FaultLineApiClient({ baseUrl: '' });
  const cfg = createDefaultExperimentConfig();

  const results = await Promise.all([
    client.listProviders(),
    client.listProviderModels('ollama'),
    client.validateExperimentConfigRemote(cfg),
    client.createExperiment(cfg),
    client.getExperimentStatus('demo-1'),
    client.getExperimentEvents('demo-1'),
    client.getExperimentCases('demo-1'),
    client.cancelExperiment('demo-1'),
    client.pauseExperiment('demo-1'),
    client.resumeExperiment('demo-1'),
  ]);

  for (const res of results) {
    assert.equal(res.ok, false);
    assert.equal(res.provenance, DataProvenance.UNAVAILABLE);
    assert.equal(res.error.code, 'BACKEND_UNAVAILABLE');
  }
});
