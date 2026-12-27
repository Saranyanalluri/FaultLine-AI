"""Local FastAPI service for the FaultLine AI P1 foundation and P2 Z3 oracle."""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import StrictBool
from starlette.middleware.base import BaseHTTPMiddleware

from .config import BackendSettings, load_settings
from .oracle import (
    OracleValidationError,
    OracleVerifyRequest,
    OracleVerifyResponse,
    QueryRunner,
    verify_policy,
    z3_available,
)
from .policy import POLICY_SCHEMA_VERSION, FaultLineModel, PolicyDocument
from .redaction import sanitize_payload
from .templates import BUNDLED_POLICY_TEMPLATES
from .validation import ValidationReport, validate_policy_structure

SERVICE_SCHEMA_VERSION = "0.1.0-provisional"
SERVICE_VERSION = "0.1.0"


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
        try:
            async for chunk in response.body_iterator:
                body += chunk
        except Exception:
            # Let the server return an error if the response body cannot be read.
            raise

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


def _register_routes(
    app: FastAPI,
    settings: BackendSettings,
    query_runner: QueryRunner | None = None,
) -> None:
    @app.get("/health", response_model=HealthResponse)
    def health() -> HealthResponse:
        # Z3 is available in P2; Ollama inference is not implemented yet.
        z3_ok = z3_available()
        ollama_ok = False
        return HealthResponse(
            status="ok" if (z3_ok and ollama_ok) else "degraded",
            z3_available=z3_ok,
            ollama_available=ollama_ok,
            checked_at_iso=utc_now_iso(),
            schema_version=SERVICE_SCHEMA_VERSION,
        )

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


def create_app(
    settings: BackendSettings | None = None,
    *,
    query_runner: QueryRunner | None = None,
) -> FastAPI:
    """Create the local service app with restrictive CORS and secret hygiene."""

    resolved = settings if settings is not None else load_settings()
    app = FastAPI(
        title="FaultLine AI Backend (P2)",
        version=SERVICE_VERSION,
        description=(
            "Local P1/P2 HTTP service with structural validation and the Z3 formal "
            "oracle. P4 provider adapter and evaluation are library-only; no model "
            "inference endpoint is exposed."
        ),
    )
    app.state.settings = resolved

    _register_routes(app, resolved, query_runner)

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
