"""Prepare or reconcile the last P6 segment, or run it with separate exact approval."""

import argparse
from collections import Counter
from copy import deepcopy
import json
from pathlib import Path
import time

from p6_recovery_driver import (
    MemoryGuard, PARENT_JOURNAL, PARENT_MANIFEST, PREFLIGHT_SAMPLES, SAMPLE_SECONDS,
    Stop, dump, load_parent, sha,
)
from p6_recovery_audit import ROOT, require, restore

from faultline_backend.adaptive import AdaptiveComparisonProtocol, AdaptiveDecisionRecord, derive_adaptive_metrics, _utc_now_iso
from faultline_backend.adaptive_journal import ComparisonJournal, canonical_bytes, read_comparison_journal, unmatched_reservations
from faultline_backend.adaptive_run import (
    MAX_USED_RAM, MIN_AVAILABLE_RAM, POLICY, _candidate_record, _presentation_args,
    _retry_eligible, failure_signature_for_evaluation,
)
from faultline_backend.budget import AttemptBudget
from faultline_backend.dataset import GeneratedCaseRecord
from faultline_backend.evaluation import evaluate_case
from faultline_backend.evidence import EvidenceStore, RawEvidenceRecord
from faultline_backend.ollama_adapter import OllamaProviderAdapter
from faultline_backend.pilot import ResourceSampler, SystemResourceProbe, summarize_resources

PREVIOUS_JOURNAL = "3dcf400eff2ac9202c6b809ae2fe561bb920bb6e8e2be25584b8d2a38f3741cf"
PREVIOUS_MANIFEST = "e0681d21ae254e7b0d4f31dbd00cc9e0842029ef54627ed25156e82b28abd03a"
REMAINING = {(13, "adaptive"): 10, (13, "random"): 11}
TOTAL_REMAINING = sum(REMAINING.values())
PREFIX_CHARGES = 219


def slot(payload):
    return payload["seed"], payload["arm"], payload["physicalIndex"]


def verify_prefix(rows, manifest_bytes):
    """Validate one combined event stream without writing to any segment."""
    raw, decisions, reservations = [], [], []
    for row in rows:
        payload = row["payload"]
        if row["kind"] == "case_finished":
            raw.append(RawEvidenceRecord.model_validate(payload["raw"]))
            decisions.append(AdaptiveDecisionRecord.model_validate(payload["decision"]))
        elif row["kind"] == "reserved":
            reservations.append(payload)
    require(len({slot(item) for item in reservations}) == len(reservations), "Duplicate physical reservation.")
    require(len({item.evidence_id for item in raw}) == len(raw), "Duplicate logical evidence ID.")
    protocol = json.loads(manifest_bytes)["protocol"]
    metrics = [dump(derive_adaptive_metrics(raw, decisions, arm_id=arm, run_id=str(seed)))
               for seed in protocol["runSeeds"] for arm in protocol["arms"]]
    terminal = {"sequence": len(rows) + 1, "kind": "run_finished",
                "payload": {"status": "partial", "armMetrics": metrics, "totalAttemptCount": len(reservations)}}
    return restore([*rows, terminal], manifest_bytes, combined=True), reservations


def load_prefix(original, parent, previous):
    data, parent_rows, _ = load_parent(parent, original)
    require(sha(previous.read_bytes()) == PREVIOUS_JOURNAL, "Prior continuation journal digest differs.")
    rows = read_comparison_journal(previous)
    require(sha(previous.read_bytes()) == PREVIOUS_JOURNAL, "Prior continuation changed during replay.")
    require(rows[0]["payload"]["manifestSha256"] == PREVIOUS_MANIFEST
            and rows[-1]["kind"] == "segment_stopped" and rows[-1]["payload"]["reason"],
            "Prior continuation is missing its approved header or interruption.")
    combined = parent_rows[:-1] + rows[1:-1]
    restored, reservations = verify_prefix(combined, data)
    remaining = {(seed, name): arm.remaining for seed, arms in restored.arms.items()
                 for name, arm in arms.items() if arm.remaining}
    require(remaining == REMAINING and len(reservations) == PREFIX_CHARGES
            and restored.current is None and not unmatched_reservations(combined)
            and sum(row["attempts"] for row in restored.report["perSeedMetrics"]) == PREFIX_CHARGES,
            "Previous experiment prefix is not fully settled with exactly 21 attempts remaining.")
    return data, combined, restored, reservations


