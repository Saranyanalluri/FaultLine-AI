import type {
  AdaptiveArenaExportEnvelope,
  AdaptiveComparisonRecord,
  AdaptiveDecisionEvent,
  BackendHealthResponse,
  CommandCenterSummary,
  CorrectionLabExportEnvelope,
  CorrectionRunRecord,
  EvidenceExportEnvelope,
  ExecutionMonitorSnapshot,
  ExperimentCaseRecord,
  ExperimentCreateResponse,
  ExperimentEventRecord,
  ExperimentLifecycleActionResponse,
  ExperimentMetadata,
  FailureEvidenceRecord,
  FailureMinimizationRecord,
  FairnessAuditRunRecord,
  FairnessExportEnvelope,
  FormalVerificationEvidence,
  LeakageCheckItem,
  StoredLeakageChecks,
  MinimizerExportEnvelope,
  OracleVerifyResponse,
  PolicyDocument,
  ProviderDescriptor,
  ProviderModelDescriptor,
  RegistryExperimentRecord,
  RegistryExportEnvelope,
  RemoteExperimentValidationResponse,
  TransferAnalysisExportEnvelope,
  TransferRunRecord,
  ValidationReport,
} from '../types';

export type ValidationOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; message: string };

export type ResponseValidator<T> = (payload: unknown, headers?: Headers) => ValidationOutcome<T>;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isArrayOf<T>(
  payload: unknown,
  itemCheck: (item: unknown) => boolean,
  label: string,
): ValidationOutcome<T[]> {
  if (!Array.isArray(payload)) {
    return { ok: false, message: `Expected an array of ${label}.` };
  }
  for (let i = 0; i < payload.length; i += 1) {
    if (!itemCheck(payload[i])) {
      return { ok: false, message: `Invalid ${label} entry at index ${i}.` };
    }
  }
  return { ok: true, value: payload as T[] };
}

function requireObject<T>(
  payload: unknown,
  label: string,
  check: (obj: Record<string, unknown>) => string | null,
): ValidationOutcome<T> {
  if (!isPlainObject(payload)) {
    return { ok: false, message: `Expected a JSON object for ${label}.` };
  }
  const error = check(payload);
  if (error) {
    return { ok: false, message: `Invalid ${label}: ${error}` };
  }
  return { ok: true, value: payload as unknown as T };
}

const VALID_PROVENANCE_VALUES = new Set([
  'BACKEND_VERIFIED',
  'DEMO_FIXTURE',
  'UNAVAILABLE',
  'PENDING',
  'FAILED',
]);

function isValidProvenance(value: unknown): boolean {
  return isString(value) && VALID_PROVENANCE_VALUES.has(value);
}

function isExperimentMetadataObj(item: unknown): boolean {
  return (
    isPlainObject(item) &&
    isNonEmptyString(item.id) &&
    isNonEmptyString(item.name) &&
    isString(item.domain) &&
    isNullableString(item.modelId) &&
    isValidProvenance(item.provenance) &&
    isString(item.status)
  );
}

function isPolicyDocumentObj(item: unknown): boolean {
  return (
    isPlainObject(item) &&
    isNonEmptyString(item.schemaVersion) &&
    isNonEmptyString(item.policyId) &&
    isNonEmptyString(item.policyVersion) &&
    isNonEmptyString(item.title) &&
    Array.isArray(item.fields) &&
    isPlainObject(item.expression)
  );
}

function isFailureEvidenceObj(item: unknown): boolean {
  return (
    isPlainObject(item) &&
    isNonEmptyString(item.caseId) &&
    isValidProvenance(item.provenance) &&
    isString(item.experimentId)
  );
}

function isAdaptiveComparisonObj(item: unknown): boolean {
  return (
    isPlainObject(item) &&
    isNonEmptyString(item.comparisonId) &&
    isValidProvenance(item.provenance)
  );
}

function isMinimizationObj(item: unknown): boolean {
  return (
    isPlainObject(item) &&
    isNonEmptyString(item.minimizationId) &&
    isNonEmptyString(item.sourceCaseId) &&
    isValidProvenance(item.provenance)
  );
}

