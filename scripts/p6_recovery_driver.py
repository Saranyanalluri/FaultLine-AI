"""Prepare, verify, or manually execute the P6 continuation for the preserved parent run."""

import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
from threading import Lock
import time

from p6_recovery_audit import ROOT, require, restore

from faultline_backend.adaptive import (
    AdaptiveComparisonProtocol, AdaptiveDecisionRecord, derive_adaptive_metrics, _utc_now_iso,
)
from faultline_backend.adaptive_journal import ComparisonJournal, canonical_bytes, read_comparison_journal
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

PARENT_MANIFEST = "54dad2567cd1d764fdb4ea543f8ec2913fdcb2f92f0b5ebe84e5fde9ec584495"
PARENT_JOURNAL = "9804432ac8193833980dc2e5acf68c9e5419b50ad95abe21fae5c59999404291"
ATTEMPTS = {"11/adaptive":0,"11/random":0,"12/adaptive":30,"12/random":30,"13/adaptive":40,"13/random":40}
PREFLIGHT_SAMPLES = 11
SAMPLE_SECONDS = 0.5


def sha(data):
    return hashlib.sha256(data).hexdigest()


def dump(model):
    return model.model_dump(mode="json", by_alias=True)


def load_parent(journal, manifest):
    data = manifest.read_bytes()
    require(sha(data) == PARENT_MANIFEST and sha(journal.read_bytes()) == PARENT_JOURNAL,
            "The parent files are not the audited P6 artifacts.")
    rows = read_comparison_journal(journal)
    restored = restore(rows, data)
    require(sha(journal.read_bytes()) == PARENT_JOURNAL, "Parent journal changed while reading.")
    return data, rows, restored


def recovery_manifest(journal, manifest):
    data, rows, restored = load_parent(journal, manifest)
    original = json.loads(data)
    pending = restored.report["pendingUndispatched"]
    remaining = {key:item["remainingPhysicalAttempts"] for key,item in restored.report["armCheckpoints"].items()}
    require(remaining == ATTEMPTS and restored.report["chargedPhysicalAttempts"] == 100
            and restored.report["remainingPhysicalAttempts"] == 140, "Unexpected parent budget.")
    require((pending["seed"],pending["arm"],pending["logicalIndex"],pending["physicalIndex"])
            == (12,"random",11,11), "Unexpected pending turn.")
    return canonical_bytes({
        "schemaVersion":"p6-continuation-v1",
        "parentManifestSha256": PARENT_MANIFEST, "parentJournalSha256":PARENT_JOURNAL,
        "sourceDatasetManifestSha256":original["sourceManifestSha256"],
        "parentTerminalEventSha256":sha(canonical_bytes(rows[-1])),
        "replayedStateSha256":sha(canonical_bytes(restored.report)),
        "implementationSha256":{name:sha(Path(__file__).with_name(name).read_bytes())
                                for name in ("p6_recovery_driver.py","p6_recovery_audit.py")},
        "pendingUndispatched":pending,"remainingBySeedArm":remaining,"remainingPhysicalAttempts":140,
        "expectedCombinedPhysicalAttempts":240,"baseline":original["protocol"]["baseline"],
        "ram":{"usedCeilingBytes":MAX_USED_RAM,"availableFloorBytes":MIN_AVAILABLE_RAM,
               "sampleSeconds":SAMPLE_SECONDS,"preflightSamples":PREFLIGHT_SAMPLES},
    })


class Stop(RuntimeError):
    """Stop further dispatch and preserve the child journal."""


class MemoryGuard:
    def __init__(self, probe, output):
        self.probe, self.output = probe, output
        self.lock = Lock()
        self.breach = False
        self.phase = "preflight"

    def sample(self):
        with self.lock:
            try:
                cpu, used, available, total = self.probe()
            except Exception:
                cpu, used, available, total = (None,)*4
            self.breach |= (used is None or available is None
                            or used > MAX_USED_RAM or available < MIN_AVAILABLE_RAM)
            self.output.write(json.dumps({"at":_utc_now_iso(),"phase":self.phase,"cpuPercent":cpu,
                              "usedRamBytes":used,"availableRamBytes":available,
                              "totalRamBytes":total,"stopLatched":self.breach}) + "\n")
            self.output.flush()
            return cpu, used, available, total

    def require_safe(self):
        self.sample()
        if self.breach:
            raise Stop("RAM limit exceeded or a RAM measurement was unavailable.")


