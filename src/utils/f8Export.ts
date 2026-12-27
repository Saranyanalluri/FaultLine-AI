import {
  DataProvenance,
  REGISTRY_SCHEMA_VERSION,
  SETTINGS_SCHEMA_VERSION,
  type ExecutionDefaultsConfig,
  type RegistryExportEnvelope,
  type RegistryExperimentRecord,
  type SettingsExportEnvelope,
} from '../types';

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

function stripCredentialKeysDeep(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(stripCredentialKeysDeep);
  }
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const lowered = key.toLowerCase();
    if (CREDENTIAL_KEY_PATTERNS.some((pat) => lowered.includes(pat))) {
      continue;
    }
    out[key] = stripCredentialKeysDeep(entry);
  }
  return out;
}

export function getRegistryExportFilename(record: RegistryExperimentRecord): string {
  const safeId = record.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (record.provenance === DataProvenance.DEMO_FIXTURE) {
    return `demo-${safeId}.registry.json`;
  }
  return `${safeId}.registry.json`;
}

export function serializeRegistryExport(
  record: RegistryExperimentRecord,
  exportedAtIso = new Date().toISOString(),
): string {
  const cleaned = stripCredentialKeysDeep(record) as RegistryExperimentRecord;
  const envelope: RegistryExportEnvelope = {
    envelopeType: 'faultline_experiment_registry_entry',
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    exportedAtIso,
    credentialsExcluded: true,
    isDemoFixture: record.provenance === DataProvenance.DEMO_FIXTURE,
    record: cleaned,
  };
  return JSON.stringify(envelope, null, 2);
}

export function serializeSettingsExport(args: {
  executionDefaults: ExecutionDefaultsConfig;
  sidebarCollapsed: boolean;
  reducedMotionOverride: boolean;
  apiBaseUrlConfigured: boolean;
  exportedAtIso?: string;
}): string {
  const cleanedDefaults = stripCredentialKeysDeep(
    args.executionDefaults,
  ) as ExecutionDefaultsConfig;
  const envelope: SettingsExportEnvelope = {
    envelopeType: 'faultline_settings_metadata',
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    exportedAtIso: args.exportedAtIso ?? new Date().toISOString(),
    credentialsExcluded: true,
    executionDefaults: cleanedDefaults,
    preferences: {
      sidebarCollapsed: args.sidebarCollapsed,
      reducedMotionOverride: args.reducedMotionOverride,
      apiBaseUrlConfigured: args.apiBaseUrlConfigured,
    },
  };
  return JSON.stringify(envelope, null, 2);
}