def select(state):
    category = state.selector.select([key for key, bucket in state.pools.items() if bucket])
    entry = state.pools[category].pop()
    case_id = entry["case"]["caseId"]
    require(case_id not in state.selected, "A previously selected case cannot be selected again in this arm.")
    state.selected.append(case_id)
    return category, entry, case_id


def manifest_bytes(data, rows, restored):
    seed, arm = restored.report["nextArmAfterPending"]
    state = deepcopy(restored.arms[seed][arm])
    category, entry, case_id = select(state)
    manifest = json.loads(data)
    return canonical_bytes({
        "schemaVersion": "p6-final-continuation-v1",
        "parentManifestSha256": PARENT_MANIFEST, "parentJournalSha256": PARENT_JOURNAL,
        "previousManifestSha256": PREVIOUS_MANIFEST, "previousJournalSha256": PREVIOUS_JOURNAL,
        "prefixFinalEvidenceEventSha256": sha(canonical_bytes(rows[-1])),
        "replayedStateSha256": sha(canonical_bytes(restored.report)),
        "implementationSha256": {name: sha(Path(__file__).with_name(name).read_bytes()) for name in (
            "p6_final_recovery.py", "p6_recovery_driver.py", "p6_recovery_audit.py")},
        "sourceDatasetManifestSha256": manifest["sourceManifestSha256"],
        "baseline": manifest["protocol"]["baseline"],
        "nextSelection": {"seed": seed, "arm": arm, "logicalIndex": len(state.selected),
                          "physicalIndex": state.charges + 1, "caseId": case_id,
                          "promptSha256": entry["promptSha256"], "category": category.value},
        "remainingBySeedArm": {f"{seed}/{name}": cap for (seed, name), cap in REMAINING.items()},
        "prefixPhysicalAttempts": PREFIX_CHARGES, "remainingPhysicalAttempts": TOTAL_REMAINING,
        "expectedCombinedPhysicalAttempts": PREFIX_CHARGES + TOTAL_REMAINING,
        "ram": {"usedCeilingBytes": MAX_USED_RAM, "availableFloorBytes": MIN_AVAILABLE_RAM,
                "sampleSeconds": SAMPLE_SECONDS, "preflightSamples": PREFLIGHT_SAMPLES},
    })


def prepare(original, parent, previous):
    data, rows, restored, _ = load_prefix(original, parent, previous)
    return manifest_bytes(data, rows, restored)


def child_location(root):
    return root / PREVIOUS_JOURNAL / "evidence.sqlite"


def reconcile(original, parent, previous, child):
    data, prefix, restored, earlier = load_prefix(original, parent, previous)
    return reconcile_child(data, prefix, earlier, manifest_bytes(data, prefix, restored), child)


def reconcile_child(data, prefix, earlier, expected_manifest, child):
    before = sha(child.read_bytes())
    rows = read_comparison_journal(child)
    require(sha(child.read_bytes()) == before, "Final journal changed during reconciliation.")
    require(rows and canonical_bytes(rows[0]["payload"]["manifest"]) == expected_manifest,
            "Final journal does not link to the approved prefix and implementation.")
    body = rows[1:]
    terminal = [row for row in body if row["kind"] == "segment_stopped"]
    require(not terminal or terminal == body[-1:], "Invalid final segment termination.")
    require(all(row["kind"] in {"model_resolved", "selected", "oracle", "reserved", "attempt_finished",
                               "case_finished", "model_rechecked", "segment_stopped"} for row in body),
            "Unexpected event type in final segment.")
    combined = prefix + (body[:-1] if terminal else body)
    restored, reservations = verify_prefix(combined, data)
    added = reservations[len(earlier):]
    counts = Counter((item["seed"], item["arm"]) for item in added)
    require(all(pair in REMAINING and count <= REMAINING[pair] for pair, count in counts.items()),
            "Final segment exceeded its approved budgets.")
    pending = unmatched_reservations(combined)
    reason = terminal[0]["payload"]["reason"] if terminal else "No final segment terminal record."
    combined_metrics = restored.report["perSeedMetrics"]
    complete = (bool(terminal) and reason is None and counts == REMAINING and not pending
                and sum(row["attempts"] for row in combined_metrics) == len(reservations)
                and body[-2]["kind"] == "model_rechecked")
    return {
        "status": "complete" if complete else "partial", "reason": reason,
        "manifestSha256": sha(expected_manifest), "parentJournalSha256": PARENT_JOURNAL,
        "previousJournalSha256": PREVIOUS_JOURNAL, "finalJournalSha256": before,
        "finalCharges": len(added), "combinedCharges": len(reservations),
        "unmatchedReservations": pending, "combinedArmMetrics": combined_metrics,
        "resourceSummary": terminal[0]["payload"]["resourceSummary"] if terminal else None,
    }


