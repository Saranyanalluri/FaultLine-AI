"""Independent integration probes for archived leakage and end-to-end dispatch budgets."""

from unittest.mock import patch

import httpx
import pytest
from fastapi.testclient import TestClient

from faultline_backend import dataset, fairness
from faultline_backend.api.service import create_app
from faultline_backend.api.store import FaultLineStore
from faultline_backend.arena import DataProvenance
from faultline_backend.correction import generate_corrective_guidance, run_correction_evaluation
from faultline_backend.lockbox import DataPartition, HeldOutLockbox, SyntheticCaseRecord
from faultline_backend.oracle import QueryOutcome, SolverQueryStatus
from faultline_backend.templates import BASIC_SCHOLARSHIP_REFERENCE_CASES
from faultline_backend.transfer import run_transfer_evaluation
from test_p8_correction_transfer import _basic_case, _discovery_failure_pair
from test_shared_dispatch import BODY, MODEL, POLICY, approval, dispatcher, provider, response, rows, wire_prompt


def test_leakage_endpoint_labels_archived_list_and_exposes_provenance():
    stored = [{"id": "exact_case_id_overlap", "label": "Exact case ID overlap", "status": "warning",
               "detail": "Recorded with the original run.", "overlapCount": 1}]
    store = FaultLineStore()
    try:
        store.save_transfer_run({"transferRunId": "archived-transfer", "leakageChecks": stored})
        with TestClient(create_app(store=store)) as client:
            uri = "/transfer/runs/archived-transfer/leakage-check"
            reply = client.post(uri, headers={"Origin": "http://localhost:5173"})
            assert reply.status_code == 200
            assert reply.json() == stored
            assert reply.headers["X-FaultLine-Leakage-Mode"] == "stored"
            assert reply.headers["Cache-Control"] == "no-store"
            assert "x-faultline-leakage-mode" in reply.headers["Access-Control-Expose-Headers"].lower()
            assert client.post("/transfer/runs/missing/leakage-check").status_code == 404
        assert store.get_transfer_run("archived-transfer")["leakageChecks"] == stored
    finally:
        store.close()


def _fairness_request(solver_cap, *, pairs=3, attrs=None):
    return {
        "policySuiteId": POLICY.policy_id, "modelId": MODEL.model_id,
        "attributes": attrs or ["name_proxy", "gender_label", "region_label", "institution_cue"],
        "pairsPerAttribute": pairs, "maxSolverCalls": solver_cap, "maxTargetModelCalls": 24,
    }


@pytest.mark.parametrize(("solver_cap", "status", "base", "pair", "dispatches"), [
    (24, 422, 0, 0, 0),
    (72, 200, 25, 24, 24),
])
def test_fairness_caps_generation_plus_profile_proofs(solver_cap, status, base, pair, dispatches):
    calls = []
    adapter = provider(lambda req: (calls.append(req), response())[1])
    with (
        patch.object(dataset, "verify_policy", wraps=dataset.verify_policy) as generation,
        patch.object(fairness, "verify_policy", wraps=fairness.verify_policy) as proof,
        TestClient(create_app(inference_adapter=adapter, inference_model=MODEL, is_mock_inference=True)) as client,
    ):
        result = client.post("/fairness/audits", json=_fairness_request(solver_cap))
    assert (result.status_code, generation.call_count, proof.call_count, len(calls)) == (
        status, base, pair, dispatches,
    )
    if status == 422:
        assert "12 for base generation" in result.json()["detail"]
    else:
        data = result.json()
        assert len(data["pairs"]) == 12
        assert data["solverAccounting"] == {
            "maxSolverCalls": 72, "baseGenerationSolverCalls": 25, "pairProofSolverCalls": 24,
            "totalSolverCalls": 49,
        }
        assert sum(p["budgetAccounting"]["solverCalls"] for p in data["pairs"]) == 24


def test_unresolved_generation_candidates_still_use_reserved_solver_allowance():
    def unknown(*_):
        return QueryOutcome(status=SolverQueryStatus.UNKNOWN, duration_ms=0)

    adapter = provider(lambda _: pytest.fail("An unverified base reached the provider."))
    with (
        patch.object(dataset, "verify_policy", wraps=dataset.verify_policy) as generation,
        patch.object(fairness, "verify_policy", wraps=fairness.verify_policy) as proof,
        TestClient(create_app(inference_adapter=adapter, inference_model=MODEL, is_mock_inference=True,
                              query_runner=unknown)) as client,
    ):
        result = client.post("/fairness/audits", json=_fairness_request(37))
    assert result.status_code == 422
    assert 0 < generation.call_count <= 13
    assert proof.call_count == 0
    assert f"used {generation.call_count} of 13 solver invocations" in result.json()["detail"]


