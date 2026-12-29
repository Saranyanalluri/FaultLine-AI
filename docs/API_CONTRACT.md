# FaultLine AI — FastAPI Integration Contract (`v0.1.0-provisional`)

This document consolidates the complete HTTP/JSON contract expected by the FaultLine AI React frontend (`src/services/apiClient.ts`, `src/services/apiValidation.ts`, and `src/services/*Repository.ts`) when the separate Python / FastAPI / Z3 / Ollama backend is implemented.

> **Status**: Provisional frontend-defined contract (`0.1.0-provisional`). P10 implements the FastAPI routes listed below inside the isolated `faultline_backend.api` subpackage (preserving top-level `faultline_backend/*.py` byte-identical to P6 checkpoint `8d044b7`). It provides SQLite persistence (`FaultLineStore`), strict config validation, sequential execution with cooperative cancellation, exact model matching, real `/minimizer/runs` & `/correction/runs` execution, credential redaction, and honest default availability (`GET /health` reports `degraded` with `z3Available: true` and `ollamaAvailable: false` until a real Ollama inference adapter is attached). Execution endpoints requiring a model return `503` when no inference adapter is attached. An explicit `--mock-e2e` flag attaches a deterministic offline mock provider strictly tagging generated records `DEMO_FIXTURE` / `illustrative_only`.

---

## 1. Transport, Security & Provenance Rules

### Base URL & Protocol
- Only `http://` and `https://` base URLs are accepted by `FaultLineApiClient` and System Settings (`isValidBackendUrlDraft`).
- Invalid or non-HTTP(S) URLs (such as `javascript:` or malformed strings) are treated as unconfigured (`BACKEND_UNAVAILABLE`) and never invoke `fetch`.
- Trailing slashes are stripped before appending endpoint paths.

### Headers
- Request headers sent by the frontend:
  - `Accept: application/json`
  - `Content-Type: application/json`
- Recommended backend response headers:
  - `Content-Type: application/json; charset=utf-8`
  - `x-request-id: <opaque-correlation-id>` (captured on errors for debugging)
  - CORS headers allowing only the configured frontend origin(s), `GET`/`POST`, `Content-Type`, and exposing `x-request-id`.

### Timeouts & Cancellation
- Default request timeout: **`5000 ms`** (`ApiClientConfig.timeoutMs`).
- Per-request override supported via `ApiRequestOptions.timeoutMs`.
- Caller cancellation supported via `ApiRequestOptions.signal` (`AbortSignal`).
- Timeout vs. cancellation are distinguished cleanly:
  - Caller abort -> `code: "CANCELLED"`, `provenance: "UNAVAILABLE"`
  - Timer expiry -> `code: "TIMEOUT"`, `provenance: "UNAVAILABLE"`

### Credentials & Secrets
- The frontend **never** collects, persists, or exports API keys, bearer tokens, or provider credentials in `localStorage` or JSON exports.
- All model provider credentials (e.g., Gemini API keys, OpenAI-compatible keys, local Ollama hosts) must reside exclusively server-side in backend environment variables or secret stores.

### Workspace Mode & Fallback Rules
- Every new browser session starts in `WorkspaceMode.FRONTEND_PREVIEW` (never persisted).
- Repositories **never** issue HTTP requests while in `FRONTEND_PREVIEW`, even if the user saved an unverified backend URL draft.
- When a `LIVE_BACKEND` request fails (`HTTP_ERROR`, `NETWORK_ERROR`, `TIMEOUT`, `INVALID_RESPONSE`, `SCHEMA_MISMATCH`), repositories **never** fall back automatically to `DEMO_FIXTURE` data.
- Demonstration fixtures are strictly isolated to explicit `WorkspaceMode.DEMO_FIXTURES` sessions.

---

## 2. Canonical Error Envelope & `ApiResult<T>`

