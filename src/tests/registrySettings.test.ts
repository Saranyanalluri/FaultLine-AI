import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultExperimentConfig, DEMO_REGISTRY_RECORDS } from '../fixtures';
import { createApiClient, loadRegistryRecords } from '../services';
import {
  DataProvenance,
  EXECUTION_DEFAULTS_STORAGE_KEY,
  WorkspaceMode,
  type ExecutionDefaultsConfig,
  type ExperimentConfig,
  type RegistryExperimentRecord,
} from '../types';
import {
  DEFAULT_EXECUTION_DEFAULTS,
  EXPERIMENT_DRAFTS_STORAGE_KEY,
  filterAndSortRegistryRecords,
  getRegistryExportFilename,
  inspectLocalStorageInventory,
  loadExecutionDefaults,
  mapLocalDraftToRegistryRecord,
  POLICY_DRAFTS_STORAGE_KEY,
  PREFERENCES_STORAGE_KEY_CONST,
  probeLocalStorageAvailability,
  saveExecutionDefaults,
  serializeRegistryExport,
  serializeSettingsExport,
  validateExecutionDefaults,
  type StorageLike,
} from '../utils';

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

function makeSampleDraft(): ExperimentConfig {
  const base = createDefaultExperimentConfig();
  return {
    ...base,
    localDraftId: 'draft-local-01',
    backendExperimentId: null,
    name: 'Local Scholarship Check',
    description: 'Draft config for future Z3 verification.',
    tags: ['scholarship', 'draft'],
    provenance: 'local_draft',
    strategy: {
      ...base.strategy,
      strategyId: 'adaptive_testing',
    },
    dataset: {
      ...base.dataset,
      requestedCaseCount: 20,
      generationSeed: 42,
      heldOutEnabled: true,
      heldOutSeed: 99,
    },
    updatedAtIso: '2026-12-20T10:00:00.000Z',
  };
}

test('mapLocalDraftToRegistryRecord preserves local_draft source and null unverified metadata', () => {
  const mapped = mapLocalDraftToRegistryRecord(makeSampleDraft());
  assert.equal(mapped.source, 'local_draft');
  assert.equal(mapped.status, 'local_draft');
  assert.equal(mapped.provenance, DataProvenance.UNAVAILABLE);
  assert.equal(mapped.reproducibility.solverVersion, null);
  assert.equal(mapped.reproducibility.backendCommitSha, null);
  assert.equal(mapped.reproducibility.heldOutSeed, 99);
  assert.equal(mapped.strategyId, 'adaptive_testing');
});

test('DEMO_REGISTRY_RECORDS preserve DEMO_FIXTURE provenance and null unverified metadata', () => {
  assert.ok(DEMO_REGISTRY_RECORDS.length >= 1);
  for (const record of DEMO_REGISTRY_RECORDS) {
    assert.equal(record.source, 'demo_fixture');
    assert.equal(record.provenance, DataProvenance.DEMO_FIXTURE);
    assert.equal(record.reproducibility.solverVersion, null);
    assert.equal(record.reproducibility.backendCommitSha, null);
  }
});

test('filterAndSortRegistryRecords filters by search, status, strategy, source and sorts accurately', () => {
  const localRec = mapLocalDraftToRegistryRecord(makeSampleDraft());
  const all = [...DEMO_REGISTRY_RECORDS, localRec];

  const onlyLocal = filterAndSortRegistryRecords(all, {
    search: '',
    status: 'local_draft',
    strategy: 'all',
    source: 'local_draft',
    sortBy: 'updated_desc',
  });
  assert.equal(onlyLocal.length, 1);
  assert.equal(onlyLocal[0]?.id, 'draft-local-01');

  const searchHit = filterAndSortRegistryRecords(all, {
    search: 'Scholarship Check',
    status: 'all',
    strategy: 'adaptive_testing',
    source: 'all',
    sortBy: 'title_asc',
  });
  assert.equal(searchHit.length, 1);

  const sortedByTitle = filterAndSortRegistryRecords(all, {
    search: '',
    status: 'all',
    strategy: 'all',
    source: 'all',
    sortBy: 'title_asc',
  });
  for (let i = 1; i < sortedByTitle.length; i += 1) {
    const prev = sortedByTitle[i - 1]?.title ?? '';
    const curr = sortedByTitle[i]?.title ?? '';
    assert.ok(prev.localeCompare(curr) <= 0);
  }
});

