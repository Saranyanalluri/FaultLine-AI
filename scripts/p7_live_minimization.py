"""Prepare, verify or run an explicitly approved discovery-only minimization batch."""

import argparse
from collections import Counter
from contextlib import closing
from itertools import combinations
import json
import math
from pathlib import Path
import sqlite3
import statistics
import time
from urllib.request import urlopen

import httpx

import p6_final_recovery as p6
from p6_recovery_driver import MemoryGuard, Stop, dump, sha
from p6_recovery_audit import ROOT, require

from faultline_backend.adaptive import _utc_now_iso
from faultline_backend.adaptive_journal import ComparisonJournal, canonical_bytes, read_comparison_journal
from faultline_backend.adaptive_run import MAX_USED_RAM, MIN_AVAILABLE_RAM, POLICY, _candidate_record, _presentation_args
from faultline_backend.budget import AttemptBudget
from faultline_backend.dataset import GeneratedCaseRecord, policy_sha256_value
from faultline_backend.evidence import RawEvidenceRecord
from faultline_backend.minimizer import (
    MinimizerConfig, Predicate, Strategy, Variant, _reduce, allowed_edits, apply_edits, source_verdict,
)
from faultline_backend.ollama_adapter import OllamaInferenceSettings, OllamaProviderAdapter
from faultline_backend.oracle import verify_policy
from faultline_backend.pilot import ResourceSampler, SystemResourceProbe, summarize_resources
from faultline_backend.presentation import scored_prompt

FINAL_P6_JOURNAL = "07a9362cc4f15787e87f5c859469b5594fea6bcb08c773acf10c67efe5562e37"
FINAL_P6_MANIFEST = "eaa30db2a5630f3f2d286960fe83d7e3539c66f08eea8abba6421f6ea36f508a"
ATTEMPTS_PER_SOURCE = 5
SOLVER_CALLS_PER_SOURCE = 5
SOLVER_TIMEOUT_MS = 1000
PREFLIGHT_SAMPLES = p6.PREFLIGHT_SAMPLES


def default_inputs():
    root = ROOT / "adaptive-results"
    return (root / "proposals" / p6.PARENT_MANIFEST / "p6-proposed-manifest.json",
            root / p6.PARENT_MANIFEST / "evidence.sqlite",
            root / "continuations" / p6.PARENT_JOURNAL / "evidence.sqlite",
            p6.child_location(root / "final-continuations"))


def load_sources(original, parent, previous, final):
    require(sha(final.read_bytes()) == FINAL_P6_JOURNAL, "Final P6 journal digest differs.")
    for path in (parent, previous, final):
        with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
            require(db.execute("PRAGMA quick_check").fetchall() == [("ok",)], "P6 SQLite integrity check failed.")
    data, prefix, restored, earlier = p6.load_prefix(original, parent, previous)
    recovery = p6.manifest_bytes(data, prefix, restored)
    report = p6.reconcile_child(data, prefix, earlier, recovery, final)
    require(report["status"] == "complete" and report["combinedCharges"] == 240
            and report["manifestSha256"] == FINAL_P6_MANIFEST, "P6 matched-budget experiment is incomplete.")
    rows = prefix + read_comparison_journal(final)[1:-1]
    require(sha(final.read_bytes()) == FINAL_P6_JOURNAL, "Final P6 journal changed during replay.")
    manifest = json.loads(data)
    return manifest, rows


def config_for(case_id):
    return MinimizerConfig(source_case_id=case_id, predicate_id=Predicate.EXACT, strategy_id=Strategy.DELTA,
                           max_target_model_calls=ATTEMPTS_PER_SOURCE, max_solver_calls=SOLVER_CALLS_PER_SOURCE,
                           solver_timeout_ms=SOLVER_TIMEOUT_MS, preserve_known_conflicts=True)


def select_sources(manifest, rows):
    entries = {entry["case"]["caseId"]: entry
               for bucket in manifest["candidatesBySeed"].values() for entry in bucket}
    observed, selected, ids = set(), {}, set()
    for row in rows:
        if row["kind"] != "case_finished":
            continue
        payload = row["payload"]
        signature = payload["decision"]["failureSignature"]
        if signature is None:
            continue
        key = (payload["seed"], signature)
        observed.add(key)
        if key in selected or payload["caseId"] in ids:
            continue
        candidate = GeneratedCaseRecord.model_validate(entries[payload["caseId"]]["case"])
        if any(_presentation_args(candidate).values()):
            continue
        variant = Variant(POLICY, _candidate_record(candidate), tuple(candidate.distractors))
        config = config_for(candidate.case_id)
        if not allowed_edits(variant, config):
            continue
        raw = RawEvidenceRecord.model_validate(payload["raw"])
        ids.add(payload["caseId"])
        selected[key] = (payload, raw, variant, config)
    signatures = {signature for _, signature in observed}
    require(len(signatures) == 3 and set(selected) == {
        (seed, signature) for seed in manifest["protocol"]["runSeeds"] for signature in signatures
    }, "The P7 source pool does not cover all three signatures in all seeds.")
    return [selected[key] for key in sorted(selected)]


