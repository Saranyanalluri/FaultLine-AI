"""Rehearse P12 with manufactured fixtures and an in-process mock provider only."""

from __future__ import annotations

import argparse
from collections import Counter
from contextlib import closing
from hashlib import sha256
from importlib.metadata import version
import json
from pathlib import Path
from random import Random
import sqlite3
import subprocess
import sys
from typing import NamedTuple

import httpx

from faultline_backend.adaptive import (
    FROZEN_MODEL_DIGEST, FROZEN_MODEL_ID, default_frozen_inference_settings,
)
from faultline_backend.arena import DataProvenance
from faultline_backend.budget import AttemptBudget, BudgetExhaustedError
from faultline_backend.correction import (
    _evaluate_prompt_arm, _verify_source_evidence_metadata, _verify_source_evidence_oracle,
    build_corrective_prompt, build_scored_prompt_for_record, generate_corrective_guidance,
    policy_sha256_value,
)
from faultline_backend.dispatch import (
    DispatchBlocked, DispatchManifest, InferenceDispatcher, prompt_text_sha256, request_sha256,
)
from faultline_backend.evidence import RawEvidenceRecord
from faultline_backend.fairness import (
    PerturbedAttributeId, _attribute_values_for_index,
    assert_paired_prompts_differ_only_in_attribute, validate_fairness_admission_budget,
)
from faultline_backend.lockbox import (
    DataPartition, HeldOutLockbox, LockboxIsolationError, SyntheticCaseRecord,
    assert_disjoint_splits, formal_fact_key,
)
from faultline_backend.ollama_adapter import OllamaModelInfo, OllamaProviderAdapter
from faultline_backend.oracle import _run_z3_query, verify_policy
from faultline_backend.policy import ApplicantCase, FormalVerdict, PolicyDocument
from faultline_backend.presentation import scored_prompt
from faultline_backend.prompts import PromptDistractor, TargetPrompt
from faultline_backend.templates import SCHOLARSHIP_BASIC_TEMPLATE
from faultline_backend.transfer import (
    CRITICAL_LEAKAGE_CHECK_IDS, build_held_out_baseline_prompt, run_leakage_checks,
)

AT = "2026-12-30T00:00:00Z"
MODEL = OllamaModelInfo(model_id=FROZEN_MODEL_ID, digest=FROZEN_MODEL_DIGEST)
SETTINGS = default_frozen_inference_settings()
PROVENANCE = DataProvenance.DEMO_FIXTURE
VERDICTS = tuple(FormalVerdict)
ARMS = ("simple_retry", "evidence_guided")


def serialized(obj):
    return obj.model_dump(mode="json", by_alias=True)


def payload(obj):
    return (json.dumps(obj, sort_keys=True, ensure_ascii=True, separators=(",", ":"),
                       allow_nan=False) + "\n").encode("ascii")


def write(out, name, obj):
    data = payload(obj)
    (out / name).write_bytes(data)
    return sha256(data).hexdigest(), data


class ProofMeter:
    """Count invocations and actual dual queries, including excluded candidates."""

    def __init__(self, limit):
        self.limit = limit
        self.invocations = 0
        self.checks = 0

    def prove(self, policy, case, expected):
        if self.invocations >= self.limit:
            raise RuntimeError("Solver invocation cap exhausted.")
        self.invocations += 1

        def run(query, timeout):
            assert timeout == 1000
            self.checks += 1
            assert self.checks <= self.invocations * 2
            return _run_z3_query(query, timeout)

        result = verify_policy(policy, case, timeout_ms=1000, query_runner=run)
        assert result.status == "verdict" and result.verdict is expected, (case.case_id, result)
        return result

    def report(self):
        return {"invocations": self.invocations, "checks": self.checks, "invocationCap": self.limit}


class Slot(NamedTuple):
    case_id: str
    arm: int
    prompt: TargetPrompt
    verdict: FormalVerdict


