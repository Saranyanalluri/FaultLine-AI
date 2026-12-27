import {
  DataProvenance,
  EVIDENCE_SCHEMA_VERSION,
  EvidenceExportEnvelope,
  FailureEvidenceRecord,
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
    const isSecret = CREDENTIAL_KEY_PATTERNS.some((pat) => lowered.includes(pat));
    if (isSecret) {
      continue;
    }
    out[key] = stripCredentialKeysDeep(entry);
  }
  return out;
}

export function getEvidenceExportFilename(record: FailureEvidenceRecord): string {
  const safeId = record.caseId.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (record.provenance === DataProvenance.DEMO_FIXTURE) {
    return `demo-${safeId}.evidence.json`;
  }
  return `${safeId}.evidence.json`;
}

/**
 * Serializes a single case evidence record into a versioned JSON export envelope.
 * Preserves null/missing values and demonstration provenance, and strips any
 * accidental credential-like keys before serialization.
 */
export function serializeEvidenceExport(
  record: FailureEvidenceRecord,
  exportedAtIso = new Date().toISOString(),
): string {
  const isDemo = record.provenance === DataProvenance.DEMO_FIXTURE;
  const cleaned = stripCredentialKeysDeep(record) as FailureEvidenceRecord;

  const envelope: EvidenceExportEnvelope = {
    envelopeType: 'faultline_case_evidence',
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    exportedAtIso,
    credentialsExcluded: true,
    isDemoFixture: isDemo,
    evidence: cleaned,
  };

  return JSON.stringify(envelope, null, 2);
}