function isCorrectionRunObj(item: unknown): boolean {
  return (
    isPlainObject(item) &&
    isNonEmptyString(item.runId) &&
    isValidProvenance(item.provenance) &&
    Array.isArray(item.cases)
  );
}

function isTransferRunObj(item: unknown): boolean {
  return (
    isPlainObject(item) &&
    isNonEmptyString(item.transferRunId) &&
    isValidProvenance(item.provenance)
  );
}

function isFairnessAuditObj(item: unknown): boolean {
  return (
    isPlainObject(item) &&
    isNonEmptyString(item.auditId) &&
    isValidProvenance(item.provenance) &&
    Array.isArray(item.pairs)
  );
}

function isRegistryRecordObj(item: unknown): boolean {
  return (
    isPlainObject(item) &&
    isNonEmptyString(item.id) &&
    isNonEmptyString(item.title) &&
    (item.source === 'local_draft' || item.source === 'demo_fixture' || item.source === 'backend') &&
    isValidProvenance(item.provenance) &&
    isPlainObject(item.configSnapshot) &&
    isPlainObject(item.reproducibility)
  );
}

function isExportEnvelopeObj(payload: unknown, label: string): ValidationOutcome<unknown> {
  return requireObject(payload, label, (obj) => {
    if (!isNonEmptyString(obj.schemaVersion)) return 'missing schemaVersion.';
    if (!isNonEmptyString(obj.exportedAtIso)) return 'missing exportedAtIso.';
    if (obj.credentialsExcluded !== true) return 'credentialsExcluded must be true.';
    return null;
  });
}

/** Extracts safe plain-text error messages from FastAPI HTTPException or Pydantic 422 payloads. */
export function extractFastApiErrorMessage(payload: unknown): string | undefined {
  if (!isPlainObject(payload)) return undefined;

  if (typeof payload.detail === 'string' && payload.detail.trim()) {
    return payload.detail.trim().slice(0, 280);
  }

  if (Array.isArray(payload.detail) && payload.detail.length > 0) {
    const messages = payload.detail
      .slice(0, 3)
      .map((entry) => {
        if (!isPlainObject(entry)) return null;
        const msg = typeof entry.msg === 'string' ? entry.msg.trim() : null;
        if (!msg) return null;
        const loc = Array.isArray(entry.loc)
          ? entry.loc
              .filter((part) => typeof part === 'string' || typeof part === 'number')
              .join('.')
          : '';
        return loc ? `${loc}: ${msg}` : msg;
      })
      .filter((item): item is string => Boolean(item));
    if (messages.length > 0) {
      return messages.join('; ').slice(0, 280);
    }
  }

  if (isPlainObject(payload.error) && typeof payload.error.message === 'string') {
    const msg = payload.error.message.trim();
    if (msg) return msg.slice(0, 280);
  }

  if (typeof payload.message === 'string' && payload.message.trim()) {
    return payload.message.trim().slice(0, 280);
  }

  return undefined;
}

export const validateBackendHealthResponse: ResponseValidator<BackendHealthResponse> = (payload) =>
  requireObject(payload, 'BackendHealthResponse', (obj) => {
    if (obj.status !== 'ok' && obj.status !== 'degraded') {
      return 'status must be "ok" or "degraded".';
    }
    if (!isBoolean(obj.z3Available)) return 'z3Available must be a boolean.';
    if (!isBoolean(obj.ollamaAvailable)) return 'ollamaAvailable must be a boolean.';
    if (!isNonEmptyString(obj.checkedAtIso)) return 'checkedAtIso must be a non-empty string.';
    if (obj.schemaVersion !== undefined && !isString(obj.schemaVersion)) {
      return 'schemaVersion must be a string when present.';
    }
    return null;
  });

export const validateExperimentMetadataList: ResponseValidator<ExperimentMetadata[]> = (payload) =>
  isArrayOf(payload, isExperimentMetadataObj, 'ExperimentMetadata');

