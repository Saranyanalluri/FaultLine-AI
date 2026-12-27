"""Tests for the local FastAPI service, /health, CORS, and response hygiene."""

from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from faultline_backend import (
    BASIC_SCHOLARSHIP_REFERENCE_CASES,
    BUNDLED_POLICY_TEMPLATES,
    SCHOLARSHIP_BASIC_TEMPLATE,
    load_settings,
)
from faultline_backend.service import SERVICE_SCHEMA_VERSION, create_app

SECRET = "sk-service-test-secret-987654321"
BACKEND_ROOT = Path(__file__).resolve().parents[1]
BACKEND_SRC = BACKEND_ROOT / "src"


def make_client(env: dict[str, str] | None = None) -> TestClient:
    settings = load_settings(env or {})
    return TestClient(create_app(settings))


def test_health_endpoint_matches_frontend_contract() -> None:
    with make_client() as client:
        response = client.get("/health")
        assert response.status_code == 200
        assert "application/json" in response.headers["content-type"]
        assert response.headers.get("x-request-id")
        payload = response.json()

    assert set(payload) == {
        "status",
        "z3Available",
        "ollamaAvailable",
        "checkedAtIso",
        "schemaVersion",
    }
    assert payload["status"] == "degraded"
    assert payload["z3Available"] is True
    assert payload["ollamaAvailable"] is False
    assert payload["schemaVersion"] == SERVICE_SCHEMA_VERSION
    parsed_time = datetime.fromisoformat(payload["checkedAtIso"].replace("Z", "+00:00"))
    assert parsed_time.tzinfo is not None
    # Timestamp is generated at request time, not fabricated as a constant.
    with make_client() as client:
        second = client.get("/health").json()
    assert second["checkedAtIso"] != "1999-01-01T00:00:00.000Z"
    assert second["z3Available"] is True


def test_cors_allows_only_configured_origins() -> None:
    with make_client() as client:
        allowed = client.get(
            "/health", headers={"Origin": "http://localhost:3000"}
        )
        assert allowed.headers.get("access-control-allow-origin") == (
            "http://localhost:3000"
        )
        assert "x-request-id" in allowed.headers.get(
            "access-control-expose-headers", ""
        ).lower()

        disallowed = client.get(
            "/health", headers={"Origin": "http://evil.example"}
        )
        assert "access-control-allow-origin" not in disallowed.headers

        preflight = client.options(
            "/policies",
            headers={
                "Origin": "http://localhost:3000",
                "Access-Control-Request-Method": "GET",
            },
        )
        assert preflight.status_code == 200
        assert preflight.headers.get("access-control-allow-origin") == (
            "http://localhost:3000"
        )


def test_cors_uses_configured_origin_list() -> None:
    with make_client(
        {"FAULTLINE_CORS_ORIGINS": "https://frontend.example"}
    ) as client:
        allowed = client.get(
            "/health", headers={"Origin": "https://frontend.example"}
        )
        assert allowed.headers.get("access-control-allow-origin") == (
            "https://frontend.example"
        )
        rejected = client.get(
            "/health", headers={"Origin": "http://localhost:3000"}
        )
        assert "access-control-allow-origin" not in rejected.headers


def test_policy_endpoints_return_frontend_compatible_documents_and_404_without_substitution() -> None:
    with make_client() as client:
        listing = client.get("/policies")
        assert listing.status_code == 200
        policies = listing.json()
        assert [policy["policyId"] for policy in policies] == [
            policy.policy_id for policy in BUNDLED_POLICY_TEMPLATES
        ]
        assert all("policyId" in policy for policy in policies)
        assert "policy_id" not in policies[0]

        single = client.get("/policies/scholarship-basic-v1")
        assert single.status_code == 200
        assert single.json()["policyId"] == "scholarship-basic-v1"
        assert single.json()["expression"]["id"] == "basic_root_and"

        missing = client.get("/policies/does-not-exist")
        assert missing.status_code == 404
        assert "does-not-exist" in missing.json()["detail"]
        assert "policyId" not in missing.json()
        assert "policyId" not in missing.text


