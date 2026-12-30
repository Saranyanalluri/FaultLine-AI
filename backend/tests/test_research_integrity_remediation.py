"""Regression probes for the four final audit findings."""

from contextlib import closing
import json
import sqlite3
from unittest.mock import patch

import httpx
import pytest

from faultline_backend import transfer
from faultline_backend.arena import DataProvenance
from faultline_backend.budget import BudgetExhaustedError
from faultline_backend.correction import generate_corrective_guidance, run_correction_evaluation
from faultline_backend.dispatch import DispatchBlocked, InferenceDispatcher
from faultline_backend.lockbox import DataPartition, HeldOutLockbox, LockboxIsolationError, SyntheticCaseRecord
from faultline_backend.policy import FormalVerdict
from test_p8_correction_transfer import _discovery_failure_pair
from test_shared_dispatch import (
    MODEL, POLICY, TEST_INTEGRITY_KEY, approval, dispatcher, prompt, provider, response, rows, session,
)

RECORDED_AT = "2026-12-30T00:00:00Z"


def test_cross_policy_identical_facts_fail_before_solver_and_inference():
    source, raw = _discovery_failure_pair(1, "ELIGIBLE", case_id="source-audit")
    source = source.model_copy(update={"lineage_root_id": "root-a", "policy_archetype_id": "archetype-a"})
    different_policy = POLICY.model_copy(update={"policy_id": "different-policy-audit"})
    applicant = source.applicant_case.model_copy(update={
        "case_id": "held-out-audit", "policy_id": different_policy.policy_id, "reference_expectation": None,
    })
    held = SyntheticCaseRecord(
        record_id="held-out-audit", applicant_case=applicant, partition=DataPartition.HELD_OUT_LOCKBOX,
        lineage_root_id="root-b", policy_archetype_id="archetype-b",
    )
    guidance = generate_corrective_guidance([raw], guidance_id="audit", freeze=True, frozen_at_iso=RECORDED_AT)

    with patch.object(transfer, "verify_policy", wraps=transfer.verify_policy) as verify:
        with pytest.raises(LockboxIsolationError, match="normalized_fact_overlap"):
            transfer.run_transfer_evaluation(
                transfer_run_id="audit-transfer", linked_experiment_id="audit", title="Synthetic",
                policy=different_policy, source_correction_cohort_id="audit-cohort", source_correction_cohort_size=1,
                held_out_split_id="audit-split", held_out_lockbox=HeldOutLockbox([held]),
                discovery_records=[source], guidance=guidance,
                adapter=provider(lambda _: pytest.fail("Overlapping held-out facts reached inference.")),
                model=MODEL, provenance=DataProvenance.DEMO_FIXTURE,
            )
    verify.assert_not_called()


@pytest.mark.parametrize("failure", ["invalid_second_verdict", "solver_budget_exhausted"])
def test_entire_correction_cohort_is_verified_before_inference(failure):
    first = _discovery_failure_pair(1, "ELIGIBLE", case_id="audit-source-1")
    second, raw = _discovery_failure_pair(0, "NOT_ELIGIBLE", case_id="audit-source-2")
    guidance = generate_corrective_guidance(
        [first[1], raw], guidance_id="audit-correction", freeze=True, frozen_at_iso=RECORDED_AT,
    )
    if failure == "invalid_second_verdict":
        raw = raw.model_copy(update={"formal_verdict": FormalVerdict.NOT_ELIGIBLE})
        solver_budget = 2
        exception, message = ValueError, "formal verdict"
    else:
        solver_budget = 1
        exception, message = BudgetExhaustedError, "Solver invocation budget"
    with pytest.raises(exception, match=message):
        run_correction_evaluation(
            run_id="audit-correction", experiment_id="audit", title="Synthetic", policy=POLICY,
            discovery_cases=[first, (second, raw)], guidance=guidance, max_solver_calls=solver_budget,
            adapter=provider(lambda _: pytest.fail("A case reached inference before the full cohort passed.")),
            model=MODEL, provenance=DataProvenance.DEMO_FIXTURE,
        )


