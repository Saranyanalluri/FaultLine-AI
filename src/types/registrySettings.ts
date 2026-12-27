import { DataProvenance } from './domain';
import { ProviderId } from './experiment';

export const REGISTRY_SCHEMA_VERSION = '0.1.0-provisional' as const;
export const SETTINGS_SCHEMA_VERSION = '0.1.0-provisional' as const;

export const EXECUTION_DEFAULTS_STORAGE_KEY = 'faultline.executionDefaults.v1' as const;

export type RegistryEntryStatus =
  | 'completed'
  | 'failed'
  | 'running'
  | 'pending'
  | 'local_draft'
  | 'demo_fixture';

export type RegistryEntrySource = 'local_draft' | 'demo_fixture' | 'backend';

export interface RegistryConfigSnapshot {
  policyTitle: string;
  policyVersion: string | null;
  providerId: ProviderId | null;
  modelId: string | null;
  temperature: number | null;
  maxOutputTokens: number | null;
  strategyLabel: string;
  requestedCaseCount: number | null;
  maxTargetModelCalls: number | null;
  maxRetries: number | null;
  maxConcurrency: number | null;
  solverTimeoutMs: number | null;
}

export interface RegistryReproducibilityMeta {
  seed: number | null;
  heldOutSeed: number | null;
  policySchemaVersion: string | null;
  solverVersion: string | null;
  backendCommitSha: string | null;
  createdAtIso: string | null;
  updatedAtIso: string | null;
}

export interface RegistryRelatedLink {
  label: string;
  path: string;
}

export interface RegistryExperimentRecord {
  id: string;
  title: string;
  description: string;
  source: RegistryEntrySource;
  status: RegistryEntryStatus;
  provenance: DataProvenance;
  modelId: string | null;
  strategyId: 'fixed_suite' | 'random_testing' | 'adaptive_testing' | 'unknown';
  strategyLabel: string;
  seed: number | null;
  tags: readonly string[];
  configSnapshot: RegistryConfigSnapshot;
  reproducibility: RegistryReproducibilityMeta;
  relatedLinks: readonly RegistryRelatedLink[];
  notes: readonly string[];
}

export interface RegistryFilterOptions {
  search: string;
  status: RegistryEntryStatus | 'all';
  strategy: RegistryExperimentRecord['strategyId'] | 'all';
  source: RegistryEntrySource | 'all';
  sortBy: 'updated_desc' | 'updated_asc' | 'title_asc';
}

export interface RegistryExportEnvelope {
  envelopeType: 'faultline_experiment_registry_entry';
  schemaVersion: typeof REGISTRY_SCHEMA_VERSION;
  exportedAtIso: string;
  credentialsExcluded: true;
  isDemoFixture: boolean;
  record: RegistryExperimentRecord;
}

export interface ExecutionDefaultsConfig {
  defaultProviderId: ProviderId;
  defaultModelId: string;
  defaultTemperature: number;
  defaultMaxOutputTokens: number;
  defaultRequestTimeoutSeconds: number;
  defaultSolverTimeoutMs: number;
  defaultMaxRetries: number;
  defaultMaxConcurrency: number;
  defaultMaxTargetModelCalls: number;
  defaultMaxGeneratedCases: number;
}

export interface LocalStorageInventoryItem {
  key: string;
  label: string;
  description: string;
  present: boolean;
  bytes: number | null;
  recordCount: number | null;
  containsCredentials: false;
}

export interface SettingsExportEnvelope {
  envelopeType: 'faultline_settings_metadata';
  schemaVersion: typeof SETTINGS_SCHEMA_VERSION;
  exportedAtIso: string;
  credentialsExcluded: true;
  executionDefaults: ExecutionDefaultsConfig;
  preferences: {
    sidebarCollapsed: boolean;
    reducedMotionOverride: boolean;
    apiBaseUrlConfigured: boolean;
  };
}