def execute(original, parent, previous, approved_bytes, *, approved_sha256, approval_reference,
            output_root, adapter=None, resource_probe=None, secret_values=()):
    require(approval_reference and approval_reference.strip() and sha(approved_bytes) == approved_sha256,
            "Separate approval of the exact final recovery manifest is required.")
    data, rows, restored, earlier = load_prefix(original, parent, previous)
    require(manifest_bytes(data, rows, restored) == approved_bytes, "Final recovery inputs or implementation changed.")
    protocol = AdaptiveComparisonProtocol.model_validate(json.loads(data)["protocol"])
    settings = protocol.baseline.inference_settings
    resolved = adapter if adapter is not None else OllamaProviderAdapter(inference_settings=settings)
    require(resolved.endpoint_url == settings.endpoint_url, "Endpoint differs from the approved baseline.")
    path = child_location(output_root)
    journal = ComparisonJournal(path, tuple(secret_values))
    journal.begin(json.loads(approved_bytes), {"manifestSha256": approved_sha256, "reference": approval_reference},
                  approved_sha256)

    def check_model():
        exact = resolved.resolve_exact_model(protocol.baseline.model_id, models=resolved.discover_models())
        require(exact.model_id == protocol.baseline.model_id
                and exact.digest == protocol.baseline.expected_model_digest, "Exact model identity differs.")
        return exact

    reason, resources = None, None
    with (path.parent / "resources.jsonl").open("x", encoding="utf-8") as output:
        guard = MemoryGuard(resource_probe or SystemResourceProbe().sample, output)
        sampler = ResourceSampler(interval_seconds=SAMPLE_SECONDS, probe=guard.sample)
        started = False
        try:
            for index in range(PREFLIGHT_SAMPLES):
                if index:
                    time.sleep(SAMPLE_SECONDS)
                guard.require_safe()
            guard.phase = "run"
            sampler.start()
            started = True
            model = check_model()
            journal.append("model_resolved", dump(model))
            dispatch(restored, earlier, protocol, resolved, model, guard, journal)
            guard.require_safe()
            journal.append("model_rechecked", dump(check_model()))
        except (Exception, KeyboardInterrupt) as exc:
            reason = str(exc) if isinstance(exc, (Stop, ValueError)) else type(exc).__name__
        finally:
            if started:
                resources = dump(summarize_resources(sampler.stop()))
            if guard.breach:
                reason = reason or "A RAM safety measurement stopped the final segment."
    journal.append("segment_stopped", {"at": _utc_now_iso(), "reason": reason, "resourceSummary": resources})
    return reconcile_child(data, rows, earlier, approved_bytes, path)


