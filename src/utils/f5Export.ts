import {
  ADAPTIVE_SCHEMA_VERSION,
  AdaptiveArenaExportEnvelope,
  AdaptiveComparisonRecord,
  DataProvenance,
  FailureMinimizationRecord,
  MINIMIZER_SCHEMA_VERSION,
  MinimizerExportEnvelope,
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

export function getAdaptiveExportFilename(record: AdaptiveComparisonRecord): string {
  const safeId = record.comparisonId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return record.provenance === DataProvenance.DEMO_FIXTURE
    ? `demo-${safeId}.adaptive.json`
    : `${safeId}.adaptive.json`;
}

export function serializeAdaptiveExport(
  record: AdaptiveComparisonRecord,
  exportedAtIso = new Date().toISOString(),
): string {
  const isDemo = record.provenance === DataProvenance.DEMO_FIXTURE;
  const cleaned = stripCredentialKeysDeep(record) as AdaptiveComparisonRecord;
  const envelope: AdaptiveArenaExportEnvelope = {
    envelopeType: 'faultline_adaptive_comparison',
    schemaVersion: ADAPTIVE_SCHEMA_VERSION,
    exportedAtIso,
    credentialsExcluded: true,
    isDemoFixture: isDemo,
    comparison: cleaned,
  };
  return JSON.stringify(envelope, null, 2);
}

export function getMinimizerExportFilename(record: FailureMinimizationRecord): string {
  const safeId = record.minimizationId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return record.provenance === DataProvenance.DEMO_FIXTURE
    ? `demo-${safeId}.minimization.json`
    : `${safeId}.minimization.json`;
}

export function serializeMinimizerExport(
  record: FailureMinimizationRecord,
  exportedAtIso = new Date().toISOString(),
): string {
  const isDemo = record.provenance === DataProvenance.DEMO_FIXTURE;
  const cleaned = stripCredentialKeysDeep(record) as FailureMinimizationRecord;
  const envelope: MinimizerExportEnvelope = {
    envelopeType: 'faultline_failure_minimization',
    schemaVersion: MINIMIZER_SCHEMA_VERSION,
    exportedAtIso,
    credentialsExcluded: true,
    isDemoFixture: isDemo,
    minimization: cleaned,
  };
  return JSON.stringify(envelope, null, 2);
}
