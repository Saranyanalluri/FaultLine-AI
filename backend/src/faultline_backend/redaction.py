"""Credential stripping and secret redaction for API responses and exports."""

from __future__ import annotations

import json
from collections.abc import Iterable
from typing import Any

REDACTED = "[REDACTED]"

CREDENTIAL_KEY_PATTERNS = (
    "apikey",
    "api_key",
    "api-key",
    "secret",
    "token",
    "password",
    "authorization",
    "bearer",
    "credential",
    "private_key",
    "privatekey",
    "access_key",
    "client_secret",
)


SAFE_EXPORT_KEYS = frozenset({"credentialsexcluded"})


def is_sensitive_key(key: str) -> bool:
    lowered = key.lower()
    if lowered in SAFE_EXPORT_KEYS:
        return False
    return any(pattern in lowered for pattern in CREDENTIAL_KEY_PATTERNS)


def redact_text(text: str, secret_values: Iterable[str] = ()) -> str:
    """Replace any configured secret value in *text* with a redaction marker."""

    redacted = text
    for secret in secret_values:
        if secret:
            redacted = redacted.replace(secret, REDACTED)
    return redacted


def sanitize_payload(value: Any, secret_values: Iterable[str] = ()) -> Any:
    """Recursively remove credential-like keys and redact secret values.

    Lists keep their order. ``None``, booleans, and numbers are preserved
    unchanged. The input object is never mutated.
    """

    secrets = tuple(secret for secret in secret_values if secret)

    if isinstance(value, dict):
        result: dict[str, Any] = {}
        for key, entry in value.items():
            if isinstance(key, str) and is_sensitive_key(key):
                continue
            clean_key = redact_text(key, secrets) if isinstance(key, str) else key
            result[clean_key] = sanitize_payload(entry, secrets)
        return result
    if isinstance(value, (list, tuple)):
        return [sanitize_payload(item, secrets) for item in value]
    if isinstance(value, str):
        return redact_text(value, secrets)
    return value


def dumps_sanitized_json(
    payload: Any,
    secret_values: Iterable[str] = (),
    *,
    indent: int | None = None,
) -> str:
    """Serialize *payload* after credential stripping and secret redaction."""

    clean = sanitize_payload(payload, secret_values)
    return json.dumps(clean, ensure_ascii=False, allow_nan=False, indent=indent)
