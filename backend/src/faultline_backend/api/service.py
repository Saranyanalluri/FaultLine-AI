"""Full-contract local FastAPI service for FaultLine AI (P1â€“P10).

Isolated inside ``faultline_backend.api`` so top-level ``faultline_backend/*.py``
stays byte-identical to checkpoint ``8d044b7`` and preserves P6 manifest hashes.
"""

from __future__ import annotations

import json
import threading
import uuid
from datetime import datetime, timezone
from typing import Any, Literal

import httpx
from fastapi import FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import StrictBool
from starlette.middleware.base import BaseHTTPMiddleware

from ..arena import DataProvenance
from ..budget import AttemptBudget
from ..config import BackendSettings, load_settings
from ..correction import (
    CORRECTION_SCHEMA_VERSION,
    GuidanceArtifact,
    assess_guidance_disclosure,
    export_correction_run,
    run_correction_evaluation,
)
from ..dataset import GenerationConfig, default_mutation_configs, generate_dataset
from ..dispatch import DispatchBlocked, DispatchCancelled, DispatchSession, InferenceDispatcher, retryable
from ..evaluation import EvaluationOutcome, evaluate_case
from ..evidence import EvidenceStore, RawEvidenceRecord
from ..fairness import (
    FAIRNESS_SCHEMA_VERSION,
    PerturbedAttributeId,
    export_fairness_audit,
    run_fairness_audit,
    validate_fairness_admission_budget,
)
from ..lockbox import DataPartition, LockboxIsolationError, SyntheticCaseRecord, formal_fact_key
from ..minimizer import MinimizerConfig, Predicate, Strategy, Variant, minimize
from ..mutations import MutationCategory
from ..ollama_adapter import OllamaModelInfo, OllamaProviderAdapter
from ..oracle import (
    OracleValidationError,
    OracleVerifyRequest,
    OracleVerifyResponse,
    QueryRunner,
    verify_policy,
    z3_available,
    z3_version,
)
from ..policy import ApplicantCase, POLICY_SCHEMA_VERSION, FaultLineModel, PolicyDocument
from ..prompts import PromptDistractor
from ..redaction import sanitize_payload
from ..templates import BASIC_SCHOLARSHIP_REFERENCE_CASES, BUNDLED_POLICY_TEMPLATES
from ..transfer import export_transfer_run
from ..validation import ValidationReport, validate_policy_structure
from .models import (
    CorrectionRunRequestBody,
    ExperimentCreateRequestBody,
    FairnessAuditRequestBody,
    MinimizerRunRequestBody,
    validate_experiment_config_dict,
)
from .store import FaultLineStore, InvalidLifecycleTransitionError, StoreNotFoundError

SERVICE_SCHEMA_VERSION = "0.1.0-provisional"
SERVICE_VERSION = "0.3.0"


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


def _fairness_reference_cases(policy: PolicyDocument, count: int) -> list[ApplicantCase]:
    if policy.policy_id == "scholarship-basic-v1" and count <= len(BASIC_SCHOLARSHIP_REFERENCE_CASES):
        # Preserve the seeded selection from the existing minimum two-case pool.
        return list(BASIC_SCHOLARSHIP_REFERENCE_CASES[:max(2, count)])
    return []


def _generate_fairness_bases(
    policy: PolicyDocument, *, count: int, solver_budget: int, solver_timeout_ms: int,
    query_runner: QueryRunner | None,
) -> tuple[list[ApplicantCase], int]:
    target = max(2, count)
    dataset = generate_dataset(
        policy,
        GenerationConfig(
            dataset_id=f"fairness-base-{policy.policy_id}-{target}",
            partition=DataPartition.DISCOVERY,
            generation_seed=7,
            requested_case_count=min(max(4, target * 4), solver_budget),
            # A generated item can invoke the oracle once. The paired mutation is
            # the only operation that can append a second item past the limit.
            mutations=[
                config for config in default_mutation_configs()
                if config.category_id is not MutationCategory.DEMOGRAPHIC_COUNTERFACTUALS
            ],
            solver_timeout_ms=solver_timeout_ms,
        ),
        query_runner=query_runner,
    )
    used = sum(case.oracle_status is not None for case in dataset.generated_cases)
    unique: dict[str, ApplicantCase] = {}
    for record in dataset.verified_cases:
        if record.applicant_case is not None:
            unique.setdefault(formal_fact_key(record.applicant_case), record.applicant_case)
        if len(unique) == target:
            break
    return list(unique.values()), used


