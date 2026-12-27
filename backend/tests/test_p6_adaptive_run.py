"""P6 gates run with a mocked transport and temporary journals only."""

import hashlib
import json
import sqlite3
from types import SimpleNamespace

import httpx
import pytest

from faultline_backend import OllamaModelInfo, OllamaProviderAdapter
from faultline_backend.adaptive import (
    AdaptiveApprovalRequiredError, FROZEN_MODEL_DIGEST, build_adaptive_comparison_protocol,
    derive_adaptive_metrics,
)
from faultline_backend.adaptive_journal import canonical_bytes, read_comparison_journal, unmatched_reservations
from faultline_backend.adaptive_run import (
    ComparisonApproval, failure_signature_for_evaluation, prepare_comparison_manifest,
    run_adaptive_comparison,
)
from faultline_backend.evidence import RawEvidenceRecord
from faultline_backend.mutations import MutationCategory


def _model(digest=FROZEN_MODEL_DIGEST):
    return OllamaModelInfo(model_id="llama3.2:3b", digest=digest)


def _probe():
    return 10.0, 8_000_000_000, 8_000_000_000, 16_000_000_000


def _reply():
    return httpx.Response(200, json={
        "model": "llama3.2:3b",
        "response": json.dumps({"verdict": "ELIGIBLE", "explanation": "Mock output"}),
        "done": True,
    })


def _approval(manifest):
    return ComparisonApproval(
        manifest_sha256=hashlib.sha256(manifest).hexdigest(), reference="TEST FIXTURE ONLY",
    )


@pytest.fixture(scope="module")
def proposal():
    protocol = build_adaptive_comparison_protocol(
        attempts_per_arm=3, run_seeds=(11, 12),
        mutation_categories=(MutationCategory.BOUNDARY_CONDITIONS, MutationCategory.MISSING_INFORMATION),
        frozen_at_iso="2026-12-25T00:00:00Z",
    )
    return protocol, prepare_comparison_manifest(protocol, pool_size=32)


def _adapter(protocol, handler):
    return OllamaProviderAdapter(
        inference_settings=protocol.baseline.inference_settings, transport=httpx.MockTransport(handler),
    )


def _journal(tmp_path, manifest):
    return tmp_path / _approval(manifest).manifest_sha256 / "evidence.sqlite"


def test_default_proposal_is_reproducible_and_uses_disjoint_seed_pools():
    protocol = build_adaptive_comparison_protocol(frozen_at_iso="2026-12-25T00:00:00Z")
    first = prepare_comparison_manifest(protocol)
    assert first == prepare_comparison_manifest(protocol)
    payload = json.loads(first)
    assert payload["protocol"]["approvalStatus"] == "proposed"
    pools = payload["candidatesBySeed"].values()
    assert all(len(pool) >= protocol.attempts_per_arm for pool in pools)
    hashes = [item["contentSha256"] for pool in pools for item in pool]
    assert len(hashes) == len(set(hashes))


@pytest.mark.parametrize("outcome", ["malformed_response", "transport_error", "model_timeout", "solver_unknown"])
def test_only_wrong_valid_decisions_produce_reasoning_signatures(outcome):
    evaluation = SimpleNamespace(evaluation_outcome=outcome, formal_verdict=None, reasoning_failure_class=None)
    assert failure_signature_for_evaluation(evaluation) is None


def test_approval_is_external_and_bound_to_exact_inputs(proposal, tmp_path):
    _, manifest = proposal
    with pytest.raises(AdaptiveApprovalRequiredError):
        run_adaptive_comparison()
    with pytest.raises(AdaptiveApprovalRequiredError):
        run_adaptive_comparison(manifest, output_dir=tmp_path)
    with pytest.raises(AdaptiveApprovalRequiredError):
        run_adaptive_comparison(manifest + b" ", approval=_approval(manifest), output_dir=tmp_path)
    forged = json.loads(manifest)
    forged["partition"] = "held_out_lockbox"
    data = canonical_bytes(forged)
    with pytest.raises(ValueError, match="discovery partition"):
        run_adaptive_comparison(data, approval=_approval(data), output_dir=tmp_path)
    forged = json.loads(manifest)
    forged["sourceManifestSha256"] = "0" * 64
    data = canonical_bytes(forged)
    with pytest.raises(ValueError, match="deterministic discovery"):
        run_adaptive_comparison(data, approval=_approval(data), output_dir=tmp_path)
    assert not list(tmp_path.iterdir())


def test_wrong_digest_is_refused_before_dispatch(proposal, tmp_path):
    protocol, manifest = proposal
    with pytest.raises(ValueError, match="exact model ID and digest"):
        run_adaptive_comparison(
            manifest, approval=_approval(manifest), output_dir=tmp_path,
            adapter=_adapter(protocol, lambda request: pytest.fail("inference started")),
            model=_model("0" * 64), resource_probe=_probe,
        )
    assert [row["kind"] for row in read_comparison_journal(_journal(tmp_path, manifest))] == [
        "run_started", "interrupted",
    ]