def child_location(root):
    # One production child location per parent, independent of the approved recovery digest.
    return root / PARENT_JOURNAL / "evidence.sqlite"


def execute(parent, original, recovery_bytes, *, approved_sha256, approval_reference,
            output_root, adapter=None, resource_probe=None, secret_values=()):
    require(bool(approval_reference and approval_reference.strip())
            and sha(recovery_bytes) == approved_sha256, "Separate approval of the exact recovery SHA-256 is required.")
    require(recovery_manifest(parent, original) == recovery_bytes, "Recovery inputs or source hashes changed.")
    manifest_bytes, events, restored = load_parent(parent, original)
    manifest = json.loads(manifest_bytes)
    recovery = json.loads(recovery_bytes)
    protocol = AdaptiveComparisonProtocol.model_validate(manifest["protocol"])
    settings = protocol.baseline.inference_settings
    child_path = child_location(output_root)
    journal = ComparisonJournal(child_path, tuple(secret_values))
    journal.begin(recovery, {"manifestSha256":approved_sha256,"reference":approval_reference}, approved_sha256)

    budgets = {}
    for seed, arms in restored.arms.items():
        for name, state in arms.items():
            budget = AttemptBudget(max_target_model_calls=protocol.attempts_per_arm,
                       max_solver_invocations=len(manifest["candidatesBySeed"][str(seed)]))
            budget.target_model_calls = state.charges
            budget.target_retry_calls = sum(state.retries.values())
            budget._transport_retries_by_case = dict(state.retries)
            budget.solver_invocations = state.solver_invocations
            budgets[(seed,name)] = budget

    # The reservation set is seeded with the parent so even a programming error cannot resend a slot.
    charged = {(p["seed"],p["arm"],p["physicalIndex"])
               for row in events if row["kind"] == "reserved" for p in [row["payload"]]}
    completed_ids = {row["payload"]["raw"]["evidenceId"] for row in events if row["kind"] == "case_finished"}
    pending = restored.current
    reason = None
    resources = None
    resolved = adapter if adapter is not None else OllamaProviderAdapter(inference_settings=settings)
    require(resolved.endpoint_url == settings.endpoint_url, "Endpoint differs from the approved baseline.")

    with (child_path.parent/"resources.jsonl").open("x",encoding="utf-8") as output:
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

            def check_model():
                exact = resolved.resolve_exact_model(protocol.baseline.model_id, models=resolved.discover_models())
                require(exact.model_id == protocol.baseline.model_id
                        and exact.digest == protocol.baseline.expected_model_digest, "Exact model ID or digest differs.")
                return exact

            exact = check_model()
            journal.append("model_resolved", dump(exact))
            consumed = 0
            while pending is not None or (turn := next(restored.turns, None)) is not None:
                guard.require_safe()
                existing = pending is not None
                if existing:
                    case_info, pending = pending, None
                    seed, arm = case_info["seed"],case_info["arm"]
                    state = restored.arms[seed][arm]
                else:
                    seed, arm = turn
                    state = restored.arms[seed][arm]
                    category = state.selector.select([key for key,bucket in state.pools.items() if bucket])
                    entry = state.pools[category].pop()
                    case_id = entry["case"]["caseId"]
                    require(case_id not in state.selected, "A previously selected case cannot be selected again in this arm.")
                    state.selected.append(case_id)
                    logical = len(state.selected)
                    case_info = {"seed":seed,"arm":arm,"logicalIndex":logical,"caseId":case_id,
                                 "evidenceId":f"ev-{seed}-{arm}-{logical}","entry":entry,"category":category}
                context = {key:case_info[key] for key in ("seed","arm","logicalIndex","caseId")}
                evidence_id = case_info["evidenceId"]
                require(evidence_id not in completed_ids, "A completed logical request cannot be dispatched again.")
                entry = case_info["entry"]
                category = case_info["category"]
                case = GeneratedCaseRecord.model_validate(entry["case"])
                budget = budgets[(seed,arm)]
                if not existing:
                    journal.append("selected", {**context,"category":category.value,"evidenceId":evidence_id})

                def preserve_oracle(prompt, oracle):
                    p, z = dump(prompt), dump(oracle)
                    if (prompt.prompt_sha256 != entry["promptSha256"] or
                            oracle.status != "verdict" or oracle.verdict != case.verdict):
                        raise Stop("Prompt or Z3 verification differs from the approved case.")
                    if existing:
                        require(p == case_info["prompt"] and
                                z["solverExpression"] == case_info["oracle"]["solverExpression"],
                                "The pending prompt or exact Z3 queries changed.")
                    journal.append("oracle_rechecked" if existing else "oracle",
                                   {**context,"prompt":p,"solver":z})

                def reserve(kind):
                    nonlocal consumed
                    guard.require_safe()
                    physical = budget.target_model_calls
                    key = (seed,arm,physical)
                    require(physical == state.charges+1 and state.remaining > 0
                            and key not in charged and consumed < 140, "Duplicate reservation or exhausted cap.")
                    journal.append("reserved",{**context,"kind":kind,"physicalIndex":physical})
                    charged.add(key)
                    state.charges += 1
                    state.remaining -= 1
                    consumed += 1

                def persist_attempt(attempt):
                    journal.append("attempt_finished",{**context,"physicalIndex":state.charges,
                                                         "attempt":dump(attempt)})

                uncertain = False

                def should_retry(call):
                    nonlocal uncertain
                    uncertain = call.http_status_code is None and not call.connection_not_established
                    return _retry_eligible(call)

                raw = EvidenceStore()
                evaluation = evaluate_case(
                    POLICY, _candidate_record(case), experiment_id=protocol.protocol_id,
                    mutation_category=category.value, adapter=resolved, model=exact, budget=budget,
                    inference_settings=settings, distractors=case.distractors, evidence_store=raw,
                    evidence_id=evidence_id,on_oracle=preserve_oracle,before_attempt=reserve,
                    on_attempt=persist_attempt,retry_eligible=should_retry,**_presentation_args(case),
                )
                last = evaluation.model_attempts[-1]
                if last.status.value in {"timeout","transport_error"} and last.http_status_code is None:
                    uncertain |= evaluation.transport_retry_used
                signature = failure_signature_for_evaluation(evaluation)
                is_new = signature is not None and signature not in state.seen_signatures
                if signature:
                    state.seen_signatures.add(signature)
                if arm == "adaptive":
                    state.selector.record(category,is_break=signature is not None,
                                          failure_signature=signature,physical_attempts=evaluation.attempt_count)
                decision = AdaptiveDecisionRecord(
                    run_id=str(seed),arm_id=arm,attempt_index=context["logicalIndex"],mutation_category=category,
                    selection_reason="ucb" if arm == "adaptive" else "uniform_available_category",
                    case_id=context["caseId"],canonical_case_hash=entry["contentSha256"],evidence_id=evidence_id,
                    formal_verdict=evaluation.formal_verdict,evaluation_outcome=evaluation.evaluation_outcome,
                    failure_signature=signature,is_new_failure_signature=is_new,recorded_at_iso=_utc_now_iso(),
                )
                evidence = raw.get(evidence_id).model_copy(update={"data_partition":"discovery"})
                journal.append("case_finished",{**context,"decision":dump(decision),"raw":dump(evidence)})
                completed_ids.add(evidence_id)
                if uncertain:
                    raise Stop("Delivery may remain in progress. Dispatch stopped.")
            require(consumed == 140 and all(not arm.remaining for arms in restored.arms.values() for arm in arms.values()),
                    "Continuation did not reach all approved physical caps.")
            guard.require_safe()
            journal.append("model_rechecked",dump(check_model()))
        except (Exception, KeyboardInterrupt) as exc:
            reason = str(exc) if isinstance(exc,(Stop, ValueError)) else type(exc).__name__
        finally:
            if started:
                resources = dump(summarize_resources(sampler.stop()))
            if guard.breach:
                reason = reason or "A RAM safety measurement stopped the continuation."
    journal.append("segment_stopped",{"at":_utc_now_iso(),"reason":reason,"resourceSummary":resources})
    return reconcile(parent,original,child_path)