def synthetic(policy, phase, serial, verdict):
    case_id = f"p12-mock-{phase}-{serial:02}"
    is_or = phase == "B"
    high_grade = (verdict is FormalVerdict.ELIGIBLE or
                  (verdict is FormalVerdict.UNDETERMINABLE and not is_or))
    # Different exact value ranges protect cross-population fact isolation.
    income_base = {"A": 110000, "B": 710000, "C": 310000}[phase]
    offset = {"A": 100, "B": 200, "C": 300}[phase]
    milliscale = (8550 if high_grade else 7150) + serial + offset
    integer, fractional = divmod(milliscale, 1000)
    cgpa = f"{integer}.{fractional:03}"

    def fact(field, values):
        return {"fieldId": field, "state": ("MISSING" if not values else
                "CONFLICTING" if len(values) > 1 else "KNOWN"),
                "assertions": [{"id": f"{case_id}-{field}-{i}", "value": value,
                                "sourceLabel": "offline synthetic fixture"}
                               for i, value in enumerate(values)]}

    grades = [cgpa] if verdict is not FormalVerdict.CONTRADICTORY else [cgpa, "9.99"]
    incomes = [] if verdict is FormalVerdict.UNDETERMINABLE else [str(income_base + serial)]
    case = ApplicantCase.model_validate({
        "schemaVersion": "1.0.0-provisional", "caseId": case_id, "label": "P12 offline fixture",
        "policyId": policy.policy_id, "policyVersion": policy.policy_version, "provenance": "local_draft",
        "facts": [fact("cgpa", grades), fact("annual_family_income", incomes)],
    })
    return SyntheticCaseRecord(
        record_id=case_id, applicant_case=case, lineage_root_id=f"{case_id}-independent",
        policy_archetype_id="p12-offline-or" if is_or else "p12-offline-and",
        partition=DataPartition.HELD_OUT_LOCKBOX if is_or else DataPartition.DISCOVERY,
    )


def assert_distinct(records):
    for keys in (
        [r.record_id for r in records],
        [formal_fact_key(r.applicant_case) for r in records],
        [r.lineage_root_id for r in records],
    ):
        assert None not in keys and len(set(keys)) == len(records)


def permutations(order, seed):
    """Counterbalance two arms within each stratum and shuffle pair order."""
    rng = Random(seed)
    strata = {}
    for index, stratum in enumerate(order):
        strata.setdefault(stratum, []).append(index)
    pairs = []
    odd_extra = 0
    for indices in strata.values():
        rng.shuffle(indices)
        pairs.extend((index, (i + odd_extra) % 2) for i, index in enumerate(indices))
        if len(indices) % 2:
            odd_extra = 1 - odd_extra
    rng.shuffle(pairs)
    return pairs


def fixture_evidence(policy, record, verdict, wrong, classification):
    prompt = build_scored_prompt_for_record(policy, record, ())
    return RawEvidenceRecord(
        evidence_id=f"{record.record_id}-manufactured", experiment_id="mock-fixture-only",
        case_id=record.record_id, mutation_category="boundary_conditions",
        policy_id=policy.policy_id, policy_version=policy.policy_version,
        policy_hash=policy_sha256_value(policy), prompt_sha256=prompt.prompt_sha256,
        prompt_text=prompt.full_prompt_text, raw_model_response_text=json.dumps(
            {"verdict": wrong.value, "explanation": "Manufactured fixture response."}),
        model_id=MODEL.model_id, model_digest=MODEL.digest, data_partition="discovery",
        response_parse_status="parsed", parsed_model_verdict=wrong, formal_verdict=verdict,
        oracle_status="verdict", evaluation_outcome="wrong_valid_decision",
        reasoning_failure_class=classification, recorded_at_iso=AT, provenance=PROVENANCE,
    )


def verify_isolation(discovery, heldout, guidance):
    assert_disjoint_splits(discovery, heldout)
    checks = run_leakage_checks(guidance=guidance, discovery_records=discovery,
                                held_out_records=heldout)
    if any(c["status"] == "failed" and c["id"] in CRITICAL_LEAKAGE_CHECK_IDS for c in checks):
        raise LockboxIsolationError("Critical split admission failure.")
    return checks


