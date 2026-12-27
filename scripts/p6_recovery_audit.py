"""Offline P6 evidence audit. This module has no model dispatch or recovery runner."""

from __future__ import annotations

import argparse
from collections import Counter
from dataclasses import dataclass, field
import hashlib
from itertools import chain
import json
from pathlib import Path
import random
import sqlite3
import sys
from contextlib import closing

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend" / "src"))

from faultline_backend.adaptive import (
    AdaptiveComparisonProtocol,
    AdaptiveDecisionRecord,
    AdaptiveMutationSelector,
    RandomMutationSelector,
    derive_adaptive_metrics,
    reasoning_signature,
)
from faultline_backend.adaptive_journal import canonical_bytes, read_comparison_journal
from faultline_backend.adaptive_run import _execution_contract
from faultline_backend.evaluation import EvaluationOutcome
from faultline_backend.evidence import RawEvidenceRecord
from faultline_backend.mutations import MutationCategory
from faultline_backend.response_parsing import parse_model_response


def require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


@dataclass
class Arm:
    pools: dict
    selector: AdaptiveMutationSelector | RandomMutationSelector
    remaining: int
    selected: list = field(default_factory=list)
    solver_invocations: int = 0
    charges: int = 0
    retries: Counter = field(default_factory=Counter)
    seen_signatures: set = field(default_factory=set)


@dataclass
class Recovered:
    report: dict
    arms: dict
    current: dict | None
    turns: object


