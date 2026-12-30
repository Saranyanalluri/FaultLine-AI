"""Loopback FastAPI fixture for the browser's approved-manifest workflows.

Both plan preparation and execution use injected mock HTTP. This module is a
test launcher and is never loaded by the production service.
"""

import argparse
from pathlib import Path
from threading import Lock

import httpx
import uvicorn
from fastapi.testclient import TestClient

from faultline_backend.api.mock_provider import build_deterministic_mock_transport
from faultline_backend.api.mock_seed import seed_mock_e2e_workspace
from faultline_backend.api.models import CorrectionRunRequestBody, FairnessAuditRequestBody
from faultline_backend.api.service import create_app
from faultline_backend.api.store import FaultLineStore
from faultline_backend.config import load_settings
from test_shared_dispatch import MODEL, approval, dispatcher, provider, wire_prompt


def make_app(journal: Path, origin: str):
    default_mock = build_deterministic_mock_transport()
    correction = CorrectionRunRequestBody(
        source_case_id="ref-basic-contradictory",
        guidance_title="Approved browser correction",
        target_category_id="contradictory_facts",
        rule_text="Check whether independent assertions conflict before evaluating the eligibility conditions.",
        max_retries=0, max_target_model_calls=2,
    ).model_dump(by_alias=True, mode="json")
    fairness = FairnessAuditRequestBody(
        policy_suite_id="scholarship-basic-v1", model_id=MODEL.model_id,
        attributes=["name_proxy"], pairs_per_attribute=1,
        max_retries=0, max_target_model_calls=2, max_solver_calls=2,
    ).model_dump(by_alias=True, mode="json")
    routes = {
        "correction": ("/correction/runs", "runId", correction),
        "fairness": ("/fairness/audits", "auditId", fairness),
    }
    planned = {}
    prompts = []

    def record_prompt(request: httpx.Request):
        prompts.append(wire_prompt(request))
        return default_mock.handle_request(request)

    planning_store = FaultLineStore()
    try:
        seed_mock_e2e_workspace(planning_store)
        with TestClient(create_app(store=planning_store, inference_adapter=provider(record_prompt),
                                   inference_model=MODEL, is_mock_inference=True)) as client:
            for operation, (url, id_field, body) in routes.items():
                prompts.clear()
                result = client.post(url, json=body)
                result.raise_for_status()
                run_id = result.json()[id_field]
                assert len(prompts) == 2, operation
                planned[operation] = (run_id, approval(
                    run_id, prompts, max_attempts=2, max_retries=0, operation=operation, request=body,
                ))
    finally:
        planning_store.close()

    store = FaultLineStore()
    seed_mock_e2e_workspace(store)
    count = 0
    mutex = Lock()

    def execute_mock(request: httpx.Request):
        nonlocal count
        with mutex:
            count += 1
        return default_mock.handle_request(request)

    settings = load_settings({"FAULTLINE_CORS_ORIGINS": origin, "FAULTLINE_HOST": "127.0.0.1"})
    app = create_app(
        settings, store=store, inference_adapter=provider(execute_mock), inference_model=MODEL,
        inference_dispatcher=dispatcher(journal, *(manifest for _, manifest in planned.values())),
    )

    @app.get("/__browser_fixture")
    def fixture():
        with mutex:
            return {
                "generationCalls": count,
                **{
                    operation: {"runId": run_id, "digest": manifest[0], "config": routes[operation][2]}
                    for operation, (run_id, manifest) in planned.items()
                },
            }

    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--cors-origin", required=True)
    parser.add_argument("--journal", type=Path, required=True)
    args = parser.parse_args()
    uvicorn.run(make_app(args.journal, args.cors_origin), host="127.0.0.1", port=args.port)