def reconcile(parent, original, child):
    parent_bytes, parent_rows, parent_state = load_parent(parent,original)
    child_rows = read_comparison_journal(child)
    require(bool(child_rows), "Missing continuation header.")
    header = child_rows[0]["payload"]
    require(canonical_bytes(header["manifest"]) == recovery_manifest(parent,original),
            "Child manifest differs from the verified parent or recovery source.")
    body = child_rows[1:]
    stop_events = [row for row in body if row["kind"] == "segment_stopped"]
    require(not stop_events or (len(stop_events)==1 and body[-1] == stop_events[0]),
            "Invalid continuation terminal event.")
    additions = body[:-1] if stop_events else body
    rechecks = [row for row in additions if row["kind"] == "oracle_rechecked"]
    pending = parent_state.report["pendingUndispatched"]
    require(len(rechecks) <= 1 and all(
        all(row["payload"][k] == pending[k] for k in ("seed","arm","logicalIndex","caseId")) for row in rechecks),
        "An oracle recheck cannot replace another selection.")
    physical = [row["payload"] for row in additions if row["kind"]=="reserved"]
    if physical:
        require(len(rechecks) == 1 and rechecks[0]["sequence"] < next(
            row["sequence"] for row in additions if row["kind"] == "reserved")
            and all(physical[0][k] == pending[k] for k in
            ("seed","arm","logicalIndex","physicalIndex","caseId")), "The pending request was not dispatched first.")
    rows = parent_rows[:-1] + additions
    combined_attempts = [row["payload"] for row in rows if row["kind"]=="reserved"]
    ids = [(p["seed"],p["arm"],p["physicalIndex"]) for p in combined_attempts]
    require(len(set(ids)) == len(ids), "Duplicate physical attempt IDs across parent and continuation.")
    raw = [RawEvidenceRecord.model_validate(row["payload"]["raw"]) for row in rows if row["kind"] == "case_finished"]
    decisions = [AdaptiveDecisionRecord.model_validate(row["payload"]["decision"]) for row in rows if row["kind"] == "case_finished"]
    manifest = json.loads(parent_bytes)
    metrics = [dump(derive_adaptive_metrics(raw,decisions,arm_id=arm,run_id=str(seed)))
               for seed in manifest["protocol"]["runSeeds"] for arm in manifest["protocol"]["arms"]]
    stopped = stop_events[0]["payload"] if stop_events else {"reason":"No continuation terminal record."}
    counts = Counter((a["seed"],a["arm"]) for a in physical)
    complete = (not stopped["reason"] and bool(stop_events) and len(combined_attempts)==240
                and sum(item["attempts"] for item in metrics)==240
                and all(item["attempts"]==40 for item in metrics)
                and all(counts[(int(key.split("/")[0]),key.split("/")[1])]==cap for key,cap in ATTEMPTS.items()))
    terminal = {"sequence":len(rows)+1,"kind":"run_finished",
                "payload":{"status":"complete" if complete else "partial","armMetrics":metrics,
                           "totalAttemptCount":len(combined_attempts)}}
    validated = restore([*rows,terminal],parent_bytes,combined=True)
    receipts = {(row["payload"]["seed"],row["payload"]["arm"],row["payload"]["physicalIndex"])
                for row in additions if row["kind"] == "attempt_finished"}
    return {
        "status":terminal["payload"]["status"],"reason":stopped["reason"],
        "recoveryManifestSha256":header["manifestSha256"],"parentJournalSha256":PARENT_JOURNAL,
        "continuationJournalSha256":sha(child.read_bytes()),
        "continuationCharges":len(physical),"combinedCharges":len(combined_attempts),
        "unmatchedContinuationReservations":[p for p in physical if (p["seed"],p["arm"],p["physicalIndex"]) not in receipts],
        "combinedArmMetrics":validated.report["perSeedMetrics"],
        "continuationResourceSummary":stopped.get("resourceSummary"),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action",choices=("prepare","run","reconcile"))
    parser.add_argument("--parent",type=Path,required=True)
    parser.add_argument("--original",type=Path,required=True)
    parser.add_argument("--manifest",type=Path)
    parser.add_argument("--approve-sha256")
    parser.add_argument("--approval-reference")
    args = parser.parse_args()
    root = ROOT / "adaptive-results" / "continuations"
    if args.action == "prepare":
        data = recovery_manifest(args.parent,args.original)
        if args.manifest is None:
            parser.error("prepare requires --manifest pointing to a new file")
        args.manifest.parent.mkdir(parents=True,exist_ok=True)
        with args.manifest.open("xb") as output:
            output.write(data)
        print(sha(data))
        return
    if args.action == "reconcile":
        print(json.dumps(reconcile(args.parent,args.original,child_location(root)),indent=2))
        return
    if not all((args.manifest,args.approve_sha256,args.approval_reference)):
        parser.error("run requires a prepared manifest, explicit --approve-sha256, and --approval-reference")
    result = execute(args.parent,args.original,args.manifest.read_bytes(),approved_sha256=args.approve_sha256,
                     approval_reference=args.approval_reference,output_root=root)
    print(json.dumps(result,indent=2))


if __name__ == "__main__":
    main()
