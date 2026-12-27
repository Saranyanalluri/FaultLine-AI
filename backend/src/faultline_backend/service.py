"""Local FastAPI service for FaultLine AI (P1–P10 contract).

Preserves the existing P1/P2 endpoints and honest ``/health`` semantics.
By default, no live or mocked inference endpoint is attached: collection
routes return ``[]``, missing explicit IDs return ``404``, and execution routes
requiring a model return ``503``. Controlled mock inference can be injected
explicitly for offline/E2E verification and tags all generated evidence
``DEMO_FIXTURE`` / ``illustrative_only``.
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import StrictBool
from starlette.middleware.base import BaseHTTPMiddleware

from .api_models import (
    CorrectionRunRequestBody,
    ExperimentCreateRequestBody,
    FairnessAuditRequestBody,
    MinimizerRunRequestBody,
)
from .arena import DataProvenance
from .config import BackendSettings, load_settings
from .correction import (
    CORRECTION_SCHEMA_VERSION,
    GuidanceArtifact,
    assess_guidance_disclosure,
    export_correction_run,
)
from .fairness import (
    FAIRNESS_SCHEMA_VERSION,
    PerturbedAttributeId,
    export_fairness_audit,
    run_fairness_audit,
)
from .ollama_adapter import OllamaModelInfo, OllamaProviderAdapter
from .oracle import (
    OracleValidationError,
    OracleVerifyRequest,
    OracleVerifyResponse,
    QueryRunner,
    verify_policy,
    z3_available,
    z3_version,
)
from .policy import POLICY_SCHEMA_VERSION, FaultLineModel, PolicyDocument
from .redaction import sanitize_payload
from .store import FaultLineStore, InvalidLifecycleTransitionError, StoreNotFoundError
from .templates import BASIC_SCHOLARSHIP_REFERENCE_CASES, BUNDLED_POLICY_TEMPLATES
from .transfer import TRANSFER_SCHEMA_VERSION, export_transfer_run
from .validation import ValidationReport, validate_policy_structure

SERVICE_SCHEMA_VERSION = "0.1.0-provisional"
SERVICE_VERSION = "0.2.0"


class HealthResponse(FaultLineModel):
    status: Literal["ok", "degraded"]
    z3_available: StrictBool
    ollama_available: StrictBool
    checked_at_iso: str
    schema_version: str = SERVICE_SCHEMA_VERSION


def utc_now_iso() -> str:
    return (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


class ResponseHygieneMiddleware(BaseHTTPMiddleware):
    """Adds a request ID and sanitizes JSON responses for credentials/secrets."""

    def __init__(self, app, *, secret_values: tuple[str, ...] = ()) -> None:
        super().__init__(app)
        self._secret_values = tuple(value for value in secret_values if value)

    async def dispatch(self, request, call_next):
        request_id = uuid.uuid4().hex
        response = await call_next(request)
        response.headers["x-request-id"] = request_id

        content_type = response.headers.get("content-type", "")
        if "application/json" not in content_type.lower():
            return response

        body = b""
        async for chunk in response.body_iterator:
            body += chunk

        headers = {
            key: value
            for key, value in response.headers.items()
            if key.lower() not in {"content-length", "content-type"}
        }
        headers["x-request-id"] = request_id

        try:
            payload = json.loads(body)
        except (UnicodeDecodeError, json.JSONDecodeError):
            return Response(
                content=body,
                status_code=response.status_code,
                headers=headers,
                media_type="application/json",
            )

        sanitized = sanitize_payload(payload, self._secret_values)
        payload_bytes = json.dumps(
            sanitized, ensure_ascii=False, allow_nan=False
        ).encode("utf-8")
        return Response(
            content=payload_bytes,
            status_code=response.status_code,
            headers=headers,
            media_type="application/json",
        )


def _policy_copy(policy: PolicyDocument) -> PolicyDocument:
    return PolicyDocument.model_validate(
        policy.model_dump(by_alias=True, exclude_none=True, mode="json")
    )


def _export_envelope(
    envelope_type: str,
    body_key: str,
    payload: dict[str, Any],
    secret_values: tuple[str, ...],
    *,
    schema_version: str = SERVICE_SCHEMA_VERSION,
) -> dict[str, Any]:
    return sanitize_payload(
        {
            "envelopeType": envelope_type,
            "schemaVersion": schema_version,
            "exportedAtIso": utc_now_iso(),
            "credentialsExcluded": True,
            "isDemoFixture": payload.get("provenance") == DataProvenance.DEMO_FIXTURE.value,
            body_key: payload,
        },
        secret_values,
    )


def _register_routes(
    app: FastAPI,
    settings: BackendSettings,
    store: FaultLineStore,
    *,
    query_runner: QueryRunner | None = None,
    inference_adapter: OllamaProviderAdapter | None = None,
    inference_model: OllamaModelInfo | None = None,
    is_mock_inference: bool = False,
) -> None:
    secret_values = settings.secret_values()

    def _require_adapter() -> tuple[OllamaProviderAdapter, OllamaModelInfo, DataProvenance]:
        if inference_adapter is None or inference_model is None:
            raise HTTPException(
                status_code=503,
                detail=(
                    "No model inference adapter is attached to this HTTP service. "
                    "Live inference requires explicit authorization and configuration."
                ),
            )
        prov = DataProvenance.DEMO_FIXTURE if is_mock_inference else DataProvenance.BACKEND_VERIFIED
        return inference_adapter, inference_model, prov

    # ------------------------------------------------------------------
    # Health & Settings
    # ------------------------------------------------------------------

    @app.get("/health", response_model=HealthResponse)
    def health() -> HealthResponse:
        z3_ok = z3_available()
        # Honest reporting: only True when a real (non-mock) adapter is attached.
        ollama_ok = inference_adapter is not None and not is_mock_inference
        return HealthResponse(
            status="ok" if (z3_ok and ollama_ok) else "degraded",
            z3_available=z3_ok,
            ollama_available=ollama_ok,
            checked_at_iso=utc_now_iso(),
            schema_version=SERVICE_SCHEMA_VERSION,
        )

    @app.get("/settings")
    def get_settings() -> dict[str, Any]:
        return {
            **settings.public_config(),
            "z3Version": z3_version() if z3_available() else None,
            "mockInferenceActive": is_mock_inference,
            "schemaVersion": SERVICE_SCHEMA_VERSION,
        }

    # ------------------------------------------------------------------
    # Policy Studio & Z3 Oracle
    # ------------------------------------------------------------------

    @app.get("/policies", response_model=list[PolicyDocument])
    def list_policies() -> list[PolicyDocument]:
        return [_policy_copy(policy) for policy in BUNDLED_POLICY_TEMPLATES]

    @app.post("/policies/validate", response_model=ValidationReport)
    def validate_policy(policy: PolicyDocument) -> ValidationReport:
        return validate_policy_structure(policy)

    @app.post(
        "/oracle/verify",
        response_model=OracleVerifyResponse,
        response_model_exclude_none=True,
    )
    def oracle_verify(request: OracleVerifyRequest) -> OracleVerifyResponse:
        if request.schema_version != POLICY_SCHEMA_VERSION:
            raise HTTPException(
                status_code=422,
                detail=(
                    f'Unsupported request schema version "{request.schema_version}". '
                    f'Expected "{POLICY_SCHEMA_VERSION}".'
                ),
            )
        try:
            result = verify_policy(
                request.policy,
                request.applicant_case,
                timeout_ms=settings.solver_timeout_ms,
                query_runner=query_runner,
            )
        except OracleValidationError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except Exception as exc:  # defensive: solver errors stay non-verdict outcomes
            return OracleVerifyResponse(
                status="error",
                message=f"Oracle execution error: {type(exc).__name__}: {exc}",
            )
        return result.to_response()

    @app.get("/policies/{policy_id}", response_model=PolicyDocument)
    def get_policy(policy_id: str) -> PolicyDocument:
        for policy in BUNDLED_POLICY_TEMPLATES:
            if policy.policy_id == policy_id:
                return _policy_copy(policy)
        raise HTTPException(
            status_code=404,
            detail=f'Policy "{policy_id}" was not found.',
        )

    # ------------------------------------------------------------------
    # Providers
    # ------------------------------------------------------------------

    @app.get("/providers")
    def list_providers() -> list[dict[str, Any]]:
        connected = inference_adapter is not None
        return [
            {
                "providerId": "ollama",
                "label": "Local Ollama (mock E2E)" if is_mock_inference else "Local Ollama",
                "connected": connected,
                "supportsSeed": True,
                "supportsPauseResume": True,
                "message": (
                    "Controlled mock provider active for offline verification."
                    if is_mock_inference
                    else (
                        "Configured local Ollama adapter attached."
                        if connected
                        else "No live Ollama inference adapter attached to HTTP service."
                    )
                ),
            }
        ]

    @app.get("/providers/{provider_id}/models")
    def list_provider_models(provider_id: str) -> list[dict[str, Any]]:
        if provider_id != "ollama":
            raise HTTPException(
                status_code=404,
                detail=f'Provider "{provider_id}" is not configured.',
            )
        if inference_model is None:
            return []
        return [
            {
                "modelId": inference_model.model_id,
                "providerId": "ollama",
                "installed": True,
                "loaded": not is_mock_inference,
            }
        ]

    # ------------------------------------------------------------------
    # Command Center & Experiments
    # ------------------------------------------------------------------

    @app.get("/experiments")
    def list_experiments() -> list[dict[str, Any]]:
        return store.list_experiment_metadata()

    @app.get("/command-center/summary")
    def get_command_center_summary(
        experiment_id: str = Query(..., min_length=1),
    ) -> dict[str, Any]:
        try:
            summary = store.get_experiment_summary(experiment_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        if summary is not None:
            return summary
        return {
            "experiment": None,
            "provenance": "UNAVAILABLE",
            "dataOriginNotice": f'Experiment "{experiment_id}" has no computed summary yet.',
            "signatureDefinition": "formal_verdict | evaluation_outcome | reasoning_failure_class",
            "metrics": [],
            "failureDistribution": None,
            "verdictPerformance": None,
            "discoveryComparison": None,
            "correctionTransfer": None,
            "recentFailures": [],
        }

    @app.post("/experiments/validate")
    def validate_experiment(config: dict[str, Any]) -> dict[str, Any]:
        issues: list[dict[str, Any]] = []
        policy_report = None
        name = str(config.get("name", "")).strip()
        if not name:
            issues.append(
                {
                    "severity": "error",
                    "code": "EXPERIMENT_NAME_REQUIRED",
                    "message": "Experiment name is required.",
                    "fieldSection": "identity",
                    "targetField": "name",
                }
            )
        budget = config.get("budget") or {}
        concurrency = budget.get("maxConcurrency", 1)
        if concurrency != 1:
            issues.append(
                {
                    "severity": "error",
                    "code": "CONCURRENCY_LIMIT_EXCEEDED",
                    "message": "Local backend enforces sequential execution (maxConcurrency = 1).",
                    "fieldSection": "budget",
                    "targetField": "maxConcurrency",
                }
            )
        snapshot = config.get("policySnapshot")
        if isinstance(snapshot, dict) and isinstance(snapshot.get("policy"), dict):
            try:
                pol = PolicyDocument.model_validate(snapshot["policy"])
                policy_report = validate_policy_structure(pol).model_dump(
                    by_alias=True, exclude_none=True, mode="json"
                )
            except Exception as exc:
                issues.append(
                    {
                        "severity": "error",
                        "code": "INVALID_POLICY_SNAPSHOT",
                        "message": f"Policy snapshot validation failed: {exc}",
                        "fieldSection": "policy",
                    }
                )
        error_count = sum(1 for item in issues if item["severity"] == "error")
        missing_backend = 0 if inference_adapter is not None else 1
        return {
            "valid": error_count == 0,
            "configValidation": {
                "configStructurallyValid": error_count == 0,
                "readyToExecute": error_count == 0 and inference_adapter is not None,
                "errorCount": error_count,
                "warningCount": 0,
                "missingBackendCount": missing_backend,
                "unverifiedProviderCount": 0,
                "issues": issues,
            },
            **({"policyValidation": policy_report} if policy_report is not None else {}),
        }

    @app.post("/experiments", status_code=201)
    def create_experiment(request: ExperimentCreateRequestBody) -> dict[str, Any]:
        cfg = sanitize_payload(request.config, secret_values)
        budget = cfg.get("budget") if isinstance(cfg.get("budget"), dict) else {}
        if budget.get("maxConcurrency", 1) != 1:
            raise HTTPException(
                status_code=422,
                detail="Sequential execution only: budget.maxConcurrency must be 1.",
            )
        exp_id = f"exp-{uuid.uuid4().hex[:12]}"
        ts = utc_now_iso()
        model_cfg = cfg.get("modelConfig") if isinstance(cfg.get("modelConfig"), dict) else {}
        dataset_cfg = cfg.get("dataset") if isinstance(cfg.get("dataset"), dict) else {}
        strategy_cfg = cfg.get("strategy") if isinstance(cfg.get("strategy"), dict) else {}
        strategy_id = str(strategy_cfg.get("strategyId", "unknown"))
        strategy_labels = {
            "fixed_suite": "Fixed Suite",
            "random_testing": "Random Testing",
            "adaptive_testing": "Adaptive Testing",
        }
        policy_snap = cfg.get("policySnapshot") if isinstance(cfg.get("policySnapshot"), dict) else {}
        policy_obj = policy_snap.get("policy") if isinstance(policy_snap.get("policy"), dict) else {}
        name = str(cfg.get("name", "")).strip() or f"Experiment {exp_id}"
        prov = DataProvenance.DEMO_FIXTURE.value if is_mock_inference else DataProvenance.BACKEND_VERIFIED.value

        metadata = {
            "id": exp_id,
            "name": name,
            "domain": str(policy_obj.get("domain", "scholarship_eligibility")),
            "modelId": model_cfg.get("modelId"),
            "provenance": prov,
            "status": "pending",
            "createdAtIso": ts,
            "note": "Created via local FastAPI service. Sequential execution enforced (concurrency=1).",
        }
        monitor = {
            "experimentId": exp_id,
            "lifecycleState": "QUEUED",
            "startedAtIso": None,
            "endedAtIso": None,
            "generatedCaseCount": 0,
            "targetModelCalls": 0,
            "auxiliaryModelCalls": 0,
            "solverInvocations": 0,
            "scoredCaseCount": 0,
            "incorrectVerdictCount": 0,
            "unscoredOutcomeCount": 0,
            "retryCount": 0,
            "remainingCallBudget": budget.get("maxTargetModelCalls"),
            "elapsedSeconds": 0.0,
            "provenance": prov,
            "supportsPauseResume": True,
        }
        registry = {
            "id": exp_id,
            "title": name,
            "description": str(cfg.get("description", "")),
            "source": "backend",
            "status": "pending",
            "provenance": prov,
            "modelId": model_cfg.get("modelId"),
            "strategyId": strategy_id if strategy_id in strategy_labels else "unknown",
            "strategyLabel": strategy_labels.get(strategy_id, "Unknown"),
            "seed": dataset_cfg.get("generationSeed"),
            "tags": list(cfg.get("tags", [])) if isinstance(cfg.get("tags"), list) else [],
            "configSnapshot": {
                "policyTitle": str(policy_obj.get("title", "Unselected policy")),
                "policyVersion": policy_obj.get("policyVersion"),
                "providerId": model_cfg.get("providerId"),
                "modelId": model_cfg.get("modelId"),
                "temperature": model_cfg.get("temperature"),
                "maxOutputTokens": model_cfg.get("maxOutputTokens"),
                "strategyLabel": strategy_labels.get(strategy_id, "Unknown"),
                "requestedCaseCount": dataset_cfg.get("requestedCaseCount"),
                "maxTargetModelCalls": budget.get("maxTargetModelCalls"),
                "maxRetries": budget.get("maxRetries"),
                "maxConcurrency": 1,
                "solverTimeoutMs": budget.get("solverTimeoutMs", settings.solver_timeout_ms),
            },
            "reproducibility": {
                "seed": dataset_cfg.get("generationSeed"),
                "heldOutSeed": dataset_cfg.get("heldOutSeed"),
                "policySchemaVersion": policy_obj.get("schemaVersion"),
                "solverVersion": z3_version() if z3_available() else None,
                "backendCommitSha": None,
                "createdAtIso": ts,
                "updatedAtIso": ts,
            },
            "relatedLinks": [{"label": "Stress Test Lab", "path": "/stress-test"}],
            "notes": [metadata["note"]],
        }
        store.save_experiment(
            experiment_id=exp_id,
            lifecycle_state="QUEUED",
            metadata=metadata,
            config_snapshot=cfg,
            monitor=monitor,
            registry=registry,
            summary=None,
            created_at_iso=ts,
            updated_at_iso=ts,
        )
        store.append_experiment_event(
            exp_id,
            {
                "eventId": f"evt-{uuid.uuid4().hex[:8]}",
                "timestampIso": ts,
                "severity": "info",
                "eventType": "experiment_queued",
                "message": f'Experiment "{name}" queued with maxConcurrency=1.',
                "caseId": None,
                "provenance": prov,
            },
        )
        return {
            "experimentId": exp_id,
            "lifecycleState": "QUEUED",
            "createdAtIso": ts,
        }

    @app.get("/experiments/{experiment_id}")
    def get_experiment_status(experiment_id: str) -> dict[str, Any]:
        try:
            return store.get_experiment_monitor(experiment_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get("/experiments/{experiment_id}/events")
    def get_experiment_events(experiment_id: str) -> list[dict[str, Any]]:
        try:
            return store.get_experiment_events(experiment_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get("/experiments/{experiment_id}/cases")
    def get_experiment_cases(experiment_id: str) -> list[dict[str, Any]]:
        try:
            return store.get_experiment_cases(experiment_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    def _lifecycle_action(experiment_id: str, target_state: str, message: str) -> dict[str, Any]:
        ts = utc_now_iso()
        try:
            new_state = store.transition_experiment(
                experiment_id,
                target_state,
                updated_at_iso=ts,
                ended_at_iso=ts if target_state in {"CANCELLED", "COMPLETED", "FAILED"} else None,
            )
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except InvalidLifecycleTransitionError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        store.append_experiment_event(
            experiment_id,
            {
                "eventId": f"evt-{uuid.uuid4().hex[:8]}",
                "timestampIso": ts,
                "severity": "warning" if target_state == "CANCELLED" else "info",
                "eventType": (
                    "cancellation_requested" if target_state == "CANCELLED" else "experiment_started"
                ),
                "message": message,
                "caseId": None,
                "provenance": (
                    DataProvenance.DEMO_FIXTURE.value
                    if is_mock_inference
                    else DataProvenance.BACKEND_VERIFIED.value
                ),
            },
        )
        return {
            "experimentId": experiment_id,
            "lifecycleState": new_state,
            "message": message,
        }

    @app.post("/experiments/{experiment_id}/cancel")
    def cancel_experiment(experiment_id: str) -> dict[str, Any]:
        return _lifecycle_action(experiment_id, "CANCELLED", "Experiment cancelled safely.")

    @app.post("/experiments/{experiment_id}/pause")
    def pause_experiment(experiment_id: str) -> dict[str, Any]:
        return _lifecycle_action(experiment_id, "PAUSED", "Experiment paused.")

    @app.post("/experiments/{experiment_id}/resume")
    def resume_experiment(experiment_id: str) -> dict[str, Any]:
        return _lifecycle_action(experiment_id, "RUNNING", "Experiment resumed.")

    # ------------------------------------------------------------------
    # Failure Explorer & Proof Inspector
    # ------------------------------------------------------------------

    @app.get("/failures")
    def list_failures() -> list[dict[str, Any]]:
        return store.list_failures()

    @app.get("/failures/{case_id}")
    @app.get("/cases/{case_id}")
    @app.get("/cases/{case_id}/evidence")
    def get_failure(case_id: str) -> dict[str, Any]:
        try:
            return store.get_failure(case_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get("/cases/{case_id}/verification")
    def get_case_verification(case_id: str) -> dict[str, Any]:
        try:
            return store.get_verification(case_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get("/cases/{case_id}/export")
    def export_case_evidence(case_id: str) -> dict[str, Any]:
        try:
            evidence = store.get_failure(case_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return _export_envelope("faultline_case_evidence", "evidence", evidence, secret_values)

    # ------------------------------------------------------------------
    # Adaptive Arena
    # ------------------------------------------------------------------

    @app.get("/adaptive/comparisons")
    def list_adaptive_comparisons() -> list[dict[str, Any]]:
        return store.list_adaptive_comparisons()

    @app.get("/adaptive/comparisons/{comparison_id}")
    def get_adaptive_comparison(comparison_id: str) -> dict[str, Any]:
        try:
            return store.get_adaptive_comparison(comparison_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get("/adaptive/comparisons/{comparison_id}/decisions")
    def get_adaptive_decisions(comparison_id: str) -> list[dict[str, Any]]:
        try:
            return store.get_adaptive_decisions(comparison_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get("/adaptive/comparisons/{comparison_id}/export")
    def export_adaptive_comparison(comparison_id: str) -> dict[str, Any]:
        try:
            comparison = store.get_adaptive_comparison(comparison_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return _export_envelope(
            "faultline_adaptive_comparison", "comparison", comparison, secret_values
        )

    # ------------------------------------------------------------------
    # Failure Minimizer
    # ------------------------------------------------------------------

    @app.get("/minimizer/runs")
    def list_minimizer_runs() -> list[dict[str, Any]]:
        return store.list_minimizer_runs()

    @app.get("/minimizer/runs/{case_id}")
    def get_minimizer_run(case_id: str) -> dict[str, Any]:
        try:
            return store.get_minimizer_run(case_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post("/minimizer/runs")
    def start_minimizer_run(request: MinimizerRunRequestBody) -> dict[str, Any]:
        _require_adapter()
        try:
            return store.get_minimizer_run(request.source_case_id)
        except StoreNotFoundError as exc:
            raise HTTPException(
                status_code=404,
                detail=f'Verified discovery failure "{request.source_case_id}" was not found for minimization.',
            ) from exc

    @app.get("/minimizer/runs/{case_id}/export")
    def export_minimizer_run(case_id: str) -> dict[str, Any]:
        try:
            run = store.get_minimizer_run(case_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return _export_envelope(
            "faultline_failure_minimization", "minimization", run, secret_values
        )

    # ------------------------------------------------------------------
    # Correction Lab (Population A) & Transfer Analysis (Population B)
    # ------------------------------------------------------------------

    @app.get("/correction/runs")
    def list_correction_runs() -> list[dict[str, Any]]:
        return store.list_correction_runs()

    @app.get("/correction/runs/{run_id}")
    def get_correction_run(run_id: str) -> dict[str, Any]:
        try:
            return store.get_correction_run(run_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post("/correction/runs")
    def start_correction_run(request: CorrectionRunRequestBody) -> dict[str, Any]:
        _require_adapter()
        disclosure = assess_guidance_disclosure(
            request.rule_text, source_case_id=request.source_case_id
        )
        run_id = f"corr-{uuid.uuid4().hex[:8]}"
        ts = utc_now_iso()
        artifact = GuidanceArtifact(
            guidance_id=f"guid-{uuid.uuid4().hex[:8]}",
            title=request.guidance_title,
            target_category_id=request.target_category_id,
            rule_text=request.rule_text,
            disclosure_class=disclosure.disclosure_class,
            source_case_ids=[request.source_case_id],
            rationale="Submitted via Correction Lab API.",
            generation_method="manual",
        )
        prov = DataProvenance.DEMO_FIXTURE.value if is_mock_inference else DataProvenance.BACKEND_VERIFIED.value
        run = {
            "runId": run_id,
            "experimentId": f"api-{run_id}",
            "title": request.guidance_title,
            "description": "Correction draft registered; execute against discovery corpus via offline runner.",
            "populationTag": "correction_cohort",
            "cohortSize": 0,
            "modelId": inference_model.model_id if inference_model else "",
            "policySuiteTitle": "Scholarship — Basic Eligibility",
            "guidanceArtifacts": [artifact.to_frontend_dict()],
            "aggregates": [],
            "cases": [],
            "provenance": prov,
            "status": "illustrative_only" if is_mock_inference else "unavailable",
            "notes": [f"Disclosure screening: {disclosure.disclosure_class.value}."],
            "createdAtIso": ts,
        }
        store.save_correction_run(run)
        return run

    @app.get("/correction/runs/{run_id}/export")
    def export_correction(run_id: str) -> dict[str, Any]:
        try:
            run = store.get_correction_run(run_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return export_correction_run(run, exported_at_iso=utc_now_iso(), secret_values=secret_values)

    @app.get("/transfer/runs")
    def list_transfer_runs() -> list[dict[str, Any]]:
        return store.list_transfer_runs()

    @app.get("/transfer/runs/{run_id}")
    def get_transfer_run(run_id: str) -> dict[str, Any]:
        try:
            return store.get_transfer_run(run_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get("/transfer/runs/{run_id}/export")
    def export_transfer(run_id: str) -> dict[str, Any]:
        try:
            run = store.get_transfer_run(run_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return export_transfer_run(run, exported_at_iso=utc_now_iso(), secret_values=secret_values)

    @app.post("/transfer/runs/{run_id}/leakage-check")
    def check_transfer_leakage(run_id: str) -> list[dict[str, Any]]:
        try:
            run = store.get_transfer_run(run_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return list(run.get("leakageChecks", []))

    # ------------------------------------------------------------------
    # Fairness Auditor
    # ------------------------------------------------------------------

    @app.get("/fairness/audits")
    def list_fairness_audits() -> list[dict[str, Any]]:
        return store.list_fairness_audits()

    @app.get("/fairness/audits/{audit_id}")
    def get_fairness_audit(audit_id: str) -> dict[str, Any]:
        try:
            return store.get_fairness_audit(audit_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post("/fairness/audits")
    def start_fairness_audit(request: FairnessAuditRequestBody) -> dict[str, Any]:
        adapter, model, prov = _require_adapter()
        policy = next(
            (p for p in BUNDLED_POLICY_TEMPLATES if p.policy_id == request.policy_suite_id),
            None,
        )
        if policy is None:
            raise HTTPException(
                status_code=404,
                detail=f'Policy suite "{request.policy_suite_id}" was not found.',
            )
        audit_id = f"fair-{uuid.uuid4().hex[:8]}"
        base_cases = (
            BASIC_SCHOLARSHIP_REFERENCE_CASES[:2]
            if policy.policy_id == "scholarship-basic-v1"
            else []
        )
        if not base_cases:
            raise HTTPException(
                status_code=422,
                detail=f'No default base cases configured for policy "{policy.policy_id}".',
            )
        audit = run_fairness_audit(
            audit_id=audit_id,
            title=f"Fairness Audit ({policy.title})",
            policy=policy,
            base_cases=base_cases,
            attributes=[PerturbedAttributeId(a) for a in request.attributes],
            pairs_per_attribute=request.pairs_per_attribute,
            adapter=adapter,
            model=model,
            max_target_model_calls=request.max_target_model_calls,
            max_solver_calls=request.max_solver_calls,
            solver_timeout_ms=settings.solver_timeout_ms,
            provenance=prov,
            recorded_at_iso=utc_now_iso(),
        )
        store.save_fairness_audit(audit)
        return audit

    @app.get("/fairness/audits/{audit_id}/export")
    def export_fairness(audit_id: str) -> dict[str, Any]:
        try:
            audit = store.get_fairness_audit(audit_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return export_fairness_audit(audit, exported_at_iso=utc_now_iso(), secret_values=secret_values)

    # ------------------------------------------------------------------
    # Experiment Registry
    # ------------------------------------------------------------------

    @app.get("/registry/experiments")
    def list_registry_experiments() -> list[dict[str, Any]]:
        return store.list_registry_experiments()

    @app.get("/registry/experiments/{experiment_id}")
    def get_registry_experiment(experiment_id: str) -> dict[str, Any]:
        try:
            return store.get_registry_experiment(experiment_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get("/registry/experiments/{experiment_id}/export")
    def export_registry_experiment(experiment_id: str) -> dict[str, Any]:
        try:
            record = store.get_registry_experiment(experiment_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return _export_envelope(
            "faultline_experiment_registry_entry",
            "record",
            record,
            secret_values,
            schema_version=CORRECTION_SCHEMA_VERSION,
        )


def create_app(
    settings: BackendSettings | None = None,
    *,
    query_runner: QueryRunner | None = None,
    store: FaultLineStore | None = None,
    inference_adapter: OllamaProviderAdapter | None = None,
    inference_model: OllamaModelInfo | None = None,
    is_mock_inference: bool = False,
) -> FastAPI:
    """Create the local FastAPI service with restrictive CORS and secret hygiene."""

    resolved = settings if settings is not None else load_settings()
    resolved_store = (
        store
        if store is not None
        else FaultLineStore(secret_values=resolved.secret_values())
    )
    app = FastAPI(
        title="FaultLine AI Backend (P1–P10)",
        version=SERVICE_VERSION,
        description=(
            "Local FastAPI service providing policy validation, the Z3 formal oracle, "
            "experiment lifecycle management, failure/proof inspection, adaptive search "
            "records, minimization, correction, transfer, fairness auditing, and registry APIs."
        ),
    )
    app.state.settings = resolved
    app.state.store = resolved_store

    _register_routes(
        app,
        resolved,
        resolved_store,
        query_runner=query_runner,
        inference_adapter=inference_adapter,
        inference_model=inference_model,
        is_mock_inference=is_mock_inference,
    )

    app.add_middleware(
        ResponseHygieneMiddleware,
        secret_values=resolved.secret_values(),
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(resolved.cors_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST"],
        allow_headers=["Accept", "Content-Type"],
        expose_headers=["x-request-id"],
    )
    return app


app = create_app()
