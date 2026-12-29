"""Exercise the P7 approval-gated harness with the completed P6 journals and mock HTTP."""

from collections import Counter
import importlib
import json
from pathlib import Path

import httpx
import pytest

from faultline_backend.adaptive import FROZEN_MODEL_DIGEST, FROZEN_MODEL_ID
from faultline_backend.adaptive_journal import canonical_bytes, read_comparison_journal

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def plan(monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / "scripts"))
    driver = importlib.import_module("p7_live_minimization")
    if not all(path.is_file() for path in driver.default_inputs()):
        pytest.skip("Completed P6 journals are private local evidence.")
    monkeypatch.setattr(driver, "PREFLIGHT_SAMPLES", 1)
    blob, sources = driver.prepare(*driver.default_inputs())
    return driver, blob, sources


def good_ram():
    return 20, 8_000_000_000, 8_000_000_000, 16_000_000_000


def transport(generate, *, digest=FROZEN_MODEL_DIGEST, cpu=True):
    def handle(request):
        if request.url.path == "/api/tags":
            return httpx.Response(200, json={"models": [{"name": FROZEN_MODEL_ID, "digest": digest}]})
        if request.url.path == "/api/ps":
            return httpx.Response(200, json={"models": [{"name": FROZEN_MODEL_ID, "digest": digest,
                                                        "context_length": 4096, "size_vram": 0 if cpu else 1}]})
        assert request.method == "POST" and request.url.path == "/api/generate"
        body = json.loads(request.content)
        assert body["model"] == FROZEN_MODEL_ID and body["options"] == {"num_ctx": 4096, "seed": 0, "temperature": 0.0}
        assert body["keep_alive"] == "5m" and body["format"] == "json"
        return generate(request)
    return httpx.MockTransport(handle)


def respond(verdict):
    return httpx.Response(200, json={"model": FROZEN_MODEL_ID, "done": True,
                                    "response": json.dumps({"verdict": verdict, "explanation": "Mock only."})})


def run(plan, output, generate, *, probe=good_ram, digest=FROZEN_MODEL_DIGEST, cpu=True):
    driver, blob, _ = plan
    return driver.execute(driver.default_inputs(), blob, approved_sha256=driver.sha(blob),
                          approval_reference="offline test only", output_root=output,
                          mock_transport=transport(generate, digest=digest, cpu=cpu), probe=probe)


def test_manifest_is_reproducible_and_covers_all_strata(plan):
    driver, blob, _ = plan
    second, _ = driver.prepare(*driver.default_inputs())
    assert blob == second
    manifest = json.loads(blob)
    jobs = manifest["jobs"]
    assert len({job["sourceCaseId"] for job in jobs}) == len(jobs) == 9
    assert Counter(job["seed"] for job in jobs) == {11: 3, 12: 3, 13: 3}
    assert sorted(Counter(job["signature"] for job in jobs).values()) == [3, 3, 3]
    assert manifest["maxPhysicalAttempts"] == manifest["maxSolverInvocations"] == 45
    assert sum(len(job["semanticMatrix"]) for job in jobs) == 24
    assert all(job["sourcePromptSha256"] in job["semanticMatrix"] for job in jobs)


def test_mock_journal_reconciles_and_charges_retry_inside_source_cap(plan, tmp_path):
    driver, blob, sources = plan
    path = tmp_path / driver.sha(blob) / "evidence.sqlite"
    calls = []

    def generate(request):
        rows = read_comparison_journal(path)
        reservation = rows[-1]
        assert reservation["kind"] == "reserved"
        item = reservation["payload"]
        record = next(row for row in reversed(rows) if row["kind"] == "oracle")
        assert record["payload"]["trialId"] == item["trialId"]
        calls.append((item["job"], item["trialId"], request.content))
        if len(calls) == 1:
            return httpx.Response(503)
        return respond(sources[item["job"] - 1][1].parsed_model_verdict.value)

    result = run(plan, tmp_path, generate)
    assert result == driver.reconcile(path)
    assert result["status"] == "complete" and result["executionMode"] == "mock"
    assert len(calls) == result["physicalAttempts"] <= 45
    assert not result["unmatchedReservations"]
    assert len(result["jobs"]) == 9
    assert sum(job["totalTargetModelCalls"] for job in result["jobs"].values()) == len(calls)
    assert all(1 <= job["totalTargetModelCalls"] <= 5 and job["totalSolverCalls"] <= 5
               and job["isMinimalProven"] is None and job["provenance"] == "DEMO_FIXTURE"
               for job in result["jobs"].values())
    assert calls[0] == calls[1]
    with pytest.raises(FileExistsError):
        run(plan, tmp_path, lambda _: pytest.fail("An existing journal was restarted"))


def test_non_reproducing_source_never_dispatches_reductions(plan, tmp_path):
    driver, blob, sources = plan
    path = tmp_path / driver.sha(blob) / "evidence.sqlite"

    def generate(_):
        payload = read_comparison_journal(path)[-1]["payload"]
        assert payload["trialId"] == "source"
        return respond(sources[payload["job"] - 1][1].formal_verdict.value)

    result = run(plan, tmp_path, generate)
    assert result["physicalAttempts"] == 9
    assert all(not row["steps"] and row["minimizedModelVerdict"] is None for row in result["jobs"].values())


@pytest.mark.parametrize("failure", ["used", "available", "digest", "resident"])
def test_preflight_fails_closed(plan, tmp_path, failure):
    def probe():
        if failure == "used":
            return 10, 12_000_000_001, 4_000_000_000, 16_000_000_000
        if failure == "available":
            return 10, 9_000_000_000, 2_999_999_999, 16_000_000_000
        return good_ram()

    result = run(plan, tmp_path, lambda _: pytest.fail("Inference dispatched"), probe=probe,
                 digest="0" * 64 if failure == "digest" else FROZEN_MODEL_DIGEST, cpu=failure != "resident")
    assert result["status"] == "partial" and result["physicalAttempts"] == 0


@pytest.mark.parametrize("failure", ["interrupt", "unknown_delivery", "ram"])
def test_stop_is_durable(plan, tmp_path, failure):
    _, _, sources = plan
    count = 0

    def generate(request):
        nonlocal count
        count += 1
        if failure == "interrupt":
            raise KeyboardInterrupt
        if failure == "unknown_delivery":
            raise httpx.ReadTimeout("mock", request=request)
        return respond(sources[0][1].parsed_model_verdict.value)

    def probe():
        return (10, 12_000_000_001, 4_000_000_000, 16_000_000_000) if failure == "ram" and count else good_ram()

    result = run(plan, tmp_path, generate, probe=probe)
    assert result["status"] == "partial" and count == result["physicalAttempts"] == 1
    assert bool(result["unmatchedReservations"]) == (failure == "interrupt")


def test_exact_approval_precedes_any_provider_access(plan, tmp_path):
    driver, blob, _ = plan
    never = httpx.MockTransport(lambda _: pytest.fail("Provider accessed before authorization"))
    with pytest.raises(ValueError, match="approval"):
        driver.execute(driver.default_inputs(), blob, approved_sha256="0" * 64, approval_reference="test",
                       output_root=tmp_path, mock_transport=never)
    edited = json.loads(blob)
    edited["maxPhysicalAttempts"] += 1
    changed = canonical_bytes(edited)
    with pytest.raises(ValueError, match="changed"):
        driver.execute(driver.default_inputs(), changed, approved_sha256=driver.sha(changed),
                       approval_reference="test", output_root=tmp_path, mock_transport=never)
    assert not list(tmp_path.iterdir())