### Frontend `ApiResult<T>` (`src/types/domain.ts`)
```ts
export type DataLoadState = 'loading' | 'empty' | 'unavailable' | 'failed' | 'verified';

export type ApiClientErrorCode =
  | 'BACKEND_UNAVAILABLE'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'CANCELLED'
  | 'HTTP_ERROR'
  | 'INVALID_RESPONSE'
  | 'SCHEMA_MISMATCH';

export interface ApiClientError {
  code: ApiClientErrorCode;
  message: string;
  statusCode?: number;
  requestId?: string;
  path?: string;
}

export type ApiResult<T> =
  | { ok: true; data: T; provenance: 'BACKEND_VERIFIED' }
  | { ok: false; error: ApiClientError; provenance: 'UNAVAILABLE' | 'FAILED' };
```

### Supported FastAPI Error Payloads
On non-2xx HTTP responses with JSON `Content-Type`, `extractFastApiErrorMessage` parses:
1. FastAPI `HTTPException`: `{ "detail": "Plain text error reason" }`
2. FastAPI / Pydantic v2 `422 Unprocessable Entity`:
   `{ "detail": [{ "loc": ["body", "field"], "msg": "Field required", "type": "missing" }] }`
3. Structured wrapper: `{ "error": { "message": "..." } }` or `{ "message": "..." }`

Messages are truncated to 280 characters and always rendered as plain text (never injected as HTML).

### Runtime Validation Failure Mapping
| Condition | `error.code` | `provenance` | `loadState` |
| --- | --- | --- | --- |
| Unconfigured / invalid base URL | `BACKEND_UNAVAILABLE` | `UNAVAILABLE` | `unavailable` |
| Caller `AbortSignal` fired | `CANCELLED` | `UNAVAILABLE` | `unavailable` |
| Request exceeded `timeoutMs` | `TIMEOUT` | `UNAVAILABLE` | `unavailable` |
| Network exception / unreachable host | `NETWORK_ERROR` | `UNAVAILABLE` | `unavailable` |
| HTTP 4xx / 5xx | `HTTP_ERROR` | `FAILED` | `failed` |
| HTTP 204, non-JSON `Content-Type`, or JSON parse error | `INVALID_RESPONSE` | `FAILED` | `failed` |
| Valid JSON failing runtime contract validator | `SCHEMA_MISMATCH` | `FAILED` | `failed` |
| Valid JSON array `[]` | *(ok: true)* | `BACKEND_VERIFIED` | `empty` |
| Valid JSON payload with records / object | *(ok: true)* | `BACKEND_VERIFIED` | `verified` |

---

## 3. Canonical Endpoint Inventory (All 12 Modules)

All paths are relative to `baseUrl`. Path parameters are URL-encoded with `encodeURIComponent`.

### Core Health & Command Center (`/`, `/settings`)
| Method | Path | Request Body | Response Schema | Validator (`apiValidation.ts`) |
| --- | --- | --- | --- | --- |
| `GET` | `/health` | — | `BackendHealthResponse` | `validateBackendHealthResponse` |
| `GET` | `/settings` | — | Public non-secret config + `z3Version` + `mockInferenceActive` | Server-side sanitized payload |
| `GET` | `/experiments` | — | `ExperimentMetadata[]` | `validateExperimentMetadataList` |
| `GET` | `/command-center/summary?experiment_id={id}` | — | `CommandCenterSummary` | `validateCommandCenterSummary` |

### Policy Studio (`/policies`)
| Method | Path | Request Body | Response Schema | Validator |
| --- | --- | --- | --- | --- |
| `GET` | `/policies` | — | `PolicyDocument[]` | `validatePolicyDocumentList` |
| `GET` | `/policies/{policy_id}` | — | `PolicyDocument` | `validatePolicyDocument` |
| `POST` | `/policies/validate` | `PolicyDocument` | `ValidationReport` | `validateValidationReport` |
| `POST` | `/oracle/verify` | `OracleVerifyRequest` | `OracleVerifyResponse` | `validateOracleVerifyResponse` |

