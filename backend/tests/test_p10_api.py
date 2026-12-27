"""P10 FastAPI contract, persistence, lifecycle, security, and mock-E2E tests."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from faultline_backend import load_settings
from faultline_backend.adaptive import FROZEN_MODEL_DIGEST, FROZEN_MODEL_ID, default_frozen_inference_settings
from faultline_backend.mock_provider import build_deterministic_mock_transport
from faultline_backend.mock_seed import seed_mock_e2e_workspace
from faultline_backend.ollama_adapter import OllamaModelInfo, OllamaProviderAdapter
from faultline_backend.service import create_app
from faultline_backend.store import FaultLineStore

SECRET = "sk-p10-api-secret-xyz"


def _make_default_client() -> TestClient:
    return TestClient(create_app(load_settings({"FAULTLINE_OPENAI_API_KEY": SECRET})))


def _make_mock_client(db_path: str | Path = ":memory:") -> tuple[TestClient, FaultLineStore]:
    settings = load_settings({"FAULTLINE_OPENAI_API_KEY": SECRET})
    store = FaultLineStore(db_path, secret_values=settings.secret_values())
    transport = build_deterministic_mock_transport()
    adapter = OllamaProviderAdapter(
        inference_settings=default_frozen_inference_settings(),
        transport=transport,
    )
    model = OllamaModelInfo(model_id=FROZEN_MODEL_ID, digest=FROZEN_MODEL_DIGEST)
    seed_mock_e2e_workspace(store, transport=transport)
    app = create_app(
        settings,
        store=store,
        inference_adapter=adapter,
        inference_model=model,
        is_mock_inference=True,
    )
    return TestClient(app), store


def test_default_service_reports_empty_collections_404_and_503_honestly() -> None:
    with _make_default_client() as client:
        assert client.get("/health").json()["ollamaAvailable"] is False
        assert client.get("/health").json()["status"] == "degraded"
        settings = client.get("/settings").json()
        assert SECRET not in json.dumps(settings)
        assert settings["mockInferenceActive"] is False
        assert settings["maxConcurrency"] == 1

        # Empty collections return HTTP 200 with []
        for path in (
            "/experiments",
            "/failures",
            "/adaptive/comparisons",
            "/minimizer/runs",
            "/correction/runs",
            "/transfer/runs",
            "/fairness/audits",
            "/registry/experiments",
        ):
            resp = client.get(path)
            assert resp.status_code == 200, path
            assert resp.json() == [], path

        # Missing explicit IDs return 404 (no silent substitution)
        for path in (
            "/experiments/missing-id",
            "/command-center/summary?experiment_id=missing-id",
            "/failures/missing-id",
            "/cases/missing-id",
            "/cases/missing-id/evidence",
            "/cases/missing-id/verification",
            "/cases/missing-id/export",
            "/adaptive/comparisons/missing-id",
            "/adaptive/comparisons/missing-id/decisions",
            "/adaptive/comparisons/missing-id/export",
            "/minimizer/runs/missing-id",
            "/minimizer/runs/missing-id/export",
            "/correction/runs/missing-id",
            "/correction/runs/missing-id/export",
            "/transfer/runs/missing-id",
            "/transfer/runs/missing-id/export",
            "/fairness/audits/missing-id",
            "/fairness/audits/missing-id/export",
            "/registry/experiments/missing-id",
            "/registry/experiments/missing-id/export",
        ):
            assert client.get(path).status_code == 404, path
        assert client.post("/transfer/runs/missing-id/leakage-check").status_code == 404

        # POST inference endpoints return honest 503 when no adapter attached
        assert (
            client.post(
                "/minimizer/runs",
                json={
                    "sourceCaseId": "c1",
                    "predicateId": "exact_verdict_mismatch",
                    "strategyId": "greedy_fact_drop",
                },
            ).status_code
            == 503
        )
        assert (
            client.post(
                "/correction/runs",
                json={
                    "sourceCaseId": "c1",
                    "guidanceTitle": "Check conflicts",
                    "targetCategoryId": "contradictory_facts",
                    "ruleText": "Always verify whether two assertions conflict before deciding.",
                },
            ).status_code
            == 503
        )
        assert (
            client.post(
                "/fairness/audits",
                json={
                    "policySuiteId": "scholarship-basic-v1",
                    "modelId": "llama3.2:3b",
                    "attributes": ["name_proxy"],
                },
            ).status_code
            == 503
        )


def test_experiment_validation_lifecycle_and_sqlite_persistence(tmp_path: Path) -> None:
    db_file = tmp_path / "faultline.db"
    client, store = _make_mock_client(db_file)
    with client:
        # Reject concurrency != 1
        bad = client.post(
            "/experiments",
            json={
                "schemaVersion": "1.0.0-provisional",
                "config": {"name": "Parallel", "budget": {"maxConcurrency": 4}},
            },
        )
        assert bad.status_code == 422

        val = client.post(
            "/experiments/validate",
            json={"name": "Valid Run", "budget": {"maxConcurrency": 1}},
        )
        assert val.status_code == 200
        assert val.json()["valid"] is True

        created = client.post(
            "/experiments",
            json={
                "schemaVersion": "1.0.0-provisional",
                "config": {
                    "name": "Lifecycle Test",
                    "apiKey": SECRET,
                    "budget": {"maxConcurrency": 1, "maxTargetModelCalls": 10},
                    "modelConfig": {"providerId": "ollama", "modelId": "llama3.2:3b"},
                    "strategy": {"strategyId": "fixed_suite"},
                    "dataset": {"generationSeed": 42, "requestedCaseCount": 4},
                },
            },
        )
        assert created.status_code == 201
        exp_id = created.json()["experimentId"]
        assert created.json()["lifecycleState"] == "QUEUED"

        # Lifecycle transitions
        assert client.post(f"/experiments/{exp_id}/resume").json()["lifecycleState"] == "RUNNING"
        assert client.post(f"/experiments/{exp_id}/pause").json()["lifecycleState"] == "PAUSED"
        assert client.post(f"/experiments/{exp_id}/cancel").json()["lifecycleState"] == "CANCELLED"
        # Invalid transition after terminal CANCELLED -> 409
        assert client.post(f"/experiments/{exp_id}/resume").status_code == 409

        events = client.get(f"/experiments/{exp_id}/events").json()
        assert len(events) >= 4
        assert SECRET not in json.dumps(client.get(f"/registry/experiments/{exp_id}").json())

    store.close()

    # Re-open SQLite file to verify persistence across restarts
    reopened = FaultLineStore(db_file)
    try:
        assert reopened.get_experiment_state(exp_id) == "CANCELLED"
        assert SECRET not in json.dumps(reopened.get_registry_experiment(exp_id))
    finally:
        reopened.close()


def test_all_12_module_endpoints_and_exports_with_mock_e2e_seed() -> None:
    client, store = _make_mock_client()
    try:
        with client:
            # Even with mock E2E, /health honestly keeps ollamaAvailable=False
            health = client.get("/health").json()
            assert health["z3Available"] is True
            assert health["ollamaAvailable"] is False
            assert health["status"] == "degraded"

            assert client.get("/providers").json()[0]["connected"] is True
            assert client.get("/providers/ollama/models").json()[0]["modelId"] == FROZEN_MODEL_ID
            assert client.get("/providers/openai/models").status_code == 404

            exps = client.get("/experiments").json()
            assert len(exps) == 1
            exp_id = exps[0]["id"]
            assert exps[0]["provenance"] == "DEMO_FIXTURE"

            summary = client.get(f"/command-center/summary?experiment_id={exp_id}").json()
            assert summary["provenance"] == "DEMO_FIXTURE"
            assert len(summary["metrics"]) == 6

            failures = client.get("/failures").json()
            assert len(failures) >= 1
            case_id = failures[0]["caseId"]
            assert client.get(f"/failures/{case_id}").status_code == 200
            assert client.get(f"/cases/{case_id}").status_code == 200
            assert client.get(f"/cases/{case_id}/evidence").status_code == 200
            assert client.get(f"/cases/{case_id}/verification").json()["solverId"] == "z3"
            f_exp = client.get(f"/cases/{case_id}/export").json()
            assert f_exp["credentialsExcluded"] is True and f_exp["isDemoFixture"] is True

            comps = client.get("/adaptive/comparisons").json()
            assert len(comps) == 1
            comp_id = comps[0]["comparisonId"]
            assert client.get(f"/adaptive/comparisons/{comp_id}/decisions").status_code == 200
            assert client.get(f"/adaptive/comparisons/{comp_id}/export").json()["credentialsExcluded"] is True

            mins = client.get("/minimizer/runs").json()
            assert len(mins) == 1
            m_case = mins[0]["sourceCaseId"]
            assert mins[0]["isMinimalProven"] is None
            assert client.get(f"/minimizer/runs/{m_case}/export").json()["credentialsExcluded"] is True

            corrs = client.get("/correction/runs").json()
            assert len(corrs) == 1
            assert corrs[0]["populationTag"] == "correction_cohort"
            assert client.get(f"/correction/runs/{corrs[0]['runId']}/export").json()["credentialsExcluded"] is True

            txs = client.get("/transfer/runs").json()
            assert len(txs) == 1
            tx_id = txs[0]["transferRunId"]
            assert txs[0]["populationTag"] == "held_out_transfer"
            assert len(client.post(f"/transfer/runs/{tx_id}/leakage-check").json()) == 5
            assert client.get(f"/transfer/runs/{tx_id}/export").json()["credentialsExcluded"] is True

            fairs = client.get("/fairness/audits").json()
            assert len(fairs) == 1
            fair_id = fairs[0]["auditId"]
            assert client.get(f"/fairness/audits/{fair_id}/export").json()["credentialsExcluded"] is True

            # Trigger live (mocked) fairness audit via POST
            new_fair = client.post(
                "/fairness/audits",
                json={
                    "policySuiteId": "scholarship-basic-v1",
                    "modelId": FROZEN_MODEL_ID,
                    "attributes": ["name_proxy"],
                    "pairsPerAttribute": 1,
                    "maxTargetModelCalls": 10,
                    "maxSolverCalls": 10,
                },
            )
            assert new_fair.status_code == 200
            assert new_fair.json()["provenance"] == "DEMO_FIXTURE"

            regs = client.get("/registry/experiments").json()
            assert len(regs) == 1
            assert client.get(f"/registry/experiments/{exp_id}/export").json()["credentialsExcluded"] is True
    finally:
        store.close()