def test_validate_endpoint_reports_structural_validation_only() -> None:
    payload = SCHOLARSHIP_BASIC_TEMPLATE.model_dump(
        by_alias=True, exclude_none=True, mode="json"
    )
    with make_client() as client:
        valid = client.post("/policies/validate", json=payload)
        assert valid.status_code == 200
        body = valid.json()
        assert body["valid"] is True
        assert body["errorCount"] == 0
        assert body["warningCount"] == 0
        assert body["statusLabel"] == (
            "Structure valid — formal verification not performed."
        )
        assert "issues" in body

        invalid_payload = dict(payload)
        invalid_payload["expression"] = {
            "id": "bad_and",
            "kind": "group",
            "operator": "AND",
            "children": [payload["expression"]["children"][0]],
        }
        invalid = client.post("/policies/validate", json=invalid_payload)
        assert invalid.status_code == 200
        invalid_body = invalid.json()
        assert invalid_body["valid"] is False
        assert invalid_body["errorCount"] == 1
        assert invalid_body["issues"][0]["code"] == "GROUP_ARITY_INVALID"
        assert invalid_body["issues"][0]["targetKind"] == "node"

        malformed = client.post(
            "/policies/validate", json={"schemaVersion": "1.0.0-provisional"}
        )
        assert malformed.status_code == 422
        detail = malformed.json()["detail"]
        assert isinstance(detail, list) and len(detail) > 0

        # P2 oracle endpoint exists and validates its request body.
        assert client.post("/oracle/verify", json={}).status_code == 422


def test_api_responses_never_contain_secret_values() -> None:
    env = {
        "FAULTLINE_OPENAI_API_KEY": SECRET,
        "FAULTLINE_GEMINI_API_KEY": "gemini-secret-value",
    }
    settings = load_settings(env)
    app = create_app(settings)

    @app.get("/__test_echo")
    def echo_secret() -> dict:
        return {
            "safe": f"echo {SECRET}",
            "nested": {
                "apiKey": SECRET,
                "token": SECRET,
                "authorization": f"Bearer {SECRET}",
                "missing": None,
            },
            "items": [SECRET, {"password": SECRET}],
        }

    with TestClient(app) as client:
        health = client.get("/health")
        assert SECRET not in health.text
        policies = client.get("/policies")
        assert SECRET not in policies.text

        echoed = client.get("/__test_echo")
        assert echoed.status_code == 200
        assert SECRET not in echoed.text
        body = echoed.json()
        assert body["safe"] == "echo [REDACTED]"
        assert "apiKey" not in body["nested"]
        assert "token" not in body["nested"]
        assert "authorization" not in body["nested"]
        assert body["nested"]["missing"] is None
        assert body["items"] == ["[REDACTED]", {}]

        payload = SCHOLARSHIP_BASIC_TEMPLATE.model_dump(
            by_alias=True, exclude_none=True, mode="json"
        )
        payload["apiKey"] = SECRET
        extra = client.post("/policies/validate", json=payload)
        assert extra.status_code == 422
        assert SECRET not in extra.text


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _wait_for_health(url: str, timeout: float = 15.0) -> dict:
    deadline = time.monotonic() + timeout
    last_error: Exception | None = None
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.0) as response:
                return json.loads(response.read().decode("utf-8"))
        except (urllib.error.URLError, ConnectionError, TimeoutError) as exc:
            last_error = exc
            time.sleep(0.15)
    raise AssertionError(f"Service did not become healthy: {last_error}")


def test_local_service_starts_with_uvicorn_and_serves_health_and_policies() -> None:
    port = _free_port()
    env = os.environ.copy()
    env.update(
        {
            "PYTHONPATH": str(BACKEND_SRC),
            "FAULTLINE_HOST": "127.0.0.1",
            "FAULTLINE_PORT": str(port),
            "FAULTLINE_OPENAI_API_KEY": SECRET,
        }
    )
    process = subprocess.Popen(
        [sys.executable, "-m", "faultline_backend"],
        cwd=str(BACKEND_ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    try:
        base = f"http://127.0.0.1:{port}"
        health = _wait_for_health(f"{base}/health")
        assert health["status"] == "degraded"
        assert health["z3Available"] is True
        assert health["ollamaAvailable"] is False
        assert health["schemaVersion"] == SERVICE_SCHEMA_VERSION

        with urllib.request.urlopen(f"{base}/policies", timeout=2.0) as response:
            assert response.status == 200
            policies = json.loads(response.read().decode("utf-8"))
            assert len(policies) == len(BUNDLED_POLICY_TEMPLATES)
            assert response.headers.get("x-request-id")

        with urllib.request.urlopen(f"{base}/health", timeout=2.0) as response:
            assert SECRET not in response.read().decode("utf-8")
    finally:
        process.terminate()
        try:
            output, _ = process.communicate(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            output, _ = process.communicate(timeout=10)
        assert SECRET not in (output or "")
