"""Canonical serialization, export envelopes, and deterministic policy hashing."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Iterable
from typing import Any

from .policy import (
    ApplicantCase,
    ApplicantCaseExportEnvelope,
    PolicyDocument,
    PolicyExportEnvelope,
)
from .redaction import dumps_sanitized_json

# Volatile transport/authoring metadata is excluded from the semantic policy
# hash. Importing a template resets provenance and timestamps; those changes
# must not change the identity of the policy logic that an experiment records.
SEMANTIC_POLICY_KEYS = (
    "schemaVersion",
    "policyId",
    "policyVersion",
    "title",
    "description",
    "domain",
    "fields",
    "expression",
)


def _canonicalize(value: Any) -> Any:
    """Recursively sort mapping keys while preserving list order."""

    if isinstance(value, dict):
        return {
            key: _canonicalize(value[key])
            for key in sorted(value)
        }
    if isinstance(value, list):
        return [_canonicalize(item) for item in value]
    return value


def _model_payload(model: Any) -> dict[str, Any]:
    return model.model_dump(by_alias=True, exclude_none=True, mode="json")


def canonical_policy_dict(policy: PolicyDocument) -> dict[str, Any]:
    """Return the full policy document as a key-sorted JSON-compatible dict.

    Optional fields that are unset are omitted. Numeric raw strings are kept
    exactly as supplied so no precision or spelling is changed.
    """

    return _canonicalize(_model_payload(policy))


def canonical_policy_json(policy: PolicyDocument) -> str:
    """Return compact, key-sorted canonical JSON for a full policy document.

    The output round-trips through ``PolicyDocument.model_validate_json``.
    """

    return json.dumps(
        canonical_policy_dict(policy),
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
    )


def canonical_policy_semantic_dict(policy: PolicyDocument) -> dict[str, Any]:
    """Return the semantic policy payload used for deterministic hashing."""

    payload = _model_payload(policy)
    semantic = {key: payload[key] for key in SEMANTIC_POLICY_KEYS if key in payload}
    return _canonicalize(semantic)


def canonical_policy_semantic_json(policy: PolicyDocument) -> str:
    """Return compact canonical JSON for the semantic policy payload."""

    return json.dumps(
        canonical_policy_semantic_dict(policy),
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
    )


def policy_sha256(policy: PolicyDocument) -> str:
    """Return the deterministic SHA-256 hex digest of the policy logic.

    The digest covers schema version, policy identity/version, title,
    description, domain, fields, and expression. It ignores provenance,
    source label, research notes, template flags, and update timestamps.
    Exact numeric strings are hashed as written.
    """

    return hashlib.sha256(
        canonical_policy_semantic_json(policy).encode("utf-8")
    ).hexdigest()


def serialize_policy_export(
    policy: PolicyDocument,
    exported_at_iso: str,
    *,
    secret_values: Iterable[str] = (),
) -> str:
    """Serialize a policy inside the frontend-compatible export envelope."""

    policy_payload = _model_payload(policy)
    # Frontend ``serializePolicyExport`` omits the local template flag.
    policy_payload.pop("isImmutableTemplate", None)
    ordered_policy = {
        "schemaVersion": policy_payload["schemaVersion"],
        "policyId": policy_payload["policyId"],
        "policyVersion": policy_payload["policyVersion"],
        "title": policy_payload["title"],
        "description": policy_payload["description"],
        "domain": policy_payload["domain"],
        "fields": policy_payload["fields"],
        "expression": policy_payload["expression"],
        "provenance": policy_payload["provenance"],
        "sourceLabel": policy_payload["sourceLabel"],
    }
    for optional_key in ("researchNotes", "updatedAtIso"):
        if optional_key in policy_payload:
            ordered_policy[optional_key] = policy_payload[optional_key]

    envelope = PolicyExportEnvelope(
        envelope_type="faultline_policy",
        schema_version=policy.schema_version,
        exported_at_iso=exported_at_iso,
        policy=PolicyDocument.model_validate(ordered_policy),
    )
    return dumps_sanitized_json(_model_payload(envelope), secret_values, indent=2)


def serialize_applicant_case_export(
    applicant_case: ApplicantCase,
    exported_at_iso: str,
    *,
    secret_values: Iterable[str] = (),
) -> str:
    """Serialize an applicant case in the frontend-compatible envelope."""

    envelope = ApplicantCaseExportEnvelope(
        envelope_type="faultline_applicant_case",
        schema_version=applicant_case.schema_version,
        exported_at_iso=exported_at_iso,
        applicant_case=applicant_case,
    )
    return dumps_sanitized_json(_model_payload(envelope), secret_values, indent=2)


def canonical_applicant_case_json(applicant_case: ApplicantCase) -> str:
    """Return compact, key-sorted canonical JSON for an applicant case."""

    return json.dumps(
        _canonicalize(_model_payload(applicant_case)),
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
    )
