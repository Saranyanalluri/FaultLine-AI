"""P8 unit and integration tests for correction and held-out transfer (mocked)."""

from __future__ import annotations

import json

import httpx
import pytest

from faultline_backend import (
    BASIC_SCHOLARSHIP_REFERENCE_CASES,
    RECRUITMENT_SCREENING_TEMPLATE,
    SCHOLARSHIP_BASIC_TEMPLATE,
    SCHOLARSHIP_CONDITIONAL_TEMPLATE,
)
from faultline_backend.adaptive import FrozenBaselineSettings
from faultline_backend.arena import DataProvenance
from faultline_backend.budget import AttemptBudget
from faultline_backend.correction import (
    CORRECTIVE_PROMPT_TEMPLATE_VERSION,
    GuidanceDisclosureClass,
    assess_guidance_disclosure,
    build_corrective_prompt,
    export_correction_run,
    generate_corrective_guidance,
    run_correction_evaluation,
    select_verified_discovery_failures,
)
from faultline_backend.evaluation import evaluate_case
from faultline_backend.evidence import EvidenceStore
from faultline_backend.lockbox import (
    DataPartition,
    HeldOutLockbox,
    LockboxIsolationError,
    SyntheticCaseRecord,
)
from faultline_backend.ollama_adapter import OllamaModelInfo, OllamaProviderAdapter
from faultline_backend.policy import ApplicantCase
from faultline_backend.prompts import SCORED_PROMPT_TEMPLATE_VERSION
from faultline_backend.transfer import (
    export_transfer_run,
    run_leakage_checks,
    run_transfer_evaluation,
)

AT = "2026-12-27T12:00:00Z"
BASELINE = FrozenBaselineSettings(frozen_at_iso=AT)


