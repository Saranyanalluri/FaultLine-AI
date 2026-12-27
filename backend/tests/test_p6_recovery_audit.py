"""Recovery regressions against the local, gitignored interrupted-run fixture."""

import importlib.util
from pathlib import Path
import sys

import pytest

from faultline_backend.adaptive_journal import read_comparison_journal


ROOT = Path(__file__).resolve().parents[2]
DIGEST = "54dad2567cd1d764fdb4ea543f8ec2913fdcb2f92f0b5ebe84e5fde9ec584495"
JOURNAL = ROOT / "adaptive-results" / DIGEST / "evidence.sqlite"
MANIFEST = ROOT / "adaptive-results" / "proposals" / DIGEST / "p6-proposed-manifest.json"
pytestmark = pytest.mark.skipif(not JOURNAL.is_file(), reason="Local P6 evidence is intentionally private")


@pytest.fixture(scope="module")
def recovery():
    spec = importlib.util.spec_from_file_location("p6_recovery_audit", ROOT / "scripts" / "p6_recovery_audit.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def test_replay_preserves_pending_turn_and_exact_budgets(recovery):
    report = recovery.audit(JOURNAL, MANIFEST)
    assert report["chargedPhysicalAttempts"] == 100
    assert report["remainingPhysicalAttempts"] == 140
    pending = report["pendingUndispatched"]
    assert (pending["seed"], pending["arm"], pending["logicalIndex"], pending["physicalIndex"]) == (12, "random", 11, 11)
    assert report["nextArmAfterPending"] == (12, "adaptive")
    history = report["armCheckpoints"]["12/random"]
    assert history["charges"] == 10 and history["solverInvocations"] == 11
    assert len(history["selectedCaseIds"]) == 11
    assert sum(len(bucket) for bucket in history["remainingCandidateIdsByCategory"].values()) == 109
    assert report["armCheckpoints"]["12/adaptive"]["adaptiveCategoryState"]
    assert report == recovery.audit(JOURNAL, MANIFEST)


def test_replay_rejects_a_divergent_selection(recovery):
    events = read_comparison_journal(JOURNAL)
    selection = next(row for row in events if row["kind"] == "selected")
    selection["payload"]["caseId"] = "different-case"
    with pytest.raises(ValueError, match="Selection replay diverged"):
        recovery.replay(events, MANIFEST.read_bytes())


def test_replay_refuses_a_pending_case_with_a_reservation(recovery):
    events = read_comparison_journal(JOURNAL)
    pending = events[-2]["payload"]
    reservation = {key:pending[key] for key in ("seed","arm","logicalIndex","caseId")}
    reservation.update(kind="initial", physicalIndex=11)
    events.insert(-1, {"kind":"reserved","payload":reservation})
    with pytest.raises(ValueError, match="may already have been dispatched"):
        recovery.replay(events, MANIFEST.read_bytes())
