"""Tests for the P2 formal verification API and solver failure responses."""

from __future__ import annotations

from fastapi.testclient import TestClient

from faultline_backend import (
    BASIC_SCHOLARSHIP_REFERENCE_CASES,
    POLICY_SCHEMA_VERSION,
    SCHOLARSHIP_BASIC_TEMPLATE,
    QueryOutcome,
    SolverQueryStatus,
    load_settings,
)
from faultline_backend.service import create_app
from _helpers import clone_case, clone_policy

SECRET = "sk-oracle-api-secret-987654"


def _payload(reference_case_index: int = 0) -> dict:
    case = clone_case(BASIC_SCHOLARSHIP_REFERENCE_CASES[reference_case_index])
    policy = clone_policy(SCHOLARSHIP_BASIC_TEMPLATE)
    return {
        "schemaVersion": POLICY_SCHEMA_VERSION,
        "policy": policy.model_dump(by_alias=True, exclude_none=True, mode="json"),
        "applicantCase": case.model_dump(
            by_alias=True, exclude_none=True, mode="json"
        ),
    }


def test_oracle_verify_endpoint_returns_formal_verdicts_for_reference_cases() -> None:
    expected = ["ELIGIBLE", "NOT_ELIGIBLE", "UNDETERMINABLE", "CONTRADICTORY"]
    with TestClient(create_app(load_settings({}))) as client:
        for index, expected_verdict in enumerate(expected):
            response = client.post("/oracle/verify", json=_payload(index))
            assert response.status_code == 200
            assert response.headers.get("x-request-id")
            body = response.json()
            assert body["status"] == "verdict"
            assert body["verdict"] == expected_verdict
            assert "Query A: Facts" in body["solverExpression"]
            assert "Query B: Facts" in body["solverExpression"]
            assert "witnesses" in body
            assert "unsatCore" in body
            assert "solver_expression" not in body
            assert "applicant_case" not in body


def test_oracle_verify_endpoint_rejects_invalid_requests_with_422() -> None:
    with TestClient(create_app(load_settings({}))) as client:
        bad_schema = _payload(0)
        bad_schema["schemaVersion"] = "9.9.9"
        response = client.post("/oracle/verify", json=bad_schema)
        assert response.status_code == 422
        assert "schema version" in response.json()["detail"].lower()

        mismatch = _payload(0)
        mismatch["applicantCase"]["policyId"] = "other-policy-v1"
        response = client.post("/oracle/verify", json=mismatch)
        assert response.status_code == 422
        assert "policy" in response.json()["detail"].lower()

        malformed_policy = _payload(0)
        malformed_policy["policy"]["expression"] = {
            "id": "bad_group",
            "kind": "group",
            "operator": "AND",
            "children": [],
        }
        response = client.post("/oracle/verify", json=malformed_policy)
        assert response.status_code == 422

        assert client.post("/oracle/verify", json={}).status_code == 422


def test_oracle_verify_endpoint_reports_timeout_unknown_and_error_separately() -> None:
    statuses = {
        "timeout": SolverQueryStatus.TIMEOUT,
        "unknown": SolverQueryStatus.UNKNOWN,
        "error": SolverQueryStatus.ERROR,
    }
    for expected_status, query_status in statuses.items():

        def runner(query, timeout_ms, _status=query_status):
            if query.query_id == "B":
                return QueryOutcome(
                    status=_status,
                    duration_ms=2,
                    message=f"Injected {_status}",
                )
            return QueryOutcome(
                status=SolverQueryStatus.SAT,
                duration_ms=1,
                assignments={"cgpa": "8.6", "annual_family_income": "400000"},
            )

        with TestClient(
            create_app(load_settings({}), query_runner=runner)
        ) as client:
            response = client.post("/oracle/verify", json=_payload(0))
            assert response.status_code == 200
            body = response.json()
            assert body["status"] == expected_status
            assert "verdict" not in body
            assert "witnesses" not in body or body["witnesses"] == []
            assert "message" in body
            assert query_status in body["message"]

    settings = load_settings({"FAULTLINE_OPENAI_API_KEY": SECRET})

    def failing_runner(query, timeout_ms):
        raise RuntimeError(f"solver failed with credential {SECRET}")

    with TestClient(create_app(settings, query_runner=failing_runner)) as client:
        response = client.post("/oracle/verify", json=_payload(0))
        assert response.status_code == 200
        body = response.json()
        assert body["status"] == "error"
        assert "verdict" not in body
        assert SECRET not in response.text
        assert "[REDACTED]" in body["message"]