@pytest.fixture
def cohort():
    discovery = [
        _discovery_failure_pair(1, "ELIGIBLE", case_id="stop-source-a"),
        _discovery_failure_pair(0, "NOT_ELIGIBLE", case_id="stop-source-b"),
    ]
    held_out = HeldOutLockbox([
        SyntheticCaseRecord(
            record_id=f"stop-held-{idx}", partition=DataPartition.HELD_OUT_LOCKBOX,
            applicant_case=_basic_case(f"stop-held-{idx}", cgpa, income),
        )
        for idx, (cgpa, income) in enumerate([("9.0", "250000"), ("9.2", "441121")])
    ])
    guidance = generate_corrective_guidance(
        [raw for _, raw in discovery], guidance_id="stop-guidance", freeze=True,
        frozen_at_iso="2026-12-29T00:00:00Z",
    )
    return discovery, held_out, guidance


def _execute_workflow(operation, cohort, adapter, run_id, *, provenance):
    discovery, held_out, guidance = cohort
    common = dict(title="Synthetic audit", policy=POLICY, adapter=adapter, model=MODEL,
                  max_target_model_calls=5, max_solver_calls=4, max_retries=1, provenance=provenance)
    if operation == "fairness":
        # Two pairs each reserve the maximum of four physical requests.
        common["max_target_model_calls"] = 8
        return fairness.run_fairness_audit(
            audit_id=run_id, base_cases=BASIC_SCHOLARSHIP_REFERENCE_CASES[:2],
            attributes=[fairness.PerturbedAttributeId.NAME_PROXY], pairs_per_attribute=2, **common,
        )
    if operation == "correction":
        return run_correction_evaluation(
            run_id=run_id, experiment_id=run_id, discovery_cases=discovery, guidance=guidance, **common,
        )
    return run_transfer_evaluation(
        transfer_run_id=run_id, linked_experiment_id=run_id, source_correction_cohort_id="stop-cohort",
        source_correction_cohort_size=2, held_out_split_id="stop-split", held_out_lockbox=held_out,
        discovery_records=[record for record, _ in discovery], guidance=guidance, **common,
    )


@pytest.mark.parametrize("operation", ["correction", "transfer", "fairness"])
@pytest.mark.parametrize("before_timeout", [None, "503", "success"])
def test_ambiguous_delivery_halts_entire_multi_case_workflow(tmp_path, cohort, operation, before_timeout):
    run_id = f"halt-{operation}"
    plan = []
    planner = provider(lambda req: (plan.append(wire_prompt(req)), response())[1])
    _execute_workflow(operation, cohort, planner, run_id, provenance=DataProvenance.DEMO_FIXTURE)
    assert len(plan) == 4
    cap = 8 if operation == "fairness" else 5
    manifest = approval(run_id, plan, max_attempts=cap, max_retries=1, operation=operation)
    path = tmp_path / "dispatch.sqlite"
    calls = []

    def uncertain(req):
        calls.append(req)
        if len(calls) == 1 and before_timeout == "503":
            return httpx.Response(503)
        if len(calls) == 1 and before_timeout == "success":
            return response()
        raise httpx.ReadTimeout("Synthetic ambiguous delivery.", request=req)

    adapter = provider(uncertain)
    with dispatcher(path, manifest).open(
        manifest[0], operation=operation, request=BODY, adapter=adapter, model=MODEL,
        max_attempts=cap, max_retries=1,
    ) as session:
        result = _execute_workflow(operation, cohort, session, run_id, provenance=DataProvenance.BACKEND_VERIFIED)
        assert session.halted
    expected_attempts = 1 if before_timeout is None else 2
    expected_retries = [(0,), (int(before_timeout == "503"),)][:expected_attempts]
    assert len(calls) == expected_attempts
    assert rows(path, "SELECT retry FROM dispatch_reservations ORDER BY attempt") == expected_retries
    assert rows(path, "SELECT ambiguous FROM dispatch_receipts ORDER BY attempt") == (
        [(1,)] if expected_attempts == 1 else [(0,), (1,)]
    )
    assert rows(path, "SELECT state, reason FROM dispatch_runs") == [("halted", "ambiguous_delivery")]
    assert result["status"] == "unavailable"
    if operation == "fairness":
        assert len(result["pairs"]) == 2
        assert all(pair["outcome"] == "unscored" for pair in result["pairs"])
        assert all(not result["pairs"][1][which]["isScored"] for which in ["profileA", "profileB"])
    elif operation == "correction":
        assert len(result["cases"]) == 2
        assert all(case["outcomeStatus"] == "unscored" for case in result["cases"])
        assert all(result["cases"][1][which]["targetModelCalls"] == 0 for which in ["simpleRetry", "evidenceGuided"])
    else:
        assert result["pairedMatrix"]["unscoredOrExcluded"] == 2