def semantic_matrix(raw, variant, config):
    prompt = scored_prompt(variant.policy, variant.record, variant.distractors)
    budget = AttemptBudget(max_target_model_calls=0, max_solver_invocations=1)
    _, source_oracle = source_verdict(variant, raw, config, prompt, budget)
    edits = allowed_edits(variant, config)
    verify_count = 2 ** len(edits)
    require(verify_count + 1 <= config.max_target_model_calls and verify_count + 1 <= config.max_solver_calls,
            "Source has more edit combinations than the approved pilot caps.")
    matrix = {}
    for n in range(len(edits) + 1):
        for group in combinations(edits, n):
            item = apply_edits(variant, group) if group else variant
            compiled = scored_prompt(item.policy, item.record, item.distractors)
            oracle = verify_policy(item.policy, item.record.applicant_case, timeout_ms=config.solver_timeout_ms) if group else source_oracle
            require(oracle.status == "verdict", "A planned case could not be verified with Z3.")
            require(compiled.prompt_sha256 not in matrix, "Two planned edits rendered the same scored prompt.")
            matrix[compiled.prompt_sha256] = {
                "policySha256": policy_sha256_value(item.policy), "verdict": oracle.verdict,
                "solverExpressionSha256": sha(oracle.solver_expression.encode("utf-8")),
                "edits": [{"action": edit.kind, "key": edit.key} for edit in group],
            }
    return matrix


def prepare(*inputs):
    original, rows = load_sources(*inputs)
    selected = select_sources(original, rows)
    jobs = []
    for payload, raw, variant, config in selected:
        jobs.append({
            "sourceCaseId": raw.case_id, "sourceEvidenceId": raw.evidence_id,
            "seed": payload["seed"], "sourceArm": payload["arm"],
            "signature": payload["decision"]["failureSignature"], "sourceRawSha256": sha(canonical_bytes(dump(raw))),
            "sourcePromptSha256": raw.prompt_sha256, "config": dump(config),
            "semanticMatrix": semantic_matrix(raw, variant, config),
        })
    latency = sorted(row["payload"]["attempt"]["latencyMs"] for row in rows if row["kind"] == "attempt_finished"
                     and row["payload"]["attempt"]["latencyMs"] is not None)
    max_requests = len(jobs) * ATTEMPTS_PER_SOURCE
    plausible_requests = sum(len(job["semanticMatrix"]) for job in jobs)
    cap_ms = max_requests * latency[math.ceil(.95 * len(latency)) - 1]
    plan = {
        "schemaVersion": "p7-discovery-minimization-v1", "partition": "discovery",
        "p6ManifestSha256": p6.PARENT_MANIFEST, "p6FinalRecoveryManifestSha256": FINAL_P6_MANIFEST,
        "p6JournalSha256": [p6.PARENT_JOURNAL, p6.PREVIOUS_JOURNAL, FINAL_P6_JOURNAL],
        "sourceDatasetManifestSha256": original["sourceManifestSha256"],
        "baseline": original["protocol"]["baseline"], "policySha256": policy_sha256_value(POLICY),
        "implementationSha256": {
            "p7Driver": sha(Path(__file__).read_bytes()),
            "minimizer": sha((ROOT / "backend/src/faultline_backend/minimizer/__init__.py").read_bytes()),
        },
        "selectionRule": "p7-first-eligible-per-seed-and-signature-v1",
        "jobs": jobs, "maxPhysicalAttempts": max_requests, "maxSolverInvocations": len(jobs) * SOLVER_CALLS_PER_SOURCE,
        "retryPolicy": {"sameSourceMaxRetries": 1, "httpStatuses": [429, 503], "connectionNotEstablished": True},
        "ram": {"usedCeilingBytes": MAX_USED_RAM, "availableFloorBytes": MIN_AVAILABLE_RAM,
                "monitorIntervalSeconds": p6.SAMPLE_SECONDS, "loadedPreflightSamples": PREFLIGHT_SAMPLES,
                "requiredGpuRamBytes": 0, "concurrency": 1},
        "runtimeEstimate": {"p6MeasuredSamples": len(latency), "p6MedianMs": statistics.median(latency),
                            "p6P95Ms": latency[math.ceil(.95 * len(latency)) - 1],
                            "sourceAndDistinctCandidatesNoRetries": plausible_requests,
                            "sourceAndDistinctCandidatesAtMedianMs": plausible_requests * statistics.median(latency),
                            "fullPhysicalCapAtP95Ms": cap_ms},
    }
    return canonical_bytes(plan), selected