test('validateExecutionDefaults accepts defaults and rejects invalid fields', () => {
  assert.equal(validateExecutionDefaults(DEFAULT_EXECUTION_DEFAULTS).valid, true);

  const badProvider = {
    ...DEFAULT_EXECUTION_DEFAULTS,
    defaultProviderId: 'invalid_provider' as ExecutionDefaultsConfig['defaultProviderId'],
  };
  assert.equal(validateExecutionDefaults(badProvider).valid, false);

  const badModel = { ...DEFAULT_EXECUTION_DEFAULTS, defaultModelId: '   ' };
  assert.equal(validateExecutionDefaults(badModel).valid, false);

  const badTemp = { ...DEFAULT_EXECUTION_DEFAULTS, defaultTemperature: 3.5 };
  assert.equal(validateExecutionDefaults(badTemp).valid, false);

  const badTokens = { ...DEFAULT_EXECUTION_DEFAULTS, defaultMaxOutputTokens: 8 };
  assert.equal(validateExecutionDefaults(badTokens).valid, false);

  const badReqTimeout = { ...DEFAULT_EXECUTION_DEFAULTS, defaultRequestTimeoutSeconds: 1 };
  assert.equal(validateExecutionDefaults(badReqTimeout).valid, false);

  const badSolverTimeout = { ...DEFAULT_EXECUTION_DEFAULTS, defaultSolverTimeoutMs: 50 };
  assert.equal(validateExecutionDefaults(badSolverTimeout).valid, false);

  const badRetries = { ...DEFAULT_EXECUTION_DEFAULTS, defaultMaxRetries: 9 };
  assert.equal(validateExecutionDefaults(badRetries).valid, false);

  const badConcurrency = { ...DEFAULT_EXECUTION_DEFAULTS, defaultMaxConcurrency: 0 };
  assert.equal(validateExecutionDefaults(badConcurrency).valid, false);

  const badCalls = { ...DEFAULT_EXECUTION_DEFAULTS, defaultMaxTargetModelCalls: 0 };
  assert.equal(validateExecutionDefaults(badCalls).valid, false);

  const badCases = { ...DEFAULT_EXECUTION_DEFAULTS, defaultMaxGeneratedCases: 50000 };
  assert.equal(validateExecutionDefaults(badCases).valid, false);
});

test('saveExecutionDefaults and loadExecutionDefaults round-trip allowlisted fields and recover from corruption', () => {
  const storage = createMemoryStorage();
  const withSecret = {
    ...DEFAULT_EXECUTION_DEFAULTS,
    defaultModelId: 'llama3.1:8b',
    defaultMaxConcurrency: 2,
    apiKey: 'SHOULD_NEVER_BE_STORED',
    token: 'ALSO_STRIPPED',
  } as ExecutionDefaultsConfig;

  const saved = saveExecutionDefaults(withSecret, storage);
  assert.equal(saved.ok, true);

  const raw = storage.getItem(EXECUTION_DEFAULTS_STORAGE_KEY) ?? '';
  assert.equal(raw.includes('SHOULD_NEVER_BE_STORED'), false);
  assert.equal(raw.includes('ALSO_STRIPPED'), false);

  const loaded = loadExecutionDefaults(storage);
  assert.equal(loaded.defaultModelId, 'llama3.1:8b');
  assert.equal(loaded.defaultMaxConcurrency, 2);

  storage.setItem(EXECUTION_DEFAULTS_STORAGE_KEY, '{corrupted-json');
  const recovered = loadExecutionDefaults(storage);
  assert.deepEqual(recovered, DEFAULT_EXECUTION_DEFAULTS);
});

test('probeLocalStorageAvailability handles available, null, and throwing storage honestly', () => {
  const ok = probeLocalStorageAvailability(createMemoryStorage());
  assert.equal(ok.available, true);

  const missing = probeLocalStorageAvailability(null);
  assert.equal(missing.available, false);

  const throwing: StorageLike = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
    removeItem: () => {
      throw new Error('blocked');
    },
  };
  assert.equal(probeLocalStorageAvailability(throwing).available, false);
});

