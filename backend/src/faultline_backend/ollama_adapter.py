"""Local Ollama provider adapter for P4.

The adapter talks only to an approved Ollama endpoint. Local loopback endpoints
are allowed by the P3 access rules; remote endpoints require a recorded approval.
Requests are sequential, responses are validated at runtime before use, and
credentials are redacted from stored text and error messages.
"""

from __future__ import annotations

import json
import time
from collections.abc import Callable, Iterable
from enum import Enum
from typing import Any, Optional
from urllib.parse import urlparse

import httpx
from pydantic import Field, field_validator

from .config import BackendSettings, load_settings
from .policy import FaultLineModel
from .prompts import TargetPrompt
from .protocol import validate_exact_model_id
from .providers import (
    LOCAL_OLLAMA_HOSTS,
    ProviderApprovalRecord,
    ProviderDescriptor,
    ProviderServiceKind,
    assert_provider_allowed,
)
from .redaction import redact_text

OLLAMA_ADAPTER_VERSION = "p4-ollama-adapter-v1.0"
DEFAULT_OLLAMA_REQUEST_TIMEOUT_SECONDS = 120.0
DEFAULT_OLLAMA_CONNECT_TIMEOUT_SECONDS = 5.0


class ModelNotFoundError(LookupError):
    """Raised when an exact model identifier is not present at the endpoint."""


class ProviderContractError(ValueError):
    """Raised when a provider API payload violates the runtime contract."""


class OllamaDiscoveryError(RuntimeError):
    """Raised when model discovery cannot complete against the endpoint."""


class OllamaCallStatus(str, Enum):
    OK = "ok"
    TRANSPORT_ERROR = "transport_error"
    TIMEOUT = "timeout"


def _require_http_url(value: str) -> str:
    cleaned = value.strip().rstrip("/")
    parsed = urlparse(cleaned)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("endpoint_url must be an http(s) URL.")
    if parsed.username or parsed.password:
        raise ValueError("endpoint_url must not contain embedded credentials.")
    return cleaned


def _optional_nonnegative_int(
    payload: dict[str, Any], key: str
) -> Optional[int]:
    if key not in payload or payload[key] is None:
        return None
    value = payload[key]
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise ProviderContractError(
            f"Ollama field '{key}' must be a non-negative integer or null."
        )
    return value


def _optional_string(payload: dict[str, Any], key: str) -> Optional[str]:
    if key not in payload or payload[key] is None:
        return None
    value = payload[key]
    if not isinstance(value, str):
        raise ProviderContractError(f"Ollama field '{key}' must be a string or null.")
    cleaned = value.strip()
    return cleaned if cleaned else None


