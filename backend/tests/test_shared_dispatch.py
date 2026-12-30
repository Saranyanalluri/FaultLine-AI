"""Regression tests for manifest admission and shared physical dispatch."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from hashlib import sha256
import json
import sqlite3
from threading import Event, Lock
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

from faultline_backend.adaptive import FROZEN_MODEL_DIGEST, FROZEN_MODEL_ID, default_frozen_inference_settings
from faultline_backend.api.models import ExperimentCreateRequestBody, FairnessAuditRequestBody
from faultline_backend.api.service import create_app
from faultline_backend.arena import DataProvenance
from faultline_backend.dispatch import (
    DispatchBlocked, DispatchManifest, DispatchSession, InferenceDispatcher, prompt_text_sha256, request_sha256,
)
from faultline_backend.fairness import PerturbedAttributeId, run_fairness_audit
from faultline_backend.ollama_adapter import OllamaModelInfo, OllamaProviderAdapter
from faultline_backend.prompts import TargetPrompt
from faultline_backend.templates import BASIC_SCHOLARSHIP_REFERENCE_CASES, SCHOLARSHIP_BASIC_TEMPLATE
from test_p10_api import _valid_experiment_config

SETTINGS = default_frozen_inference_settings()
MODEL = OllamaModelInfo(model_id=FROZEN_MODEL_ID, digest=FROZEN_MODEL_DIGEST)
POLICY = SCHOLARSHIP_BASIC_TEMPLATE
BODY = {"exact": "config"}
OK = {"verdict": "NOT_ELIGIBLE", "explanation": "Synthetic response."}
TEST_INTEGRITY_KEY = bytes(range(32))


def prompt(text, system=""):
    return TargetPrompt(system_instruction=system, user_text=text, full_prompt_text=text,
                        prompt_sha256=sha256(text.encode()).hexdigest())


def wire_prompt(request):
    body = json.loads(request.content)
    return prompt(body["prompt"], body["system"])


def provider(handler, digest=FROZEN_MODEL_DIGEST):
    def transport(request):
        if request.url.path == "/api/tags":
            return httpx.Response(200, json={"models": [{"name": FROZEN_MODEL_ID, "digest": digest}]})
        assert request.url.path == "/api/generate"
        return handler(request)
    return OllamaProviderAdapter(inference_settings=SETTINGS, transport=httpx.MockTransport(transport))


def response():
    return httpx.Response(200, json={"model": MODEL.model_id, "done": True, "response": json.dumps(OK)})


def approval(run_id, prompts, *, max_attempts, max_retries, operation="experiment", request=BODY):
    blob = json.dumps({
        "version": 1,
        "operation": operation,
        "run_id": run_id,
        "request_sha256": request_sha256(request),
        "model_id": MODEL.model_id,
        "model_digest": MODEL.digest,
        "inference_settings": SETTINGS.model_dump(mode="json", by_alias=True),
        "prompt_text_sha256s": [prompt_text_sha256(p) for p in prompts],
        "max_attempts": max_attempts,
        "max_retries": max_retries,
    }).encode()
    return sha256(blob).hexdigest(), blob


def dispatcher(path, *approvals):
    return InferenceDispatcher(path, integrity_key=TEST_INTEGRITY_KEY, approvals=approvals,
                               resource_probe=lambda: (10, 8_000_000_000, 7_000_000_000, 15_000_000_000))


def session(dispatch, approved, adapter, *, max_attempts, max_retries, request=BODY):
    return dispatch.open(
        approved[0], operation="experiment", adapter=adapter, model=MODEL,
        max_attempts=max_attempts, max_retries=max_retries, request=request,
    )


def rows(path, sql):
    with closing(sqlite3.connect(path)) as db:
        return db.execute(sql).fetchall()


def test_operator_manifest_bytes_request_model_and_prompt_are_enforced(tmp_path):
    path = tmp_path / "dispatch.sqlite"
    approved = approval("first", [prompt("approved")], max_attempts=1, max_retries=0)
    with pytest.raises(ValueError, match="manifest bytes"):
        dispatcher(path, (approved[0], approved[1] + b" "))
    dispatch = dispatcher(path, approved)
    adapter = provider(lambda _: pytest.fail("Unapproved provider dispatch"))
    with pytest.raises(DispatchBlocked, match="differ"):
        session(dispatch, approved, adapter, max_attempts=1, max_retries=0, request={"exact": "tampered"})
    with session(dispatch, approved, adapter, max_attempts=1, max_retries=0) as run:
        with pytest.raises(DispatchBlocked, match="Prompt text"):
            run.generate(prompt("altered"), model=MODEL)
        wrong = MODEL.model_copy(update={"digest": "f" * 64})
        with pytest.raises(DispatchBlocked, match="model or settings"):
            run.generate(prompt("approved"), model=wrong)
    with pytest.raises(DispatchBlocked, match="already opened"):
        session(dispatcher(path, approved), approved, adapter, max_attempts=1, max_retries=0)
    assert rows(path, "SELECT count(*) FROM dispatch_reservations") == [(0,)]


def test_live_style_api_requires_operator_approval_and_uses_it_once(tmp_path):
    audit_id = "approved-fairness"
    settings = FairnessAuditRequestBody(policy_suite_id=POLICY.policy_id, model_id=MODEL.model_id,
        attributes=["name_proxy"], pairs_per_attribute=1, max_target_model_calls=2, max_solver_calls=2)
    request = settings.model_dump(mode="json", by_alias=True)
    plan = []

    def capture(req):
        plan.append(wire_prompt(req))
        return response()

    run_fairness_audit(
        audit_id=audit_id, title="Plan", policy=POLICY, base_cases=list(BASIC_SCHOLARSHIP_REFERENCE_CASES[:2]),
        adapter=provider(capture), model=MODEL, attributes=[PerturbedAttributeId.NAME_PROXY],
        pairs_per_attribute=1, max_target_model_calls=2, max_solver_calls=2, provenance=DataProvenance.DEMO_FIXTURE,
    )
    calls = []
    backend = provider(lambda req: (calls.append(req), response())[1])
    allow = approval(audit_id, plan, max_attempts=2, max_retries=0, operation="fairness", request=request)
    path = tmp_path / "api.sqlite"
    main = dispatcher(path, allow)
    with TestClient(create_app(inference_adapter=backend, inference_model=MODEL)) as client:
        assert client.post("/fairness/audits", json=request,
                           headers={"X-FaultLine-Manifest-Sha256": allow[0]}).status_code == 403
    with TestClient(create_app(inference_adapter=backend, inference_model=MODEL, inference_dispatcher=main)) as client:
        capabilities = client.get("/providers").json()[0]["executionCapabilities"]
        assert capabilities["fairness"]["mode"] == "approved_manifest"
        assert capabilities["correction"]["mode"] == "unavailable"
        assert "No operator-approved correction manifest" in capabilities["correction"]["reason"]
        assert capabilities["minimization"]["mode"] == "unavailable"
        assert "Live HTTP minimization is unavailable" in capabilities["minimization"]["reason"]
        assert client.post("/fairness/audits", json=request).status_code == 403
        assert not calls
        headers = {"X-FaultLine-Manifest-Sha256": allow[0]}
        finished = client.post("/fairness/audits", json=request, headers=headers)
        assert finished.status_code == 200, finished.text
        assert finished.json()["auditId"] == audit_id
        assert client.post("/fairness/audits", json=request, headers=headers).status_code == 403
    assert len(calls) == 2
    assert rows(path, "SELECT count(*) FROM dispatch_receipts") == [(2,)]


def test_shared_lock_serializes_different_dispatchers_and_receipts_follow_reservations(tmp_path):
    lock, entered, release, second_submitted = Lock(), Event(), Event(), Event()
    peak = active = 0
    paths = [tmp_path / f"run-{idx}.sqlite" for idx in range(2)]
    prompts = [prompt(f"Prompt {idx}") for idx in range(2)]
    def handle(idx, _):
        nonlocal peak, active
        assert rows(paths[idx], "SELECT count(*) FROM dispatch_reservations") == [(1,)]
        assert rows(paths[idx], "SELECT count(*) FROM dispatch_receipts") == [(0,)]
        with lock:
            active += 1
            peak = max(peak, active)
        try:
            if idx == 0:
                entered.set()
                assert release.wait(5)
            return response()
        finally:
            with lock:
                active -= 1
    def run(idx):
        approved = approval(f"run-{idx}", [prompts[idx]], max_attempts=1, max_retries=0)
        with session(dispatcher(paths[idx], approved), approved, provider(lambda req: handle(idx, req)),
                     max_attempts=1, max_retries=0) as bound:
            if idx:
                second_submitted.set()
            bound.generate(prompts[idx], model=MODEL)
    with ThreadPoolExecutor(2) as pool:
        one = pool.submit(run, 0)
        try:
            assert entered.wait(5)
            two = pool.submit(run, 1)
            assert second_submitted.wait(5)
            assert rows(paths[1], "SELECT count(*) FROM dispatch_reservations") == [(0,)]
        finally:
            release.set()
        one.result(timeout=5)
        two.result(timeout=5)
    assert peak == 1
    for path in paths:
        assert rows(path, "SELECT state FROM dispatch_runs") == [("closed",)]
        assert rows(path, "SELECT count(*) FROM dispatch_receipts") == [(1,)]


@pytest.mark.parametrize("safe_first", [False, True])
def test_ambiguous_delivery_halts_all_later_prompts_and_persists(tmp_path, safe_first):
    path = tmp_path / "timeout.sqlite"
    prompts = [prompt("first"), prompt("second")]
    allow = approval("ambiguous", prompts, max_attempts=3, max_retries=1)
    calls = []
    def reply(req):
        calls.append(req)
        if safe_first and len(calls) == 1:
            return httpx.Response(503)
        raise httpx.ReadTimeout("uncertain", request=req)
    with session(dispatcher(path, allow), allow, provider(reply), max_attempts=3, max_retries=1) as run:
        run.generate(prompts[0], model=MODEL)
        if safe_first:
            run.generate(prompts[0], model=MODEL)
        assert run.halted
        for next_prompt in prompts:
            with pytest.raises(DispatchBlocked, match="halted"):
                run.generate(next_prompt, model=MODEL)
    assert len(calls) == 1 + safe_first
    assert rows(path, "SELECT state, reason FROM dispatch_runs") == [("halted", "ambiguous_delivery")]
    assert rows(path, "SELECT ambiguous FROM dispatch_receipts ORDER BY attempt") == (
        [(0,), (1,)] if safe_first else [(1,)]
    )


@pytest.mark.parametrize(("status", "limit"), [(429, 1), (503, 1), (503, 0), (500, 1)])
def test_retry_requires_eligible_receipt_limit_and_same_logical_prompt(tmp_path, status, limit):
    p = prompt("one")
    cap = 1 + limit
    allow = approval("limited", [p], max_attempts=cap, max_retries=limit)
    path = tmp_path / "retry.sqlite"
    with session(dispatcher(path, allow), allow, provider(lambda _: httpx.Response(status)),
                 max_attempts=cap, max_retries=limit) as run:
        run.generate(p, model=MODEL)
        allowed = status in {429, 503} and limit
        if allowed:
            run.generate(p, model=MODEL)
        with pytest.raises(DispatchBlocked, match="budget|retry policy|halted"):
            run.generate(p, model=MODEL)
    assert rows(path, "SELECT retry FROM dispatch_reservations ORDER BY attempt") == (
        [(0,), (1,)] if allowed else [(0,)]
    )


def test_unsettled_reservation_blocks_other_runs_and_foreign_db_is_unchanged(tmp_path):
    path = tmp_path / "journal.sqlite"
    p = prompt("test")
    first, second = [approval(name, [p], max_attempts=1, max_retries=0) for name in ("first", "second")]
    def interrupted(_):
        raise RuntimeError("caller lost response")
    with pytest.raises(RuntimeError, match="lost response"):
        with session(dispatcher(path, first), first, provider(interrupted), max_attempts=1, max_retries=0) as run:
            run.generate(p, model=MODEL)
    with session(dispatcher(path, second), second, provider(lambda _: pytest.fail("Duplicate dispatch")),
                 max_attempts=1, max_retries=0) as run:
        with pytest.raises(DispatchBlocked, match="unsettled"):
            run.generate(p, model=MODEL)
    assert rows(path, "SELECT count(*) FROM dispatch_reservations") == [(1,)]
    assert rows(path, "SELECT count(*) FROM dispatch_receipts") == [(0,)]
    archive = tmp_path / "historical.sqlite"
    with closing(sqlite3.connect(archive)) as db:
        db.execute("CREATE TABLE archived (x TEXT)")
    original = archive.read_bytes()
    with pytest.raises(ValueError, match="another database"):
        dispatcher(archive, first)
    assert archive.read_bytes() == original


def _worker_dataset():
    return SimpleNamespace(verified_cases=[
        SimpleNamespace(case_id=f"worker-{idx}", applicant_case=example.model_copy(update={"case_id": f"worker-{idx}"}),
                        mutation_category=SimpleNamespace(value="boundary_conditions"), distractors=[])
        for idx, example in enumerate(BASIC_SCHOLARSHIP_REFERENCE_CASES[:2])
    ])


def _worker_request(retries):
    cfg = _valid_experiment_config()
    cfg["budget"].update(maxTargetModelCalls=2, maxRetries=retries)
    return {"config": cfg, "execute": True}


def test_worker_honors_zero_retry_limit(monkeypatch):
    monkeypatch.setattr("faultline_backend.api.service.generate_dataset", lambda *_: _worker_dataset())
    calls = []
    adapter = provider(lambda req: (calls.append(json.loads(req.content)["prompt"]), httpx.Response(503))[1])
    with TestClient(create_app(inference_adapter=adapter, inference_model=MODEL, is_mock_inference=True)) as client:
        created = client.post("/experiments", json=_worker_request(0))
        assert created.status_code == 201
        monitor = client.get(f"/experiments/{created.json()['experimentId']}").json()
    assert len(calls) == len(set(calls)) == 2
    assert monitor["retryCount"] == 0


@pytest.mark.parametrize("demo", [True, False])
def test_pause_then_cancel_suppresses_pending_retry_and_next_case(monkeypatch, tmp_path, demo):
    monkeypatch.setattr("faultline_backend.api.service.generate_dataset", lambda *_: _worker_dataset())
    entered, release = Event(), Event()
    calls = []
    def reply(req):
        calls.append(req)
        if len(calls) == 1:
            entered.set()
            assert release.wait(5)
        return httpx.Response(503)
    request = _worker_request(1)
    request["config"].pop("apiKey")
    headers = {}
    approved_dispatcher = None
    journal = tmp_path / "worker.sqlite"
    if not demo:
        plan = []
        mock_adapter = provider(lambda req: (plan.append(wire_prompt(req)), response())[1])
        with TestClient(create_app(inference_adapter=mock_adapter, inference_model=MODEL, is_mock_inference=True)) as client:
            assert client.post("/experiments", json=request).json()["lifecycleState"] == "COMPLETED"
        assert len(plan) == 2
        request = ExperimentCreateRequestBody.model_validate(request).model_dump(by_alias=True, mode="json")
        allow = approval("cancel-approved", plan, max_attempts=2, max_retries=1, request=request)
        approved_dispatcher = dispatcher(journal, allow)
        headers["X-FaultLine-Manifest-Sha256"] = allow[0]
    api = create_app(inference_adapter=provider(reply), inference_model=MODEL, is_mock_inference=demo,
                     inference_dispatcher=approved_dispatcher)
    with TestClient(api) as client, ThreadPoolExecutor(1) as pool:
        job = pool.submit(client.post, "/experiments", json=request, headers=headers)
        try:
            assert entered.wait(5)
            exp = client.get("/experiments").json()[0]["id"]
            assert client.post(f"/experiments/{exp}/pause").status_code == 200
            assert client.post(f"/experiments/{exp}/cancel").status_code == 200
        finally:
            release.set()
        assert job.result(timeout=5).json()["lifecycleState"] == "CANCELLED"
    assert len(calls) == 1
    if not demo:
        assert rows(journal, "SELECT state FROM dispatch_runs") == [("cancelled",)]
        assert rows(journal, "SELECT count(*) FROM dispatch_receipts") == [(1,)]



def test_forged_session_cannot_reserve_against_a_persisted_approval(tmp_path):
    legitimate, substitute = prompt("approved"), prompt("different wire payload")
    allow = approval("pinned", [legitimate], max_attempts=1, max_retries=0)
    path = tmp_path / "manifest.sqlite"
    dispatch = dispatcher(path, allow)
    adapter = provider(lambda _: pytest.fail("Forged manifest dispatched a physical request"))
    with session(dispatch, allow, adapter, max_attempts=1, max_retries=0):
        manifest = DispatchManifest.model_validate_json(allow[1])
        altered = manifest.model_copy(update={"prompt_text_sha256s": (prompt_text_sha256(substitute),)})
        forged = DispatchSession(adapter, dispatcher=dispatch, manifest=altered)
        with pytest.raises(DispatchBlocked, match="operator-approved bytes"):
            forged.generate(substitute, model=MODEL)
    assert rows(path, "SELECT count(*) FROM dispatch_reservations") == [(0,)]


@pytest.mark.parametrize("preflight", ["digest", "ram"])
def test_dirty_preflight_blocks_physical_attempts(tmp_path, preflight):
    p = prompt("approved")
    path = tmp_path / "preflight.sqlite"
    allow = approval("preflight", [p], max_attempts=1, max_retries=0)
    dispatch = InferenceDispatcher(path, integrity_key=TEST_INTEGRITY_KEY, approvals=[allow],
                                  resource_probe=lambda: (10, 13_000_000_000, 2_000_000_000, 15_000_000_000))
    adapter = provider(lambda _: pytest.fail("Preflight did not stop dispatch"),
                       digest="f" * 64 if preflight == "digest" else MODEL.digest)
    with session(dispatch, allow, adapter, max_attempts=1, max_retries=0) as run:
        with pytest.raises(DispatchBlocked, match="digest" if preflight == "digest" else "RAM"):
            run.generate(p, model=MODEL)
    assert rows(path, "SELECT count(*) FROM dispatch_reservations") == [(0,)]
