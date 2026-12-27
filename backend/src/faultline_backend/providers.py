"""Provider access policy for P3.

Local Ollama endpoints are allowed without extra approval. Remote Ollama
endpoints and free API providers require a specific recorded approval record.
Paid services are rejected regardless of any approval.
"""

from __future__ import annotations

from collections.abc import Iterable
from enum import Enum
from typing import Literal, Optional
from urllib.parse import urlparse

from pydantic import Field, field_validator, model_validator
from pydantic.alias_generators import to_camel

from .policy import FaultLineModel

LOCAL_OLLAMA_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})


class ProviderServiceKind(str, Enum):
    LOCAL_OLLAMA = "local_ollama"
    REMOTE_OLLAMA = "remote_ollama"
    FREE_API_PROVIDER = "free_api_provider"
    PAID_SERVICE = "paid_service"


class ProviderApprovalScope(str, Enum):
    REMOTE_OLLAMA_ENDPOINT = "remote_ollama_endpoint"
    FREE_API_PROVIDER = "free_api_provider"


class ProviderDescriptor(FaultLineModel):
    provider_id: str
    kind: ProviderServiceKind
    endpoint_url: Optional[str] = None
    model_ids: list[str] = Field(default_factory=list)

    @field_validator("provider_id")
    @classmethod
    def _validate_provider_id(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("provider_id must be a non-empty string.")
        return cleaned

    @field_validator("endpoint_url")
    @classmethod
    def _validate_endpoint_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().rstrip("/")
        parsed = urlparse(cleaned)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("endpoint_url must be an http(s) URL.")
        return cleaned


class ProviderApprovalRecord(FaultLineModel):
    approval_id: str
    provider_id: str
    scope: ProviderApprovalScope
    endpoint_host: Optional[str] = None
    approval_note: str

    @field_validator("approval_id", "provider_id", "approval_note")
    @classmethod
    def _validate_non_blank(cls, value: str, info) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError(f"{info.field_name} must be a non-empty string.")
        return cleaned

    @field_validator("endpoint_host")
    @classmethod
    def _validate_host(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().lower()
        if not cleaned:
            raise ValueError("endpoint_host must not be blank when supplied.")
        return cleaned

    @model_validator(mode="after")
    def _validate_remote_host(self) -> "ProviderApprovalRecord":
        if (
            self.scope is ProviderApprovalScope.REMOTE_OLLAMA_ENDPOINT
            and not self.endpoint_host
        ):
            raise ValueError(
                "Remote Ollama approval records require an exact endpoint_host."
            )
        return self


class ProviderAccessDecision(FaultLineModel):
    allowed: bool
    service_kind: ProviderServiceKind
    requires_approval: bool
    approval_id: Optional[str] = None
    message: str


def _endpoint_host(descriptor: ProviderDescriptor) -> str:
    if descriptor.endpoint_url is None:
        raise ValueError(
            f"Provider {descriptor.provider_id!r} requires endpoint_url for access checks."
        )
    parsed = urlparse(descriptor.endpoint_url)
    return (parsed.hostname or "").lower()


def _find_approval(
    descriptor: ProviderDescriptor,
    scope: ProviderApprovalScope,
    approvals: Iterable[ProviderApprovalRecord],
) -> ProviderApprovalRecord | None:
    host = _endpoint_host(descriptor)
    for approval in approvals:
        if approval.scope is not scope:
            continue
        if approval.provider_id != descriptor.provider_id:
            continue
        if scope is ProviderApprovalScope.REMOTE_OLLAMA_ENDPOINT:
            if (approval.endpoint_host or "").lower() == host:
                return approval
            continue
        if approval.endpoint_host and approval.endpoint_host.lower() != host:
            continue
        return approval
    return None


def evaluate_provider_access(
    descriptor: ProviderDescriptor,
    approvals: Iterable[ProviderApprovalRecord] = (),
) -> ProviderAccessDecision:
    """Evaluate whether a provider may be used under P3 access rules."""

    approval_list = tuple(approvals)
    if descriptor.kind is ProviderServiceKind.PAID_SERVICE:
        return ProviderAccessDecision(
            allowed=False,
            service_kind=descriptor.kind,
            requires_approval=False,
            message="Paid services are outside scope and are rejected.",
        )

    if descriptor.kind is ProviderServiceKind.LOCAL_OLLAMA:
        if descriptor.endpoint_url is None:
            raise ValueError("Local Ollama descriptors require endpoint_url.")
        host = _endpoint_host(descriptor)
        if host in LOCAL_OLLAMA_HOSTS:
            return ProviderAccessDecision(
                allowed=True,
                service_kind=descriptor.kind,
                requires_approval=False,
                message="Approved local Ollama endpoint is allowed without extra approval.",
            )
        # A non-loopback endpoint labelled local is treated as remote.
        approval = _find_approval(
            descriptor,
            ProviderApprovalScope.REMOTE_OLLAMA_ENDPOINT,
            approval_list,
        )
        if approval is not None:
            return ProviderAccessDecision(
                allowed=True,
                service_kind=ProviderServiceKind.REMOTE_OLLAMA,
                requires_approval=True,
                approval_id=approval.approval_id,
                message="Remote Ollama endpoint allowed by a matching recorded approval.",
            )
        return ProviderAccessDecision(
            allowed=False,
            service_kind=ProviderServiceKind.REMOTE_OLLAMA,
            requires_approval=True,
            message=(
                "Remote Ollama endpoints require a recorded approval for the exact "
                "provider and endpoint host."
            ),
        )

    if descriptor.kind is ProviderServiceKind.REMOTE_OLLAMA:
        approval = _find_approval(
            descriptor,
            ProviderApprovalScope.REMOTE_OLLAMA_ENDPOINT,
            approval_list,
        )
        if approval is not None:
            return ProviderAccessDecision(
                allowed=True,
                service_kind=descriptor.kind,
                requires_approval=True,
                approval_id=approval.approval_id,
                message="Remote Ollama endpoint allowed by a matching recorded approval.",
            )
        return ProviderAccessDecision(
            allowed=False,
            service_kind=descriptor.kind,
            requires_approval=True,
            message=(
                "Remote Ollama endpoints require a recorded approval for the exact "
                "provider and endpoint host."
            ),
        )

    if descriptor.kind is ProviderServiceKind.FREE_API_PROVIDER:
        approval = _find_approval(
            descriptor,
            ProviderApprovalScope.FREE_API_PROVIDER,
            approval_list,
        )
        if approval is not None:
            return ProviderAccessDecision(
                allowed=True,
                service_kind=descriptor.kind,
                requires_approval=True,
                approval_id=approval.approval_id,
                message="Free API provider allowed by a matching recorded approval.",
            )
        return ProviderAccessDecision(
            allowed=False,
            service_kind=descriptor.kind,
            requires_approval=True,
            message=(
                "Free API providers require a specific recorded approval before use."
            ),
        )

    raise ValueError(f"Unsupported provider kind: {descriptor.kind!r}.")  # pragma: no cover


def assert_provider_allowed(
    descriptor: ProviderDescriptor,
    approvals: Iterable[ProviderApprovalRecord] = (),
) -> ProviderAccessDecision:
    decision = evaluate_provider_access(descriptor, approvals)
    if not decision.allowed:
        raise PermissionError(decision.message)
    return decision


__all__ = [
    "LOCAL_OLLAMA_HOSTS",
    "ProviderAccessDecision",
    "ProviderApprovalRecord",
    "ProviderApprovalScope",
    "ProviderDescriptor",
    "ProviderServiceKind",
    "assert_provider_allowed",
    "evaluate_provider_access",
]