export const validateCommandCenterSummary: ResponseValidator<CommandCenterSummary> = (payload) =>
  requireObject(payload, 'CommandCenterSummary', (obj) => {
    if (!isValidProvenance(obj.provenance)) return 'invalid provenance.';
    if (!isString(obj.dataOriginNotice)) return 'dataOriginNotice must be a string.';
    if (!isString(obj.signatureDefinition)) return 'signatureDefinition must be a string.';
    if (!Array.isArray(obj.metrics)) return 'metrics must be an array.';
    if (!Array.isArray(obj.recentFailures)) return 'recentFailures must be an array.';
    if (obj.experiment !== null && !isExperimentMetadataObj(obj.experiment)) {
      return 'experiment must be null or valid ExperimentMetadata.';
    }
    return null;
  });

export const validatePolicyDocument: ResponseValidator<PolicyDocument> = (payload) =>
  requireObject(payload, 'PolicyDocument', (obj) =>
    isPolicyDocumentObj(obj) ? null : 'missing required policy document fields.',
  );

export const validatePolicyDocumentList: ResponseValidator<PolicyDocument[]> = (payload) =>
  isArrayOf(payload, isPolicyDocumentObj, 'PolicyDocument');

export const validateValidationReport: ResponseValidator<ValidationReport> = (payload) =>
  requireObject(payload, 'ValidationReport', (obj) => {
    if (!isBoolean(obj.valid)) return 'valid must be a boolean.';
    if (!Array.isArray(obj.issues)) return 'issues must be an array.';
    return null;
  });

const VALID_ORACLE_STATUSES = new Set(['verdict', 'timeout', 'unknown', 'error']);

export const validateOracleVerifyResponse: ResponseValidator<OracleVerifyResponse> = (payload) =>
  requireObject(payload, 'OracleVerifyResponse', (obj) => {
    if (!isString(obj.status) || !VALID_ORACLE_STATUSES.has(obj.status)) {
      return 'status must be "verdict", "timeout", "unknown", or "error".';
    }
    if (obj.message !== undefined && !isString(obj.message)) {
      return 'message must be a string when present.';
    }
    return null;
  });

export const validateProviderDescriptorList: ResponseValidator<ProviderDescriptor[]> = (payload) =>
  isArrayOf(
    payload,
    (item) => {
      if (!isPlainObject(item) || !isNonEmptyString(item.providerId) || !isString(item.label)) return false;
      const capabilities = item.executionCapabilities;
      return capabilities === undefined || (
        isPlainObject(capabilities) && Object.values(capabilities).every((capability) =>
          isPlainObject(capability) &&
          (capability.mode === 'unavailable' || capability.mode === 'mock' || capability.mode === 'approved_manifest') &&
          isNonEmptyString(capability.reason) &&
          [capability.requestTimeoutMs, capability.solverTimeoutMs].every((timeout) =>
            timeout === undefined || (typeof timeout === 'number' && Number.isFinite(timeout) && timeout > 0),
          ),
        )
      );
    },
    'ProviderDescriptor',
  );

export const validateProviderModelDescriptorList: ResponseValidator<ProviderModelDescriptor[]> = (
  payload,
) =>
  isArrayOf(
    payload,
    (item) =>
      isPlainObject(item) && isNonEmptyString(item.modelId) && isNonEmptyString(item.providerId),
    'ProviderModelDescriptor',
  );

export const validateRemoteExperimentValidationResponse: ResponseValidator<
  RemoteExperimentValidationResponse
> = (payload) =>
  requireObject(payload, 'RemoteExperimentValidationResponse', (obj) => {
    if (!isBoolean(obj.valid)) return 'valid must be a boolean.';
    if (!isPlainObject(obj.configValidation)) return 'configValidation must be an object.';
    return null;
  });

export const validateExperimentCreateResponse: ResponseValidator<ExperimentCreateResponse> = (
  payload,
) =>
  requireObject(payload, 'ExperimentCreateResponse', (obj) => {
    if (!isNonEmptyString(obj.experimentId)) return 'experimentId must be a non-empty string.';
    if (!isString(obj.lifecycleState)) return 'lifecycleState must be a string.';
    if (!isNonEmptyString(obj.createdAtIso)) return 'createdAtIso must be a non-empty string.';
    return null;
  });

export const validateExecutionMonitorSnapshot: ResponseValidator<ExecutionMonitorSnapshot> = (
  payload,
) =>
  requireObject(payload, 'ExecutionMonitorSnapshot', (obj) => {
    if (!isString(obj.lifecycleState)) return 'lifecycleState must be a string.';
    if (!isValidProvenance(obj.provenance)) return 'invalid provenance.';
    if (!isNullableString(obj.experimentId)) return 'experimentId must be string or null.';
    return null;
  });