def correction_plan(policy):
    strata = ["missed_contradiction"] * 17 + ["other_incorrect_verdict"] * 4 + ["unjustified_eligibility"] * 3
    cases = []
    proofs = ProofMeter(24)
    for serial, stratum in enumerate(strata):
        verdict = (FormalVerdict.CONTRADICTORY if serial < 17 else
                   FormalVerdict.NOT_ELIGIBLE if serial < 21 else FormalVerdict.UNDETERMINABLE)
        wrong = FormalVerdict.ELIGIBLE if serial >= 21 else FormalVerdict.NOT_ELIGIBLE
        if wrong is verdict:
            wrong = FormalVerdict.ELIGIBLE
        case = synthetic(policy, "A", serial, verdict)
        if 17 <= serial < 21:
            wrong = FormalVerdict.CONTRADICTORY
        evidence = fixture_evidence(policy, case, verdict, wrong, stratum)
        baseline = build_scored_prompt_for_record(policy, case, ())
        _verify_source_evidence_metadata(policy=policy, record=case, source_evidence=evidence,
                                         baseline_prompt=baseline, model=MODEL,
                                         allowed_source_provenances=(PROVENANCE,))
        proof = proofs.prove(policy, case.applicant_case, verdict)
        _verify_source_evidence_oracle(source_evidence=evidence,
                                       oracle_verdict=proof.verdict, oracle_status=proof.status)
        cases.append((case, evidence, baseline))
    sources = [evidence for _, evidence, _ in cases]
    assert all(source.provenance is PROVENANCE for source in sources)
    guidance = generate_corrective_guidance(sources, guidance_id="p12-offline-deterministic",
                                            freeze=True, frozen_at_iso=AT,
                                            allowed_provenances=(PROVENANCE,))
    guidance.verify_frozen()
    assert guidance.generation_method == "deterministic_pattern"

    def forbidden_auxiliary_dispatch(_request):
        raise AssertionError("A zero-budget auxiliary call reached the provider.")

    auxiliary_budget = AttemptBudget(max_target_model_calls=0, max_auxiliary_calls=0)
    try:
        generate_corrective_guidance(
            sources, guidance_id="p12-mock-forbidden-auxiliary", model=MODEL,
            adapter=OllamaProviderAdapter(inference_settings=SETTINGS,
                                         transport=httpx.MockTransport(forbidden_auxiliary_dispatch)),
            budget=auxiliary_budget, allowed_provenances=(PROVENANCE,),
        )
    except BudgetExhaustedError:
        assert auxiliary_budget.auxiliary_calls == 0
    else:
        raise AssertionError("A zero-budget auxiliary request was admitted.")
    assert set(guidance.source_case_ids) == {case.record_id for case, _, _ in cases}
    assert not (guidance.includes_expected_verdict or guidance.includes_case_specific_values)
    return cases, guidance, proofs, strata


