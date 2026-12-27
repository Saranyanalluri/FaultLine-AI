import {
  CORRECTION_SCHEMA_VERSION,
  CorrectionLabExportEnvelope,
  CorrectionRunRecord,
  DataProvenance,
  TRANSFER_SCHEMA_VERSION,
  TransferAnalysisExportEnvelope,
  TransferRunRecord,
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

export function getCorrectionExportFilename(run: CorrectionRunRecord): string {
  const safeId = run.runId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return run.provenance === DataProvenance.DEMO_FIXTURE
    ? `demo-${safeId}.correction.json`
    : `${safeId}.correction.json`;
}

export function serializeCorrectionExport(
  run: CorrectionRunRecord,
  exportedAtIso = new Date().toISOString(),
): string {
  const isDemo = run.provenance === DataProvenance.DEMO_FIXTURE;
  const cleaned = stripCredentialKeysDeep(run) as CorrectionRunRecord;
  const envelope: CorrectionLabExportEnvelope = {
    envelopeType: 'faultline_correction_run',
    schemaVersion: CORRECTION_SCHEMA_VERSION,
    exportedAtIso,
    credentialsExcluded: true,
    isDemoFixture: isDemo,
    populationTag: 'correction_cohort',
    correctionRun: cleaned,
  };
  return JSON.stringify(envelope, null, 2);
}

export function getTransferExportFilename(run: TransferRunRecord): string {
  const safeId = run.transferRunId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return run.provenance === DataProvenance.DEMO_FIXTURE
    ? `demo-${safeId}.transfer.json`
    : `${safeId}.transfer.json`;
}

export function serializeTransferExport(
  run: TransferRunRecord,
  exportedAtIso = new Date().toISOString(),
): string {
  const isDemo = run.provenance === DataProvenance.DEMO_FIXTURE;
  const cleaned = stripCredentialKeysDeep(run) as TransferRunRecord;
  const envelope: TransferAnalysisExportEnvelope = {
    envelopeType: 'faultline_transfer_analysis',
    schemaVersion: TRANSFER_SCHEMA_VERSION,
    exportedAtIso,
    credentialsExcluded: true,
    isDemoFixture: isDemo,
    populationTag: 'held_out_transfer',
    transferRun: cleaned,
  };
  return JSON.stringify(envelope, null, 2);
}