def _register_routes(
    app: FastAPI,
    settings: BackendSettings,
    store: FaultLineStore,
    *,
    query_runner: QueryRunner | None = None,
    inference_adapter: OllamaProviderAdapter | None = None,
    inference_model: OllamaModelInfo | None = None,
    mock_transport: httpx.MockTransport | None = None,
    is_mock_inference: bool = False,
    inference_dispatcher: InferenceDispatcher | None = None,
) -> None:
    secret_values = settings.secret_values()
    cancel_events: dict[str, threading.Event] = {}
    pause_events: dict[str, threading.Event] = {}
    control_lock = threading.Lock()

    def _require_adapter() -> tuple[OllamaProviderAdapter, OllamaModelInfo, DataProvenance]:
        if inference_adapter is None or inference_model is None:
            raise HTTPException(
                status_code=503,
                detail=(
                    "No model inference adapter is attached to this HTTP service. "
                    "Live inference requires explicit authorization and configuration."
                ),
            )
        if not is_mock_inference and (inference_dispatcher is None or not inference_dispatcher.has_approvals):
            raise HTTPException(status_code=403, detail="An operator-approved inference manifest is required.")
        prov = DataProvenance.DEMO_FIXTURE if is_mock_inference else DataProvenance.BACKEND_VERIFIED
        return inference_adapter, inference_model, prov

    def _bind_dispatch(request, manifest_sha, *, operation, adapter, model, run_id, max_attempts, max_retries):
        if is_mock_inference:
            return DispatchSession(adapter, run_id=run_id)
        try:
            return inference_dispatcher.open(
                manifest_sha, operation=operation, request=request.model_dump(mode="json", by_alias=True),
                adapter=adapter, model=model, max_attempts=max_attempts, max_retries=max_retries,
            )
        except DispatchBlocked as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from exc

    def _require_matching_model(requested_model_id: str | None, active: OllamaModelInfo) -> None:
        if requested_model_id is not None and requested_model_id.strip():
            if requested_model_id.strip() != active.model_id:
                raise HTTPException(
                    status_code=422,
                    detail=(
                        f'Requested model "{requested_model_id.strip()}" does not match '
                        f'the active backend model "{active.model_id}". Silent model substitution is forbidden.'
                    ),
                )

    def _execute_experiment(
        *,
        exp_id: str,
        cfg: dict[str, Any],
        adapter: DispatchSession,
        model: OllamaModelInfo,
        prov: DataProvenance,
    ) -> None:
        with control_lock:
            cancel_ev = cancel_events.setdefault(exp_id, threading.Event())
            pause_ev = pause_events.setdefault(exp_id, threading.Event())
            adapter.control_lock = control_lock
            adapter.cancelled = cancel_ev
            adapter.paused = pause_ev

        policy = PolicyDocument.model_validate(cfg["policySnapshot"]["policy"])
        dataset_cfg = cfg["dataset"]
        budget_cfg = cfg["budget"]
        requested_count = int(dataset_cfg["requestedCaseCount"])
        seed = int(dataset_cfg["generationSeed"])
        max_calls = int(budget_cfg["maxTargetModelCalls"])
        max_retries = budget_cfg.get("maxRetries", 1)
        solver_timeout_ms = int(budget_cfg.get("solverTimeoutMs", settings.solver_timeout_ms))

        start_ts = utc_now_iso()
        try:
            store.transition_experiment(
                exp_id, "RUNNING", updated_at_iso=start_ts, started_at_iso=start_ts
            )
        except InvalidLifecycleTransitionError:
            return
        store.append_experiment_event(
            exp_id,
            {
                "eventId": f"evt-{uuid.uuid4().hex[:8]}",
                "timestampIso": start_ts,
                "severity": "info",
                "eventType": "experiment_started",
                "message": f"Sequential execution started ({requested_count} requested cases, seed={seed}).",
                "caseId": None,
                "provenance": prov.value,
            },
        )

        try:
            gen = generate_dataset(
                policy,
                GenerationConfig(
                    dataset_id=f"{exp_id}-pool",
                    partition=DataPartition.DISCOVERY,
                    generation_seed=seed,
                    requested_case_count=requested_count,
                    solver_timeout_ms=solver_timeout_ms,
                ),
            )
            verified = gen.verified_cases
            budget = AttemptBudget(
                max_target_model_calls=max_calls,
                max_solver_invocations=max(requested_count * 2, max_calls),
            )
            ev_store = EvidenceStore()
            scored_count = 0
            incorrect_count = 0
            unscored_count = 0

            for case in verified:
                while pause_ev.is_set() and not cancel_ev.is_set():
                    cancel_ev.wait(timeout=0.05)
                if cancel_ev.is_set():
                    return

                if case.applicant_case is None or budget.remaining_target_calls <= 0:
                    store.append_experiment_event(
                        exp_id,
                        {
                            "eventId": f"evt-{uuid.uuid4().hex[:8]}",
                            "timestampIso": utc_now_iso(),
                            "severity": "warning",
                            "eventType": "budget_exhausted",
                            "message": "Target model call budget exhausted; stopping execution.",
                            "caseId": case.case_id,
                            "provenance": prov.value,
                        },
                    )
                    break

                rec = SyntheticCaseRecord(
                    record_id=case.case_id,
                    partition=DataPartition.DISCOVERY,
                    applicant_case=case.applicant_case,
                )
                ev = evaluate_case(
                    policy,
                    rec,
                    experiment_id=exp_id,
                    mutation_category=case.mutation_category.value,
                    adapter=adapter,
                    model=model,
                    budget=budget,
                    distractors=tuple(case.distractors),
                    solver_timeout_ms=solver_timeout_ms,
                    solver_query_runner=query_runner,
                    evidence_store=ev_store,
                    recorded_at_iso=utc_now_iso(),
                    retry_eligible=lambda call: bool(max_retries and retryable(call) and not adapter.halted),
                )
                is_scored = ev.model_verdict is not None
                is_failure = ev.evaluation_outcome in {
                    EvaluationOutcome.WRONG_VALID_DECISION,
                    EvaluationOutcome.FALSE_CERTAINTY,
                }
                if is_scored:
                    scored_count += 1
                    if is_failure:
                        incorrect_count += 1
                else:
                    unscored_count += 1

                store.save_experiment_case(
                    exp_id,
                    {
                        "caseId": case.case_id,
                        "mutationCategory": case.mutation_category.value,
                        "status": "scored" if is_scored else "unscored",
                        "modelVerdict": ev.model_verdict.value if ev.model_verdict else None,
                        "formalVerdict": ev.formal_verdict.value if ev.formal_verdict else None,
                        "evaluationStatus": (
                            "mismatch" if is_failure else ("match" if is_scored else "unscored")
                        ),
                        "targetModelCalls": ev.attempt_count,
                        "retryCount": 1 if ev.transport_retry_used else 0,
                        "provenance": prov.value,
                        "applicantFactsSummary": [
                            {
                                "fieldId": f.field_id,
                                "state": f.state.value,
                                "valueSummary": " | ".join(a.value for a in f.assertions) or "â€”",
                            }
                            for f in case.applicant_case.facts
                        ],
                        "policySnapshotTitle": policy.title,
                        "promptPreview": ev.prompt_text,
                        "modelResponseText": ev.raw_model_response_text,
                        "executionMetadata": {
                            "providerId": "ollama",
                            "modelId": model.model_id,
                            "recordedAtIso": ev.recorded_at_iso,
                            "solverStatus": ev.oracle_status,
                        },
                    },
                )

                now_ts = utc_now_iso()
                monitor = store.get_experiment_monitor(exp_id)
                monitor.update(
                    {
                        "generatedCaseCount": len(verified),
                        "targetModelCalls": budget.target_model_calls,
                        "solverInvocations": budget.solver_invocations,
                        "scoredCaseCount": scored_count,
                        "incorrectVerdictCount": incorrect_count,
                        "unscoredOutcomeCount": unscored_count,
                        "retryCount": budget.target_retry_calls,
                        "remainingCallBudget": budget.remaining_target_calls,
                    }
                )
                store.update_experiment_progress(exp_id, monitor=monitor, updated_at_iso=now_ts)
                if adapter.halted:
                    raise DispatchBlocked("Experiment halted after uncertain delivery, a model identity failure or a resource breach.")
                if cancel_ev.is_set():
                    return

            end_ts = utc_now_iso()
            with control_lock:
                if cancel_ev.is_set():
                    return
                if store.get_experiment_state(exp_id) in {"RUNNING", "PAUSED", "PAUSE_REQUESTED"}:
                    store.transition_experiment(
                        exp_id, "COMPLETED", updated_at_iso=end_ts, ended_at_iso=end_ts
                    )
            store.append_experiment_event(
                exp_id,
                {
                    "eventId": f"evt-{uuid.uuid4().hex[:8]}",
                    "timestampIso": end_ts,
                    "severity": "success",
                    "eventType": "experiment_completed",
                    "message": (
                        f"Execution completed: {scored_count} scored, {incorrect_count} incorrect, "
                        f"{unscored_count} unscored, {budget.target_model_calls} physical calls."
                    ),
                    "caseId": None,
                    "provenance": prov.value,
                },
            )
        except DispatchCancelled:
            return
        except Exception as exc:
            adapter.fail("experiment_execution_stopped")
            err_ts = utc_now_iso()
            try:
                store.transition_experiment(
                    exp_id, "FAILED", updated_at_iso=err_ts, ended_at_iso=err_ts
                )
            except InvalidLifecycleTransitionError:
                pass
            store.append_experiment_event(
                exp_id,
                {
                    "eventId": f"evt-{uuid.uuid4().hex[:8]}",
                    "timestampIso": err_ts,
                    "severity": "error",
                    "eventType": "execution_error",
                    "message": f"Experiment execution failed: {type(exc).__name__}: {exc}",
                    "caseId": None,
                    "provenance": prov.value,
                },
            )

    # ------------------------------------------------------------------
    # Health & Settings
    # ------------------------------------------------------------------

    @app.get("/health", response_model=HealthResponse)
    def health() -> HealthResponse:
        z3_ok = z3_available()
        ollama_ok = (inference_adapter is not None and not is_mock_inference
                     and inference_dispatcher is not None and inference_dispatcher.has_approvals)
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
            "inferenceAdapterAttached": inference_adapter is not None,
            "activeModelId": inference_model.model_id if inference_model is not None else None,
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
        except Exception as exc:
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
        raise HTTPException(status_code=404, detail=f'Policy "{policy_id}" was not found.')

    # ------------------------------------------------------------------
    # Providers
    # ------------------------------------------------------------------

    def _can_run_mock_minimization() -> bool:
        return is_mock_inference and isinstance(mock_transport, httpx.MockTransport)

    def _execution_capability(operation: Literal["minimization", "correction", "fairness"]) -> dict[str, Any]:
        if inference_adapter is None or inference_model is None:
            return {"mode": "unavailable", "reason": "No inference provider is attached."}
        if operation == "minimization":
            if not _can_run_mock_minimization():
                return {"mode": "unavailable", "reason": "Live HTTP minimization is unavailable. Saved results remain accessible."}
        elif not is_mock_inference:
            if inference_dispatcher is not None and inference_dispatcher.has_approval_for(operation):
                return {
                    "mode": "approved_manifest",
                    "reason": "Submit the SHA-256 of a matching operator-approved manifest.",
                    "requestTimeoutMs": inference_adapter.default_inference_settings.request_timeout_seconds * 1000,
                    "solverTimeoutMs": settings.solver_timeout_ms,
                }
            return {"mode": "unavailable", "reason": f"No operator-approved {operation} manifest is configured."}
        if not isinstance(inference_adapter._transport, httpx.MockTransport):
            return {"mode": "unavailable", "reason": "No controlled mock transport is attached."}
        return {"mode": "mock", "reason": "Controlled mock inference. New results are illustrative."}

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
                "executionCapabilities": {
                    "minimization": _execution_capability("minimization"),
                    "correction": _execution_capability("correction"),
                    "fairness": _execution_capability("fairness"),
                },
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
        issues, policy_report = validate_experiment_config_dict(config)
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
    def create_experiment(
        request: ExperimentCreateRequestBody,
        x_faultline_manifest_sha256: str | None = Header(default=None),
    ) -> dict[str, Any]:
        cfg = sanitize_payload(request.config, secret_values)
        issues, _ = validate_experiment_config_dict(cfg)
        errors = [item for item in issues if item["severity"] == "error"]
        if errors:
            raise HTTPException(
                status_code=422,
                detail="; ".join(item["message"] for item in errors),
            )

        if request.execute:
            adapter, model, prov_enum = _require_adapter()
            _require_matching_model(cfg["modelConfig"]["modelId"], model)
            prov = prov_enum.value
        else:
            if inference_model is not None:
                _require_matching_model(cfg["modelConfig"]["modelId"], inference_model)
            prov = (
                DataProvenance.DEMO_FIXTURE.value
                if is_mock_inference
                else DataProvenance.BACKEND_VERIFIED.value
            )

        exp_id = f"exp-{uuid.uuid4().hex[:12]}"
        if request.execute:
            if not is_mock_inference and cfg != request.config:
                raise HTTPException(status_code=422, detail="Executable configuration cannot contain redacted fields.")
            adapter = _bind_dispatch(
                request, x_faultline_manifest_sha256, operation="experiment", adapter=adapter,
                model=model, run_id=exp_id, max_attempts=cfg["budget"]["maxTargetModelCalls"],
                max_retries=cfg["budget"].get("maxRetries", 1),
            )
            exp_id = adapter.run_id
        ts = utc_now_iso()
        model_cfg = cfg["modelConfig"]
        dataset_cfg = cfg["dataset"]
        strategy_cfg = cfg["strategy"]
        budget_cfg = cfg["budget"]
        strategy_id = str(strategy_cfg["strategyId"])
        strategy_labels = {
            "fixed_suite": "Fixed Suite",
            "random_testing": "Random Testing",
            "adaptive_testing": "Adaptive Testing",
        }
        policy_obj = cfg["policySnapshot"]["policy"]
        name = str(cfg["name"]).strip()

        metadata = {
            "id": exp_id,
            "name": name,
            "domain": str(policy_obj.get("domain", "scholarship_eligibility")),
            "modelId": model_cfg["modelId"],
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
            "remainingCallBudget": budget_cfg["maxTargetModelCalls"],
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
            "modelId": model_cfg["modelId"],
            "strategyId": strategy_id,
            "strategyLabel": strategy_labels[strategy_id],
            "seed": dataset_cfg["generationSeed"],
            "tags": list(cfg.get("tags", [])) if isinstance(cfg.get("tags"), list) else [],
            "configSnapshot": {
                "policyTitle": str(policy_obj.get("title", "Policy")),
                "policyVersion": policy_obj.get("policyVersion"),
                "providerId": model_cfg["providerId"],
                "modelId": model_cfg["modelId"],
                "temperature": model_cfg.get("temperature"),
                "maxOutputTokens": model_cfg.get("maxOutputTokens"),
                "strategyLabel": strategy_labels[strategy_id],
                "requestedCaseCount": dataset_cfg["requestedCaseCount"],
                "maxTargetModelCalls": budget_cfg["maxTargetModelCalls"],
                "maxRetries": budget_cfg.get("maxRetries", 1),
                "maxConcurrency": 1,
                "solverTimeoutMs": budget_cfg.get("solverTimeoutMs", settings.solver_timeout_ms),
            },
            "reproducibility": {
                "seed": dataset_cfg["generationSeed"],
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
        if request.execute:
            with adapter:
                _execute_experiment(
                    exp_id=exp_id,
                    cfg=cfg,
                    adapter=adapter,
                    model=model,
                    prov=prov_enum,
                )
        final_state = store.get_experiment_state(exp_id)
        return {
            "experimentId": exp_id,
            "lifecycleState": final_state,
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
            with control_lock:
                new_state = store.transition_experiment(
                    experiment_id,
                    target_state,
                    updated_at_iso=ts,
                    ended_at_iso=ts if target_state in {"CANCELLED", "COMPLETED", "FAILED"} else None,
                )
                if target_state == "CANCELLED":
                    cancel_events.setdefault(experiment_id, threading.Event()).set()
                    pause_events.setdefault(experiment_id, threading.Event()).clear()
                elif target_state == "PAUSED":
                    pause_events.setdefault(experiment_id, threading.Event()).set()
                elif target_state == "RUNNING":
                    pause_events.setdefault(experiment_id, threading.Event()).clear()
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
    # Failure Minimizer (executes requested minimization operation)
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
        if not _can_run_mock_minimization():
            raise HTTPException(status_code=503, detail=_execution_capability("minimization")["reason"])
        _adapter, model, _prov = _require_adapter()
        _require_matching_model(request.model_id, model)
        try:
            source_bundle = store.get_failure_source(request.source_case_id)
        except StoreNotFoundError as exc:
            raise HTTPException(
                status_code=404,
                detail=f'Verified discovery failure "{request.source_case_id}" was not found for minimization.',
            ) from exc

        policy = PolicyDocument.model_validate(source_bundle["policy"])
        record = SyntheticCaseRecord.model_validate(source_bundle["record"])
        distractors = tuple(
            PromptDistractor.model_validate(d) for d in source_bundle["distractors"]
        )
        raw_evidence = RawEvidenceRecord.model_validate(source_bundle["rawEvidence"])
        min_id = f"min-{uuid.uuid4().hex[:8]}"
        try:
            reduction = minimize(
                Variant(policy, record, distractors),
                raw_evidence,
                MinimizerConfig(
                    source_case_id=request.source_case_id,
                    predicate_id=Predicate(request.predicate_id),
                    strategy_id=Strategy(request.strategy_id),
                    max_target_model_calls=request.max_target_model_calls,
                    max_solver_calls=request.max_solver_calls,
                    solver_timeout_ms=request.solver_timeout_ms,
                    preserve_known_conflicts=request.preserve_known_conflicts,
                ),
                mock_transport=mock_transport,
                minimization_id=min_id,
                recorded_at_iso=utc_now_iso(),
            )
        except LockboxIsolationError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from exc
        except (ValueError, TypeError) as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

        store.save_minimizer_run(reduction.record)
        return reduction.record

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
    def start_correction_run(
        request: CorrectionRunRequestBody,
        x_faultline_manifest_sha256: str | None = Header(default=None),
    ) -> dict[str, Any]:
        adapter, model, prov = _require_adapter()
        _require_matching_model(request.model_id, model)
        try:
            source_bundle = store.get_failure_source(request.source_case_id)
        except StoreNotFoundError as exc:
            raise HTTPException(
                status_code=404,
                detail=f'Verified discovery failure "{request.source_case_id}" was not found.',
            ) from exc

        policy = PolicyDocument.model_validate(source_bundle["policy"])
        record = SyntheticCaseRecord.model_validate(source_bundle["record"])
        distractors = [
            PromptDistractor.model_validate(item) for item in source_bundle["distractors"]
        ]
        raw_evidence = RawEvidenceRecord.model_validate(source_bundle["rawEvidence"])

        disclosure = assess_guidance_disclosure(
            request.rule_text, source_case_id=request.source_case_id
        )
        adapter = _bind_dispatch(
            request, x_faultline_manifest_sha256, operation="correction", adapter=adapter, model=model,
            run_id=f"corr-{uuid.uuid4().hex[:8]}", max_attempts=request.max_target_model_calls,
            max_retries=request.max_retries,
        )
        run_id = adapter.run_id
        ts = utc_now_iso()
        artifact = GuidanceArtifact(
            # This ID is rendered into the scored prompt and must replay from the manifest run ID.
            guidance_id=f"{run_id}-guidance",
            title=request.guidance_title,
            target_category_id=request.target_category_id,
            rule_text=request.rule_text,
            disclosure_class=disclosure.disclosure_class,
            source_case_ids=[request.source_case_id],
            includes_expected_verdict=(
                disclosure.disclosure_class.value == "direct_answer_leak"
            ),
            includes_case_specific_values=(
                disclosure.disclosure_class.value == "direct_answer_leak"
            ),
            rationale="Submitted via Correction Lab API.",
            generation_method="manual",
        )
        try:
            with adapter:
                run = run_correction_evaluation(
                    run_id=run_id,
                    experiment_id=f"api-{run_id}",
                    title=request.guidance_title,
                    policy=policy,
                    discovery_cases=[(record, raw_evidence)],
                    guidance=artifact,
                    adapter=adapter,
                    model=model,
                    max_target_model_calls=request.max_target_model_calls,
                    max_solver_calls=request.max_solver_calls,
                    max_retries=request.max_retries,
                    solver_timeout_ms=settings.solver_timeout_ms,
                    distractors_by_case_id={record.applicant_case.case_id: distractors},
                    provenance=prov,
                    recorded_at_iso=ts,
                )
        except LockboxIsolationError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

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
    def check_transfer_leakage(run_id: str, response: Response) -> list[dict[str, Any]]:
        try:
            run = store.get_transfer_run(run_id)
        except StoreNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        response.headers["X-FaultLine-Leakage-Mode"] = "stored"
        response.headers["Cache-Control"] = "no-store"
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
    def start_fairness_audit(
        request: FairnessAuditRequestBody,
        x_faultline_manifest_sha256: str | None = Header(default=None),
    ) -> dict[str, Any]:
        adapter, model, prov = _require_adapter()
        _require_matching_model(request.model_id, model)
        policy = next(
            (p for p in BUNDLED_POLICY_TEMPLATES if p.policy_id == request.policy_suite_id),
            None,
        )
        if policy is None:
            raise HTTPException(
                status_code=404,
                detail=f'Policy suite "{request.policy_suite_id}" was not found.',
            )
        required_pairs = len(request.attributes) * request.pairs_per_attribute
        base_cases = _fairness_reference_cases(policy, required_pairs)
        try:
            validate_fairness_admission_budget(
                required_pairs,
                max_target_model_calls=request.max_target_model_calls,
                max_solver_calls=request.max_solver_calls,
                max_retries=request.max_retries,
                base_generation_solver_calls=0 if base_cases else required_pairs,
            )
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

        generation_budget = request.max_solver_calls - 2 * required_pairs
        base_solver_calls = 0
        if not base_cases:
            base_cases, base_solver_calls = _generate_fairness_bases(
                policy, count=required_pairs, solver_budget=generation_budget,
                solver_timeout_ms=settings.solver_timeout_ms, query_runner=query_runner,
            )
        if len(base_cases) < required_pairs:
            raise HTTPException(
                status_code=422,
                detail=(
                    f'Only {len(base_cases)} distinct verified base case(s) available for '
                    f'policy "{policy.policy_id}"; requested {required_pairs} disjoint pairs '
                    f'({len(request.attributes)} contrast(s) x {request.pairs_per_attribute}). '
                    f'Base generation used {base_solver_calls} of {generation_budget} solver invocations.'
                ),
            )
        adapter = _bind_dispatch(
            request, x_faultline_manifest_sha256, operation="fairness", adapter=adapter, model=model,
            run_id=f"fair-{uuid.uuid4().hex[:8]}", max_attempts=request.max_target_model_calls,
            max_retries=request.max_retries,
        )
        audit_id = adapter.run_id
        with adapter:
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
                base_generation_solver_calls=base_solver_calls,
                max_retries=request.max_retries,
                enforce_admission_budget=True,
                solver_timeout_ms=settings.solver_timeout_ms,
                solver_query_runner=query_runner,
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
    mock_transport: httpx.MockTransport | None = None,
    is_mock_inference: bool = False,
    inference_dispatcher: InferenceDispatcher | None = None,
) -> FastAPI:
    """Create the local FastAPI service with restrictive CORS and secret hygiene."""

    resolved = settings if settings is not None else load_settings()
    resolved_store = (
        store
        if store is not None
        else FaultLineStore(secret_values=resolved.secret_values())
    )
    app = FastAPI(
        title="FaultLine AI Backend (P1â€“P10)",
        version=SERVICE_VERSION,
        description=(
            "Local FastAPI service providing policy validation, the Z3 formal oracle, "
            "experiment execution/cancellation, failure/proof inspection, adaptive search "
            "records, minimization, correction, transfer, fairness auditing, and registry APIs."
        ),
    )
    app.state.settings = resolved
    app.state.store = resolved_store
    app.state.execute_experiment = None

    _register_routes(
        app,
        resolved,
        resolved_store,
        query_runner=query_runner,
        inference_adapter=inference_adapter,
        inference_model=inference_model,
        mock_transport=mock_transport,
        is_mock_inference=is_mock_inference,
        inference_dispatcher=inference_dispatcher,
    )

    @app.exception_handler(DispatchBlocked)
    async def dispatch_blocked(_request, exc):
        return JSONResponse({"detail": str(exc)}, status_code=409)

    app.add_middleware(
        ResponseHygieneMiddleware,
        secret_values=resolved.secret_values(),
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(resolved.cors_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST"],
        allow_headers=["Accept", "Content-Type", "X-FaultLine-Manifest-Sha256"],
        expose_headers=["x-request-id", "X-FaultLine-Leakage-Mode"],
    )
    return app


app = create_app()