### Stress Test Lab (`/stress-test`)
| Method | Path | Request Body | Response Schema | Validator |
| --- | --- | --- | --- | --- |
| `GET` | `/providers` | — | `ProviderDescriptor[]` | `validateProviderDescriptorList` |
| `GET` | `/providers/{provider_id}/models` | — | `ProviderModelDescriptor[]` | `validateProviderModelDescriptorList` |
| `POST` | `/experiments/validate` | `ExperimentConfig` | `RemoteExperimentValidationResponse` | `validateRemoteExperimentValidationResponse` |
| `POST` | `/experiments` | `ExperimentCreateRequest` | `ExperimentCreateResponse` | `validateExperimentCreateResponse` |
| `GET` | `/experiments/{experiment_id}` | — | `ExecutionMonitorSnapshot` | `validateExecutionMonitorSnapshot` |
| `GET` | `/experiments/{experiment_id}/events` | — | `ExperimentEventRecord[]` | `validateExperimentEventList` |
| `GET` | `/experiments/{experiment_id}/cases` | — | `ExperimentCaseRecord[]` | `validateExperimentCaseList` |
| `POST` | `/experiments/{experiment_id}/cancel` | — | `ExperimentLifecycleActionResponse` | `validateExperimentLifecycleActionResponse` |
| `POST` | `/experiments/{experiment_id}/pause` | — | `ExperimentLifecycleActionResponse` | `validateExperimentLifecycleActionResponse` |
| `POST` | `/experiments/{experiment_id}/resume` | — | `ExperimentLifecycleActionResponse` | `validateExperimentLifecycleActionResponse` |

### Failure Explorer & Proof Inspector (`/failures`, `/proofs`)
| Method | Path | Status | Response Schema | Validator |
| --- | --- | --- | --- | --- |
| `GET` | `/failures` | Canonical | `FailureEvidenceRecord[]` | `validateFailureEvidenceList` |
| `GET` | `/failures/{case_id}` | Canonical | `FailureEvidenceRecord` | `validateFailureEvidenceRecord` |
| `GET` | `/cases/{case_id}` | Deprecated alias | `FailureEvidenceRecord` | `validateFailureEvidenceRecord` |
| `GET` | `/cases/{case_id}/evidence` | Deprecated alias | `FailureEvidenceRecord` | `validateFailureEvidenceRecord` |
| `GET` | `/cases/{case_id}/verification` | Canonical | `FormalVerificationEvidence` | `validateFormalVerificationEvidence` |
| `GET` | `/cases/{case_id}/export` | Canonical | `EvidenceExportEnvelope` | `validateEvidenceExportEnvelope` |

> **Deduplication note**: `GET /cases/{case_id}` and `GET /cases/{case_id}/evidence` remain temporarily as compatibility aliases for canonical `GET /failures/{case_id}`. The backend only needs to implement the canonical route unless supporting older clients.

### Adaptive Arena (`/adaptive`)
| Method | Path | Request Body | Response Schema | Validator |
| --- | --- | --- | --- | --- |
| `GET` | `/adaptive/comparisons` | — | `AdaptiveComparisonRecord[]` | `validateAdaptiveComparisonList` |
| `GET` | `/adaptive/comparisons/{comparison_id}` | — | `AdaptiveComparisonRecord` | `validateAdaptiveComparisonRecord` |
| `GET` | `/adaptive/comparisons/{comparison_id}/decisions` | — | `AdaptiveDecisionEvent[]` | `validateAdaptiveDecisionList` |
| `GET` | `/adaptive/comparisons/{comparison_id}/export` | — | `AdaptiveArenaExportEnvelope` | `validateAdaptiveExportEnvelope` |

### Failure Minimizer (`/minimizer`)
| Method | Path | Request Body | Response Schema | Validator |
| --- | --- | --- | --- | --- |
| `GET` | `/minimizer/runs` | — | `FailureMinimizationRecord[]` | `validateFailureMinimizationList` |
| `GET` | `/minimizer/runs/{case_id}` | — | `FailureMinimizationRecord` | `validateFailureMinimizationRecord` |
| `POST` | `/minimizer/runs` | `MinimizerDraftConfig` | `FailureMinimizationRecord` | `validateFailureMinimizationRecord` |
| `GET` | `/minimizer/runs/{case_id}/export` | — | `MinimizerExportEnvelope` | `validateMinimizerExportEnvelope` |