export const validateExperimentEventList: ResponseValidator<ExperimentEventRecord[]> = (payload) =>
  isArrayOf(
    payload,
    (item) =>
      isPlainObject(item) &&
      isNonEmptyString(item.eventId) &&
      isString(item.message) &&
      isValidProvenance(item.provenance),
    'ExperimentEventRecord',
  );

export const validateExperimentCaseList: ResponseValidator<ExperimentCaseRecord[]> = (payload) =>
  isArrayOf(
    payload,
    (item) =>
      isPlainObject(item) && isNonEmptyString(item.caseId) && isValidProvenance(item.provenance),
    'ExperimentCaseRecord',
  );

export const validateExperimentLifecycleActionResponse: ResponseValidator<
  ExperimentLifecycleActionResponse
> = (payload) =>
  requireObject(payload, 'ExperimentLifecycleActionResponse', (obj) => {
    if (!isNonEmptyString(obj.experimentId)) return 'experimentId must be a non-empty string.';
    if (!isString(obj.lifecycleState)) return 'lifecycleState must be a string.';
    if (!isString(obj.message)) return 'message must be a string.';
    return null;
  });

export const validateFailureEvidenceRecord: ResponseValidator<FailureEvidenceRecord> = (payload) =>
  requireObject(payload, 'FailureEvidenceRecord', (obj) =>
    isFailureEvidenceObj(obj) ? null : 'missing caseId, experimentId, or valid provenance.',
  );

export const validateFailureEvidenceList: ResponseValidator<FailureEvidenceRecord[]> = (payload) =>
  isArrayOf(payload, isFailureEvidenceObj, 'FailureEvidenceRecord');

export const validateFormalVerificationEvidence: ResponseValidator<FormalVerificationEvidence> = (
  payload,
) =>
  requireObject(payload, 'FormalVerificationEvidence', (obj) => {
    if (!isNonEmptyString(obj.caseId)) return 'caseId must be a non-empty string.';
    if (!isString(obj.solverStatus)) return 'solverStatus must be a string.';
    if (!isString(obj.outcomeStatus)) return 'outcomeStatus must be a string.';
    if (!isValidProvenance(obj.provenance)) return 'invalid provenance.';
    return null;
  });

export const validateEvidenceExportEnvelope: ResponseValidator<EvidenceExportEnvelope> = (
  payload,
) =>
  isExportEnvelopeObj(
    payload,
    'EvidenceExportEnvelope',
  ) as ValidationOutcome<EvidenceExportEnvelope>;

export const validateAdaptiveComparisonRecord: ResponseValidator<AdaptiveComparisonRecord> = (
  payload,
) =>
  requireObject(payload, 'AdaptiveComparisonRecord', (obj) =>
    isAdaptiveComparisonObj(obj) ? null : 'missing comparisonId or valid provenance.',
  );

export const validateAdaptiveComparisonList: ResponseValidator<AdaptiveComparisonRecord[]> = (
  payload,
) => isArrayOf(payload, isAdaptiveComparisonObj, 'AdaptiveComparisonRecord');

export const validateAdaptiveDecisionList: ResponseValidator<AdaptiveDecisionEvent[]> = (payload) =>
  isArrayOf(
    payload,
    (item) =>
      isPlainObject(item) && isFiniteNumber(item.stepIndex) && isString(item.rationale),
    'AdaptiveDecisionEvent',
  );

export const validateAdaptiveExportEnvelope: ResponseValidator<AdaptiveArenaExportEnvelope> = (
  payload,
) =>
  isExportEnvelopeObj(
    payload,
    'AdaptiveArenaExportEnvelope',
  ) as ValidationOutcome<AdaptiveArenaExportEnvelope>;

export const validateFailureMinimizationRecord: ResponseValidator<FailureMinimizationRecord> = (
  payload,
) =>
  requireObject(payload, 'FailureMinimizationRecord', (obj) =>
    isMinimizationObj(obj) ? null : 'missing minimizationId, sourceCaseId, or valid provenance.',
  );