@pytest.mark.parametrize("reported", [
    {"model": "different-model:3b"},
    {},
    {"model": MODEL.model_id, "digest": "f" * 64},
])
def test_wrong_provider_response_identity_is_unscored_and_halts(tmp_path, reported):
    path = tmp_path / "provider-identity.sqlite"
    first, second = prompt("first"), prompt("second")
    allow = approval("wrong-response-model", [first, second], max_attempts=2, max_retries=1)
    prompts = []

    def reply(request):
        prompts.append(request)
        envelope = response().json()
        del envelope["model"]
        envelope.update(reported)
        return httpx.Response(200, json=envelope)

    active = dispatcher(path, allow)
    with session(active, allow, provider(reply), max_attempts=2, max_retries=1) as run:
        call = run.generate(first, model=MODEL)
        assert call.status.value == "transport_error"
        assert call.raw_response_text is None
        archived = json.loads(call.raw_provider_response_json)
        assert {key: archived[key] for key in ("model", "digest") if key in archived} == reported
        assert run.halted
        with pytest.raises(DispatchBlocked, match="halted"):
            run.generate(second, model=MODEL)
    assert len(prompts) == active.verify_receipts() == 1
    assert rows(path, "SELECT state, reason FROM dispatch_runs") == [("halted", "provider_identity_mismatch")]
    assert rows(path, "SELECT retryable, ambiguous FROM dispatch_receipts") == [(0, 0)]


@pytest.mark.parametrize("modification", [
    ("UPDATE dispatch_receipts SET receipt='[]'"),
    ("UPDATE dispatch_receipts SET retryable=1"),
    ("UPDATE dispatch_reservations SET prompt_sha='changed'"),
    ("DELETE FROM dispatch_receipts"),
    ("UPDATE dispatch_receipt_head SET count=0"),
])
def test_modified_receipts_fail_closed_before_next_dispatch_or_reopen(tmp_path, modification):
    path = tmp_path / "receipt-integrity.sqlite"
    first, second = prompt("first"), prompt("second")
    allow = approval("receipt-integrity", [first, second], max_attempts=2, max_retries=0)
    calls = []
    active = dispatcher(path, allow)
    with session(active, allow, provider(lambda req: (calls.append(req), response())[1]),
                 max_attempts=2, max_retries=0) as run:
        run.generate(first, model=MODEL)
        assert active.verify_receipts() == 1
        with closing(sqlite3.connect(path)) as db, db:
            db.execute(modification)
        with pytest.raises(DispatchBlocked, match="receipt integrity"):
            active.verify_receipts()
        with pytest.raises(DispatchBlocked, match="receipt integrity"):
            run.generate(second, model=MODEL)
        assert run.halted
    assert rows(path, "SELECT state, reason FROM dispatch_runs") == [("halted", "receipt_integrity_failure")]
    damaged = path.read_bytes()
    with pytest.raises(DispatchBlocked, match="receipt integrity"):
        dispatcher(path, allow)
    assert path.read_bytes() == damaged
    assert len(calls) == 1


def test_receipt_integrity_requires_original_key(tmp_path):
    path = tmp_path / "keyed.sqlite"
    p = prompt("keyed")
    allow = approval("authentic", [p], max_attempts=1, max_retries=0)
    with session(dispatcher(path, allow), allow, provider(lambda _: response()), max_attempts=1, max_retries=0) as run:
        run.generate(p, model=MODEL)
    assert dispatcher(path, allow).verify_receipts() == 1
    with pytest.raises(DispatchBlocked, match="receipt integrity"):
        InferenceDispatcher(path, integrity_key=bytes(reversed(TEST_INTEGRITY_KEY)), approvals=[allow])


def test_unsealed_dispatch_journal_is_rejected_without_rewriting_it(tmp_path):
    journal = tmp_path / "unsealed.sqlite"
    with closing(sqlite3.connect(journal)) as db, db:
        db.execute("PRAGMA application_id=1179402569")
        db.execute("CREATE TABLE dispatch_receipts(receipt TEXT)")
        db.execute("INSERT INTO dispatch_receipts VALUES ('original')")
    before = journal.read_bytes()
    with pytest.raises(DispatchBlocked, match="no supported receipt integrity seal"):
        dispatcher(journal)
    assert journal.read_bytes() == before