def loaded_cpu_profile(settings, model, transport):
    if transport is None:
        with urlopen(settings.endpoint_url + "/api/ps", timeout=settings.connect_timeout_seconds) as response:
            loaded = json.load(response)["models"]
    else:
        with httpx.Client(transport=transport, base_url=settings.endpoint_url) as client:
            response = client.get("/api/ps")
            response.raise_for_status()
            loaded = response.json()["models"]
    require(len(loaded) == 1 and loaded[0]["name"] == model.model_id and loaded[0]["digest"] == model.digest
            and loaded[0].get("context_length") == settings.num_ctx and loaded[0].get("size_vram") == 0,
            "The exact pinned model must already be resident on CPU with the approved context.")


def execute(inputs, approved_bytes, *, approved_sha256, approval_reference, output_root,
            mock_transport=None, probe=None):
    require(approval_reference and approval_reference.strip() and sha(approved_bytes) == approved_sha256,
            "Exact manifest approval is required.")
    require(mock_transport is None or isinstance(mock_transport, httpx.MockTransport), "Test transport must be a mock.")
    require(mock_transport is not None or probe is None, "Live execution requires the system RAM probe.")
    rebuilt, sources = prepare(*inputs)
    require(rebuilt == approved_bytes, "Approved inputs, source evidence or implementation changed.")
    manifest = json.loads(approved_bytes)
    baseline = manifest["baseline"]
    settings = OllamaInferenceSettings.model_validate(baseline["inferenceSettings"])
    adapter = OllamaProviderAdapter(inference_settings=settings, transport=mock_transport)
    path = output_root / approved_sha256 / "evidence.sqlite"
    journal = ComparisonJournal(path, ())
    journal.begin(manifest, {"manifestSha256": approved_sha256, "reference": approval_reference,
                             "executionMode": "mock" if mock_transport is not None else "live"}, approved_sha256)
    reserved = 0
    reason, resources = None, None
    with (path.parent / "resources.jsonl").open("x", encoding="utf-8") as stream:
        guard = MemoryGuard(probe or SystemResourceProbe().sample, stream)
        sampler = ResourceSampler(interval_seconds=p6.SAMPLE_SECONDS, probe=guard.sample)
        started = False
        try:
            guard.require_safe()
            model = adapter.resolve_exact_model(baseline["modelId"], models=adapter.discover_models())
            require((model.model_id, model.digest) == (baseline["modelId"], baseline["expectedModelDigest"]),
                    "Installed model identity differs from the approved baseline.")
            loaded_cpu_profile(settings, model, mock_transport)
            for n in range(PREFLIGHT_SAMPLES):
                if n:
                    time.sleep(p6.SAMPLE_SECONDS)
                guard.require_safe()
            loaded_cpu_profile(settings, model, mock_transport)
            journal.append("model_qualified", {"at": _utc_now_iso(), "model": dump(model)})
            guard.phase = "run"
            sampler.start()
            started = True
            for index, (job, (_, raw, variant, config)) in enumerate(zip(manifest["jobs"], sources, strict=True), start=1):
                local_count = 0
                verified_trials = {}
                guard.require_safe()
                journal.append("job_started", {"job": index, "sourceEvidenceId": raw.evidence_id})

                def record(kind, payload):
                    nonlocal reserved, local_count
                    if kind == "oracle":
                        expected = job["semanticMatrix"].get(payload["promptSha256"])
                        solver = payload["solver"]
                        if solver["status"] == "verdict":
                            if (expected is None or solver["verdict"] != expected["verdict"]
                                    or sha(solver["solverExpression"].encode("utf-8")) != expected["solverExpressionSha256"]):
                                raise Stop("Candidate semantics differ from the approved matrix.")
                            verified_trials[payload["trialId"]] = payload["promptSha256"]
                    if kind == "reserved":
                        guard.require_safe()
                        if (payload["trialId"] not in verified_trials or payload["physicalIndex"] != local_count + 1
                                or local_count >= ATTEMPTS_PER_SOURCE or reserved >= manifest["maxPhysicalAttempts"]):
                            raise Stop("An oracle check or physical attempt budget did not reconcile.")
                        journal.append(kind, {"job": index, **payload})
                        local_count += 1
                        reserved += 1
                        return
                    journal.append(kind, {"job": index, **payload})
                    if kind == "scored" and payload["uncertainDelivery"]:
                        raise Stop("Possible in-flight delivery. Dispatch stopped.")

                reduction = _reduce(
                    variant, raw, config, adapter=adapter, model=model, illustrative=mock_transport is not None,
                    minimization_id=f"p7-{index:02d}", recorded_at_iso=_utc_now_iso(), record_event=record,
                )
                require(reduction.record["totalTargetModelCalls"] == local_count, "Job physical count differs.")
                journal.append("job_finished", {"job": index, "result": reduction.record})
            guard.require_safe()
            loaded_cpu_profile(settings, model, mock_transport)
        except (Exception, KeyboardInterrupt) as exc:
            reason = str(exc) if isinstance(exc, (Stop, ValueError)) else type(exc).__name__
        finally:
            if started:
                resources = dump(summarize_resources(sampler.stop()))
            if guard.breach:
                reason = reason or "RAM safety limit breached."
    journal.append("run_finished", {"at": _utc_now_iso(), "reason": reason, "resourceSummary": resources})
    return reconcile(path)