class OllamaInferenceSettings(FaultLineModel):
    """Configurable inference settings and timeouts for one Ollama endpoint."""

    endpoint_url: str = "http://127.0.0.1:11434"
    model_id: Optional[str] = None
    request_timeout_seconds: float = Field(
        default=DEFAULT_OLLAMA_REQUEST_TIMEOUT_SECONDS, ge=1.0, le=600.0
    )
    connect_timeout_seconds: float = Field(
        default=DEFAULT_OLLAMA_CONNECT_TIMEOUT_SECONDS, ge=0.5, le=60.0
    )
    temperature: float = Field(default=0.0, ge=0.0, le=2.0)
    top_p: Optional[float] = Field(default=None, gt=0.0, le=1.0)
    seed: int = Field(default=0, ge=0)
    num_ctx: Optional[int] = Field(default=None, ge=128)
    keep_alive: Optional[str] = None
    json_format: bool = True

    @field_validator("endpoint_url")
    @classmethod
    def _validate_endpoint(cls, value: str) -> str:
        return _require_http_url(value)

    @field_validator("model_id")
    @classmethod
    def _validate_model_id(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        return validate_exact_model_id(value)

    @field_validator("seed", "num_ctx", mode="before")
    @classmethod
    def _reject_bool_int(cls, value: Any) -> Any:
        if isinstance(value, bool):
            raise ValueError("Numeric inference settings must be integers, not booleans.")
        return value

    @field_validator("keep_alive")
    @classmethod
    def _validate_keep_alive(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("keep_alive must not be blank when supplied.")
        return cleaned


class OllamaModelInfo(FaultLineModel):
    """Exact model identity reported by the Ollama endpoint."""

    model_id: str
    model_name: Optional[str] = None
    digest: Optional[str] = None
    size_bytes: Optional[int] = None
    modified_at: Optional[str] = None
    parameter_size: Optional[str] = None
    quantization_level: Optional[str] = None
    family: Optional[str] = None
    context_length: Optional[int] = None

    @field_validator("model_id")
    @classmethod
    def _validate_model_id(cls, value: str) -> str:
        return validate_exact_model_id(value)


class OllamaCallResult(FaultLineModel):
    """Result of one physical Ollama request, including failure outcomes."""

    status: OllamaCallStatus
    model_id: str
    model_digest: Optional[str] = None
    raw_response_text: Optional[str] = None
    raw_provider_response_json: Optional[str] = None
    http_status_code: Optional[int] = None
    latency_ms: Optional[int] = None
    total_duration_ns: Optional[int] = None
    prompt_eval_count: Optional[int] = None
    eval_count: Optional[int] = None
    error_message: Optional[str] = None
    redaction_applied: bool = False
    connection_not_established: bool = False

    @field_validator("model_id")
    @classmethod
    def _validate_model_id(cls, value: str) -> str:
        return validate_exact_model_id(value)

    @field_validator("latency_ms", "total_duration_ns", "prompt_eval_count", "eval_count")
    @classmethod
    def _validate_non_negative(cls, value: Optional[int], info) -> Optional[int]:
        if value is None:
            return None
        if isinstance(value, bool) or not isinstance(value, int) or value < 0:
            raise ValueError(f"{info.field_name} must be a non-negative integer or null.")
        return value


def parse_ollama_tags_payload(payload: Any) -> tuple[OllamaModelInfo, ...]:
    """Validate and parse an Ollama ``/api/tags`` payload at runtime."""

    if not isinstance(payload, dict):
        raise ProviderContractError("Ollama tags payload must be a JSON object.")
    raw_models = payload.get("models")
    if not isinstance(raw_models, list):
        raise ProviderContractError("Ollama tags payload requires a 'models' list.")
    models: list[OllamaModelInfo] = []
    for index, item in enumerate(raw_models):
        if not isinstance(item, dict):
            raise ProviderContractError(
                f"Ollama tags payload model at index {index} must be an object."
            )
        name = item.get("name")
        if not isinstance(name, str) or not name.strip():
            raise ProviderContractError(
                f"Ollama tags payload model at index {index} requires a 'name' string."
            )
        try:
            exact_id = validate_exact_model_id(name)
        except ValueError as exc:
            raise ProviderContractError(
                f"Ollama tags payload model at index {index} has an invalid name: {exc}"
            ) from exc
        details = item.get("details")
        if details is not None and not isinstance(details, dict):
            raise ProviderContractError(
                f"Ollama tags payload model at index {index} has invalid 'details'."
            )
        detail_map: dict[str, Any] = details if isinstance(details, dict) else {}
        models.append(
            OllamaModelInfo(
                model_id=exact_id,
                model_name=_optional_string(item, "model"),
                digest=_optional_string(item, "digest"),
                size_bytes=_optional_nonnegative_int(item, "size"),
                modified_at=_optional_string(item, "modified_at"),
                parameter_size=_optional_string(detail_map, "parameter_size"),
                quantization_level=_optional_string(detail_map, "quantization_level"),
                family=_optional_string(detail_map, "family"),
                context_length=_optional_nonnegative_int(
                    detail_map, "context_length"
                ),
            )
        )
    return tuple(models)


def parse_ollama_generate_payload(payload: Any) -> dict[str, Any]:
    """Validate and parse an Ollama ``/api/generate`` payload at runtime."""

    if not isinstance(payload, dict):
        raise ProviderContractError("Ollama generate payload must be a JSON object.")
    if "response" not in payload:
        raise ProviderContractError(
            "Ollama generate payload requires a 'response' string."
        )
    response_text = payload["response"]
    if not isinstance(response_text, str):
        raise ProviderContractError(
            "Ollama generate payload 'response' must be a string."
        )
    if "done" in payload and not isinstance(payload["done"], bool):
        raise ProviderContractError(
            "Ollama generate payload 'done' must be a boolean when supplied."
        )
    return {
        "response": response_text,
        "total_duration_ns": _optional_nonnegative_int(payload, "total_duration"),
        "prompt_eval_count": _optional_nonnegative_int(payload, "prompt_eval_count"),
        "eval_count": _optional_nonnegative_int(payload, "eval_count"),
    }


class OllamaProviderAdapter:
    """Sequential adapter for an approved local Ollama endpoint."""

    def __init__(
        self,
        *,
        settings: BackendSettings | None = None,
        inference_settings: OllamaInferenceSettings | None = None,
        endpoint_url: str | None = None,
        approvals: Iterable[ProviderApprovalRecord] | None = None,
        transport: httpx.BaseTransport | None = None,
        clock: Callable[[], float] = time.perf_counter,
    ) -> None:
        resolved: BackendSettings | None = settings
        if (
            resolved is None
            and endpoint_url is None
            and inference_settings is None
        ):
            resolved = load_settings()

        if inference_settings is not None:
            effective_endpoint = inference_settings.endpoint_url
        elif endpoint_url is not None:
            effective_endpoint = _require_http_url(endpoint_url)
        else:  # pragma: no cover - resolved is set above
            assert resolved is not None
            effective_endpoint = resolved.ollama_base_url

        if resolved is not None:
            secret_values = resolved.secret_values()
            api_key = resolved.ollama_api_key
            approval_list = (
                tuple(resolved.provider_approvals())
                if approvals is None
                else tuple(approvals)
            )
        else:
            secret_values = ()
            api_key = None
            approval_list = tuple(approvals or ())

        host = (urlparse(effective_endpoint).hostname or "").lower()
        descriptor = ProviderDescriptor(
            provider_id="ollama",
            kind=(
                ProviderServiceKind.LOCAL_OLLAMA
                if host in LOCAL_OLLAMA_HOSTS
                else ProviderServiceKind.REMOTE_OLLAMA
            ),
            endpoint_url=effective_endpoint,
        )
        self.access_decision = assert_provider_allowed(descriptor, approval_list)
        self.provider_id = "ollama"
        self.endpoint_url = effective_endpoint
        self._descriptor = descriptor
        self._secret_values = tuple(value for value in secret_values if value)
        self._api_key = api_key
        self._transport = transport
        self._clock = clock
        if inference_settings is not None:
            self._inference_settings = inference_settings
        elif resolved is not None:
            self._inference_settings = OllamaInferenceSettings(
                endpoint_url=effective_endpoint,
                model_id=resolved.ollama_model_id,
                request_timeout_seconds=resolved.ollama_request_timeout_seconds,
                connect_timeout_seconds=resolved.ollama_connect_timeout_seconds,
                temperature=resolved.ollama_temperature,
                seed=resolved.ollama_seed,
                num_ctx=resolved.ollama_num_ctx,
                keep_alive=resolved.ollama_keep_alive,
            )
        else:
            self._inference_settings = OllamaInferenceSettings(
                endpoint_url=effective_endpoint
            )

    @property
    def default_inference_settings(self) -> OllamaInferenceSettings:
        return OllamaInferenceSettings.model_validate(
            self._inference_settings.model_dump(by_alias=True, exclude_none=True)
        )

    def _redact(self, text: str) -> str:
        return redact_text(text, self._secret_values)

    def _redacted(self, text: str) -> tuple[str, bool]:
        cleaned = self._redact(text)
        return cleaned, cleaned != text

    def _url(self, path: str) -> str:
        return f"{self.endpoint_url}{path}"

    def _headers(self) -> dict[str, str]:
        headers = {"Accept": "application/json"}
        if self._api_key is not None:
            value = self._api_key.get_secret_value()
            if value:
                headers["Authorization"] = f"Bearer {value}"
        return headers

    def _client(
        self, request_timeout_seconds: float, connect_timeout_seconds: float
    ) -> httpx.Client:
        kwargs: dict[str, Any] = {
            "timeout": httpx.Timeout(
                timeout=request_timeout_seconds,
                connect=connect_timeout_seconds,
            ),
            "trust_env": False,
        }
        if self._transport is not None:
            kwargs["transport"] = self._transport
        return httpx.Client(**kwargs)

    def _elapsed_ms(self, started: float) -> int:
        return max(0, int(round((self._clock() - started) * 1000)))

    def discover_models(self) -> tuple[OllamaModelInfo, ...]:
        """List models at the approved endpoint using ``GET /api/tags``."""

        settings = self._inference_settings
        started = self._clock()
        try:
            with self._client(
                settings.request_timeout_seconds, settings.connect_timeout_seconds
            ) as client:
                response = client.get(
                    self._url("/api/tags"), headers=self._headers()
                )
        except httpx.TimeoutException as exc:
            latency = self._elapsed_ms(started)
            raise OllamaDiscoveryError(
                self._redact(
                    f"Ollama model discovery timed out after {latency} ms: "
                    f"{type(exc).__name__}: {exc}"
                )
            ) from exc
        except httpx.HTTPError as exc:
            latency = self._elapsed_ms(started)
            raise OllamaDiscoveryError(
                self._redact(
                    f"Ollama model discovery failed after {latency} ms: "
                    f"{type(exc).__name__}: {exc}"
                )
            ) from exc

        if response.status_code >= 400:
            raise OllamaDiscoveryError(
                f"Ollama model discovery returned HTTP {response.status_code}."
            )
        raw_body = self._redact(response.text)
        try:
            payload = json.loads(raw_body)
        except json.JSONDecodeError as exc:
            raise OllamaDiscoveryError(
                f"Ollama model discovery returned non-JSON content: {exc.msg}."
            ) from exc
        try:
            return parse_ollama_tags_payload(payload)
        except ProviderContractError as exc:
            raise OllamaDiscoveryError(
                f"Ollama model discovery payload failed contract validation: {exc}"
            ) from exc

    def resolve_exact_model(
        self, model_id: str, *, models: Iterable[OllamaModelInfo] | None = None
    ) -> OllamaModelInfo:
        """Resolve an exact model identifier without fuzzy substitution."""

        exact = validate_exact_model_id(model_id)
        available = (
            tuple(models) if models is not None else self.discover_models()
        )
        matches = [item for item in available if item.model_id == exact]
        if not matches:
            names = [item.model_id for item in available]
            raise ModelNotFoundError(
                f'Exact model "{exact}" is not available at the approved Ollama '
                f"endpoint. Available models: {names}."
            )
        if len(matches) > 1:
            raise ProviderContractError(
                f'Ollama endpoint reported duplicate entries for exact model "{exact}".'
            )
        return matches[0]

    def generate(
        self,
        prompt: TargetPrompt,
        *,
        model: OllamaModelInfo,
        inference_settings: OllamaInferenceSettings | None = None,
    ) -> OllamaCallResult:
        """Run one physical text request against the approved Ollama endpoint."""

        if not isinstance(prompt, TargetPrompt):
            raise TypeError("prompt must be a TargetPrompt built by prompts.py.")
        effective = (
            inference_settings
            if inference_settings is not None
            else self._inference_settings
        )
        if effective.endpoint_url != self.endpoint_url:
            raise ValueError(
                "Inference settings endpoint must match the approved adapter endpoint."
            )
        if (
            effective.model_id is not None
            and effective.model_id != model.model_id
        ):
            raise ValueError(
                "Inference settings model_id does not match the requested exact model."
            )
        options: dict[str, Any] = {
            "temperature": effective.temperature,
            "seed": effective.seed,
        }
        if effective.top_p is not None:
            options["top_p"] = effective.top_p
        if effective.num_ctx is not None:
            options["num_ctx"] = effective.num_ctx
        body: dict[str, Any] = {
            "model": model.model_id,
            "prompt": prompt.user_text,
            "system": prompt.system_instruction,
            "stream": False,
            "options": options,
        }
        if effective.json_format:
            body["format"] = "json"
        if effective.keep_alive is not None:
            body["keep_alive"] = effective.keep_alive

        started = self._clock()
        try:
            with self._client(
                effective.request_timeout_seconds, effective.connect_timeout_seconds
            ) as client:
                response = client.post(
                    self._url("/api/generate"),
                    json=body,
                    headers=self._headers(),
                )
        except httpx.TimeoutException as exc:
            latency = self._elapsed_ms(started)
            message, redacted = self._redacted(
                f"Ollama request timed out: {type(exc).__name__}: {exc}"
            )
            return OllamaCallResult(
                status=OllamaCallStatus.TIMEOUT,
                connection_not_established=isinstance(exc, httpx.ConnectTimeout),
                model_id=model.model_id,
                model_digest=model.digest,
                latency_ms=latency,
                error_message=message,
                redaction_applied=redacted,
            )
        except httpx.HTTPError as exc:
            latency = self._elapsed_ms(started)
            message, redacted = self._redacted(
                f"Ollama transport error: {type(exc).__name__}: {exc}"
            )
            return OllamaCallResult(
                status=OllamaCallStatus.TRANSPORT_ERROR,
                connection_not_established=isinstance(exc, httpx.ConnectError),
                model_id=model.model_id,
                model_digest=model.digest,
                latency_ms=latency,
                error_message=message,
                redaction_applied=redacted,
            )

        latency = self._elapsed_ms(started)
        raw_body, body_redacted = self._redacted(response.text)
        if response.status_code >= 400:
            message, message_redacted = self._redacted(
                f"Ollama returned HTTP {response.status_code}."
            )
            return OllamaCallResult(
                status=OllamaCallStatus.TRANSPORT_ERROR,
                model_id=model.model_id,
                model_digest=model.digest,
                raw_provider_response_json=raw_body,
                http_status_code=response.status_code,
                latency_ms=latency,
                error_message=message,
                redaction_applied=body_redacted or message_redacted,
            )
        try:
            payload = json.loads(raw_body)
        except json.JSONDecodeError as exc:
            return OllamaCallResult(
                status=OllamaCallStatus.TRANSPORT_ERROR,
                model_id=model.model_id,
                model_digest=model.digest,
                raw_provider_response_json=raw_body,
                http_status_code=response.status_code,
                latency_ms=latency,
                error_message=(
                    f"Ollama returned non-JSON content: {exc.msg}."
                ),
                redaction_applied=body_redacted,
            )
        try:
            parsed = parse_ollama_generate_payload(payload)
        except ProviderContractError as exc:
            return OllamaCallResult(
                status=OllamaCallStatus.TRANSPORT_ERROR,
                model_id=model.model_id,
                model_digest=model.digest,
                raw_provider_response_json=raw_body,
                http_status_code=response.status_code,
                latency_ms=latency,
                error_message=f"Ollama response contract violation: {exc}",
                redaction_applied=body_redacted,
            )

        response_text, text_redacted = self._redacted(parsed["response"])
        return OllamaCallResult(
            status=OllamaCallStatus.OK,
            model_id=model.model_id,
            model_digest=model.digest,
            raw_response_text=response_text,
            raw_provider_response_json=raw_body,
            http_status_code=response.status_code,
            latency_ms=latency,
            total_duration_ns=parsed["total_duration_ns"],
            prompt_eval_count=parsed["prompt_eval_count"],
            eval_count=parsed["eval_count"],
            redaction_applied=body_redacted or text_redacted,
        )


__all__ = [
    "DEFAULT_OLLAMA_CONNECT_TIMEOUT_SECONDS",
    "DEFAULT_OLLAMA_REQUEST_TIMEOUT_SECONDS",
    "ModelNotFoundError",
    "OLLAMA_ADAPTER_VERSION",
    "OllamaCallResult",
    "OllamaCallStatus",
    "OllamaDiscoveryError",
    "OllamaInferenceSettings",
    "OllamaModelInfo",
    "OllamaProviderAdapter",
    "ProviderContractError",
    "parse_ollama_generate_payload",
    "parse_ollama_tags_payload",
]
