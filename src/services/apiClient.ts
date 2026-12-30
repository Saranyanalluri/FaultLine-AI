import {
  AdaptiveArenaExportEnvelope,
  AdaptiveComparisonRecord,
  AdaptiveDecisionEvent,
  ApiResult,
  ApplicantCase,
  BackendHealthResponse,
  CommandCenterSummary,
  CorrectionDraftConfig,
  CorrectionLabExportEnvelope,
  CorrectionRunRecord,
  DataProvenance,
  EvidenceExportEnvelope,
  ExecutionMonitorSnapshot,
  ExperimentCaseRecord,
  ExperimentConfig,
  ExperimentCreateRequest,
  ExperimentCreateResponse,
  ExperimentEventRecord,
  ExperimentLifecycleActionResponse,
  ExperimentMetadata,
  FailureEvidenceRecord,
  FailureMinimizationRecord,
  FairnessAuditDraftConfig,
  FairnessAuditRunRecord,
  FairnessExportEnvelope,
  FormalVerificationEvidence,
  StoredLeakageChecks,
  MinimizerDraftConfig,
  MinimizerExportEnvelope,
  OracleVerifyRequest,
  OracleVerifyResponse,
  PolicyDocument,
  ProviderDescriptor,
  ProviderId,
  ProviderModelDescriptor,
  RegistryExperimentRecord,
  RegistryExportEnvelope,
  RemoteExperimentValidationResponse,
  TransferAnalysisExportEnvelope,
  TransferRunRecord,
  ValidationReport,
} from '../types';
import {
  extractFastApiErrorMessage,
  type ResponseValidator,
  validateAdaptiveComparisonList,
  validateAdaptiveComparisonRecord,
  validateAdaptiveDecisionList,
  validateAdaptiveExportEnvelope,
  validateBackendHealthResponse,
  validateCommandCenterSummary,
  validateCorrectionExportEnvelope,
  validateCorrectionRunList,
  validateCorrectionRunRecord,
  validateEvidenceExportEnvelope,
  validateExecutionMonitorSnapshot,
  validateExperimentCaseList,
  validateExperimentCreateResponse,
  validateExperimentEventList,
  validateExperimentLifecycleActionResponse,
  validateExperimentMetadataList,
  validateFailureEvidenceList,
  validateFailureEvidenceRecord,
  validateFailureMinimizationList,
  validateFailureMinimizationRecord,
  validateFairnessAuditRunList,
  validateFairnessAuditRunRecord,
  validateFairnessExportEnvelope,
  validateFormalVerificationEvidence,
  validateStoredLeakageChecks,
  validateMinimizerExportEnvelope,
  validateOracleVerifyResponse,
  validatePolicyDocument,
  validatePolicyDocumentList,
  validateProviderDescriptorList,
  validateProviderModelDescriptorList,
  validateRegistryExperimentList,
  validateRegistryExperimentRecord,
  validateRegistryExportEnvelope,
  validateRemoteExperimentValidationResponse,
  validateTransferExportEnvelope,
  validateTransferRunList,
  validateTransferRunRecord,
  validateValidationReport,
} from './apiValidation';

export interface ApiClientConfig {
  baseUrl: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface ApiRequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  manifestSha256?: string;
}

const DEFAULT_TIMEOUT_MS = 5000;

function normalizeSafeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return trimmed;
  } catch {
    return '';
  }
}

/**
 * Centralized FastAPI service abstraction.
 *
 * Enforces runtime JSON & schema validation, explicit request timeouts, caller
 * cancellation forwarding, structured FastAPI error parsing, and strict
 * provenance separation. Never fabricates research metrics, solver verdicts,
 * or backend health, and never falls back to demonstration fixtures on error.
 */