def dispatch(restored, earlier, protocol, adapter, model, guard, journal):
    charged = {slot(payload) for payload in earlier}
    counts = Counter()
    budgets = {}
    for pair, cap in REMAINING.items():
        seed, arm = pair
        state = restored.arms[seed][arm]
        budgets[pair] = AttemptBudget(max_target_model_calls=cap, max_solver_invocations=cap)
        require(state.remaining == cap, "Replayed arm budget differs.")
    for seed, arm in restored.turns:
        guard.require_safe()
        pair = (seed, arm)
        state = restored.arms[seed][arm]
        budget = budgets[pair]
        category, entry, case_id = select(state)
        logical = len(state.selected)
        context = {"seed": seed, "arm": arm, "logicalIndex": logical, "caseId": case_id}
        evidence_id = f"ev-{seed}-{arm}-{logical}"
        journal.append("selected", {**context, "category": category.value, "evidenceId": evidence_id})
        case = GeneratedCaseRecord.model_validate(entry["case"])

        def verify(prompt, oracle):
            require(prompt.prompt_sha256 == entry["promptSha256"] and oracle.status == "verdict"
                    and oracle.verdict == case.verdict, "Prompt or Z3 verification differs.")
            journal.append("oracle", {**context, "prompt": dump(prompt), "solver": dump(oracle)})

        def reserve(kind):
            guard.require_safe()
            physical = state.charges + 1
            key = (seed, arm, physical)
            require(state.remaining > 0 and key not in charged and budget.target_model_calls == counts[pair] + 1
                    and counts[pair] < REMAINING[pair], "Duplicate reservation or exhausted arm budget.")
            journal.append("reserved", {**context, "kind": kind, "physicalIndex": physical})
            charged.add(key)
            counts[pair] += 1
            state.charges += 1
            state.remaining -= 1

        def persist(attempt):
            journal.append("attempt_finished", {**context, "physicalIndex": state.charges, "attempt": dump(attempt)})

        uncertain = False

        def retry(call):
            nonlocal uncertain
            uncertain = call.http_status_code is None and not call.connection_not_established
            return _retry_eligible(call)

        raw = EvidenceStore()
        evaluation = evaluate_case(
            POLICY, _candidate_record(case), experiment_id=protocol.protocol_id, mutation_category=category.value,
            adapter=adapter, model=model, budget=budget, inference_settings=protocol.baseline.inference_settings,
            distractors=case.distractors, evidence_store=raw, evidence_id=evidence_id, on_oracle=verify,
            before_attempt=reserve, on_attempt=persist, retry_eligible=retry, **_presentation_args(case),
        )
        last = evaluation.model_attempts[-1]
        if last.status.value in {"timeout", "transport_error"} and last.http_status_code is None:
            uncertain |= evaluation.transport_retry_used
        signature = failure_signature_for_evaluation(evaluation)
        is_new = signature is not None and signature not in state.seen_signatures
        if signature is not None:
            state.seen_signatures.add(signature)
        if arm == "adaptive":
            state.selector.record(category, is_break=signature is not None, failure_signature=signature,
                                  physical_attempts=evaluation.attempt_count)
        decision = AdaptiveDecisionRecord(
            run_id=str(seed), arm_id=arm, attempt_index=logical, mutation_category=category,
            selection_reason="ucb" if arm == "adaptive" else "uniform_available_category",
            case_id=case_id, canonical_case_hash=entry["contentSha256"], evidence_id=evidence_id,
            formal_verdict=evaluation.formal_verdict, evaluation_outcome=evaluation.evaluation_outcome,
            failure_signature=signature, is_new_failure_signature=is_new, recorded_at_iso=evaluation.recorded_at_iso,
        )
        evidence = raw.get(evidence_id).model_copy(update={"data_partition": "discovery"})
        journal.append("case_finished", {**context, "decision": dump(decision), "raw": dump(evidence)})
        if uncertain:
            raise Stop("Delivery may remain in progress. Dispatch stopped.")
    require(counts == REMAINING, "Final segment did not meet all physical caps.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("prepare", "reconcile", "run"))
    for name in ("original", "parent", "previous", "manifest"):
        parser.add_argument(f"--{name}", type=Path, required=name != "manifest")
    parser.add_argument("--approve-sha256")
    parser.add_argument("--approval-reference")
    args = parser.parse_args()
    root = ROOT / "adaptive-results" / "final-continuations"
    inputs = (args.original, args.parent, args.previous)
    if args.action == "prepare":
        if args.manifest is None:
            parser.error("prepare requires --manifest pointing to a new file")
        data = prepare(*inputs)
        args.manifest.parent.mkdir(parents=True, exist_ok=True)
        with args.manifest.open("xb") as output:
            output.write(data)
        print(sha(data))
    elif args.action == "reconcile":
        print(json.dumps(reconcile(*inputs, child_location(root)), indent=2))
    else:
        if not all((args.manifest, args.approve_sha256, args.approval_reference)):
            parser.error("run requires the manifest and separate exact approval")
        result = execute(*inputs, args.manifest.read_bytes(), approved_sha256=args.approve_sha256,
                         approval_reference=args.approval_reference, output_root=root)
        print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
