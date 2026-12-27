"""Strict structured-response parsing for target model outputs in P4."""

from __future__ import annotations

import json
from typing import Any, Optional

from pydantic import Field, field_validator

from .policy import FaultLineModel, FormalVerdict
from .prompts import REQUIRED_VERDICT_OPTIONS

ALLOWED_RESPONSE_KEYS = frozenset(
    {"verdict", "explanation", "missing_facts", "conflicting_facts"}
)


class ModelResponseParseError(ValueError):
    """Raised when a model response cannot be parsed into the strict schema."""


class ParsedModelResponse(FaultLineModel):
    verdict: FormalVerdict
    explanation: str
    missing_facts: list[str] = Field(default_factory=list)
    conflicting_facts: list[str] = Field(default_factory=list)

    @field_validator("explanation")
    @classmethod
    def _validate_explanation(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("explanation must be a non-empty string.")
        return cleaned


def _reject_duplicate_keys(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise ModelResponseParseError(f"Duplicate response field: {key}.")
        result[key] = value
    return result


def _parse_field_id_list(payload: dict[str, Any], key: str) -> list[str]:
    if key not in payload:
        return []
    value = payload[key]
    if not isinstance(value, list):
        raise ModelResponseParseError(f"{key} must be a list of strings.")
    for item in value:
        if not isinstance(item, str) or not item.strip():
            raise ModelResponseParseError(
                f"{key} must contain only non-empty strings."
            )
    return list(value)


def parse_model_response(raw_text: str) -> ParsedModelResponse:
    """Strictly parse model output into the documented JSON verdict schema.

    The response must be a single JSON object with no surrounding prose or code
    fences. Unknown fields, duplicate keys, missing fields, and invalid verdict
    values are rejected.
    """

    if not isinstance(raw_text, str):
        raise ModelResponseParseError("Model response text must be a string.")
    text = raw_text.strip()
    if not text:
        raise ModelResponseParseError("Model response is empty.")
    if text.startswith("```"):
        raise ModelResponseParseError(
            "Markdown code fences are not allowed in model responses."
        )
    try:
        payload = json.loads(text, object_pairs_hook=_reject_duplicate_keys)
    except ModelResponseParseError:
        raise
    except json.JSONDecodeError as exc:
        raise ModelResponseParseError(
            f"Model response is not valid JSON: {exc.msg}."
        ) from exc
    if not isinstance(payload, dict):
        raise ModelResponseParseError("Model response must be a JSON object.")

    unknown = sorted(set(payload) - ALLOWED_RESPONSE_KEYS)
    if unknown:
        raise ModelResponseParseError(
            "Unknown response field(s): " + ", ".join(unknown) + "."
        )
    if "verdict" not in payload:
        raise ModelResponseParseError("Missing required response field: verdict.")
    if "explanation" not in payload:
        raise ModelResponseParseError("Missing required response field: explanation.")
    verdict_raw = payload["verdict"]
    if not isinstance(verdict_raw, str) or verdict_raw not in REQUIRED_VERDICT_OPTIONS:
        raise ModelResponseParseError(
            "verdict must be one of: " + " | ".join(REQUIRED_VERDICT_OPTIONS) + "."
        )
    explanation = payload["explanation"]
    if not isinstance(explanation, str) or not explanation.strip():
        raise ModelResponseParseError("explanation must be a non-empty string.")
    return ParsedModelResponse(
        verdict=FormalVerdict(verdict_raw),
        explanation=explanation.strip(),
        missing_facts=_parse_field_id_list(payload, "missing_facts"),
        conflicting_facts=_parse_field_id_list(payload, "conflicting_facts"),
    )


def parse_model_response_result(
    raw_text: str,
) -> tuple[Optional[ParsedModelResponse], Optional[str]]:
    """Return ``(parsed, None)`` on success or ``(None, error)`` on failure."""

    try:
        return parse_model_response(raw_text), None
    except ModelResponseParseError as exc:
        return None, str(exc)


__all__ = [
    "ALLOWED_RESPONSE_KEYS",
    "ModelResponseParseError",
    "ParsedModelResponse",
    "parse_model_response",
    "parse_model_response_result",
]