def reconcile(path):
    rows = read_comparison_journal(path)
    header = rows[0]["payload"]
    seen, answered = {}, set()
    verified, trial_counts = {}, Counter()
    jobs = {}
    counts = Counter()
    for row in rows[1:]:
        payload = row["payload"]
        if row["kind"] == "oracle" and payload["solver"]["status"] == "verdict":
            verified[(payload["job"], payload["trialId"])] = payload
        elif row["kind"] in {"reserved", "attempt_finished"}:
            job = payload["job"]
            key = (job, payload["physicalIndex"])
            trial = (payload["trialId"], payload["evidenceId"])
            if row["kind"] == "reserved":
                counts[job] += 1
                trial_key = (job, trial[0])
                trial_counts[trial_key] += 1
                oracle = verified.get(trial_key)
                require(1 <= job <= len(header["manifest"]["jobs"]) and key not in seen
                        and key[1] == counts[job] <= ATTEMPTS_PER_SOURCE and oracle is not None
                        and oracle["evidenceId"] == trial[1] and trial_counts[trial_key] in (1, 2)
                        and payload["attemptKind"] == ("initial" if trial_counts[trial_key] == 1 else "transport_retry"),
                        "Duplicate, unverified or excess physical attempt.")
                seen[key] = (*trial, payload["attemptKind"])
            else:
                require(key not in answered and seen.get(key) == (*trial, payload["response"]["attemptKind"]),
                        "Response has no matching physical reservation.")
                answered.add(key)
        elif row["kind"] == "scored":
            raw = RawEvidenceRecord.model_validate(payload["raw"])
            trial = (payload["job"], payload["trialId"])
            require(raw.evidence_id == payload["evidenceId"] and raw.attempt_count == trial_counts[trial],
                    "Raw evidence differs from trial attempt reservations.")
        elif row["kind"] == "job_finished":
            job = payload["job"]
            require(job not in jobs and counts[job] == payload["result"]["totalTargetModelCalls"],
                    "Completed job accounting differs.")
            jobs[job] = payload["result"]
    outstanding = sorted(set(seen) - answered)
    require(len(seen) <= header["manifest"]["maxPhysicalAttempts"], "Total physical charge exceeds approval.")
    final = rows[-1]["payload"] if rows[-1]["kind"] == "run_finished" else {"reason": "No terminal run event."}
    return {"status": "complete" if not final["reason"] and not outstanding and len(jobs) == len(header["manifest"]["jobs"]) else "partial",
            "executionMode": header["approval"]["executionMode"], "reason": final["reason"],
            "physicalAttempts": len(seen), "unmatchedReservations": outstanding, "jobs": jobs,
            "resourceSummary": final.get("resourceSummary")}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("prepare", "run", "reconcile"))
    parser.add_argument("--manifest", type=Path)
    parser.add_argument("--journal", type=Path)
    parser.add_argument("--approve-sha256")
    parser.add_argument("--approval-reference")
    args = parser.parse_args()
    if args.action == "prepare" and args.manifest:
        data, _ = prepare(*default_inputs())
        args.manifest.parent.mkdir(parents=True, exist_ok=True)
        with args.manifest.open("xb") as stream:
            stream.write(data)
        print(sha(data))
    elif args.action == "reconcile" and args.journal:
        print(json.dumps(reconcile(args.journal), indent=2))
    elif args.action == "run" and args.manifest and args.approve_sha256 and args.approval_reference:
        print(json.dumps(execute(default_inputs(), args.manifest.read_bytes(), approved_sha256=args.approve_sha256,
                                 approval_reference=args.approval_reference, output_root=ROOT / "minimizer-results/runs"), indent=2))
    else:
        parser.error("prepare requires --manifest, reconcile requires --journal, and run requires --manifest, "
                     "--approve-sha256 and --approval-reference")


if __name__ == "__main__":
    main()
