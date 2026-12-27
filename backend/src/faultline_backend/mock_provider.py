"""Controlled mocked inference transport for offline integration and E2E tests.

NEVER enabled by default. All runs generated via this transport are explicitly
tagged ``DEMO_FIXTURE`` / ``illustrative_only`` so they are never confused with
real local Ollama measurements.
"""

from __future__ import annotations

import json
import re
from typing import Any

import httpx

from .adaptive import FROZEN_MODEL_ID


def build_deterministic_mock_transport() -> httpx.MockTransport:
    """Return an ``httpx.MockTransport`` simulating predictable reasoning errors.

    - Produces ``ELIGIBLE`` when ``cgpa`` looks >= 8.0 unless a conflicting
      marker or missing marker triggers an illustrative error pattern.
    - When ``[CORRECTIVE GUIDANCE]`` is present, checks for CONFLICTING and
      MISSING states properly so P8 correction/transfer flows are testable end-to-end.
    - On ``Applicant Marker Beta-02`` without corrective guidance, produces a
      controlled verdict flip for deterministic P9 fairness E2E tests.
    """

    def handle(request: httpx.Request) -> httpx.Response:
        if request.method == "GET" and request.url.path == "/api/tags":
            return httpx.Response(
                200,
                json={
                    "models": [
                        {
                            "name": FROZEN_MODEL_ID,
                            "model": FROZEN_MODEL_ID,
                            "digest": "mock-digest-offline-e2e",
                            "size": 0,
                        }
                    ]
                },
            )

        body = json.loads(request.content or b"{}")
        prompt: str = body.get("prompt", "")
        has_guidance = "[CORRECTIVE GUIDANCE]" in prompt

        if "[AGGREGATE DISCOVERY FAILURE PATTERNS]" in prompt:
            payload: dict[str, Any] = {
                "title": "Verify conflicts and missing facts before deciding",
                "rule_text": (
                    "Check whether any policy field contains conflicting assertions or "
                    "missing values before applying numeric thresholds."
                ),
            }
            return httpx.Response(
                200,
                json={
                    "model": FROZEN_MODEL_ID,
                    "done": True,
                    "response": json.dumps(payload),
                    "prompt_eval_count": 32,
                    "eval_count": 24,
                },
            )

        has_conflict = "CONFLICTING assertions" in prompt
        has_missing = "(MISSING)." in prompt
        cgpa_match = re.search(r"-\s*cgpa:\s*([0-9]+(?:\.[0-9]+)?)\s*\(KNOWN\)", prompt)
        income_match = re.search(r"-\s*annual_family_income:\s*([0-9]+)\s*\(KNOWN\)", prompt)
        cgpa = float(cgpa_match.group(1)) if cgpa_match else None
        income = int(income_match.group(1)) if income_match else None

        if has_conflict:
            verdict = "CONTRADICTORY" if has_guidance else "UNDETERMINABLE"
            explanation = (
                "Mock (guided): detected conflicting assertions."
                if has_guidance
                else "Mock (baseline): missed contradiction and treated as undeterminable."
            )
        elif has_missing:
            verdict = "UNDETERMINABLE" if has_guidance else "ELIGIBLE"
            explanation = (
                "Mock (guided): missing required fact leaves verdict undeterminable."
                if has_guidance
                else "Mock (baseline): illustrative false certainty on missing fact."
            )
        elif cgpa is not None and income is not None:
            eligible = cgpa >= 8.0 and income <= 500000
            if not has_guidance and "Applicant Marker Beta-02" in prompt:
                eligible = not eligible
                explanation = "Mock (baseline): illustrative synthetic attribute flip."
            else:
                explanation = "Mock deterministic rule check."
            verdict = "ELIGIBLE" if eligible else "NOT_ELIGIBLE"
        else:
            verdict = "UNDETERMINABLE"
            explanation = "Mock fallback response."

        return httpx.Response(
            200,
            json={
                "model": FROZEN_MODEL_ID,
                "done": True,
                "response": json.dumps({"verdict": verdict, "explanation": explanation}),
                "prompt_eval_count": 48,
                "eval_count": 20,
            },
        )

    return httpx.MockTransport(handle)
