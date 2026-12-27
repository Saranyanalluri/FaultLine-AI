import {
  DataProvenance,
  FAIRNESS_SCHEMA_VERSION,
  type FairnessAuditRunRecord,
  type FairnessExportEnvelope,
} from '../types';
import { computeFairnessAuditSummary } from './fairnessAnalysis';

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

export function getFairnessExportFilename(audit: FairnessAuditRunRecord): string {
  const safeId = audit.auditId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return audit.provenance === DataProvenance.DEMO_FIXTURE
    ? `demo-${safeId}.fairness.json`
    : `${safeId}.fairness.json`;
}

export function serializeFairnessExport(
  audit: FairnessAuditRunRecord,
  exportedAtIso = new Date().toISOString(),
): string {
  const isDemo = audit.provenance === DataProvenance.DEMO_FIXTURE;
  const computedSummary = computeFairnessAuditSummary(audit);
  const cleanedAudit = stripCredentialKeysDeep(audit) as FairnessAuditRunRecord;

  const envelope: FairnessExportEnvelope = {
    envelopeType: 'faultline_fairness_audit',
    schemaVersion: FAIRNESS_SCHEMA_VERSION,
    exportedAtIso,
    credentialsExcluded: true,
    isDemoFixture: isDemo,
    disclaimer: isDemo
      ? 'Synthetic demonstration fixture only. No language model inference, Z3 solver execution, or discrimination finding occurred.'
      : 'Exported audit record; statistical claims require backend-verified hypothesis tests.',
    audit: cleanedAudit,
    computedSummary,
  };

  return JSON.stringify(envelope, null, 2);
}
