"""Exercise continuation only through a mock local Ollama transport."""

import collections
import hashlib
import importlib
import json
from pathlib import Path

import httpx
import pytest

from faultline_backend.adaptive import FROZEN_MODEL_DIGEST
from faultline_backend.adaptive_journal import canonical_bytes, read_comparison_journal
from faultline_backend.ollama_adapter import OllamaProviderAdapter


ROOT = Path(__file__).resolve().parents[2]
DIGEST = "54dad2567cd1d764fdb4ea543f8ec2913fdcb2f92f0b5ebe84e5fde9ec584495"
PARENT = ROOT / "adaptive-results" / DIGEST / "evidence.sqlite"
ORIGINAL = ROOT / "adaptive-results" / "proposals" / DIGEST / "p6-proposed-manifest.json"
pytestmark = pytest.mark.skipif(not PARENT.is_file(), reason="Local P6 evidence is intentionally private")


@pytest.fixture
def driver(monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / "scripts"))
    module = importlib.import_module("p6_recovery_driver")
    monkeypatch.setattr(module, "PREFLIGHT_SAMPLES", 1)
    return module


def good_ram():
    return 30, 8_000_000_000, 8_000_000_000, 16_000_000_000


def adapter(generate, *, digest=FROZEN_MODEL_DIGEST):
    def handle(request):
        if request.url.path == "/api/tags":
            return httpx.Response(200,json={"models":[{"name":"llama3.2:3b","digest":digest}]})
        assert request.method == "POST" and request.url.path == "/api/generate"
        return generate(request)
    return OllamaProviderAdapter(transport=httpx.MockTransport(handle))


def reply():
    return httpx.Response(200,json={
        "model":"llama3.2:3b","done":True,
        "response":json.dumps({"verdict":"ELIGIBLE","explanation":"Mock decision."}),
    })


def execute(driver, root, generate, *, probe=good_ram, digest=FROZEN_MODEL_DIGEST):
    manifest = driver.recovery_manifest(PARENT,ORIGINAL)
    return driver.execute(PARENT,ORIGINAL,manifest,approved_sha256=driver.sha(manifest),
                          approval_reference="offline test fixture",output_root=root,
                          adapter=adapter(generate,digest=digest),resource_probe=probe)


def test_recovery_preserves_pending_reservation_and_exact_combined_caps(driver,tmp_path):
    before = hashlib.sha256(PARENT.read_bytes()).hexdigest()
    child = driver.child_location(tmp_path)
    requests = []

    def generate(request):
        # Read the durable reservation from a separate connection before returning the first response.
        if len(requests) == 0:
            attempt = read_comparison_journal(child)[-1]
            assert attempt["kind"] == "reserved"
            assert attempt["payload"] == {
                "seed":12,"arm":"random","logicalIndex":11,"physicalIndex":11,"kind":"initial",
                "caseId":"p6-comparison-case-pool-case-000256",
            }
        requests.append(json.loads(request.content))
        return httpx.Response(503) if len(requests)==1 else reply()

    result = execute(driver,tmp_path,generate)
    assert result["status"] == "complete"
    assert result["continuationCharges"] == len(requests) == 140
    assert result["combinedCharges"] == 240
    assert requests[0] == requests[1]
    assert requests[0]["options"]["num_ctx"] == 4096
    assert all(item["attempts"]==40 for item in result["combinedArmMetrics"])
    assert next(item for item in result["combinedArmMetrics"]
                if (item["seed"],item["armId"])==(12,"random"))["logicalCases"]==39
    rows = read_comparison_journal(child)
    reserved = [row["payload"] for row in rows if row["kind"]=="reserved"]
    assert collections.Counter((p["seed"],p["arm"]) for p in reserved) == {
        (12,"random"):30,(12,"adaptive"):30,(13,"random"):40,(13,"adaptive"):40,
    }
    assert all(p["seed"]!=11 for p in reserved)
    assert result == driver.reconcile(PARENT,ORIGINAL,child)
    assert hashlib.sha256(PARENT.read_bytes()).hexdigest() == before
    with pytest.raises(FileExistsError):
        execute(driver,tmp_path,generate)
    assert len(requests)==140


def test_interruption_preserves_charge_and_prevents_second_dispatch(driver,tmp_path):
    def interrupted(_request):
        raise KeyboardInterrupt

    result = execute(driver,tmp_path,interrupted)
    assert result["status"] == "partial"
    assert result["reason"] == "KeyboardInterrupt"
    assert result["combinedCharges"] == 101
    assert [p["physicalIndex"] for p in result["unmatchedContinuationReservations"]] == [11]
    with pytest.raises(FileExistsError):
        execute(driver,tmp_path,lambda request:pytest.fail("automatic resend"))


def test_memory_breach_after_dispatch_preserves_response_and_stops(driver,tmp_path):
    calls = []

    def generate(request):
        calls.append(request)
        return reply()

    def probe():
        return (40,12_100_000_000,4_000_000_000,16_100_000_000) if calls else good_ram()

    result = execute(driver,tmp_path,generate,probe=probe)
    assert result["status"] == "partial"
    assert "RAM" in result["reason"]
    assert result["combinedCharges"] == 101 and len(calls) == 1
    assert result["unmatchedContinuationReservations"] == []


@pytest.mark.parametrize("probe,digest", [
    (lambda:(30,12_000_000_001,4_000_000_000,16_000_000_000),FROZEN_MODEL_DIGEST),
    (lambda:(30,9_000_000_000,2_999_999_999,16_000_000_000),FROZEN_MODEL_DIGEST),
    (good_ram,"0"*64),
])
def test_preflight_and_digest_fail_closed(driver,tmp_path,probe,digest):
    result = execute(driver,tmp_path,lambda request:pytest.fail("inference dispatched"),probe=probe,digest=digest)
    assert result["status"]=="partial"
    assert result["combinedCharges"]==100


def test_manifest_hash_must_be_separately_approved(driver,tmp_path):
    manifest = driver.recovery_manifest(PARENT,ORIGINAL)
    with pytest.raises(ValueError,match="Separate approval"):
        driver.execute(PARENT,ORIGINAL,manifest,approved_sha256="0"*64,approval_reference="test",
                       output_root=tmp_path,adapter=adapter(lambda request:pytest.fail("inference dispatched")))
    forged = json.loads(manifest)
    forged["remainingPhysicalAttempts"] = 141
    forged = canonical_bytes(forged)
    with pytest.raises(ValueError,match="inputs or source"):
        driver.execute(PARENT,ORIGINAL,forged,approved_sha256=driver.sha(forged),approval_reference="test",
                       output_root=tmp_path,adapter=adapter(lambda request:pytest.fail("inference dispatched")))
    assert not list(tmp_path.iterdir())