export const validateFailureMinimizationList: ResponseValidator<FailureMinimizationRecord[]> = (
  payload,
) => isArrayOf(payload, isMinimizationObj, 'FailureMinimizationRecord');

export const validateMinimizerExportEnvelope: ResponseValidator<MinimizerExportEnvelope> = (
  payload,
) =>
  isExportEnvelopeObj(
    payload,
    'MinimizerExportEnvelope',
  ) as ValidationOutcome<MinimizerExportEnvelope>;

export const validateCorrectionRunRecord: ResponseValidator<CorrectionRunRecord> = (payload) =>
  requireObject(payload, 'CorrectionRunRecord', (obj) =>
    isCorrectionRunObj(obj) ? null : 'missing runId, cases array, or valid provenance.',
  );

export const validateCorrectionRunList: ResponseValidator<CorrectionRunRecord[]> = (payload) =>
  isArrayOf(payload, isCorrectionRunObj, 'CorrectionRunRecord');

export const validateCorrectionExportEnvelope: ResponseValidator<CorrectionLabExportEnvelope> = (
  payload,
) =>
  isExportEnvelopeObj(
    payload,
    'CorrectionLabExportEnvelope',
  ) as ValidationOutcome<CorrectionLabExportEnvelope>;

export const validateTransferRunRecord: ResponseValidator<TransferRunRecord> = (payload) =>
  requireObject(payload, 'TransferRunRecord', (obj) =>
    isTransferRunObj(obj) ? null : 'missing transferRunId or valid provenance.',
  );

export const validateTransferRunList: ResponseValidator<TransferRunRecord[]> = (payload) =>
  isArrayOf(payload, isTransferRunObj, 'TransferRunRecord');

export const validateTransferExportEnvelope: ResponseValidator<TransferAnalysisExportEnvelope> = (
  payload,
) =>
  isExportEnvelopeObj(
    payload,
    'TransferAnalysisExportEnvelope',
  ) as ValidationOutcome<TransferAnalysisExportEnvelope>;

export const validateLeakageCheckList: ResponseValidator<LeakageCheckItem[]> = (payload) =>
  isArrayOf(
    payload,
    (item) => isPlainObject(item) && isNonEmptyString(item.id) && isString(item.status),
    'LeakageCheckItem',
  );

export const validateStoredLeakageChecks: ResponseValidator<StoredLeakageChecks> = (payload, headers) => {
  if (headers?.get('X-FaultLine-Leakage-Mode') !== 'stored') {
    return { ok: false, message: 'Missing stored leakage provenance.' };
  }
  const checks = validateLeakageCheckList(payload);
  return checks.ok ? { ok: true, value: { mode: 'stored', checks: checks.value } } : checks;
};

export const validateFairnessAuditRunRecord: ResponseValidator<FairnessAuditRunRecord> = (
  payload,
) =>
  requireObject(payload, 'FairnessAuditRunRecord', (obj) =>
    isFairnessAuditObj(obj) ? null : 'missing auditId, pairs array, or valid provenance.',
  );

export const validateFairnessAuditRunList: ResponseValidator<FairnessAuditRunRecord[]> = (
  payload,
) => isArrayOf(payload, isFairnessAuditObj, 'FairnessAuditRunRecord');

export const validateFairnessExportEnvelope: ResponseValidator<FairnessExportEnvelope> = (
  payload,
) =>
  isExportEnvelopeObj(
    payload,
    'FairnessExportEnvelope',
  ) as ValidationOutcome<FairnessExportEnvelope>;

export const validateRegistryExperimentRecord: ResponseValidator<RegistryExperimentRecord> = (
  payload,
) =>
  requireObject(payload, 'RegistryExperimentRecord', (obj) =>
    isRegistryRecordObj(obj) ? null : 'missing required registry record fields.',
  );

export const validateRegistryExperimentList: ResponseValidator<RegistryExperimentRecord[]> = (
  payload,
) => isArrayOf(payload, isRegistryRecordObj, 'RegistryExperimentRecord');

export const validateRegistryExportEnvelope: ResponseValidator<RegistryExportEnvelope> = (
  payload,
) =>
  isExportEnvelopeObj(
    payload,
    'RegistryExportEnvelope',
  ) as ValidationOutcome<RegistryExportEnvelope>;
