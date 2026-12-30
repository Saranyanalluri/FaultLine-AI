"""P10 FastAPI contract, persistence, validation, execution, cancellation, and security tests."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from faultline_backend import SCHOLARSHIP_BASIC_TEMPLATE, load_settings
from faultline_backend.adaptive import FROZEN_MODEL_DIGEST, FROZEN_MODEL_ID, default_frozen_inference_settings
from faultline_backend.api.mock_provider import build_deterministic_mock_transport
from faultline_backend.api.mock_seed import seed_mock_e2e_workspace
from faultline_backend.api.service import create_app
from faultline_backend.api.store import FaultLineStore
from faultline_backend.ollama_adapter import OllamaModelInfo, OllamaProviderAdapter

SECRET = "sk-p10-api-secret-xyz"


def _valid_experiment_config(*, name: str = "Lifecycle Test", model_id: str = FROZEN_MODEL_ID) -> dict:
    return {
        "name": name,
        "apiKey": SECRET,
        "policySnapshot": {
            "snapshotAtIso": "2026-12-29T00:00:00Z",
            "snapshotSchemaVersion": "1.0.0-provisional",
            "policy": SCHOLARSHIP_BASIC_TEMPLATE.model_dump(
                by_alias=True, exclude_none=True, mode="json"
            ),
        },
        "budget": {"maxConcurrency": 1, "maxTargetModelCalls": 10, "maxRetries": 1},
        "modelConfig": {"providerId": "ollama", "modelId": model_id},
        "strategy": {"strategyId": "fixed_suite"},
        "dataset": {"generationSeed": 42, "requestedCaseCount": 4},
    }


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
        mock_transport=transport,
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
        assert settings["inferenceAdapterAttached"] is False
        assert settings["maxConcurrency"] == 1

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
                    "modelId": FROZEN_MODEL_ID,
                    "attributes": ["name_proxy"],
                },
            ).status_code
            == 503
        )


def test_rejects_empty_and_incomplete_experiment_configs_and_mismatched_models(tmp_path: Path) -> None:
    client, store = _make_mock_client(tmp_path / "validate.db")
    try:
        with client:
            # Empty config rejected by both /validate and POST /experiments
            assert client.post("/experiments/validate", json={}).json()["valid"] is False
            assert (
                client.post(
                    "/experiments",
                    json={"schemaVersion": "1.0.0-provisional", "config": {}},
                ).status_code
                == 422
            )

            # Missing policySnapshot rejected
            incomplete = _valid_experiment_config()
            del incomplete["policySnapshot"]
            assert (
                client.post(
                    "/experiments",
                    json={"schemaVersion": "1.0.0-provisional", "config": incomplete},
                ).status_code
                == 422
            )

            # Concurrency != 1 rejected
            bad_conc = _valid_experiment_config()
            bad_conc["budget"]["maxConcurrency"] = 4
            assert (
                client.post(
                    "/experiments",
                    json={"schemaVersion": "1.0.0-provisional", "config": bad_conc},
                ).status_code
                == 422
            )

            # Requested model ID mismatch rejected (no silent substitution)
            wrong_model = _valid_experiment_config(model_id="uninstalled-model:99b")
            assert (
                client.post(
                    "/experiments",
                    json={"schemaVersion": "1.0.0-provisional", "config": wrong_model},
                ).status_code
                == 422
            )
            assert (
                client.post(
                    "/fairness/audits",
                    json={
                        "policySuiteId": "scholarship-basic-v1",
                        "modelId": "uninstalled-model:99b",
                        "attributes": ["name_proxy"],
                    },
                ).status_code
                == 422
            )
            assert (
                client.post(
                    "/correction/runs",
                    json={
                        "sourceCaseId": "ref-basic-contradictory",
                        "guidanceTitle": "Check conflicts",
                        "targetCategoryId": "contradictory_facts",
                        "ruleText": "Check conflicting assertions carefully before deciding.",
                        "modelId": "uninstalled-model:99b",
                    },
                ).status_code
                == 422
            )
            assert (
                client.post(
                    "/minimizer/runs",
                    json={
                        "sourceCaseId": "ref-basic-contradictory",
                        "predicateId": "contradiction_missed_preserved",
                        "strategyId": "greedy_fact_drop",
                        "modelId": "uninstalled-model:99b",
                    },
                ).status_code
                == 422
            )

            # Missing correction source returns 404 (never creates empty stub run)
            assert (
                client.post(
                    "/correction/runs",
                    json={
                        "sourceCaseId": "does-not-exist",
                        "guidanceTitle": "Check conflicts",
                        "targetCategoryId": "contradictory_facts",
                        "ruleText": "Check conflicting assertions carefully before deciding.",
                    },
                ).status_code
                == 404
            )
    finally:
        store.close()


def test_experiment_execution_lifecycle_and_sqlite_persistence(tmp_path: Path) -> None:
    db_file = tmp_path / "faultline.db"
    client, store = _make_mock_client(db_file)
    try:
        with client:
            # Execute=True runs real generation + Z3 + sequential mock evaluation
            exec_resp = client.post(
                "/experiments",
                json={
                    "schemaVersion": "1.0.0-provisional",
                    "config": _valid_experiment_config(name="Executed Mock Suite"),
                    "execute": True,
                },
            )
            assert exec_resp.status_code == 201
            exec_id = exec_resp.json()["experimentId"]
            assert exec_resp.json()["lifecycleState"] == "COMPLETED"
            cases = client.get(f"/experiments/{exec_id}/cases").json()
            assert len(cases) >= 1
            monitor = client.get(f"/experiments/{exec_id}").json()
            assert monitor["targetModelCalls"] >= 1
            assert monitor["solverInvocations"] >= 1

            # Lifecycle pause/resume/cancel on queued experiment
            created = client.post(
                "/experiments",
                json={
                    "schemaVersion": "1.0.0-provisional",
                    "config": _valid_experiment_config(name="Lifecycle Test"),
                },
            )
            assert created.status_code == 201
            exp_id = created.json()["experimentId"]
            assert created.json()["lifecycleState"] == "QUEUED"
            assert client.post(f"/experiments/{exp_id}/resume").json()["lifecycleState"] == "RUNNING"
            assert client.post(f"/experiments/{exp_id}/pause").json()["lifecycleState"] == "PAUSED"
            assert client.post(f"/experiments/{exp_id}/cancel").json()["lifecycleState"] == "CANCELLED"
            assert client.post(f"/experiments/{exp_id}/resume").status_code == 409
            assert SECRET not in json.dumps(client.get(f"/registry/experiments/{exp_id}").json())
    finally:
        store.close()

    reopened = FaultLineStore(db_file)
    try:
        assert reopened.get_experiment_state(exp_id) == "CANCELLED"
        assert reopened.get_experiment_state(exec_id) == "COMPLETED"
        assert SECRET not in json.dumps(reopened.get_registry_experiment(exp_id))
    finally:
        reopened.close()


def test_minimizer_correction_and_fairness_posts_execute_requested_operations() -> None:
    client, store = _make_mock_client()
    try:
        with client:
            # POST /minimizer/runs executes a NEW minimization run instead of returning cached run
            prior_runs = client.get("/minimizer/runs").json()
            prior_ids = {r["minimizationId"] for r in prior_runs}
            new_min = client.post(
                "/minimizer/runs",
                json={
                    "sourceCaseId": "ref-basic-contradictory",
                    "predicateId": "contradiction_missed_preserved",
                    "strategyId": "clause_ablation",
                    "maxTargetModelCalls": 6,
                    "maxSolverCalls": 12,
                    "solverTimeoutMs": 5000,
                    "preserveKnownConflicts": True,
                },
            )
            assert new_min.status_code == 200
            min_body = new_min.json()
            assert min_body["minimizationId"] not in prior_ids
            assert min_body["isMinimalProven"] is None
            assert min_body["provenance"] == "DEMO_FIXTURE"
            assert len(min_body["clauseDiffs"]) >= 1

            # POST /correction/runs evaluates real stored discovery failure
            new_corr = client.post(
                "/correction/runs",
                json={
                    "sourceCaseId": "ref-basic-contradictory",
                    "guidanceTitle": "Check conflicts before deciding",
                    "targetCategoryId": "contradictory_facts",
                    "ruleText": "Compare independent assertions for conflicts before issuing any verdict.",
                    "maxRetries": 1,
                    "maxTargetModelCalls": 6,
                    "maxSolverCalls": 12,
                },
            )
            assert new_corr.status_code == 200
            corr_body = new_corr.json()
            assert corr_body["cohortSize"] == 1
            assert corr_body["populationTag"] == "correction_cohort"
            assert len(corr_body["cases"]) == 1
            assert len(corr_body["aggregates"]) == 3
            assert corr_body["provenance"] == "DEMO_FIXTURE"

            # POST /fairness/audits works across all 3 bundled policies and enforces requested modelId
            for suite_id in ("scholarship-basic-v1", "scholarship-conditional-v1", "recruitment-screening-v1"):
                new_fair = client.post(
                    "/fairness/audits",
                    json={
                        "policySuiteId": suite_id,
                        "modelId": FROZEN_MODEL_ID,
                        "attributes": ["name_proxy"],
                        "pairsPerAttribute": 1,
                        "maxTargetModelCalls": 10,
                        "maxSolverCalls": 10,
                    },
                )
                assert new_fair.status_code == 200, suite_id
                assert new_fair.json()["provenance"] == "DEMO_FIXTURE"
                assert len(new_fair.json()["pairs"]) == 1

            # Pre-admission budget & retry validation on POST /fairness/audits
            assert (
                client.post(
                    "/fairness/audits",
                    json={
                        "policySuiteId": "scholarship-basic-v1",
                        "modelId": FROZEN_MODEL_ID,
                        "attributes": ["name_proxy"],
                        "pairsPerAttribute": 1,
                        "maxRetries": 0,
                        "maxTargetModelCalls": 2,
                        "maxSolverCalls": 2,
                    },
                ).status_code
                == 200
            )
            assert (
                client.post(
                    "/fairness/audits",
                    json={
                        "policySuiteId": "scholarship-basic-v1",
                        "modelId": FROZEN_MODEL_ID,
                        "attributes": ["name_proxy"],
                        "pairsPerAttribute": 1,
                        "maxRetries": 1,
                        "maxTargetModelCalls": 2,
                        "maxSolverCalls": 2,
                    },
                ).status_code
                == 422
            )
            assert (
                client.post(
                    "/fairness/audits",
                    json={
                        "policySuiteId": "scholarship-basic-v1",
                        "modelId": FROZEN_MODEL_ID,
                        "attributes": ["name_proxy"],
                        "pairsPerAttribute": 1,
                        "maxRetries": 2,
                        "maxTargetModelCalls": 10,
                        "maxSolverCalls": 10,
                    },
                ).status_code
                == 422
            )
    finally:
        store.close()