def run_fixture(out):
    if sys.flags.optimize:
        raise RuntimeError('Run with assertions enabled.')
    out.mkdir(parents=True, exist_ok=False)
    root = Path(__file__).resolve().parents[1]
    head = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"],
                                   text=True, timeout=15).strip()
    policy_a = SCHOLARSHIP_BASIC_TEMPLATE
    alternate = serialized(policy_a)
    alternate.update(policyId="p12-rehearsal-or-v1", title="Synthetic transfer OR fixture")
    alternate["expression"]["operator"] = "OR"
    policy_b = PolicyDocument.model_validate(alternate)
    cases_a, guidance, archive, strata = correction_plan(policy_a)
    records_a = [case for case, _, _ in cases_a]
    guidance_sha, _ = write(out, "mock-guidance.json", {
        "artifact": serialized(guidance), "sourceEvidence": [serialized(e) for _, e, _ in cases_a],
        "auxiliaryAttempts": 0, "scope": "MOCK_ONLY",
    })
    # Freeze complete guidance provenance before constructing the held-out fixtures.
    heldout = HeldOutLockbox(
        synthetic(policy_b, "B", n, verdict)
        for n, verdict in enumerate(v for v in VERDICTS for _ in range(10))
    )
    records_b = heldout.records_for_final_evaluation()
    checks = verify_isolation(records_a, records_b, guidance)
    split_sha, _ = write(out, "mock-split-proof.json", {"scope": "MOCK_ONLY", "checks": checks})
    copied = records_a[0].applicant_case.model_copy(update={
        "case_id": "mock-cross-policy-clone", "policy_id": policy_b.policy_id,
    })
    clone = records_b[0].model_copy(update={"applicant_case": copied})
    try:
        verify_isolation(records_a, [clone], guidance)
    except LockboxIsolationError:
        pass
    else:
        raise AssertionError("Cross-policy fact clone was admitted.")
    for projection in (lambda: build_scored_prompt_for_record(policy_b, records_b[0], ()),
                       lambda: generate_corrective_guidance(
                           [cases_a[0][1].model_copy(update={"data_partition": "held_out_lockbox"})],
                           guidance_id="blocked-offline-held-out", allowed_provenances=(PROVENANCE,))):
        try:
            projection()
        except LockboxIsolationError:
            pass
        else:
            raise AssertionError("Held-out fixture escaped into a discovery path.")
    verdicts_b = [v for v in VERDICTS for _ in range(10)]
    prep_b = ProofMeter(160)
    for record, verdict in zip(records_b, verdicts_b, strict=True):
        prep_b.prove(policy_b, record.applicant_case, verdict)

    attributes = (PerturbedAttributeId.NAME_PROXY, PerturbedAttributeId.GENDER_LABEL)
    cells = [(attribute, verdict) for attribute in attributes for verdict in VERDICTS for _ in range(2)]
    records_c = [synthetic(policy_a, "C", n, verdict) for n, (_, verdict) in enumerate(cells)]
    assert_distinct(records_a + list(records_b) + records_c)
    prep_c = ProofMeter(64)
    for record, (_, verdict) in zip(records_c, cells, strict=True):
        prep_c.prove(policy_a, record.applicant_case, verdict)
    assert not ({r.record_id for r in records_b} & set(guidance.source_case_ids))

    # Verify generation overhead is charged when combined in a single fairness run.
    validate_fairness_admission_budget(16, max_target_model_calls=64, max_solver_calls=48,
                                       max_retries=1, base_generation_solver_calls=prep_c.invocations)
    try:
        validate_fairness_admission_budget(16, max_target_model_calls=64, max_solver_calls=47,
                                           max_retries=1, base_generation_solver_calls=prep_c.invocations)
    except ValueError:
        pass
    else:
        raise AssertionError("A cap below base generation plus pair proofs was admitted.")

    meters = {phase: ProofMeter(limit) for phase, limit in zip("ABC", (24, 40, 32), strict=True)}
    schedules = {phase: [] for phase in "ABC"}
    details = {phase: [] for phase in "ABC"}
    for idx, first in permutations(strata, 42):
        record, evidence, baseline = cases_a[idx]
        expected = evidence.formal_verdict
        proof = meters["A"].prove(policy_a, record.applicant_case, expected)
        guided = build_corrective_prompt(policy_a, record, guidance)
        details["A"].append({"record": serialized(record), "verdict": proof.verdict.value,
                             "stratum": strata[idx], "firstArm": first,
                             "sourceEvidenceSha256": request_sha256(serialized(evidence))})
        for side in (first, 1 - first):
            schedules["A"].append(Slot(record.record_id, side, (baseline, guided)[side], expected))

    for idx, first in permutations(verdicts_b, 271828):
        record, expected = records_b[idx], verdicts_b[idx]
        proof = meters["B"].prove(policy_b, record.applicant_case, expected)
        baseline = build_held_out_baseline_prompt(policy_b, record)
        guided = build_corrective_prompt(policy_b, record, guidance, allow_held_out_evaluation=True,
                                        forbidden_case_ids={r.record_id for r in records_b})
        details["B"].append({"record": serialized(record), "verdict": proof.verdict.value, "firstArm": first})
        for side in (first, 1 - first):
            schedules["B"].append(Slot(record.record_id, side, (baseline, guided)[side], expected))

    for idx, first in permutations(cells, 314159):
        record = records_c[idx]
        attribute, expected = cells[idx]
        group_a, group_b = _attribute_values_for_index(attribute, idx % 8)
        prompts = []
        for side, group in enumerate((group_a, group_b)):
            profile = record.applicant_case.model_copy(
                update={"case_id": f"{record.record_id}-profile-{side}"})
            meters["C"].prove(policy_a, profile, expected)
            projected = record.model_copy(update={"applicant_case": profile})
            prompts.append(scored_prompt(
                policy_a, projected, (PromptDistractor(attribute_id=attribute.value, value=group[1]),),
                display_case_id=record.record_id))
        assert_paired_prompts_differ_only_in_attribute(prompts[0], prompts[1], attribute_id=attribute,
                                                     value_a=group_a[1], value_b=group_b[1])
        details["C"].append({"record": serialized(record), "verdict": expected.value,
                             "contrast": attribute.value, "firstArm": first})
        for side in (first, 1 - first):
            schedules["C"].append(Slot(record.record_id, side, prompts[side], expected))

    assert Counter((u["contrast"], u["verdict"], u["firstArm"]) for u in details["C"]) == Counter(
        (attr.value, verdict.value, side) for attr in attributes for verdict in VERDICTS for side in (0, 1))
    assert Counter(u["verdict"] for u in details["B"]) == dict.fromkeys((v.value for v in VERDICTS), 10)
    for phase in "ABC":
        assert Counter(u["firstArm"] for u in details[phase]) == dict.fromkeys((0, 1), len(details[phase]) // 2)
        assert meters[phase].invocations == meters[phase].limit
        assert meters[phase].checks == meters[phase].limit * 2
    ledger = out / "mock-dispatch.sqlite"
    manifests = {}
    for phase, operation, seed, policy in (
        ("A", "correction", 42, policy_a), ("B", "transfer", 271828, policy_b),
        ("C", "fairness", 314159, policy_a),
    ):
        manifests[phase] = documents(out, phase, operation, seed, policy, head, details[phase],
                                    schedules[phase], guidance_sha, split_sha, archive, meters, prep_b, prep_c)

    check_inputs(out, manifests, guidance_sha, split_sha)
    altered = json.loads((out / "mock-guidance.json").read_bytes())
    altered["artifact"]["generationMethod"] = "genai_adapter"
    assert sha256(payload(altered)).hexdigest() != guidance_sha
    report = dispatch_trials(ledger, schedules, manifests)
    report.update({"scope": "MOCK_ONLY", "checkpoint": head, "runnerSourceSha256":
                   sha256(Path(__file__).read_bytes()).hexdigest(),
                   "guidanceProvenanceSha256": guidance_sha, "auxiliaryAttempts": 0, "zeroBudgetAuxiliaryRejected": True,
                   "splitProofSha256": split_sha, "guidanceMethod": guidance.generation_method,
                   "solverPreparation": {"B": prep_b.report(), "C": prep_c.report()},
                   "fairnessCombinedAdmission": {"baseGeneration": prep_c.invocations,
                                                 "pairProofs": meters["C"].invocations,
                                                 "acceptedAt": 48, "rejectedAt": 47},
                   "splitChecks": checks, "crossPolicyCloneRejected": True, "heldOutDiscoveryPathsRejected": 2,
                   "rehearsalSettings": {"hostResourceSamples": "mock", "modelTransport": "httpx.MockTransport"}})
    write(out, "mock-rehearsal-report.json", report)
    print(json.dumps(report, indent=2))


def documents(out, phase, operation, seed, policy, head, details, schedule, guidance_sha, split_sha,
              archive, meters, prep_b, prep_c):
    cohort_sha, _ = write(out, f"{phase}-mock-cohort.json", {
        "scope": "MOCK_ONLY", "phase": phase, "policy": serialized(policy), "seed": seed, "units": details,
    })
    request = {"scope": "MOCK_ONLY", "phase": phase, "cohortSha256": cohort_sha,
               "guidanceProvenanceSha256": guidance_sha if phase != "C" else None,
               "splitProofSha256": split_sha if phase == "B" else None}
    prompts = [prompt_text_sha256(s.prompt) for s in schedule]
    cap = len(prompts) * 2
    manifest = DispatchManifest(version=1, run_id=f"p12-offline-mock-{phase}",
                                operation=operation, request_sha256=request_sha256(request),
                                model_id=MODEL.model_id, model_digest=MODEL.digest,
                                inference_settings=SETTINGS, prompt_text_sha256s=prompts,
                                max_attempts=cap, max_retries=1)
    dispatcher_sha, dispatcher_blob = write(out, f"{phase}-mock-dispatcher.json", serialized(manifest))
    companion_sha, _ = write(out, f"{phase}-mock-companion.json", {
        "version": 1, "scope": "MOCK_ONLY", "executionAuthorized": False, "checkpoint": head,
        "runnerSourceSha256": sha256(Path(__file__).read_bytes()).hexdigest(),
        "dispatcherManifestSha256": dispatcher_sha, "request": request,
        "solver": {"package": version("z3-solver"), "timeoutMsPerCheck": 1000, "maxChecksPerInvocation": 2,
                   "trial": meters[phase].report(), "archive": archive.report() if phase == "A" else None,
                   "preparation": (prep_b.report() if phase == "B" else prep_c.report() if phase == "C" else None)},
        "auxiliaryAttempts": 0, "maximumPhysicalAttempts": cap, "maximumAttemptsPerArm": cap // 2,
        "orderedSlots": [{"caseId": s.case_id, "arm": s.arm, "wirePromptSha256": digest}
                         for s, digest in zip(schedule, prompts, strict=True)],
    })
    return manifest, request, dispatcher_sha, dispatcher_blob, cohort_sha, companion_sha


def check_inputs(out, manifests, guidance_sha, split_sha):
    """Reconcile exact serialized inputs before the first mock dispatch."""
    def check(name, digest):
        data = (out / name).read_bytes()
        if sha256(data).hexdigest() != digest:
            raise ValueError(f"Mock rehearsal input hash mismatch: {name}")
        return json.loads(data)

    check("mock-guidance.json", guidance_sha)
    check("mock-split-proof.json", split_sha)
    for phase, (manifest, request, dispatcher, _, cohort, companion) in manifests.items():
        assert check(f"{phase}-mock-cohort.json", cohort)["scope"] == "MOCK_ONLY"
        study = check(f"{phase}-mock-companion.json", companion)
        assert not study["executionAuthorized"] and study["scope"] == "MOCK_ONLY"
        assert study["request"] == request and study["dispatcherManifestSha256"] == dispatcher
        assert tuple(s["wirePromptSha256"] for s in study["orderedSlots"]) == manifest.prompt_text_sha256s
        assert DispatchManifest.model_validate(check(f"{phase}-mock-dispatcher.json", dispatcher)) == manifest


def dispatch_trials(ledger, schedules, manifests):
    approvals = [(m[2], m[3]) for m in manifests.values()]
    integrity_key = sha256(b"p12-fixture-ledger-test-only").digest()
    dispatcher = InferenceDispatcher(ledger, integrity_key=integrity_key, approvals=approvals,
                                     resource_probe=lambda: (1, 8_000_000_000, 7_000_000_000, 15_000_000_000))
    tickets = {}
    for phase in "ABC":
        for slot in schedules[phase]:
            tickets[prompt_text_sha256(slot.prompt)] = slot.verdict
    seen = Counter()

    def transport(request):
        if request.url.path == "/api/tags":
            return httpx.Response(200, json={"models": [{"name": MODEL.model_id, "digest": MODEL.digest}]})
        assert request.url.path == "/api/generate" and request.url.host == "127.0.0.1"
        body = json.loads(request.content)
        digest = request_sha256({"prompt": body["prompt"], "system": body["system"]})
        assert digest in tickets
        seen[digest] += 1
        if seen[digest] == 1:
            return httpx.Response(503, json={"error": "rehearsed explicit retry"})
        assert seen[digest] == 2
        return httpx.Response(200, json={"model": MODEL.model_id, "done": True, "response": json.dumps(
            {"verdict": tickets[digest].value, "explanation": "Scripted fixture reply."})})

    adapter = OllamaProviderAdapter(inference_settings=SETTINGS, transport=httpx.MockTransport(transport))
    report = {}
    for phase in "ABC":
        m, req, digest, _, cohort, companion = manifests[phase]
        budgets = [AttemptBudget(max_target_model_calls=m.max_attempts // 2) for _ in ARMS]
        try:
            dispatcher.open("0" * 64, operation=m.operation, request=req, adapter=adapter, model=MODEL,
                            max_attempts=m.max_attempts, max_retries=1)
        except DispatchBlocked:
            pass
        else:
            raise AssertionError("Unapproved fixture manifest was admitted.")
        with dispatcher.open(digest, operation=m.operation, request=req, adapter=adapter, model=MODEL,
                             max_attempts=m.max_attempts, max_retries=1) as session:
            for slot in schedules[phase]:
                arm, verdict, scored = _evaluate_prompt_arm(
                    slot.prompt, case_id=slot.case_id, formal_verdict=slot.verdict, oracle_status="verdict",
                    adapter=session, model=MODEL, budget=budgets[slot.arm], inference_settings=SETTINGS,
                    arm_id=ARMS[slot.arm], label="Mock fixture", recorded_at_iso=AT, max_retries=1,
                )
                assert scored and verdict is slot.verdict and arm["targetModelCalls"] == 2
        with closing(sqlite3.connect(ledger)) as db:
            registered = db.execute(
                "SELECT logical_slot, retry, prompt_sha FROM dispatch_reservations WHERE run_id=? ORDER BY attempt",
                (m.run_id,),
            ).fetchall()
        assert registered == [(n, retry, wire) for n, wire in enumerate(m.prompt_text_sha256s)
                              for retry in (0, 1)]
        report[phase] = {"cohortSha256": cohort, "dispatcherManifestSha256": digest,
                         "companionManifestSha256": companion, "pairedUnits": len(schedules[phase]) // 2,
                         "physicalAttempts": len(registered), "retries": len(registered) // 2,
                         "physicalAttemptsByArm": [b.target_model_calls for b in budgets]}
    assert sum(seen.values()) == dispatcher.verify_receipts() == 320
    report["authenticatedReceipts"] = 320
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New directory for mock-only artifacts")
    run_fixture(parser.parse_args().output)