test('inspectLocalStorageInventory computes sizes/counts and handles missing/corrupted/null storage', () => {
  const storage = createMemoryStorage();
  storage.setItem(POLICY_DRAFTS_STORAGE_KEY, JSON.stringify([{ id: 'p1' }, { id: 'p2' }]));
  storage.setItem(EXPERIMENT_DRAFTS_STORAGE_KEY, '{bad-json');
  storage.setItem(PREFERENCES_STORAGE_KEY_CONST, JSON.stringify({ sidebarCollapsed: true }));

  const items = inspectLocalStorageInventory(storage);
  const policyItem = items.find((item) => item.key === POLICY_DRAFTS_STORAGE_KEY);
  const expItem = items.find((item) => item.key === EXPERIMENT_DRAFTS_STORAGE_KEY);
  const defaultsItem = items.find((item) => item.key === EXECUTION_DEFAULTS_STORAGE_KEY);

  assert.equal(policyItem?.present, true);
  assert.equal(policyItem?.recordCount, 2);
  assert.ok((policyItem?.bytes ?? 0) > 0);
  assert.equal(expItem?.present, true);
  assert.equal(expItem?.recordCount, null);
  assert.equal(defaultsItem?.present, false);
  assert.equal(defaultsItem?.bytes, 0);

  const nullItems = inspectLocalStorageInventory(null);
  assert.ok(nullItems.every((item) => item.present === false && item.bytes === null));
});

test('loadRegistryRecords returns unavailable in FRONTEND_PREVIEW and DEMO_FIXTURE in DEMO_FIXTURES', async () => {
  const preview = await loadRegistryRecords({
    workspaceMode: WorkspaceMode.FRONTEND_PREVIEW,
    apiBaseUrl: '',
  });
  assert.equal(preview.status, 'unavailable');
  assert.equal(preview.records.length, 0);
  assert.equal(preview.provenance, DataProvenance.UNAVAILABLE);

  const demo = await loadRegistryRecords({
    workspaceMode: WorkspaceMode.DEMO_FIXTURES,
    apiBaseUrl: '',
  });
  assert.equal(demo.status, 'ready');
  assert.equal(demo.provenance, DataProvenance.DEMO_FIXTURE);
  assert.equal(demo.records.length, DEMO_REGISTRY_RECORDS.length);
});

test('serializeRegistryExport strips credentials recursively and applies demo- filename prefix', () => {
  const demoRecord = DEMO_REGISTRY_RECORDS[0] as RegistryExperimentRecord;
  assert.ok(getRegistryExportFilename(demoRecord).startsWith('demo-'));

  const localWithSecret = {
    ...mapLocalDraftToRegistryRecord(makeSampleDraft()),
    apiKey: 'secret-key-123',
    nested: { authToken: 'tok-999', safeValue: 'ok' },
  } as unknown as RegistryExperimentRecord;

  assert.equal(getRegistryExportFilename(localWithSecret).startsWith('demo-'), false);

  const json = serializeRegistryExport(localWithSecret, '2026-12-23T00:00:00.000Z');
  assert.equal(json.includes('secret-key-123'), false);
  assert.equal(json.includes('tok-999'), false);
  const parsed = JSON.parse(json) as { credentialsExcluded: boolean; isDemoFixture: boolean };
  assert.equal(parsed.credentialsExcluded, true);
  assert.equal(parsed.isDemoFixture, false);
});

test('serializeSettingsExport excludes credentials and omits raw backend URL', () => {
  const json = serializeSettingsExport({
    executionDefaults: {
      ...DEFAULT_EXECUTION_DEFAULTS,
      secretValue: 'top-secret',
    } as ExecutionDefaultsConfig,
    sidebarCollapsed: true,
    reducedMotionOverride: false,
    apiBaseUrlConfigured: true,
    exportedAtIso: '2026-12-23T00:00:00.000Z',
  });
  assert.equal(json.includes('top-secret'), false);
  assert.equal(json.includes('http://'), false);
  assert.equal(json.includes('https://'), false);
  const parsed = JSON.parse(json) as {
    credentialsExcluded: boolean;
    preferences: { apiBaseUrlConfigured: boolean };
  };
  assert.equal(parsed.credentialsExcluded, true);
  assert.equal(parsed.preferences.apiBaseUrlConfigured, true);
});

test('provisional F8 registry API endpoints return UNAVAILABLE when unconfigured', async () => {
  const client = createApiClient('');
  const listRes = await client.listRegistryExperiments();
  const getRes = await client.getRegistryExperiment('demo-exp-alpha');
  const exportRes = await client.exportRegistryExperiment('demo-exp-alpha');

  assert.equal(listRes.ok, false);
  assert.equal(listRes.provenance, DataProvenance.UNAVAILABLE);
  assert.equal(getRes.ok, false);
  assert.equal(getRes.provenance, DataProvenance.UNAVAILABLE);
  assert.equal(exportRes.ok, false);
  assert.equal(exportRes.provenance, DataProvenance.UNAVAILABLE);
});