### Correction Lab (`/correction`) — Population A
| Method | Path | Request Body | Response Schema | Validator |
| --- | --- | --- | --- | --- |
| `GET` | `/correction/runs` | — | `CorrectionRunRecord[]` | `validateCorrectionRunList` |
| `GET` | `/correction/runs/{run_id}` | — | `CorrectionRunRecord` | `validateCorrectionRunRecord` |
| `POST` | `/correction/runs` | `CorrectionDraftConfig` | `CorrectionRunRecord` | `validateCorrectionRunRecord` |
| `GET` | `/correction/runs/{run_id}/export` | — | `CorrectionLabExportEnvelope` | `validateCorrectionExportEnvelope` |

### Transfer Analysis (`/transfer`) — Population B
| Method | Path | Request Body | Response Schema | Validator |
| --- | --- | --- | --- | --- |
| `GET` | `/transfer/runs` | — | `TransferRunRecord[]` | `validateTransferRunList` |
| `GET` | `/transfer/runs/{run_id}` | — | `TransferRunRecord` | `validateTransferRunRecord` |
| `GET` | `/transfer/runs/{run_id}/export` | — | `TransferAnalysisExportEnvelope` | `validateTransferExportEnvelope` |
| `POST` | `/transfer/runs/{run_id}/leakage-check` | — | `LeakageCheckItem[]` | `validateLeakageCheckList` |

### Fairness Auditor (`/fairness`)
| Method | Path | Request Body | Response Schema | Validator |
| --- | --- | --- | --- | --- |
| `GET` | `/fairness/audits` | — | `FairnessAuditRunRecord[]` | `validateFairnessAuditRunList` |
| `GET` | `/fairness/audits/{audit_id}` | — | `FairnessAuditRunRecord` | `validateFairnessAuditRunRecord` |
| `POST` | `/fairness/audits` | `FairnessAuditDraftConfig` | `FairnessAuditRunRecord` | `validateFairnessAuditRunRecord` |
| `GET` | `/fairness/audits/{audit_id}/export` | — | `FairnessExportEnvelope` | `validateFairnessExportEnvelope` |

### Experiment Registry (`/experiments`)
| Method | Path | Request Body | Response Schema | Validator |
| --- | --- | --- | --- | --- |
| `GET` | `/registry/experiments` | — | `RegistryExperimentRecord[]` | `validateRegistryExperimentList` |
| `GET` | `/registry/experiments/{experiment_id}` | — | `RegistryExperimentRecord` | `validateRegistryExperimentRecord` |
| `GET` | `/registry/experiments/{experiment_id}/export` | — | `RegistryExportEnvelope` | `validateRegistryExportEnvelope` |

---

### P2 `/oracle/verify` behavior

- Request body: `OracleVerifyRequest` (`schemaVersion`, `policy`, `applicantCase`). Extra fields are rejected. Requests with an unsupported `schemaVersion` or structurally invalid policy/case return `422` with a plain-text `detail`.
- Response body: HTTP `200` with `status` equal to `verdict`, `timeout`, `unknown`, or `error`; optional `verdict`, `solverExpression`, `unsatCore`, `witnesses`, and `message` (omitted when null).
- `verdict` is set only for `status: "verdict"` and is assigned solely by Z3 from the dual-query SAT/UNSAT matrix.
- `witnesses` are solver-generated maps of field ID to exact raw string value. `unsatCore` contains labeled fact/domain/policy clauses. `solverExpression` contains a deterministic SMT-LIB script for both queries.
- Response redaction applies as on all other JSON endpoints.

## 4. Key Request/Response Schema Highlights