def restore(events: list[dict], manifest_bytes: bytes, *, combined: bool = False) -> Recovered:
    """Reconstruct the exact scheduler prefix and fail closed on uncertain delivery."""
    manifest = json.loads(manifest_bytes)
    digest = hashlib.sha256(manifest_bytes).hexdigest()
    require(bool(events) and events[0]["kind"] == "run_started", "Missing run header.")
    header = events[0]["payload"]
    require(canonical_bytes(header["manifest"]) == manifest_bytes, "Approved manifest differs.")
    require(header["manifestSha256"] == header["approval"]["manifestSha256"] == digest,
            "Manifest approval does not identify the exact bytes.")
    require(manifest["execution"] == _execution_contract(), "Original sources or runtime differ.")
    require(manifest["partition"] == "discovery", "Refusing a non-discovery manifest.")
    protocol = AdaptiveComparisonProtocol.model_validate(manifest["protocol"])
    categories = sorted(protocol.mutation_categories, key=lambda category: category.value)
    by_seed = {}
    order_by_seed = {}
    for index, seed in enumerate(protocol.run_seeds):
        entries = manifest["candidatesBySeed"][str(seed)]
        buckets = {category: [item for item in entries if item["case"]["mutationCategory"] == category.value]
                   for category in categories}
        for category, bucket in buckets.items():
            random.Random(f"{seed}:{category.value}").shuffle(bucket)
        order_by_seed[seed] = protocol.arms if index % 2 == 0 else protocol.arms[::-1]
        by_seed[seed] = {}
        for arm in protocol.arms:
            cls = AdaptiveMutationSelector if arm == "adaptive" else RandomMutationSelector
            by_seed[seed][arm] = Arm({c:list(bucket) for c,bucket in buckets.items()},
                                    cls(categories, seed=seed), protocol.attempts_per_arm)

    def turns():
        for seed, arm_order in order_by_seed.items():
            while any(by_seed[seed][arm].remaining for arm in arm_order):
                for arm in arm_order:
                    if by_seed[seed][arm].remaining:
                        yield seed, arm

    schedule = turns()
    current = None
    terminal = None
    records = []
    decisions = []
    for row in events[1:]:
        kind, payload = row["kind"], row["payload"]
        require(terminal is None, "Events exist after the terminal record.")
        if kind in ("interrupted", "run_finished"):
            terminal = payload
            continue
        if kind in ("model_resolved", "model_rechecked"):
            require(payload["modelId"] == protocol.baseline.model_id
                    and payload["digest"] == protocol.baseline.expected_model_digest, "Wrong model identity.")
            continue
        if kind == "selected":
            require(current is None, "A new selection preceded completion of the previous case.")
            turn = next(schedule, None)
            require(turn == (payload["seed"], payload["arm"]), f"Arm order mismatch at event {row['sequence']}.")
            seed, arm = turn
            state = by_seed[seed][arm]
            available = [c for c in categories if state.pools[c]]
            require(bool(available), "Candidate pool is empty.")
            category = state.selector.select(available)
            entry = state.pools[category].pop()
            case_id = entry["case"]["caseId"]
            slot = len(state.selected) + 1
            require((case_id, category.value, slot) ==
                    (payload["caseId"], payload["category"], payload["logicalIndex"]),
                    f"Selection replay diverged at event {row['sequence']}.")
            state.selected.append(case_id)
            current = {"seed":seed,"arm":arm,"logicalIndex":slot,"caseId":case_id,
                       "evidenceId":payload["evidenceId"],"entry":entry,
                       "category":category,"oracle":None,"attempts":[],"open":None}
            continue
        require(current is not None and all(current[k] == payload[k] for k in ("seed","arm","logicalIndex","caseId")),
                "Event does not match the active selection.")
        state = by_seed[current["seed"]][current["arm"]]
        entry = current["entry"]
        if kind in ("oracle", "oracle_rechecked"):
            recheck = kind == "oracle_rechecked"
            require((current["oracle"] is None or (combined and recheck and not current["attempts"]
                     and current["open"] is None and current["oracle"]["solverExpression"] == payload["solver"]["solverExpression"]
                     and current["prompt"] == payload["prompt"]))
                    and payload["prompt"]["promptSha256"] == entry["promptSha256"]
                    and payload["solver"]["verdict"] == entry["case"]["verdict"], "Oracle or prompt mismatch.")
            state.solver_invocations += 1
            current["oracle"] = payload["solver"]
            current["prompt"] = payload["prompt"]
        elif kind == "reserved":
            previous = current["attempts"]
            expected_kind = "transport_retry" if previous else "initial"
            require(current["oracle"] is not None and current["open"] is None and state.remaining > 0
                    and len(previous) < 2 and payload["kind"] == expected_kind
                    and payload["physicalIndex"] == state.charges + 1, "Invalid physical reservation.")
            if previous:
                require(previous[0]["status"] in {"timeout","transport_error"}, "Invalid retry.")
                state.retries[current["caseId"]] += 1
            state.charges += 1
            state.remaining -= 1
            current["open"] = payload
        elif kind == "attempt_finished":
            reservation = current["open"]
            attempt = payload["attempt"]
            require(reservation is not None and payload["physicalIndex"] == reservation["physicalIndex"]
                    and attempt["attemptKind"] == reservation["kind"]
                    and attempt["attemptIndex"] == len(current["attempts"]) + 1, "Unmatched attempt response.")
            current["attempts"].append(attempt)
            current["open"] = None
        elif kind == "case_finished":
            raw = RawEvidenceRecord.model_validate(payload["raw"])
            decision = AdaptiveDecisionRecord.model_validate(payload["decision"])
            require(current["open"] is None and current["attempts"] and raw.data_partition == "discovery"
                    and raw.case_id == decision.case_id == current["caseId"]
                    and decision.arm_id == current["arm"] and decision.run_id == str(current["seed"])
                    and decision.attempt_index == current["logicalIndex"]
                    and raw.evidence_id == decision.evidence_id == current["evidenceId"]
                    and raw.attempt_count == len(current["attempts"])
                    and json.loads(raw.raw_model_attempts_json) == current["attempts"]
                    and raw.prompt_sha256 == entry["promptSha256"]
                    and json.loads(raw.raw_solver_result_json) == current["oracle"]
                    and raw.formal_verdict == decision.formal_verdict
                    and raw.mutation_category == current["category"].value
                    and raw.evaluation_outcome == decision.evaluation_outcome,
                    "Scored evidence differs from the recorded attempt or decision.")
            if raw.response_parse_status == "parsed":
                require(parse_model_response(raw.raw_model_response_text).verdict == raw.parsed_model_verdict,
                        "Stored response no longer parses to the recorded verdict.")
            # The original scheduler interpolates the Enum; the offline reducer uses its wire value.
            signature = reasoning_signature(raw.formal_verdict, EvaluationOutcome(raw.evaluation_outcome),
                                            raw.reasoning_failure_class)
            is_new = signature is not None and signature not in state.seen_signatures
            require(decision.failure_signature == signature and decision.is_new_failure_signature == is_new,
                    "Adaptive reward or novelty history differs.")
            if signature is not None:
                state.seen_signatures.add(signature)
            if current["arm"] == "adaptive":
                state.selector.record(current["category"], is_break=signature is not None,
                                      failure_signature=signature, physical_attempts=raw.attempt_count)
            records.append(raw)
            decisions.append(decision)
            current = None
        else:
            raise ValueError(f"Unknown journal event: {kind}")

    require(terminal is not None and (combined or terminal.get("status") == "partial"),
            "This recovery audit requires a terminal partial run.")
    pending = None
    if current is not None:
        clean = current["oracle"] is not None and current["open"] is None and not current["attempts"]
        require(combined or clean,
                "Last selection may already have been dispatched. Manual reconciliation is required.")
        if clean:
            arm = by_seed[current["seed"]][current["arm"]]
            pending = {k:current[k] for k in ("seed","arm","logicalIndex","caseId","evidenceId")}
            pending.update(physicalIndex=arm.charges+1,promptSha256=current["entry"]["promptSha256"])
    turns_after_pending = next(schedule, None)

    metrics = []
    checkpoint = {}
    for seed, arms in by_seed.items():
        for arm, state in arms.items():
            metric = derive_adaptive_metrics(records, decisions, arm_id=arm, run_id=str(seed))
            derived = metric.model_dump(mode="json", by_alias=True)
            expected = next(m for m in terminal["armMetrics"] if m["runId"] == str(seed) and m["armId"] == arm)
            require(derived == expected and (combined or metric.attempts == state.charges),
                    "Replayed metrics or budget differ from the terminal journal.")
            signatures = Counter(d.failure_signature for d in decisions
                                 if d.run_id == str(seed) and d.arm_id == arm and d.failure_signature)
            metrics.append({"seed":seed, **derived, "signatureCounts":dict(signatures)})
            # Inspect the pinned implementation's exact Random state without consuming it.
            selector = state.selector
            rng_state = selector._rng.getstate()
            checkpoint[f"{seed}/{arm}"] = {
                "charges":state.charges,"remainingPhysicalAttempts":state.remaining,
                "retryCounts":dict(state.retries),"solverInvocations":state.solver_invocations,
                "selectedCaseIds":state.selected,
                "remainingCandidateIdsByCategory":{c.value:[item["case"]["caseId"] for item in bucket]
                                                   for c,bucket in state.pools.items()},
                "rngState":rng_state,"seenSignatures":sorted(state.seen_signatures),
                "adaptiveCategoryState":([item.model_dump(mode="json",by_alias=True) for item in selector.effectiveness()]
                                         if isinstance(selector, AdaptiveMutationSelector) else None),
            }
    require(sum(item["charges"] for item in checkpoint.values()) == terminal["totalAttemptCount"],
            "Physical charges do not reconcile.")
    report = {
        "kind":"offline_recovery_audit_only","manifestSha256":digest,
        "sourceDatasetManifestSha256":manifest["sourceManifestSha256"],
        "terminalStatus":terminal["status"],"eventsVerified":len(events),
        "chargedPhysicalAttempts":terminal["totalAttemptCount"],
        "remainingPhysicalAttempts":sum(item["remainingPhysicalAttempts"] for item in checkpoint.values()),
        "pendingUndispatched":pending,"nextArmAfterPending":turns_after_pending,
        "perSeedMetrics":metrics,"armCheckpoints":checkpoint,
    }
    return Recovered(report, by_seed, current, chain([turns_after_pending], schedule) if turns_after_pending else iter(()))


def replay(events: list[dict], manifest_bytes: bytes) -> dict:
    return restore(events, manifest_bytes).report


def audit(journal: Path, manifest: Path) -> dict:
    def digest(path):
        return hashlib.sha256(path.read_bytes()).hexdigest()

    before = digest(journal)
    with closing(sqlite3.connect(journal.resolve().as_uri() + "?mode=ro", uri=True)) as connection:
        require(connection.execute("PRAGMA quick_check").fetchone() == ("ok",), "SQLite integrity check failed.")
    report = replay(read_comparison_journal(journal), manifest.read_bytes())
    require(before == digest(journal), "Evidence changed during replay.")
    return {**report,"parentJournalSha256":before}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("journal", type=Path)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("output", type=Path, help="New derived JSON file; must not exist.")
    args = parser.parse_args()
    report = audit(args.journal, args.manifest)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("x", encoding="utf-8") as output:
        json.dump(report, output, indent=2, allow_nan=False)
        output.write("\n")