export class FaultLineApiClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(config: ApiClientConfig) {
    this.baseUrl = normalizeSafeBaseUrl(config.baseUrl);
    this.timeoutMs =
      typeof config.timeoutMs === 'number' &&
      Number.isFinite(config.timeoutMs) &&
      config.timeoutMs > 0
        ? config.timeoutMs
        : DEFAULT_TIMEOUT_MS;
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  public isConfigured(): boolean {
    return this.baseUrl.length > 0;
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public async checkHealth(
    options?: ApiRequestOptions,
  ): Promise<ApiResult<BackendHealthResponse>> {
    return this.request('/health', validateBackendHealthResponse, undefined, options);
  }

  /** Provisional FastAPI contract: GET /experiments */
  public async listExperiments(
    options?: ApiRequestOptions,
  ): Promise<ApiResult<ExperimentMetadata[]>> {
    return this.request('/experiments', validateExperimentMetadataList, undefined, options);
  }

  /** Provisional FastAPI contract: GET /command-center/summary?experiment_id={id} */
  public async getCommandCenterSummary(
    experimentId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<CommandCenterSummary>> {
    const encoded = encodeURIComponent(experimentId);
    return this.request(
      `/command-center/summary?experiment_id=${encoded}`,
      validateCommandCenterSummary,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: GET /policies */
  public async listPolicies(options?: ApiRequestOptions): Promise<ApiResult<PolicyDocument[]>> {
    return this.request('/policies', validatePolicyDocumentList, undefined, options);
  }

  /** Provisional FastAPI contract: GET /policies/{policy_id} */
  public async getPolicy(
    policyId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<PolicyDocument>> {
    return this.request(
      `/policies/${encodeURIComponent(policyId)}`,
      validatePolicyDocument,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: POST /policies/validate */
  public async validatePolicyRemote(
    policy: PolicyDocument,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<ValidationReport>> {
    return this.request(
      '/policies/validate',
      validateValidationReport,
      {
        method: 'POST',
        body: JSON.stringify(policy),
      },
      options,
    );
  }

  /** Provisional FastAPI contract: POST /oracle/verify */
  public async verifyWithOracle(
    policy: PolicyDocument,
    applicantCase: ApplicantCase,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<OracleVerifyResponse>> {
    const body: OracleVerifyRequest = {
      schemaVersion: policy.schemaVersion,
      policy,
      applicantCase,
    };
    return this.request(
      '/oracle/verify',
      validateOracleVerifyResponse,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
      options,
    );
  }

  /** Provisional FastAPI contract: GET /providers */
  public async listProviders(
    options?: ApiRequestOptions,
  ): Promise<ApiResult<ProviderDescriptor[]>> {
    return this.request('/providers', validateProviderDescriptorList, undefined, options);
  }

  /** Provisional FastAPI contract: GET /providers/{provider_id}/models */
  public async listProviderModels(
    providerId: ProviderId,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<ProviderModelDescriptor[]>> {
    return this.request(
      `/providers/${encodeURIComponent(providerId)}/models`,
      validateProviderModelDescriptorList,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: POST /experiments/validate */
  public async validateExperimentConfigRemote(
    config: ExperimentConfig,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<RemoteExperimentValidationResponse>> {
    return this.request(
      '/experiments/validate',
      validateRemoteExperimentValidationResponse,
      {
        method: 'POST',
        body: JSON.stringify(config),
      },
      options,
    );
  }

  /** Provisional FastAPI contract: POST /experiments */
  public async createExperiment(
    config: ExperimentConfig,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<ExperimentCreateResponse>> {
    const body: ExperimentCreateRequest = {
      schemaVersion: config.schemaVersion,
      config,
    };
    return this.request(
      '/experiments',
      validateExperimentCreateResponse,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
      options,
    );
  }

  /** Provisional FastAPI contract: GET /experiments/{experiment_id} */
  public async getExperimentStatus(
    experimentId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<ExecutionMonitorSnapshot>> {
    return this.request(
      `/experiments/${encodeURIComponent(experimentId)}`,
      validateExecutionMonitorSnapshot,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: GET /experiments/{experiment_id}/events */
  public async getExperimentEvents(
    experimentId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<ExperimentEventRecord[]>> {
    return this.request(
      `/experiments/${encodeURIComponent(experimentId)}/events`,
      validateExperimentEventList,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: GET /experiments/{experiment_id}/cases */
  public async getExperimentCases(
    experimentId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<ExperimentCaseRecord[]>> {
    return this.request(
      `/experiments/${encodeURIComponent(experimentId)}/cases`,
      validateExperimentCaseList,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: POST /experiments/{experiment_id}/cancel */
  public async cancelExperiment(
    experimentId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<ExperimentLifecycleActionResponse>> {
    return this.request(
      `/experiments/${encodeURIComponent(experimentId)}/cancel`,
      validateExperimentLifecycleActionResponse,
      { method: 'POST' },
      options,
    );
  }

  /** Provisional FastAPI contract: POST /experiments/{experiment_id}/pause */
  public async pauseExperiment(
    experimentId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<ExperimentLifecycleActionResponse>> {
    return this.request(
      `/experiments/${encodeURIComponent(experimentId)}/pause`,
      validateExperimentLifecycleActionResponse,
      { method: 'POST' },
      options,
    );
  }

  /** Provisional FastAPI contract: POST /experiments/{experiment_id}/resume */
  public async resumeExperiment(
    experimentId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<ExperimentLifecycleActionResponse>> {
    return this.request(
      `/experiments/${encodeURIComponent(experimentId)}/resume`,
      validateExperimentLifecycleActionResponse,
      { method: 'POST' },
      options,
    );
  }

  /** Canonical FastAPI contract: GET /failures */
  public async listFailures(
    options?: ApiRequestOptions,
  ): Promise<ApiResult<FailureEvidenceRecord[]>> {
    return this.request('/failures', validateFailureEvidenceList, undefined, options);
  }

  /** Canonical FastAPI contract: GET /failures/{case_id} */
  public async getFailure(
    caseId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<FailureEvidenceRecord>> {
    return this.request(
      `/failures/${encodeURIComponent(caseId)}`,
      validateFailureEvidenceRecord,
      undefined,
      options,
    );
  }

  /**
   * @deprecated Compatibility alias for canonical `GET /failures/{case_id}`.
   * Preserved so existing callers remain non-breaking until backend routes freeze.
   */
  public async getCase(
    caseId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<FailureEvidenceRecord>> {
    return this.request(
      `/cases/${encodeURIComponent(caseId)}`,
      validateFailureEvidenceRecord,
      undefined,
      options,
    );
  }

  /**
   * @deprecated Compatibility alias for canonical `GET /failures/{case_id}`.
   * Preserved so existing callers remain non-breaking until backend routes freeze.
   */
  public async getCaseEvidence(
    caseId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<FailureEvidenceRecord>> {
    return this.request(
      `/cases/${encodeURIComponent(caseId)}/evidence`,
      validateFailureEvidenceRecord,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: GET /cases/{case_id}/verification */
  public async getCaseVerification(
    caseId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<FormalVerificationEvidence>> {
    return this.request(
      `/cases/${encodeURIComponent(caseId)}/verification`,
      validateFormalVerificationEvidence,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: GET /cases/{case_id}/export */
  public async exportCaseEvidence(
    caseId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<EvidenceExportEnvelope>> {
    return this.request(
      `/cases/${encodeURIComponent(caseId)}/export`,
      validateEvidenceExportEnvelope,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: GET /adaptive/comparisons */
  public async listAdaptiveComparisons(
    options?: ApiRequestOptions,
  ): Promise<ApiResult<AdaptiveComparisonRecord[]>> {
    return this.request(
      '/adaptive/comparisons',
      validateAdaptiveComparisonList,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: GET /adaptive/comparisons/{comparison_id} */
  public async getAdaptiveComparison(
    comparisonId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<AdaptiveComparisonRecord>> {
    return this.request(
      `/adaptive/comparisons/${encodeURIComponent(comparisonId)}`,
      validateAdaptiveComparisonRecord,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: GET /adaptive/comparisons/{comparison_id}/decisions */
  public async getAdaptiveDecisions(
    comparisonId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<AdaptiveDecisionEvent[]>> {
    return this.request(
      `/adaptive/comparisons/${encodeURIComponent(comparisonId)}/decisions`,
      validateAdaptiveDecisionList,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: GET /adaptive/comparisons/{comparison_id}/export */
  public async exportAdaptiveComparison(
    comparisonId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<AdaptiveArenaExportEnvelope>> {
    return this.request(
      `/adaptive/comparisons/${encodeURIComponent(comparisonId)}/export`,
      validateAdaptiveExportEnvelope,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: GET /minimizer/runs */
  public async listMinimizationRuns(
    options?: ApiRequestOptions,
  ): Promise<ApiResult<FailureMinimizationRecord[]>> {
    return this.request(
      '/minimizer/runs',
      validateFailureMinimizationList,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: GET /minimizer/runs/{case_id} */
  public async getMinimizationRun(
    caseId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<FailureMinimizationRecord>> {
    return this.request(
      `/minimizer/runs/${encodeURIComponent(caseId)}`,
      validateFailureMinimizationRecord,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: POST /minimizer/runs */
  public async startMinimizationRun(
    config: MinimizerDraftConfig,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<FailureMinimizationRecord>> {
    return this.request(
      '/minimizer/runs',
      validateFailureMinimizationRecord,
      {
        method: 'POST',
        body: JSON.stringify(config),
      },
      options,
    );
  }

  /** Provisional FastAPI contract: GET /minimizer/runs/{case_id}/export */
  public async exportMinimizationRun(
    caseId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<MinimizerExportEnvelope>> {
    return this.request(
      `/minimizer/runs/${encodeURIComponent(caseId)}/export`,
      validateMinimizerExportEnvelope,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: GET /correction/runs */
  public async listCorrectionRuns(
    options?: ApiRequestOptions,
  ): Promise<ApiResult<CorrectionRunRecord[]>> {
    return this.request('/correction/runs', validateCorrectionRunList, undefined, options);
  }

  /** Provisional FastAPI contract: GET /correction/runs/{run_id} */
  public async getCorrectionRun(
    runId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<CorrectionRunRecord>> {
    return this.request(
      `/correction/runs/${encodeURIComponent(runId)}`,
      validateCorrectionRunRecord,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: POST /correction/runs */
  public async startCorrectionRun(
    config: CorrectionDraftConfig,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<CorrectionRunRecord>> {
    return this.request(
      '/correction/runs',
      validateCorrectionRunRecord,
      {
        method: 'POST',
        headers: options?.manifestSha256
          ? { 'X-FaultLine-Manifest-Sha256': options.manifestSha256 }
          : undefined,
        body: JSON.stringify(config),
      },
      options,
    );
  }

  /** Provisional FastAPI contract: GET /correction/runs/{run_id}/export */
  public async exportCorrectionRun(
    runId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<CorrectionLabExportEnvelope>> {
    return this.request(
      `/correction/runs/${encodeURIComponent(runId)}/export`,
      validateCorrectionExportEnvelope,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: GET /transfer/runs */
  public async listTransferRuns(
    options?: ApiRequestOptions,
  ): Promise<ApiResult<TransferRunRecord[]>> {
    return this.request('/transfer/runs', validateTransferRunList, undefined, options);
  }

  /** Provisional FastAPI contract: GET /transfer/runs/{run_id} */
  public async getTransferRun(
    runId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<TransferRunRecord>> {
    return this.request(
      `/transfer/runs/${encodeURIComponent(runId)}`,
      validateTransferRunRecord,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: GET /transfer/runs/{run_id}/export */
  public async exportTransferRun(
    runId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<TransferAnalysisExportEnvelope>> {
    return this.request(
      `/transfer/runs/${encodeURIComponent(runId)}/export`,
      validateTransferExportEnvelope,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: POST /transfer/runs/{run_id}/leakage-check */
  public async checkTransferLeakage(
    runId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<StoredLeakageChecks>> {
    return this.request(
      `/transfer/runs/${encodeURIComponent(runId)}/leakage-check`,
      validateStoredLeakageChecks,
      { method: 'POST' },
      options,
    );
  }

  /** Provisional FastAPI contract: GET /fairness/audits */
  public async listFairnessAudits(
    options?: ApiRequestOptions,
  ): Promise<ApiResult<FairnessAuditRunRecord[]>> {
    return this.request('/fairness/audits', validateFairnessAuditRunList, undefined, options);
  }

  /** Provisional FastAPI contract: GET /fairness/audits/{audit_id} */
  public async getFairnessAudit(
    auditId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<FairnessAuditRunRecord>> {
    return this.request(
      `/fairness/audits/${encodeURIComponent(auditId)}`,
      validateFairnessAuditRunRecord,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: POST /fairness/audits */
  public async startFairnessAudit(
    config: FairnessAuditDraftConfig,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<FairnessAuditRunRecord>> {
    return this.request(
      '/fairness/audits',
      validateFairnessAuditRunRecord,
      {
        method: 'POST',
        headers: options?.manifestSha256
          ? { 'X-FaultLine-Manifest-Sha256': options.manifestSha256 }
          : undefined,
        body: JSON.stringify(config),
      },
      options,
    );
  }

  /** Provisional FastAPI contract: GET /fairness/audits/{audit_id}/export */
  public async exportFairnessAudit(
    auditId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<FairnessExportEnvelope>> {
    return this.request(
      `/fairness/audits/${encodeURIComponent(auditId)}/export`,
      validateFairnessExportEnvelope,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: GET /registry/experiments */
  public async listRegistryExperiments(
    options?: ApiRequestOptions,
  ): Promise<ApiResult<RegistryExperimentRecord[]>> {
    return this.request(
      '/registry/experiments',
      validateRegistryExperimentList,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: GET /registry/experiments/{experiment_id} */
  public async getRegistryExperiment(
    experimentId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<RegistryExperimentRecord>> {
    return this.request(
      `/registry/experiments/${encodeURIComponent(experimentId)}`,
      validateRegistryExperimentRecord,
      undefined,
      options,
    );
  }

  /** Provisional FastAPI contract: GET /registry/experiments/{experiment_id}/export */
  public async exportRegistryExperiment(
    experimentId: string,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<RegistryExportEnvelope>> {
    return this.request(
      `/registry/experiments/${encodeURIComponent(experimentId)}/export`,
      validateRegistryExportEnvelope,
      undefined,
      options,
    );
  }

  protected async request<T>(
    path: string,
    validator: ResponseValidator<T>,
    init?: RequestInit,
    options?: ApiRequestOptions,
  ): Promise<ApiResult<T>> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        provenance: DataProvenance.UNAVAILABLE,
        error: {
          code: 'BACKEND_UNAVAILABLE',
          path,
          message:
            'No valid FastAPI backend endpoint is configured. Running in frontend preview mode.',
        },
      };
    }

    const externalSignal = options?.signal ?? init?.signal ?? undefined;
    if (externalSignal?.aborted) {
      return {
        ok: false,
        provenance: DataProvenance.UNAVAILABLE,
        error: {
          code: 'CANCELLED',
          path,
          message: `Request to ${path} was cancelled before sending.`,
        },
      };
    }

    const effectiveTimeoutMs =
      typeof options?.timeoutMs === 'number' &&
      Number.isFinite(options.timeoutMs) &&
      options.timeoutMs > 0
        ? options.timeoutMs
        : this.timeoutMs;

    const controller = new AbortController();
    let timedOut = false;
    let cancelledByCaller = false;

    const onExternalAbort = () => {
      cancelledByCaller = true;
      controller.abort();
    };
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

    const timer = globalThis.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, effectiveTimeoutMs);

    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...init?.headers,
        },
      });

      const requestId = response.headers.get('x-request-id') ?? undefined;
      const contentType = response.headers.get('content-type') ?? '';

      if (!response.ok) {
        let parsedDetail: string | undefined;
        if (contentType.toLowerCase().includes('json')) {
          try {
            const errBody: unknown = await response.json();
            parsedDetail = extractFastApiErrorMessage(errBody);
          } catch {
            // Keep generic HTTP error message if error body is malformed JSON.
          }
        }
        return {
          ok: false,
          provenance: DataProvenance.FAILED,
          error: {
            code: 'HTTP_ERROR',
            statusCode: response.status,
            requestId,
            path,
            message: parsedDetail
              ? `HTTP ${response.status} for ${path}: ${parsedDetail}`
              : `Backend returned HTTP ${response.status} for ${path}.`,
          },
        };
      }

      if (response.status === 204) {
        return {
          ok: false,
          provenance: DataProvenance.FAILED,
          error: {
            code: 'INVALID_RESPONSE',
            statusCode: response.status,
            requestId,
            path,
            message: `Backend returned empty HTTP 204 response for ${path} where JSON was expected.`,
          },
        };
      }

      if (contentType && !contentType.toLowerCase().includes('json')) {
        return {
          ok: false,
          provenance: DataProvenance.FAILED,
          error: {
            code: 'INVALID_RESPONSE',
            statusCode: response.status,
            requestId,
            path,
            message: `Expected JSON response for ${path}, received "${contentType}".`,
          },
        };
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        return {
          ok: false,
          provenance: DataProvenance.FAILED,
          error: {
            code: 'INVALID_RESPONSE',
            statusCode: response.status,
            requestId,
            path,
            message: `Backend returned malformed JSON for ${path}.`,
          },
        };
      }

      const validated = validator(payload, response.headers);
      if (!validated.ok) {
        return {
          ok: false,
          provenance: DataProvenance.FAILED,
          error: {
            code: 'SCHEMA_MISMATCH',
            statusCode: response.status,
            requestId,
            path,
            message: `Schema validation failed for ${path}: ${validated.message}`,
          },
        };
      }

      return {
        ok: true,
        data: validated.value,
        provenance: DataProvenance.BACKEND_VERIFIED,
      };
    } catch {
      if (cancelledByCaller) {
        return {
          ok: false,
          provenance: DataProvenance.UNAVAILABLE,
          error: {
            code: 'CANCELLED',
            path,
            message: `Request to ${path} was cancelled.`,
          },
        };
      }
      if (timedOut) {
        return {
          ok: false,
          provenance: DataProvenance.UNAVAILABLE,
          error: {
            code: 'TIMEOUT',
            path,
            message: `Request to ${path} timed out after ${effectiveTimeoutMs} ms.`,
          },
        };
      }
      return {
        ok: false,
        provenance: DataProvenance.UNAVAILABLE,
        error: {
          code: 'NETWORK_ERROR',
          path,
          message: `Unable to reach backend endpoint at ${this.baseUrl}.`,
        },
      };
    } finally {
      globalThis.clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }
}

export function isValidBackendUrlDraft(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) {
    return true;
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function createApiClient(
  baseUrl = '',
  options?: Omit<ApiClientConfig, 'baseUrl'>,
): FaultLineApiClient {
  return new FaultLineApiClient({ baseUrl, ...options });
}