def test_equal_physical_caps_independent_candidates_and_replay(proposal, tmp_path):
    protocol, manifest = proposal
    requests = []

    def handle(request):
        requests.append(request)
        assert read_comparison_journal(_journal(tmp_path, manifest))[-1]["kind"] == "reserved"
        return httpx.Response(503) if len(requests) == 1 else _reply()

    result = run_adaptive_comparison(
        manifest, approval=_approval(manifest), output_dir=tmp_path,
        adapter=_adapter(protocol, handle), model=_model(), resource_probe=_probe,
    )
    assert result.status == "complete"
    assert result.matched_physical_budget
    assert len(requests) == result.total_attempt_count == 12
    assert [item.attempts for item in result.arm_metrics] == [3, 3, 3, 3]
    assert [item.logical_cases for item in result.arm_metrics] == [2, 3, 3, 3]
    rows = read_comparison_journal(_journal(tmp_path, manifest))
    reserved = [item["payload"] for item in rows if item["kind"] == "reserved"]
    assert [lab["kind"] for lab in reserved[:2]] == ["initial", "transport_retry"]
    assert next(item for item in reserved if item["seed"] == 12)["arm"] == "random"
    selected = [item["payload"] for item in rows if item["kind"] == "selected"]
    for seed in (11, 12):
        starters = [entry["caseId"] for entry in selected if entry["seed"] == seed and entry["logicalIndex"] == 1]
        assert len(starters) == 2 and len(set(starters)) == 1
    records = [RawEvidenceRecord.model_validate(item["payload"]["raw"]) for item in rows if item["kind"] == "case_finished"]
    assert all(item.raw_solver_result_json and item.prompt_text and item.raw_model_attempts_json for item in records)
    assert result.arm_metrics[0] == derive_adaptive_metrics(records, result.decision_history, arm_id="adaptive", run_id="11")
    assert result.arm_metrics[0].physical_outcome_counts == {"ok": 2, "transport_error": 1}
    assert unmatched_reservations(rows) == []
    with pytest.raises(FileExistsError):
        run_adaptive_comparison(
            manifest, approval=_approval(manifest), output_dir=tmp_path,
            adapter=_adapter(protocol, handle), model=_model(), resource_probe=_probe,
        )
    assert len(requests) == 12


def test_timeout_stops_without_retry_and_marks_partial(proposal, tmp_path):
    protocol, manifest = proposal
    calls = []

    def handle(request):
        calls.append(request)
        raise httpx.ReadTimeout("unknown delivery", request=request)

    result = run_adaptive_comparison(
        manifest, approval=_approval(manifest), output_dir=tmp_path,
        adapter=_adapter(protocol, handle), model=_model(), resource_probe=_probe,
    )
    assert result.status == "partial" and not result.matched_physical_budget
    assert result.total_attempt_count == len(calls) == 1
    assert result.arm_metrics[0].outcome_counts == {"model_timeout": 1}
    assert result.arm_metrics[0].unique_failure_signatures == 0


def test_interrupt_preserves_reservation_and_tampering_is_detected(proposal, tmp_path):
    protocol, manifest = proposal

    def handle(_request):
        raise KeyboardInterrupt

    with pytest.raises(KeyboardInterrupt):
        run_adaptive_comparison(
            manifest, approval=_approval(manifest), output_dir=tmp_path,
            adapter=_adapter(protocol, handle), model=_model(), resource_probe=_probe,
        )
    path = _journal(tmp_path, manifest)
    rows = read_comparison_journal(path)
    kinds = [item["kind"] for item in rows]
    assert kinds[-2:] == ["reserved", "interrupted"]
    assert "attempt_finished" not in kinds and "run_finished" not in kinds
    assert [item["physicalIndex"] for item in unmatched_reservations(rows)] == [1]
    with sqlite3.connect(path) as db:
        db.execute("UPDATE events SET payload = '{}' WHERE kind = 'reserved'")
    with pytest.raises(ValueError, match="event chain"):
        read_comparison_journal(path)


@pytest.mark.parametrize("measurement", [(10, 13_000_000_000, 3_500_000_000, 16_500_000_000), (None,) * 4])
def test_resource_gate_precedes_any_dispatch(proposal, tmp_path, measurement):
    protocol, manifest = proposal
    result = run_adaptive_comparison(
        manifest, approval=_approval(manifest), output_dir=tmp_path,
        adapter=_adapter(protocol, lambda request: pytest.fail("inference started")),
        model=_model(), resource_probe=lambda: measurement,
    )
    assert result.status == "partial" and result.total_attempt_count == 0
    assert "RAM" in result.notes