Refer to the domain schema documents in `docs/` for complete field-level TypeScript definitions:
- `docs/POLICY_SCHEMA.md` (`PolicyDocument`, `ApplicantCase`, `ValidationReport`, `OracleVerifyRequest`/`Response`)
- `docs/EXPERIMENT_SCHEMA.md` (`ExperimentConfig`, `ExecutionMonitorSnapshot`, `ExperimentCaseRecord`, `ExperimentEventRecord`)
- `docs/EVIDENCE_SCHEMA.md` (`FailureEvidenceRecord`, `FormalVerificationEvidence`, `EvidenceExportEnvelope`)
- `docs/ADAPTIVE_MINIMIZER_SCHEMA.md` (`AdaptiveComparisonRecord`, `AdaptiveDecisionEvent`, `FailureMinimizationRecord`)
- `docs/CORRECTION_TRANSFER_SCHEMA.md` (`CorrectionRunRecord`, `TransferRunRecord`, `LeakageCheckItem`)
- `docs/FAIRNESS_SCHEMA.md` (`FairnessAuditRunRecord`, `CounterfactualPairRecord`, `FairnessExportEnvelope`)
- `docs/REGISTRY_SETTINGS_SCHEMA.md` (`RegistryExperimentRecord`, `RegistryExportEnvelope`, `ExecutionDefaultsConfig`)

### Minimum Required Health Response (`GET /health`)
```json
{
  "status": "ok",
  "z3Available": true,
  "ollamaAvailable": true,
  "checkedAtIso": "2026-12-23T08:00:00.000Z",
  "schemaVersion": "0.1.0-provisional"
}
```
The P2 implementation returns `status: "degraded"` with `z3Available: true` and `ollamaAvailable: false`, because Z3 is implemented and Ollama inference is not. `checkedAtIso` is generated per request. All fields except `schemaVersion` are strictly validated at runtime; missing or non-boolean availability flags trigger `SCHEMA_MISMATCH`.

### Minimum Required Export Envelope Fields
All `*/export` endpoints must return:
```json
{
  "schemaVersion": "0.1.0-provisional",
  "exportedAtIso": "2026-12-23T08:00:00.000Z",
  "credentialsExcluded": true
}
```
Backend export serializers must recursively strip any API keys, tokens, secrets, passwords, or auth headers before responding.

---

## 5. Backend Implementation Requirements (Python / FastAPI / Z3 / Ollama)

1. **Strict Provenance & Null Semantics**: Return `null` for any unmeasured, timed-out, or unavailable count/rate/version/SHA — never coerce missing values to `0` or `"unknown"`.
2. **Formal Verdict vs. Execution Outcome Separation**: Keep Z3 entailment verdicts (`ELIGIBLE`, `NOT_ELIGIBLE`, `UNDETERMINABLE`, `CONTRADICTORY`) strictly separate from execution states (`SOLVER_TIMEOUT`, `SOLVER_UNKNOWN`, `MALFORMED_MODEL_RESPONSE`, `EXECUTION_ERROR`).
3. **Population Separation**: Never pool Population A (`correction_cohort`) and Population B (`held_out_transfer`) records or denominators.
4. **Prompt Isolation**: Exclude expected formal verdicts, reference expectations, and Z3 witnesses from target model prompts.
5. **Credential Hygiene**: Keep all provider credentials server-side in environment variables. Never echo secrets in `/providers`, `/registry/experiments`, or `*/export` payloads. P1 implements env-only loading and recursive response/export redaction for its available endpoints.
6. **Deterministic Reproducibility**: Honor generation seeds, held-out seeds, solver timeouts, and `maxConcurrency` safeguards; return real Z3 version and backend commit SHA only when directly inspected.
7. **HTTP Status Accuracy**: Return `404` when an explicit `case_id` / `experiment_id` / `run_id` is absent (never silently substitute another record), `422` for validation failures, and `500`/`503` for provider failures. The `/oracle/verify` endpoint follows its existing frontend response contract by returning HTTP `200` with `status: "timeout" | "unknown" | "error"` for solver failures, and `422` for invalid input.
8. **Plain-Text Untrusted Fields**: Return model outputs and event messages as raw text strings; the frontend never renders them as HTML.
9. **Empty Collections vs. Errors**: Return HTTP `200` with `[]` when no records exist so the frontend distinguishes `empty` from `unavailable` and `failed`.