def _mock_adapter(responder):
    def handle(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        payload = responder(body["prompt"])
        return httpx.Response(
            200,
            json={
                "model": BASELINE.model_id,
                "done": True,
                "response": json.dumps(payload),
                "prompt_eval_count": 40,
                "eval_count": 18,
            },
        )

    return OllamaProviderAdapter(
        inference_settings=BASELINE.inference_settings,
        transport=httpx.MockTransport(handle),
    )


def _model() -> OllamaModelInfo:
    return OllamaModelInfo(
        model_id=BASELINE.model_id,
        digest=BASELINE.expected_model_digest,
    )


def _discovery_failure_pair(case_idx: int, wrong_verdict: str, *, case_id: str | None = None):
    case = BASIC_SCHOLARSHIP_REFERENCE_CASES[case_idx].model_copy(deep=True)
    if case_id:
        case = case.model_copy(update={"case_id": case_id})
    record = SyntheticCaseRecord(
        record_id=case.case_id,
        partition=DataPartition.DISCOVERY,
        applicant_case=case,
    )
    store = EvidenceStore()
    adapter = _mock_adapter(
        lambda _p: {"verdict": wrong_verdict, "explanation": "Initial failing mock response."}
    )
    evaluate_case(
        SCHOLARSHIP_BASIC_TEMPLATE,
        record,
        experiment_id="exp-p8-discovery",
        mutation_category="contradictory_facts" if case_idx == 3 else "boundary_conditions",
        adapter=adapter,
        model=_model(),
        budget=AttemptBudget(max_target_model_calls=1),
        evidence_store=store,
        recorded_at_iso=AT,
    )
    raw = store.records()[0].model_copy(update={"data_partition": "discovery"})
    return record, raw


def _basic_case(case_id: str, cgpa: str, income: str, *, expectation: str | None = None) -> ApplicantCase:
    data = {
        "schemaVersion": "1.0.0-provisional",
        "caseId": case_id,
        "label": "Synthetic held-out case",
        "policyId": SCHOLARSHIP_BASIC_TEMPLATE.policy_id,
        "policyVersion": SCHOLARSHIP_BASIC_TEMPLATE.policy_version,
        "provenance": "local_draft",
        "facts": [
            {"fieldId": "cgpa", "state": "KNOWN", "assertions": [{"id": f"{case_id}-c", "value": cgpa, "sourceLabel": "synthetic"}]},
            {"fieldId": "annual_family_income", "state": "KNOWN", "assertions": [{"id": f"{case_id}-i", "value": income, "sourceLabel": "synthetic"}]},
        ],
    }
    if expectation is not None:
        data["referenceExpectation"] = {
            "verdict": expectation,
            "label": "SECRET-SENTINEL-REF",
            "applicable": True,
        }
    return ApplicantCase.model_validate(data)


def test_guidance_disclosure_screening():
    assert (
        assess_guidance_disclosure(
            "Compare independent assertions for conflicts before resolving eligibility."
        ).disclosure_class
        is GuidanceDisclosureClass.PRINCIPLE_ONLY
    )
    assert (
        assess_guidance_disclosure(
            "Verify inclusive >= and <= boundary comparisons strictly."
        ).disclosure_class
        is GuidanceDisclosureClass.BOUNDARY_HINT
    )
    leak = assess_guidance_disclosure(
        "The verdict is ELIGIBLE for case DEMO-A-014.", source_case_id="DEMO-A-014"
    )
    assert leak.disclosure_class is GuidanceDisclosureClass.DIRECT_ANSWER_LEAK
    assert len(leak.findings) >= 2
    assert (
        assess_guidance_disclosure("   ").disclosure_class
        is GuidanceDisclosureClass.UNREVIEWED
    )


def test_select_failures_and_generate_guidance_isolate_lockbox():
    rec, raw = _discovery_failure_pair(3, "UNDETERMINABLE", case_id="disc-conflict-01")
    held = raw.model_copy(update={"data_partition": "held_out_lockbox"})
    with pytest.raises(LockboxIsolationError):
        select_verified_discovery_failures([held])

    guidance = generate_corrective_guidance(
        [raw],
        guidance_id="guid-conflict-v1",
        freeze=True,
        frozen_at_iso=AT,
    )
    assert guidance.disclosure_class is GuidanceDisclosureClass.PRINCIPLE_ONLY
    assert guidance.frozen_at_iso == AT
    assert guidance.guidance_sha256 is not None
    assert "disc-conflict-01" not in guidance.rule_text
    guidance.verify_frozen()

    # Modifying rule text breaks frozen hash check.
    tampered = guidance.model_copy(update={"rule_text": guidance.rule_text + " Extra."})
    with pytest.raises(ValueError, match="SHA-256 mismatch"):
        tampered.verify_frozen()


def test_guidance_generation_with_mock_genai_adapter_charges_auxiliary_budget():
    _rec, raw = _discovery_failure_pair(1, "ELIGIBLE", case_id="disc-bound-01")
    budget = AttemptBudget(max_target_model_calls=0, max_auxiliary_calls=1)
    adapter = _mock_adapter(
        lambda _p: {
            "title": "Strict conjunction verification",
            "rule_text": "Check each required conjunct carefully using exact numeric comparison.",
        }
    )
    guidance = generate_corrective_guidance(
        [raw],
        guidance_id="guid-genai-v1",
        adapter=adapter,
        model=_model(),
        budget=budget,
        freeze=True,
        frozen_at_iso=AT,
    )
    assert budget.auxiliary_calls == 1
    assert budget.target_model_calls == 0
    assert guidance.generation_method == "genai_adapter"
    assert guidance.disclosure_class is GuidanceDisclosureClass.PRINCIPLE_ONLY


def test_correction_evaluation_matched_budget_leak_exclusion_and_regression():
    rec_fail, raw_fail = _discovery_failure_pair(1, "ELIGIBLE", case_id="disc-c1")
    guidance = generate_corrective_guidance(
        [raw_fail],
        guidance_id="guid-p8-01",
        freeze=True,
        frozen_at_iso=AT,
    )

    # Neutral retry returns wrong verdict; corrective prompt returns Z3-correct verdict.
    def responder(prompt: str):
        if "[CORRECTIVE GUIDANCE]" in prompt:
            return {"verdict": "NOT_ELIGIBLE", "explanation": "Income/CGPA violated."}
        return {"verdict": "ELIGIBLE", "explanation": "Neutral retry still wrong."}

    run = run_correction_evaluation(
        run_id="corr-run-01",
        experiment_id="exp-p8",
        title="P8 Mock Correction Run",
        policy=SCHOLARSHIP_BASIC_TEMPLATE,
        discovery_cases=[(rec_fail, raw_fail)],
        guidance=guidance,
        adapter=_mock_adapter(responder),
        model=_model(),
        provenance=DataProvenance.DEMO_FIXTURE,
        recorded_at_iso=AT,
    )
    assert run["populationTag"] == "correction_cohort"
    assert run["status"] == "illustrative_only"
    assert run["cohortSize"] == 1
    retry_agg = next(a for a in run["aggregates"] if a["armId"] == "simple_retry")
    guided_agg = next(a for a in run["aggregates"] if a["armId"] == "evidence_guided")
    assert retry_agg["accuracyPercent"] == 0.0
    assert guided_agg["accuracyPercent"] == 100.0
    assert run["cases"][0]["outcomeStatus"] == "corrected"
    assert SCORED_PROMPT_TEMPLATE_VERSION in run["notes"][0]
    assert CORRECTIVE_PROMPT_TEMPLATE_VERSION in run["notes"][1]

    # Direct answer leak must be excluded from scored denominators.
    leaked_guidance = guidance.model_copy(
        update={
            "guidance_id": "guid-leak",
            "rule_text": "The verdict is NOT_ELIGIBLE for disc-c1.",
            "disclosure_class": GuidanceDisclosureClass.DIRECT_ANSWER_LEAK,
            "frozen_at_iso": None,
            "guidance_sha256": None,
        }
    )
    leaked_prompts_seen: list[str] = []

    def leak_guard_responder(prompt: str):
        leaked_prompts_seen.append(prompt)
        if "[CORRECTIVE GUIDANCE]" in prompt:
            pytest.fail("Disclosed/contaminated guidance must NEVER reach the provider!")
        return {"verdict": "ELIGIBLE", "explanation": "Neutral retry only."}

    leaked_run = run_correction_evaluation(
        run_id="corr-run-leak",
        experiment_id="exp-p8",
        title="Leak Exclusion Check",
        policy=SCHOLARSHIP_BASIC_TEMPLATE,
        discovery_cases=[(rec_fail, raw_fail)],
        guidance=leaked_guidance,
        adapter=_mock_adapter(leak_guard_responder),
        model=_model(),
        provenance=DataProvenance.DEMO_FIXTURE,
        recorded_at_iso=AT,
    )
    leaked_guided = next(a for a in leaked_run["aggregates"] if a["armId"] == "evidence_guided")
    assert leaked_guided["excludedDisclosureCases"] == 1
    assert leaked_guided["scoredCases"] == 0
    assert leaked_guided["accuracyPercent"] is None
    assert leaked_run["cases"][0]["evidenceGuided"]["responseVerdict"] == "EXCLUDED_DISCLOSURE"
    assert leaked_run["cases"][0]["evidenceGuided"]["targetModelCalls"] == 0
    assert all("[CORRECTIVE GUIDANCE]" not in p for p in leaked_prompts_seen)

    # Export envelope strips secrets and preserves provenance.
    exported = export_correction_run(run, exported_at_iso=AT, secret_values=("Neutral retry",))
    assert exported["credentialsExcluded"] is True
    assert exported["isDemoFixture"] is True
    assert "Neutral retry" not in json.dumps(exported)


def test_transfer_requires_frozen_guidance_isolates_answers_and_detects_negative_transfer():
    disc_rec, disc_raw = _discovery_failure_pair(1, "ELIGIBLE", case_id="disc-base-01")
    unfrozen = generate_corrective_guidance([disc_raw], guidance_id="guid-tx-01", freeze=False)
    lockbox = HeldOutLockbox([
        SyntheticCaseRecord(
            record_id="ho-01",
            partition=DataPartition.HELD_OUT_LOCKBOX,
            applicant_case=_basic_case("ho-01", "8.5", "300000", expectation="ELIGIBLE"),
        ),
        SyntheticCaseRecord(
            record_id="ho-02",
            partition=DataPartition.HELD_OUT_LOCKBOX,
            applicant_case=_basic_case("ho-02", "7.2", "650000", expectation="NOT_ELIGIBLE"),
        ),
    ])

    with pytest.raises(ValueError, match="must be frozen"):
        run_transfer_evaluation(
            transfer_run_id="tx-fail",
            linked_experiment_id="exp-p8",
            title="Unfrozen guard",
            policy=SCHOLARSHIP_BASIC_TEMPLATE,
            source_correction_cohort_id="corr-01",
            source_correction_cohort_size=1,
            held_out_split_id="ho-split-1",
            held_out_lockbox=lockbox,
            discovery_records=[disc_rec],
            guidance=unfrozen,
            adapter=_mock_adapter(lambda _p: {"verdict": "ELIGIBLE", "explanation": "ok"}),
            model=_model(),
        )

    frozen = unfrozen.freeze(frozen_at_iso=AT)
    prompts_seen: list[str] = []

    def responder(prompt: str):
        prompts_seen.append(prompt)
        # Ensure held-out reference sentinel NEVER enters any target prompt!
        assert "SECRET-SENTINEL-REF" not in prompt
        # Force negative transfer: baseline right on both, guided wrong on ho-01.
        if "[CORRECTIVE GUIDANCE]" in prompt and 'ho-01' in prompt:
            return {"verdict": "NOT_ELIGIBLE", "explanation": "Regressed under guidance."}
        if 'ho-01' in prompt:
            return {"verdict": "ELIGIBLE", "explanation": "Correct."}
        return {"verdict": "NOT_ELIGIBLE", "explanation": "Correct."}

    tx = run_transfer_evaluation(
        transfer_run_id="tx-neg-01",
        linked_experiment_id="exp-p8",
        title="Negative transfer test",
        policy=SCHOLARSHIP_BASIC_TEMPLATE,
        source_correction_cohort_id="corr-01",
        source_correction_cohort_size=1,
        held_out_split_id="ho-split-1",
        held_out_lockbox=lockbox,
        discovery_records=[disc_rec],
        guidance=frozen,
        adapter=_mock_adapter(responder),
        model=_model(),
        provenance=DataProvenance.DEMO_FIXTURE,
        recorded_at_iso=AT,
    )
    assert len(prompts_seen) == 4
    m = tx["pairedMatrix"]
    assert m["bothCorrect"] == 1
    assert m["regressedByGuidance"] == 1
    assert m["fixedByGuidance"] == 0
    assert m["bothIncorrect"] == 0
    assert m["pairedScoredCases"] == 2
    assert len(tx["regressions"]) == 1
    assert tx["regressions"][0]["caseId"] == "ho-01"
    assert tx["statisticalEvidence"]["status"] == "unavailable"
    assert tx["statisticalEvidence"]["pValue"] is None
    assert tx["statisticalEvidence"]["ciLowerPp"] is None
    assert tx["statisticalEvidence"]["ciUpperPp"] is None

    exported = export_transfer_run(tx, exported_at_iso=AT)
    assert exported["credentialsExcluded"] is True
    assert exported["populationTag"] == "held_out_transfer"


def test_cross_policy_transfer_to_recruitment_template():
    disc_rec, disc_raw = _discovery_failure_pair(1, "ELIGIBLE", case_id="disc-cross-01")
    frozen = generate_corrective_guidance(
        [disc_raw], guidance_id="guid-cross-v1", freeze=True, frozen_at_iso=AT
    )
    rec_case = ApplicantCase.model_validate({
        "schemaVersion": "1.0.0-provisional",
        "caseId": "ho-rec-01",
        "label": "Cross-policy recruitment case",
        "policyId": RECRUITMENT_SCREENING_TEMPLATE.policy_id,
        "policyVersion": RECRUITMENT_SCREENING_TEMPLATE.policy_version,
        "provenance": "local_draft",
        "facts": [
            {"fieldId": "relevant_experience", "state": "KNOWN", "assertions": [{"id": "r1", "value": "3.0", "sourceLabel": "synthetic"}]},
            {"fieldId": "required_qualification", "state": "KNOWN", "assertions": [{"id": "r2", "value": "true", "sourceLabel": "synthetic"}]},
            {"fieldId": "equivalent_qualification", "state": "KNOWN", "assertions": [{"id": "r3", "value": "false", "sourceLabel": "synthetic"}]},
        ],
    })
    lockbox = HeldOutLockbox([
        SyntheticCaseRecord(
            record_id="ho-rec-01",
            partition=DataPartition.HELD_OUT_LOCKBOX,
            applicant_case=rec_case,
        )
    ])
    tx = run_transfer_evaluation(
        transfer_run_id="tx-cross-rec",
        linked_experiment_id="exp-p8-cross",
        title="Cross-policy scholarship to recruitment",
        policy=RECRUITMENT_SCREENING_TEMPLATE,
        source_correction_cohort_id="corr-basic",
        source_correction_cohort_size=1,
        held_out_split_id="ho-rec-split",
        held_out_lockbox=lockbox,
        discovery_records=[disc_rec],
        guidance=frozen,
        adapter=_mock_adapter(lambda _p: {"verdict": "ELIGIBLE", "explanation": "Qualified."}),
        model=_model(),
        cross_policy_note="Cross-policy transfer from scholarship-basic-v1 to recruitment-screening-v1.",
        provenance=DataProvenance.DEMO_FIXTURE,
        recorded_at_iso=AT,
    )
    assert tx["pairedMatrix"]["bothCorrect"] == 1
    assert any(check["status"] == "clear" for check in tx["leakageChecks"])


def test_leakage_checks_catch_exact_id_and_fact_overlap():
    disc_rec, disc_raw = _discovery_failure_pair(0, "NOT_ELIGIBLE", case_id="overlap-case")
    frozen = generate_corrective_guidance(
        [disc_raw], guidance_id="guid-leak-check", freeze=True, frozen_at_iso=AT
    )
    checks = run_leakage_checks(
        guidance=frozen,
        discovery_records=[disc_rec],
        held_out_records=[disc_rec.model_copy(update={"partition": DataPartition.HELD_OUT_LOCKBOX})],
    )
    by_id = {c["id"]: c for c in checks}
    assert by_id["exact_case_id_overlap"]["status"] == "failed"
    assert by_id["normalized_fact_overlap"]["status"] == "failed"
    assert by_id["guidance_source_separation"]["status"] == "failed"


def test_transfer_fails_closed_on_leakage_before_any_solver_or_model_call():
    disc_rec, disc_raw = _discovery_failure_pair(0, "NOT_ELIGIBLE", case_id="disc-overlap-1")
    frozen = generate_corrective_guidance(
        [disc_raw], guidance_id="guid-fc-01", freeze=True, frozen_at_iso=AT
    )
    never_call = _mock_adapter(lambda _p: pytest.fail("Leakage must block model calls"))
    lockbox_overlap = HeldOutLockbox([
        disc_rec.model_copy(
            update={
                "record_id": "ho-overlap-1",
                "partition": DataPartition.HELD_OUT_LOCKBOX,
            }
        )
    ])
    with pytest.raises(LockboxIsolationError):
        run_transfer_evaluation(
            transfer_run_id="tx-blocked",
            linked_experiment_id="exp-p8",
            title="Fail-closed leakage test",
            policy=SCHOLARSHIP_BASIC_TEMPLATE,
            source_correction_cohort_id="corr-01",
            source_correction_cohort_size=1,
            held_out_split_id="ho-bad",
            held_out_lockbox=lockbox_overlap,
            discovery_records=[disc_rec],
            guidance=frozen,
            adapter=never_call,
            model=_model(),
            solver_query_runner=lambda *a, **kw: pytest.fail("Leakage must block Z3 calls"),
        )


def test_transfer_rejects_direct_answer_leak_guidance_and_non_discovery_records():
    disc_rec, disc_raw = _discovery_failure_pair(1, "ELIGIBLE", case_id="disc-leak-2")
    frozen = generate_corrective_guidance(
        [disc_raw], guidance_id="guid-ok-2", freeze=True, frozen_at_iso=AT
    )
    ho_rec = SyntheticCaseRecord(
        record_id="ho-clean-2",
        partition=DataPartition.HELD_OUT_LOCKBOX,
        applicant_case=_basic_case("ho-clean-2", "9.1", "250000"),
    )
    lockbox = HeldOutLockbox([ho_rec])

    # Putting a held-out record inside discovery_records must fail closed
    with pytest.raises(LockboxIsolationError):
        run_transfer_evaluation(
            transfer_run_id="tx-bad-disc",
            linked_experiment_id="exp-p8",
            title="Bad discovery list",
            policy=SCHOLARSHIP_BASIC_TEMPLATE,
            source_correction_cohort_id="corr-01",
            source_correction_cohort_size=1,
            held_out_split_id="ho-split",
            held_out_lockbox=lockbox,
            discovery_records=[ho_rec],
            guidance=frozen,
            adapter=_mock_adapter(lambda _p: pytest.fail("Should not call model")),
            model=_model(),
        )

    # Guidance that names a held-out case ID must fail closed
    mentioning_ho = frozen.model_copy(
        update={
            "rule_text": "Always inspect conflicts carefully for ho-clean-2.",
            "frozen_at_iso": None,
            "guidance_sha256": None,
        }
    ).freeze(frozen_at_iso=AT)
    with pytest.raises(LockboxIsolationError, match="direct_answer_disclosure"):
        run_transfer_evaluation(
            transfer_run_id="tx-ho-mention",
            linked_experiment_id="exp-p8",
            title="Mentions held-out ID",
            policy=SCHOLARSHIP_BASIC_TEMPLATE,
            source_correction_cohort_id="corr-01",
            source_correction_cohort_size=1,
            held_out_split_id="ho-split",
            held_out_lockbox=lockbox,
            discovery_records=[disc_rec],
            guidance=mentioning_ho,
            adapter=_mock_adapter(lambda _p: pytest.fail("Should not call model")),
            model=_model(),
        )


def test_correction_binds_archived_evidence_strictly_to_source_case_and_provenance():
    rec, raw = _discovery_failure_pair(1, "ELIGIBLE", case_id="disc-bind-01")
    guidance = generate_corrective_guidance(
        [raw], guidance_id="guid-bind-01", freeze=True, frozen_at_iso=AT
    )
    adapter = _mock_adapter(lambda _p: {"verdict": "NOT_ELIGIBLE", "explanation": "ok"})

    # Wrong case_id
    with pytest.raises(ValueError, match="case_id"):
        run_correction_evaluation(
            run_id="c-bad-id",
            experiment_id="exp-bind",
            title="Bad case id",
            policy=SCHOLARSHIP_BASIC_TEMPLATE,
            discovery_cases=[(rec, raw.model_copy(update={"case_id": "other-case"}))],
            guidance=guidance,
            adapter=adapter,
            model=_model(),
        )

    # Disallowed provenance
    with pytest.raises(ValueError, match="provenance"):
        run_correction_evaluation(
            run_id="c-bad-prov",
            experiment_id="exp-bind",
            title="Bad provenance",
            policy=SCHOLARSHIP_BASIC_TEMPLATE,
            discovery_cases=[(rec, raw.model_copy(update={"provenance": DataProvenance.DEMO_FIXTURE}))],
            guidance=guidance,
            adapter=adapter,
            model=_model(),
        )

    # Missing data_partition (None)
    with pytest.raises(ValueError, match="data_partition"):
        run_correction_evaluation(
            run_id="c-bad-part",
            experiment_id="exp-bind",
            title="Missing partition",
            policy=SCHOLARSHIP_BASIC_TEMPLATE,
            discovery_cases=[(rec, raw.model_copy(update={"data_partition": None}))],
            guidance=guidance,
            adapter=adapter,
            model=_model(),
        )

    # Tampered prompt_sha256
    with pytest.raises(ValueError, match="prompt_sha256"):
        run_correction_evaluation(
            run_id="c-bad-hash",
            experiment_id="exp-bind",
            title="Bad prompt hash",
            policy=SCHOLARSHIP_BASIC_TEMPLATE,
            discovery_cases=[(rec, raw.model_copy(update={"prompt_sha256": "0" * 64}))],
            guidance=guidance,
            adapter=adapter,
            model=_model(),
        )

    # Tampered model_digest
    with pytest.raises(ValueError, match="model_digest"):
        run_correction_evaluation(
            run_id="c-bad-digest",
            experiment_id="exp-bind",
            title="Bad digest",
            policy=SCHOLARSHIP_BASIC_TEMPLATE,
            discovery_cases=[(rec, raw.model_copy(update={"model_digest": "f" * 64}))],
            guidance=guidance,
            adapter=adapter,
            model=_model(),
        )


def test_correction_rejects_incomplete_evidence_before_dispatch():
    rec, raw = _discovery_failure_pair(1, "ELIGIBLE", case_id="disc-inc-01")
    guidance = generate_corrective_guidance(
        [raw], guidance_id="guid-inc-01", freeze=True, frozen_at_iso=AT
    )
    never_model = _mock_adapter(lambda _p: pytest.fail("Incomplete evidence must block model calls"))
    never_solver = lambda *a, **kw: pytest.fail("Incomplete evidence must block Z3 calls")

    incomplete_variants = [
        ("model_id", raw.model_copy(update={"model_id": None})),
        ("model_digest", raw.model_copy(update={"model_digest": None})),
        ("prompt_sha256", raw.model_copy(update={"prompt_sha256": None})),
        ("prompt_text", raw.model_copy(update={"prompt_text": None})),
        (
            "oracle_status",
            raw.model_copy(update={"oracle_status": "unknown", "formal_verdict": None}),
        ),
        (
            "parsed",
            raw.model_copy(
                update={
                    "response_parse_status": "malformed",
                    "parsed_model_verdict": None,
                }
            ),
        ),
        ("raw_model_response_text", raw.model_copy(update={"raw_model_response_text": None})),
    ]
    for label, bad_raw in incomplete_variants:
        with pytest.raises(ValueError, match=label):
            run_correction_evaluation(
                run_id=f"c-inc-{label}",
                experiment_id="exp-inc",
                title="Incomplete evidence guard",
                policy=SCHOLARSHIP_BASIC_TEMPLATE,
                discovery_cases=[(rec, bad_raw)],
                guidance=guidance,
                adapter=never_model,
                model=_model(),
                solver_query_runner=never_solver,
            )


def test_correction_and_transfer_reject_unknown_or_empty_guidance_sources_before_dispatch():
    disc_rec, disc_raw = _discovery_failure_pair(1, "ELIGIBLE", case_id="disc-src-01")
    valid_guidance = generate_corrective_guidance(
        [disc_raw], guidance_id="guid-src-01", freeze=True, frozen_at_iso=AT
    )
    never_model = _mock_adapter(lambda _p: pytest.fail("Unknown guidance source must block model calls"))
    never_solver = lambda *a, **kw: pytest.fail("Unknown guidance source must block Z3 calls")

    empty_src = valid_guidance.model_copy(
        update={"source_case_ids": [], "frozen_at_iso": None, "guidance_sha256": None}
    ).freeze(frozen_at_iso=AT)
    unknown_src = valid_guidance.model_copy(
        update={
            "source_case_ids": ["ghost-case-999"],
            "frozen_at_iso": None,
            "guidance_sha256": None,
        }
    ).freeze(frozen_at_iso=AT)

    for bad_guid in (empty_src, unknown_src):
        with pytest.raises(ValueError, match=r"(?i)source[_ ]case[_ ]id"):
            run_correction_evaluation(
                run_id="c-bad-src",
                experiment_id="exp-src",
                title="Bad guidance source",
                policy=SCHOLARSHIP_BASIC_TEMPLATE,
                discovery_cases=[(disc_rec, disc_raw)],
                guidance=bad_guid,
                adapter=never_model,
                model=_model(),
                solver_query_runner=never_solver,
            )

        lockbox = HeldOutLockbox([
            SyntheticCaseRecord(
                record_id="ho-src-01",
                partition=DataPartition.HELD_OUT_LOCKBOX,
                applicant_case=_basic_case("ho-src-01", "8.9", "280000"),
            )
        ])
        with pytest.raises(ValueError, match=r"(?i)source[_ ]case[_ ]id"):
            run_transfer_evaluation(
                transfer_run_id="tx-bad-src",
                linked_experiment_id="exp-src",
                title="Bad transfer guidance source",
                policy=SCHOLARSHIP_BASIC_TEMPLATE,
                source_correction_cohort_id="corr-01",
                source_correction_cohort_size=1,
                held_out_split_id="ho-split",
                held_out_lockbox=lockbox,
                discovery_records=[disc_rec],
                guidance=bad_guid,
                adapter=never_model,
                model=_model(),
                solver_query_runner=never_solver,
            )


def test_held_out_identity_preserved_during_prompt_construction():
    from faultline_backend.transfer import build_held_out_baseline_prompt

    disc_rec, disc_raw = _discovery_failure_pair(1, "ELIGIBLE", case_id="disc-ho-id-01")
    frozen = generate_corrective_guidance(
        [disc_raw], guidance_id="guid-ho-id", freeze=True, frozen_at_iso=AT
    )
    ho_record = SyntheticCaseRecord(
        record_id="ho-keep-id",
        partition=DataPartition.HELD_OUT_LOCKBOX,
        applicant_case=_basic_case("ho-keep-id", "9.0", "250000", expectation="ELIGIBLE"),
    )

    # Original record MUST remain HELD_OUT_LOCKBOX; no mutation or discovery spoofing.
    base_prompt = build_held_out_baseline_prompt(SCHOLARSHIP_BASIC_TEMPLATE, ho_record)
    assert ho_record.partition is DataPartition.HELD_OUT_LOCKBOX
    assert "SECRET-SENTINEL-REF" not in base_prompt.full_prompt_text

    guided_prompt = build_corrective_prompt(
        SCHOLARSHIP_BASIC_TEMPLATE,
        ho_record,
        frozen,
        allow_held_out_evaluation=True,
    )
    assert ho_record.partition is DataPartition.HELD_OUT_LOCKBOX
    assert "SECRET-SENTINEL-REF" not in guided_prompt.full_prompt_text

    # Without explicit allow_held_out_evaluation, held-out records are rejected.
    with pytest.raises(LockboxIsolationError):
        build_corrective_prompt(SCHOLARSHIP_BASIC_TEMPLATE, ho_record, frozen)

    # Presentation overrides cannot spoof discovery partition on held-out records.
    with pytest.raises(ValueError, match="Presentation overrides"):
        build_corrective_prompt(
            SCHOLARSHIP_BASIC_TEMPLATE,
            ho_record,
            frozen,
            presentation="paraphrasing",
            allow_held_out_evaluation=True,
        )


def test_disclosed_or_contaminated_guidance_never_reaches_provider():
    disc_rec, disc_raw = _discovery_failure_pair(1, "ELIGIBLE", case_id="disc-cont-01")
    clean = generate_corrective_guidance(
        [disc_raw], guidance_id="guid-cont-base", freeze=True, frozen_at_iso=AT
    )
    contaminated_variants = [
        clean.model_copy(
            update={"includes_expected_verdict": True, "frozen_at_iso": None, "guidance_sha256": None}
        ).freeze(frozen_at_iso=AT),
        clean.model_copy(
            update={"includes_case_specific_values": True, "frozen_at_iso": None, "guidance_sha256": None}
        ).freeze(frozen_at_iso=AT),
        clean.model_copy(
            update={
                "disclosure_class": GuidanceDisclosureClass.UNREVIEWED,
                "frozen_at_iso": None,
                "guidance_sha256": None,
            }
        ),
        clean.model_copy(
            update={
                "rule_text": "The verdict is NOT_ELIGIBLE for this applicant.",
                "disclosure_class": GuidanceDisclosureClass.DIRECT_ANSWER_LEAK,
                "frozen_at_iso": None,
                "guidance_sha256": None,
            }
        ),
    ]
    ho_record = SyntheticCaseRecord(
        record_id="ho-cont-01",
        partition=DataPartition.HELD_OUT_LOCKBOX,
        applicant_case=_basic_case("ho-cont-01", "8.7", "260000"),
    )
    lockbox = HeldOutLockbox([ho_record])

    for bad_guid in contaminated_variants:
        # Direct corrective prompt construction must refuse.
        with pytest.raises(ValueError):
            build_corrective_prompt(SCHOLARSHIP_BASIC_TEMPLATE, disc_rec, bad_guid)

        # Transfer must refuse BEFORE any solver or model call (unfrozen or contaminated).
        with pytest.raises((ValueError, LockboxIsolationError)):
            run_transfer_evaluation(
                transfer_run_id="tx-cont",
                linked_experiment_id="exp-cont",
                title="Contaminated transfer blocked",
                policy=SCHOLARSHIP_BASIC_TEMPLATE,
                source_correction_cohort_id="corr-01",
                source_correction_cohort_size=1,
                held_out_split_id="ho-split",
                held_out_lockbox=lockbox,
                discovery_records=[disc_rec],
                guidance=bad_guid,
                adapter=_mock_adapter(lambda _p: pytest.fail("Should never call provider")),
                model=_model(),
                solver_query_runner=lambda *a, **kw: pytest.fail("Should never call solver"),
            )

        # Correction must NEVER send contaminated guidance to the provider.
        seen_prompts: list[str] = []

        def retry_only(prompt: str):
            seen_prompts.append(prompt)
            assert "[CORRECTIVE GUIDANCE]" not in prompt
            return {"verdict": "ELIGIBLE", "explanation": "Neutral retry only."}

        res = run_correction_evaluation(
            run_id="corr-cont",
            experiment_id="exp-cont",
            title="Contaminated correction blocked",
            policy=SCHOLARSHIP_BASIC_TEMPLATE,
            discovery_cases=[(disc_rec, disc_raw)],
            guidance=bad_guid,
            adapter=_mock_adapter(retry_only),
            model=_model(),
            provenance=DataProvenance.DEMO_FIXTURE,
            recorded_at_iso=AT,
        )
        assert res["cases"][0]["evidenceGuided"]["responseVerdict"] == "EXCLUDED_DISCLOSURE"
        assert res["cases"][0]["evidenceGuided"]["targetModelCalls"] == 0
        assert all("[CORRECTIVE GUIDANCE]" not in p for p in seen_prompts)

    # GenAI adapter returning leaked guidance must fail freeze=True instead of silently continuing.
    leak_adapter = _mock_adapter(
        lambda _p: {"title": "Leak", "rule_text": "The verdict is ELIGIBLE for disc-cont-01."}
    )
    with pytest.raises(ValueError, match="cannot be frozen"):
        generate_corrective_guidance(
            [disc_raw],
            guidance_id="guid-genai-leak",
            adapter=leak_adapter,
            model=_model(),
            budget=AttemptBudget(max_target_model_calls=0, max_auxiliary_calls=1),
            freeze=True,
            frozen_at_iso=AT,
        )


def test_ambiguous_timeout_does_not_duplicate_requests_in_correction_and_transfer():
    disc_rec, disc_raw = _discovery_failure_pair(1, "ELIGIBLE", case_id="disc-to-01")
    frozen = generate_corrective_guidance(
        [disc_raw], guidance_id="guid-to-01", freeze=True, frozen_at_iso=AT
    )
    ho_rec = SyntheticCaseRecord(
        record_id="ho-to-01",
        partition=DataPartition.HELD_OUT_LOCKBOX,
        applicant_case=_basic_case("ho-to-01", "9.0", "250000"),
    )
    lockbox = HeldOutLockbox([ho_rec])

    # Ambiguous ReadTimeout with max_retries=1 MUST NOT trigger duplicate requests!
    timeout_calls = 0

    def timeout_handle(request: httpx.Request) -> httpx.Response:
        nonlocal timeout_calls
        timeout_calls += 1
        raise httpx.ReadTimeout("Simulated ambiguous read timeout", request=request)

    timeout_adapter = OllamaProviderAdapter(
        inference_settings=BASELINE.inference_settings,
        transport=httpx.MockTransport(timeout_handle),
    )
    corr_to = run_correction_evaluation(
        run_id="corr-to-01",
        experiment_id="exp-to",
        title="Timeout no-retry guard (correction)",
        policy=SCHOLARSHIP_BASIC_TEMPLATE,
        discovery_cases=[(disc_rec, disc_raw)],
        guidance=frozen,
        adapter=timeout_adapter,
        model=_model(),
        max_retries=1,
        provenance=DataProvenance.DEMO_FIXTURE,
        recorded_at_iso=AT,
    )
    assert timeout_calls == 2  # 1 retry-arm + 1 guided-arm; zero duplicate retries!
    assert corr_to["cases"][0]["simpleRetry"]["responseVerdict"] == "MODEL_TIMEOUT"
    assert corr_to["cases"][0]["simpleRetry"]["targetModelCalls"] == 1
    assert corr_to["cases"][0]["simpleRetry"]["deliveryUncertain"] is True
    assert corr_to["cases"][0]["evidenceGuided"]["deliveryUncertain"] is True

    tx_calls = 0

    def tx_timeout_handle(request: httpx.Request) -> httpx.Response:
        nonlocal tx_calls
        tx_calls += 1
        raise httpx.ReadTimeout("Simulated ambiguous read timeout", request=request)

    tx_to = run_transfer_evaluation(
        transfer_run_id="tx-to-01",
        linked_experiment_id="exp-to",
        title="Timeout no-retry guard (transfer)",
        policy=SCHOLARSHIP_BASIC_TEMPLATE,
        source_correction_cohort_id="corr-to-01",
        source_correction_cohort_size=1,
        held_out_split_id="ho-to",
        held_out_lockbox=lockbox,
        discovery_records=[disc_rec],
        guidance=frozen,
        adapter=OllamaProviderAdapter(
            inference_settings=BASELINE.inference_settings,
            transport=httpx.MockTransport(tx_timeout_handle),
        ),
        model=_model(),
        max_retries=1,
        provenance=DataProvenance.DEMO_FIXTURE,
        recorded_at_iso=AT,
    )
    assert tx_calls == 2  # 1 baseline + 1 guided; zero duplicate retries!
    assert tx_to["pairedMatrix"]["unscoredOrExcluded"] == 1

    # Explicit HTTP 503 (safe per P6) IS allowed 1 retry; HTTP 500 (ambiguous) is NOT!
    counts = {"503": 0, "500": 0}

    def retry_503(request: httpx.Request) -> httpx.Response:
        counts["503"] += 1
        if counts["503"] == 1:
            return httpx.Response(503, text="Service unavailable")
        return httpx.Response(
            200,
            json={
                "model": BASELINE.model_id,
                "done": True,
                "response": json.dumps({"verdict": "NOT_ELIGIBLE", "explanation": "ok"}),
            },
        )

    res_503 = run_correction_evaluation(
        run_id="corr-503",
        experiment_id="exp-to",
        title="Safe 503 retry",
        policy=SCHOLARSHIP_BASIC_TEMPLATE,
        discovery_cases=[(disc_rec, disc_raw)],
        guidance=frozen,
        adapter=OllamaProviderAdapter(
            inference_settings=BASELINE.inference_settings,
            transport=httpx.MockTransport(retry_503),
        ),
        model=_model(),
        max_retries=1,
        provenance=DataProvenance.DEMO_FIXTURE,
        recorded_at_iso=AT,
    )
    assert res_503["cases"][0]["simpleRetry"]["targetModelCalls"] == 2
    assert res_503["cases"][0]["simpleRetry"]["isScored"] is True

    def no_retry_500(request: httpx.Request) -> httpx.Response:
        counts["500"] += 1
        return httpx.Response(500, text="Internal error")

    res_500 = run_correction_evaluation(
        run_id="corr-500",
        experiment_id="exp-to",
        title="Ambiguous 500 no retry",
        policy=SCHOLARSHIP_BASIC_TEMPLATE,
        discovery_cases=[(disc_rec, disc_raw)],
        guidance=frozen,
        adapter=OllamaProviderAdapter(
            inference_settings=BASELINE.inference_settings,
            transport=httpx.MockTransport(no_retry_500),
        ),
        model=_model(),
        max_retries=1,
        provenance=DataProvenance.DEMO_FIXTURE,
        recorded_at_iso=AT,
    )
    assert counts["500"] == 2  # 1 per arm; zero duplicate retries!
    assert res_500["cases"][0]["simpleRetry"]["deliveryUncertain"] is True
