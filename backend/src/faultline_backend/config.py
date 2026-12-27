"""Server-side configuration for the local P1 backend service.

Settings are loaded only from the process environment. No configuration file,
request body, query parameter, or browser value is read here. Provider
credentials are represented with ``SecretStr`` and are never included in logs,
public configuration, API responses, or exports.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Literal
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator, model_validator

DEFAULT_CORS_ORIGINS = (
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
)
LOCAL_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
LOCAL_OLLAMA_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
ENV_PREFIX = "FAULTLINE_"

SECRET_ENV_FIELDS = {
    "FAULTLINE_OPENAI_API_KEY": "openai_api_key",
    "FAULTLINE_GEMINI_API_KEY": "gemini_api_key",
    "FAULTLINE_CUSTOM_PROVIDER_KEY": "custom_provider_key",
    "FAULTLINE_OLLAMA_API_KEY": "ollama_api_key",
}


def _parse_bool(value: str, name: str) -> bool:
    normalized = value.strip().lower()
    if normalized in {"1", "true", "yes", "on"}:
        return True
    if normalized in {"0", "false", "no", "off"}:
        return False
    raise ValueError(f"{name} must be a boolean value (true/false).")


def _parse_origins(raw: str) -> tuple[str, ...]:
    origins: list[str] = []
    for item in raw.split(","):
        origin = item.strip().rstrip("/")
        if not origin:
            continue
        if origin == "*":
            raise ValueError("CORS origins must not use the wildcard '*'.")
        parsed = urlparse(origin)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError(f"Invalid CORS origin: {origin!r}.")
        if parsed.path not in {"", "/"} or parsed.query or parsed.fragment:
            raise ValueError(f"CORS origin must not contain a path, query, or fragment: {origin!r}.")
        if origin not in origins:
            origins.append(origin)
    if not origins:
        raise ValueError("At least one CORS origin is required.")
    return tuple(origins)


class BackendSettings(BaseModel):
    """Validated server-side settings. Secrets are never serialized publicly."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    host: str = "127.0.0.1"
    port: int = Field(default=8000, ge=1, le=65535)
    cors_origins: tuple[str, ...] = DEFAULT_CORS_ORIGINS
    allow_remote_bind: bool = False
    inference_mode: Literal["local_sequential"] = "local_sequential"
    inference_max_concurrency: int = 1
    solver_timeout_ms: int = Field(default=5000, ge=1, le=60000)
    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model_id: str | None = None
    ollama_request_timeout_seconds: float = Field(default=120.0, ge=1.0, le=600.0)
    ollama_connect_timeout_seconds: float = Field(default=5.0, ge=0.5, le=60.0)
    ollama_temperature: float = Field(default=0.0, ge=0.0, le=2.0)
    ollama_seed: int = Field(default=0, ge=0)
    ollama_num_ctx: int | None = Field(default=None, ge=128)
    ollama_keep_alive: str | None = None
    remote_ollama_approved: bool = False
    openai_api_key: SecretStr | None = None
    gemini_api_key: SecretStr | None = None
    custom_provider_key: SecretStr | None = None
    ollama_api_key: SecretStr | None = None

    @field_validator("host")
    @classmethod
    def _validate_host(cls, value: str) -> str:
        host = value.strip()
        if not host:
            raise ValueError("FAULTLINE_HOST must not be blank.")
        return host

    @field_validator("cors_origins")
    @classmethod
    def _validate_origins(cls, value: tuple[str, ...]) -> tuple[str, ...]:
        return _parse_origins(",".join(value))

    @field_validator("inference_max_concurrency")
    @classmethod
    def _validate_sequential_only(cls, value: int) -> int:
        if value != 1:
            raise ValueError(
                "P1 local execution is sequential only; FAULTLINE_MAX_CONCURRENCY must be 1."
            )
        return value

    @field_validator("ollama_base_url")
    @classmethod
    def _validate_ollama_url(cls, value: str) -> str:
        parsed = urlparse(value.strip())
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("FAULTLINE_OLLAMA_BASE_URL must be an http(s) URL.")
        return value.strip().rstrip("/")

    @field_validator("ollama_model_id")
    @classmethod
    def _validate_ollama_model_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        from .protocol import validate_exact_model_id

        return validate_exact_model_id(value)

    @field_validator("ollama_keep_alive")
    @classmethod
    def _validate_ollama_keep_alive(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("FAULTLINE_OLLAMA_KEEP_ALIVE must not be blank.")
        return cleaned

    @model_validator(mode="after")
    def _validate_security_boundaries(self) -> "BackendSettings":
        if self.host not in LOCAL_HOSTS and not self.allow_remote_bind:
            raise ValueError(
                "Remote binding is disabled by default. Set "
                "FAULTLINE_ALLOW_REMOTE_BIND=true only with explicit approval."
            )
        ollama = urlparse(self.ollama_base_url)
        ollama_host = ollama.hostname or ""
        if ollama_host not in LOCAL_OLLAMA_HOSTS and not self.remote_ollama_approved:
            raise ValueError(
                "Remote Ollama endpoints require explicit approval. Set "
                "FAULTLINE_REMOTE_OLLAMA_APPROVED=true only after approval."
            )
        return self

    @property
    def bind_scope(self) -> Literal["loopback", "remote_approved"]:
        return "loopback" if self.host in LOCAL_HOSTS else "remote_approved"

    @property
    def ollama_is_local(self) -> bool:
        parsed = urlparse(self.ollama_base_url)
        return (parsed.hostname or "") in LOCAL_OLLAMA_HOSTS

    def provider_approvals(self) -> tuple[object, ...]:
        """Return recorded provider approvals derived from server settings."""

        from .providers import ProviderApprovalRecord, ProviderApprovalScope

        approvals: list[ProviderApprovalRecord] = []
        if self.remote_ollama_approved and not self.ollama_is_local:
            host = urlparse(self.ollama_base_url).hostname or ""
            approvals.append(
                ProviderApprovalRecord(
                    approval_id="env:FAULTLINE_REMOTE_OLLAMA_APPROVED",
                    provider_id="ollama",
                    scope=ProviderApprovalScope.REMOTE_OLLAMA_ENDPOINT,
                    endpoint_host=host,
                    approval_note=(
                        "Recorded by FAULTLINE_REMOTE_OLLAMA_APPROVED=true for the "
                        "configured remote Ollama endpoint."
                    ),
                )
            )
        return tuple(approvals)

    def ollama_provider_descriptor(self):
        from .providers import ProviderDescriptor, ProviderServiceKind

        return ProviderDescriptor(
            provider_id="ollama",
            kind=(
                ProviderServiceKind.LOCAL_OLLAMA
                if self.ollama_is_local
                else ProviderServiceKind.REMOTE_OLLAMA
            ),
            endpoint_url=self.ollama_base_url,
        )

    def ollama_access_decision(self):
        """Evaluate the configured Ollama endpoint under P3 access rules."""

        from .providers import evaluate_provider_access

        return evaluate_provider_access(
            self.ollama_provider_descriptor(), self.provider_approvals()
        )

    def ollama_inference_settings(self):
        """Build P4 inference settings from server-side environment values."""

        from .ollama_adapter import OllamaInferenceSettings

        return OllamaInferenceSettings(
            endpoint_url=self.ollama_base_url,
            model_id=self.ollama_model_id,
            request_timeout_seconds=self.ollama_request_timeout_seconds,
            connect_timeout_seconds=self.ollama_connect_timeout_seconds,
            temperature=self.ollama_temperature,
            seed=self.ollama_seed,
            num_ctx=self.ollama_num_ctx,
            keep_alive=self.ollama_keep_alive,
        )

    def secrets_configured(self) -> tuple[str, ...]:
        """Return provider names with configured secrets; never values."""

        names: list[str] = []
        if self.openai_api_key is not None:
            names.append("openai")
        if self.gemini_api_key is not None:
            names.append("gemini")
        if self.custom_provider_key is not None:
            names.append("custom_adapter")
        if self.ollama_api_key is not None:
            names.append("ollama")
        return tuple(names)

    def secret_values(self) -> tuple[str, ...]:
        """Return configured secret values for response/export redaction only."""

        values: list[str] = []
        for field_name in (
            "openai_api_key",
            "gemini_api_key",
            "custom_provider_key",
            "ollama_api_key",
        ):
            secret = getattr(self, field_name)
            if secret is not None:
                value = secret.get_secret_value()
                if value:
                    values.append(value)
        return tuple(values)

    def public_config(self) -> dict[str, object]:
        """Return non-sensitive runtime settings safe to show to a client."""

        return {
            "host": self.host,
            "port": self.port,
            "bindScope": self.bind_scope,
            "corsOrigins": list(self.cors_origins),
            "inferenceMode": self.inference_mode,
            "maxConcurrency": self.inference_max_concurrency,
            "solverTimeoutMs": self.solver_timeout_ms,
            "ollamaEndpointLocal": self.ollama_is_local,
            "ollamaModelId": self.ollama_model_id,
            "ollamaRequestTimeoutSeconds": self.ollama_request_timeout_seconds,
            "ollamaConnectTimeoutSeconds": self.ollama_connect_timeout_seconds,
            "ollamaTemperature": self.ollama_temperature,
            "ollamaSeed": self.ollama_seed,
            "remoteOllamaApproved": self.remote_ollama_approved,
            "secretsConfigured": list(self.secrets_configured()),
        }


def load_settings(environ: Mapping[str, str] | None = None) -> BackendSettings:
    """Load settings from server-side environment variables only."""

    env = environ
    if env is None:
        import os

        env = os.environ

    data: dict[str, object] = {}

    def get(name: str) -> str | None:
        value = env.get(name)
        if value is None:
            return None
        stripped = value.strip()
        return stripped if stripped else None

    host = get("FAULTLINE_HOST")
    if host is not None:
        data["host"] = host

    port = get("FAULTLINE_PORT")
    if port is not None:
        data["port"] = port

    origins = get("FAULTLINE_CORS_ORIGINS")
    if origins is not None:
        data["cors_origins"] = _parse_origins(origins)

    allow_remote = get("FAULTLINE_ALLOW_REMOTE_BIND")
    if allow_remote is not None:
        data["allow_remote_bind"] = _parse_bool(
            allow_remote, "FAULTLINE_ALLOW_REMOTE_BIND"
        )

    inference_mode = get("FAULTLINE_INFERENCE_MODE")
    if inference_mode is not None:
        data["inference_mode"] = inference_mode

    max_concurrency = get("FAULTLINE_MAX_CONCURRENCY")
    if max_concurrency is not None:
        try:
            data["inference_max_concurrency"] = int(max_concurrency)
        except ValueError as exc:
            raise ValueError("FAULTLINE_MAX_CONCURRENCY must be an integer.") from exc

    solver_timeout = get("FAULTLINE_SOLVER_TIMEOUT_MS")
    if solver_timeout is not None:
        try:
            data["solver_timeout_ms"] = int(solver_timeout)
        except ValueError as exc:
            raise ValueError("FAULTLINE_SOLVER_TIMEOUT_MS must be an integer.") from exc

    ollama_url = get("FAULTLINE_OLLAMA_BASE_URL")
    if ollama_url is not None:
        data["ollama_base_url"] = ollama_url

    ollama_model_id = get("FAULTLINE_OLLAMA_MODEL_ID")
    if ollama_model_id is not None:
        data["ollama_model_id"] = ollama_model_id

    for env_name, field_name, parser in (
        (
            "FAULTLINE_OLLAMA_REQUEST_TIMEOUT_SECONDS",
            "ollama_request_timeout_seconds",
            float,
        ),
        (
            "FAULTLINE_OLLAMA_CONNECT_TIMEOUT_SECONDS",
            "ollama_connect_timeout_seconds",
            float,
        ),
        ("FAULTLINE_OLLAMA_TEMPERATURE", "ollama_temperature", float),
        ("FAULTLINE_OLLAMA_SEED", "ollama_seed", int),
        ("FAULTLINE_OLLAMA_NUM_CTX", "ollama_num_ctx", int),
    ):
        raw_value = get(env_name)
        if raw_value is not None:
            try:
                data[field_name] = parser(raw_value)
            except ValueError as exc:
                raise ValueError(f"{env_name} must be a valid number.") from exc

    ollama_keep_alive = get("FAULTLINE_OLLAMA_KEEP_ALIVE")
    if ollama_keep_alive is not None:
        data["ollama_keep_alive"] = ollama_keep_alive

    remote_ollama = get("FAULTLINE_REMOTE_OLLAMA_APPROVED")
    if remote_ollama is not None:
        data["remote_ollama_approved"] = _parse_bool(
            remote_ollama, "FAULTLINE_REMOTE_OLLAMA_APPROVED"
        )

    for env_name, field_name in SECRET_ENV_FIELDS.items():
        secret = get(env_name)
        if secret is not None:
            data[field_name] = SecretStr(secret)

    return BackendSettings.model_validate(data)
