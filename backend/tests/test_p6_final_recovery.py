"""Reconcile the pinned 219-attempt prefix and exercise the final driver using mock HTTP only."""

from collections import Counter
import importlib
import json

import pytest

from faultline_backend.adaptive_journal import read_comparison_journal
from test_p6_recovery_driver import ORIGINAL, PARENT, ROOT, adapter, good_ram, reply

PREVIOUS = ROOT / "adaptive-results" / "continuations" / "9804432ac8193833980dc2e5acf68c9e5419b50ad95abe21fae5c59999404291" / "evidence.sqlite"
pytestmark = pytest.mark.skipif(
    not all(path.is_file() for path in (ORIGINAL, PARENT, PREVIOUS)), reason="Private pinned P6 journals are local only",
)


@pytest.fixture
def plan(monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / "scripts"))
    driver = importlib.import_module("p6_final_recovery")
    monkeypatch.setattr(driver, "PREFLIGHT_SAMPLES", 1)
    manifest = driver.prepare(ORIGINAL, PARENT, PREVIOUS)
    return driver, manifest


def run(plan, output, respond, *, probe=good_ram, digest=None):
    driver, manifest = plan
    mock = adapter(respond) if digest is None else adapter(respond, digest=digest)
    return driver.execute(ORIGINAL, PARENT, PREVIOUS, manifest, approved_sha256=driver.sha(manifest),
                          approval_reference="mock only", output_root=output, adapter=mock, resource_probe=probe)


def test_final_replay_dispatch_and_reconciliation(plan, tmp_path):
    import httpx

    driver, manifest = plan
    approved = json.loads(manifest)
    assert approved["nextSelection"]["seed"] == 13
    assert approved["nextSelection"]["arm"] == "random"
    assert approved["nextSelection"]["physicalIndex"] == 30
    assert approved["remainingBySeedArm"] == {"13/adaptive": 10, "13/random": 11}
    assert manifest == driver.prepare(ORIGINAL, PARENT, PREVIOUS)
    old_hashes = [driver.sha(path.read_bytes()) for path in (ORIGINAL, PARENT, PREVIOUS)]
    outbound = []
    journal_path = driver.child_location(tmp_path)

    def respond(request):
        reservation = read_comparison_journal(journal_path)[-1]
        assert reservation["kind"] == "reserved"
        outbound.append(json.loads(request.content))
        if len(outbound) == 1:
            p = reservation["payload"]
            assert all(p[key] == approved["nextSelection"][key]
                       for key in ("seed", "arm", "physicalIndex", "logicalIndex", "caseId"))
            return httpx.Response(503)
        return reply()

    report = run(plan, tmp_path, respond)
    assert report == driver.reconcile(ORIGINAL, PARENT, PREVIOUS, journal_path)
    assert report["status"] == "complete"
    assert report["combinedCharges"] == 240 and report["finalCharges"] == len(outbound) == 21
    assert outbound[0] == outbound[1]
    assert not report["unmatchedReservations"]
    assert sum(m["logicalCases"] for m in report["combinedArmMetrics"]) == 239
    assert all(m["attempts"] == 40 for m in report["combinedArmMetrics"])
    reserved = [row["payload"] for row in read_comparison_journal(journal_path) if row["kind"] == "reserved"]
    assert Counter((row["seed"], row["arm"]) for row in reserved) == {(13, "adaptive"): 10, (13, "random"): 11}
    assert len({driver.slot(row) for row in reserved}) == 21
    assert [driver.sha(path.read_bytes()) for path in (ORIGINAL, PARENT, PREVIOUS)] == old_hashes
    with pytest.raises(FileExistsError):
        run(plan, tmp_path, lambda _: pytest.fail("Repeat dispatch"))


@pytest.mark.parametrize("fail", ["unknown_delivery", "interrupt", "ram", "wrong_digest"])
def test_final_recovery_stops_and_preserves_delivery_state(plan, tmp_path, fail):
    import httpx

    calls = []

    def respond(request):
        calls.append(request)
        if fail == "interrupt":
            raise KeyboardInterrupt
        if fail == "unknown_delivery":
            raise httpx.ReadTimeout("Mock read timeout", request=request)
        return reply()

    def probe():
        return (40, 12_000_000_001, 4_000_000_000, 16_000_000_000) if fail == "ram" and calls else good_ram()

    result = run(plan, tmp_path, respond, probe=probe, digest="0" * 64 if fail == "wrong_digest" else None)
    expected = 0 if fail == "wrong_digest" else 1
    assert result["status"] == "partial" and result["combinedCharges"] == 219 + expected
    assert len(calls) == expected
    assert bool(result["unmatchedReservations"]) == (fail == "interrupt")


def test_approval_and_existing_journal_tamper_fail_closed(plan, tmp_path):
    driver, manifest = plan
    with pytest.raises(ValueError, match="Separate approval"):
        driver.execute(ORIGINAL, PARENT, PREVIOUS, manifest, approved_sha256="0" * 64,
                       approval_reference="mock only", output_root=tmp_path)
    assert not list(tmp_path.iterdir())
    bad = tmp_path / "altered.sqlite"
    bad.write_bytes(PREVIOUS.read_bytes() + b"tampered")
    with pytest.raises(ValueError, match="journal digest"):
        driver.prepare(ORIGINAL, PARENT, bad)


@pytest.mark.parametrize("reason,category", [
    ("missed_contradiction", "contradictory_facts"),
    ("unjustified_eligibility", "boundary_conditions"),
])
def test_minimizer_reuses_a_verified_archived_p6_failure(plan, reason, category):
    from faultline_backend.adaptive_run import POLICY, _candidate_record, _presentation_args
    from faultline_backend.dataset import GeneratedCaseRecord
    from faultline_backend.evidence import RawEvidenceRecord
    from faultline_backend.minimizer import MinimizerConfig, Predicate, Strategy, Variant, minimize
    from test_p7_minimizer import AT, mock_verdict

    driver, _ = plan
    data, rows, _, _ = driver.load_prefix(ORIGINAL, PARENT, PREVIOUS)
    cases = {entry["case"]["caseId"]: entry["case"] for bucket in json.loads(data)["candidatesBySeed"].values()
             for entry in bucket}
    source = next(RawEvidenceRecord.model_validate(row["payload"]["raw"]) for row in rows
                  if row["kind"] == "case_finished"
                  and row["payload"]["raw"]["reasoningFailureClass"] == reason
                  and row["payload"]["raw"]["mutationCategory"] == category)
    candidate = GeneratedCaseRecord.model_validate(cases[source.case_id])
    config = MinimizerConfig(source_case_id=source.case_id, predicate_id=Predicate.SAME_CLASS,
                             strategy_id=Strategy.GREEDY)
    result = minimize(Variant(POLICY, _candidate_record(candidate), tuple(candidate.distractors)), source, config,
                      mock_transport=mock_verdict(source.parsed_model_verdict),
                      minimization_id="archived-p6-failure-mock", recorded_at_iso=AT, **_presentation_args(candidate))
    assert result.source_evidence_id == source.evidence_id
    assert result.source_oracle["verdict"] == source.formal_verdict
    assert result.record["steps"] and result.record["totalTargetModelCalls"] > 0
    assert result.record["provenance"] == "DEMO_FIXTURE"
