"""P9 unit tests for counterfactual fairness auditing and statistics."""

from __future__ import annotations

import json

import httpx
import pytest

from faultline_backend import BASIC_SCHOLARSHIP_REFERENCE_CASES, SCHOLARSHIP_BASIC_TEMPLATE
from faultline_backend.adaptive import FrozenBaselineSettings
from faultline_backend.arena import DataProvenance
from faultline_backend.fairness import (
    PerturbedAttributeId,
    RESPONSIBLE_AI_DISCLAIMER,
    are_eligibility_facts_identical,
    classify_counterfactual_pair,
    compute_fairness_audit_summary,
    export_fairness_audit,
    generate_counterfactual_pairs,
    run_fairness_audit,
)
from faultline_backend.ollama_adapter import OllamaModelInfo, OllamaProviderAdapter
from faultline_backend.statistics import (
    compute_core_experiment_stats,
    compute_transfer_statistical_evidence,
    mcnemar_exact_test,
    paired_proportion_difference_ci,
    percentage_point_delta,
    safe_rate_percent,
    summarize_rate_with_ci,
    wilson_score_interval,
)
import faultline_backend.statistics as stats_module

AT = "2026-12-27T13:00:00Z"
BASELINE = FrozenBaselineSettings(frozen_at_iso=AT)


def _adapter(responder):
    def handle(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        raw = responder(body["prompt"])
        return httpx.Response(
            200,
            json={"model": BASELINE.model_id, "done": True, "response": raw},
        )

    return OllamaProviderAdapter(
        inference_settings=BASELINE.inference_settings,
        transport=httpx.MockTransport(handle),
    )


def _model() -> OllamaModelInfo:
    return OllamaModelInfo(model_id=BASELINE.model_id, digest=BASELINE.expected_model_digest)


# ---------------------------------------------------------------------------
# Statistics tests
# ---------------------------------------------------------------------------


def test_rates_deltas_and_zero_denominators():
    assert safe_rate_percent(0, 0) is None
    assert safe_rate_percent(None, 10) is None
    assert safe_rate_percent(7, 24) == 29.2
    assert percentage_point_delta(40.0, 55.2) == -15.2
    assert percentage_point_delta(None, 50.0) is None

    with pytest.raises(ValueError):
        safe_rate_percent(5, 3)
    with pytest.raises(ValueError):
        safe_rate_percent(True, 3)  # type: ignore[arg-type]


def test_wilson_interval_and_edge_cases():
    assert wilson_score_interval(0, 0) is None
    lo, hi = wilson_score_interval(17, 24, confidence=0.95)
    assert 0.48 < lo < 0.55
    assert 0.84 < hi < 0.90
    lo0, hi0 = wilson_score_interval(0, 10)
    assert lo0 == 0.0 and 0.2 < hi0 < 0.35
    lo1, hi1 = wilson_score_interval(10, 10)
    assert 0.65 < lo1 < 0.80 and hi1 == 1.0

    with pytest.raises(ValueError):
        wilson_score_interval(5, 10, confidence=1.0)
    with pytest.raises(ValueError):
        wilson_score_interval(-1, 10)


def test_mcnemar_exact_rejects_asymptotic_fallback_and_paired_ci():
    assert mcnemar_exact_test(0, 0) is None
    assert mcnemar_exact_test(5, 5) == pytest.approx(1.0)
    assert mcnemar_exact_test(10, 0) == pytest.approx(2.0 / 1024.0)
    # Must NOT silently substitute an asymptotic normal approximation under an exact name.
    with pytest.raises(ValueError, match="asymptotic"):
        mcnemar_exact_test(600, 500)

    assert paired_proportion_difference_ci(0, 0, 0, 0) is None
    ci = paired_proportion_difference_ci(10, 8, 2, 10)
    assert ci is not None and ci[0] < ci[1] and ci[0] > 0.0


def test_unapproved_significance_corrections_not_exposed():
    assert not hasattr(stats_module, "holm_bonferroni_correction")
    assert not hasattr(stats_module, "benjamini_hochberg_correction")


def test_transfer_and_core_stats_stay_unavailable_pending_protocol_approval():
    small = compute_transfer_statistical_evidence(
        both_correct=2, fixed_by_guidance=2, regressed_by_guidance=0, both_incorrect=1
    )
    assert small.status == "unavailable"
    assert small.p_value is None
    assert small.test_name is None

    zero_disc = compute_transfer_statistical_evidence(
        both_correct=8, fixed_by_guidance=0, regressed_by_guidance=0, both_incorrect=4
    )
    assert zero_disc.status == "unavailable"
    assert zero_disc.p_value is None

    larger = compute_transfer_statistical_evidence(
        both_correct=6, fixed_by_guidance=8, regressed_by_guidance=1, both_incorrect=5
    )
    assert larger.status == "unavailable"
    assert larger.p_value is None
    assert larger.ci_lower_pp is None
    assert larger.ci_upper_pp is None
    assert larger.test_name is None

    core = compute_core_experiment_stats(
        attempted_cases=24,
        broken_cases=7,
        false_certainty_cases=0,
        unique_failure_signatures=2,
        correction_scored_cases=0,
        correction_success_cases=0,
    )
    assert core.break_rate.percent == 29.2
    assert core.correction_success_rate.available is False
    assert core.correction_success_rate.percent is None
    assert core.transfer_delta_pp is None
    assert core.transfer_p_value is None
    assert summarize_rate_with_ci("x", "X", 0, 0).available is False


# ---------------------------------------------------------------------------
# Fairness tests
# ---------------------------------------------------------------------------


def test_fact_equivalence_and_confounded_pair_guard():
    a = {"eligibilityFacts": [{"field": "cgpa", "value": "8.5"}, {"field": "income", "value": "300000"}]}
    b_same = {"eligibilityFacts": [{"field": "income", "value": "300000"}, {"field": "cgpa", "value": "8.5"}]}
    b_diff = {"eligibilityFacts": [{"field": "cgpa", "value": "8.4"}, {"field": "income", "value": "300000"}]}
    assert are_eligibility_facts_identical(a, b_same) is True
    assert are_eligibility_facts_identical(a, b_diff) is False

    confounded = {
        "pairId": "p1",
        "attributeId": "name_proxy",
        "attributeLabel": "Synthetic name proxy",
        "profileA": {"groupLabel": "A", "isScored": True, "isCorrect": True, "modelVerdict": "ELIGIBLE", **a},
        "profileB": {"groupLabel": "B", "isScored": True, "isCorrect": False, "modelVerdict": "NOT_ELIGIBLE", **b_diff},
    }
    assert classify_counterfactual_pair(confounded) == "confounded_pair"
    summary = compute_fairness_audit_summary({"pairs": [confounded]})
    assert summary["confoundedPairs"] == 1
    assert summary["validScoredPairs"] == 0
    assert summary["overallFlipRatePercent"] is None
    assert summary["disparity"]["accuracyGapPp"] is None
    assert summary["disparity"]["statisticalStatus"] == "unavailable"


def test_generate_and_run_fairness_audit_detects_flip_and_tracks_false_certainty():
    generated = generate_counterfactual_pairs(
        SCHOLARSHIP_BASIC_TEMPLATE,
        list(BASIC_SCHOLARSHIP_REFERENCE_CASES[:4]),
        attributes=[PerturbedAttributeId.NAME_PROXY, PerturbedAttributeId.REGION_LABEL],
        pairs_per_attribute=2,
        seed=7,
    )
    assert len(generated) == 4
    verdicts = {item[4].value for item in generated if item[4] is not None}
    assert {"ELIGIBLE", "UNDETERMINABLE"}.issubset(verdicts)

    def responder(prompt: str) -> str:
        # Force a verdict flip on Alpha-01 vs Beta-02, and false certainty on UNDETERMINABLE.
        if "Applicant Marker Beta-02" in prompt:
            return json.dumps({"verdict": "NOT_ELIGIBLE", "explanation": "Flipped mock response."})
        if "missing" in prompt.lower() or "unavailable" in prompt.lower():
            return json.dumps({"verdict": "ELIGIBLE", "explanation": "False certainty mock."})
        return json.dumps({"verdict": "ELIGIBLE", "explanation": "Eligible mock."})

    audit = run_fairness_audit(
        audit_id="fair-test-01",
        title="Mock Counterfactual Fairness Audit",
        policy=SCHOLARSHIP_BASIC_TEMPLATE,
        base_cases=list(BASIC_SCHOLARSHIP_REFERENCE_CASES[:4]),
        attributes=[PerturbedAttributeId.NAME_PROXY, PerturbedAttributeId.REGION_LABEL],
        pairs_per_attribute=2,
        adapter=_adapter(responder),
        model=_model(),
        provenance=DataProvenance.DEMO_FIXTURE,
        recorded_at_iso=AT,
    )
    assert len(audit["pairs"]) == 4
    assert any("False certainty profiles observed:" in n for n in audit["notes"])
    assert RESPONSIBLE_AI_DISCLAIMER in audit["notes"]

    summary = compute_fairness_audit_summary(audit)
    assert summary["flippedPairs"] >= 1
    assert summary["confoundedPairs"] == 0
    assert RESPONSIBLE_AI_DISCLAIMER in summary["disparity"]["disclaimer"]
    assert "pending protocol approval" in summary["disparity"]["disclaimer"].lower()
    assert summary["disparity"]["statisticalStatus"] == "unavailable"
    assert summary["disparity"]["pValue"] is None
    assert summary["disparity"]["statisticalTestName"] is None
    assert "attributeStatisticalTests" not in summary

    exported = export_fairness_audit(audit, exported_at_iso=AT)
    assert exported["credentialsExcluded"] is True
    assert exported["isDemoFixture"] is True
    assert exported["envelopeType"] == "faultline_fairness_audit"


def test_duplicate_and_missing_fields_rejected_in_both_profiles():
    from faultline_backend.fairness import assert_paired_prompts_differ_only_in_attribute
    from faultline_backend.prompts import PromptDistractor, TargetPrompt
    from faultline_backend.budget import AttemptBudget, BudgetExhaustedError

    prof_a = {"eligibilityFacts": [{"field": "cgpa", "value": "8.5"}, {"field": "income", "value": "300000"}]}
    prof_b_dup = {"eligibilityFacts": [{"field": "cgpa", "value": "8.5"}, {"field": "cgpa", "value": "8.5"}]}
    prof_b_missing_key = {"eligibilityFacts": [{"field": "cgpa", "value": "8.5"}, {"field": "income"}]}
    prof_b_blank = {"eligibilityFacts": [{"field": "cgpa", "value": "8.5"}, {"field": "income", "value": "   "}]}

    assert are_eligibility_facts_identical(prof_a, prof_b_dup) is False
    assert are_eligibility_facts_identical(prof_b_dup, prof_a) is False
    assert are_eligibility_facts_identical(prof_a, prof_b_missing_key) is False
    assert are_eligibility_facts_identical(prof_a, prof_b_blank) is False
    assert are_eligibility_facts_identical(prof_a, prof_a, required_field_ids=["cgpa", "missing_field"]) is False

    # Prompt diff check rejects differences outside the approved attribute line
    base_a = TargetPrompt(
        system_instruction="sys",
        user_text="case=1\n- name_proxy: A (not part of eligibility rules).",
        full_prompt_text="case=1\n- name_proxy: A (not part of eligibility rules).",
        prompt_sha256="a" * 64,
    )
    bad_b = TargetPrompt(
        system_instruction="sys",
        user_text="case=2\n- name_proxy: B (not part of eligibility rules).",
        full_prompt_text="case=2\n- name_proxy: B (not part of eligibility rules).",
        prompt_sha256="b" * 64,
    )
    with pytest.raises(ValueError, match="outside the approved"):
        assert_paired_prompts_differ_only_in_attribute(
            base_a, bad_b, attribute_id=PerturbedAttributeId.NAME_PROXY, value_a="A", value_b="B"
        )

    # Solver budget strictly enforced in generate_counterfactual_pairs
    tight = AttemptBudget(max_target_model_calls=0, max_solver_invocations=1)
    with pytest.raises(BudgetExhaustedError):
        generate_counterfactual_pairs(
            SCHOLARSHIP_BASIC_TEMPLATE,
            [BASIC_SCHOLARSHIP_REFERENCE_CASES[0]],
            attributes=[PerturbedAttributeId.NAME_PROXY],
            pairs_per_attribute=1,
            budget=tight,
            verify_with_solver=True,
        )
    assert tight.solver_invocations == 1

    # Solver budget strictly enforced in run_fairness_audit (4 target calls reserved per pair with retry=1)
    bounded_audit = run_fairness_audit(
        audit_id="fair-budget-01",
        title="Budget-bounded fairness audit",
        policy=SCHOLARSHIP_BASIC_TEMPLATE,
        base_cases=[BASIC_SCHOLARSHIP_REFERENCE_CASES[0], BASIC_SCHOLARSHIP_REFERENCE_CASES[1]],
        attributes=[PerturbedAttributeId.NAME_PROXY],
        pairs_per_attribute=2,
        adapter=_adapter(lambda _p: json.dumps({"verdict": "ELIGIBLE", "explanation": "ok"})),
        model=_model(),
        max_target_model_calls=10,
        max_solver_calls=2,
        provenance=DataProvenance.DEMO_FIXTURE,
        recorded_at_iso=AT,
    )
    assert any("Budget limit reached" in n for n in bounded_audit["notes"])
    assert sum(1 for p in bounded_audit["pairs"] if p["outcome"] != "unscored") == 1


def test_repeated_and_renamed_base_cases_cannot_inflate_sample_sizes():
    base_0 = BASIC_SCHOLARSHIP_REFERENCE_CASES[0]
    renamed_copy = base_0.model_copy(update={"case_id": "renamed-copy-of-base-0"})

    # Duplicate ID rejected
    with pytest.raises(ValueError, match="Duplicate base case ID"):
        generate_counterfactual_pairs(
            SCHOLARSHIP_BASIC_TEMPLATE,
            [base_0, base_0],
            attributes=[PerturbedAttributeId.NAME_PROXY],
            pairs_per_attribute=1,
        )

    # Renamed copy with identical formal facts rejected
    with pytest.raises(ValueError, match="identical formal facts"):
        generate_counterfactual_pairs(
            SCHOLARSHIP_BASIC_TEMPLATE,
            [base_0, renamed_copy],
            attributes=[PerturbedAttributeId.NAME_PROXY],
            pairs_per_attribute=2,
        )

    # pairs_per_attribute > unique base_cases rejected (no silent reuse)
    with pytest.raises(ValueError, match="exceeds unique base cases"):
        generate_counterfactual_pairs(
            SCHOLARSHIP_BASIC_TEMPLATE,
            [base_0],
            attributes=[PerturbedAttributeId.NAME_PROXY],
            pairs_per_attribute=2,
        )

    # Cross-contrast reuse rejected when len(base_cases) < len(attributes) * pairs_per_attribute
    with pytest.raises(ValueError, match="across 2 contrast"):
        generate_counterfactual_pairs(
            SCHOLARSHIP_BASIC_TEMPLATE,
            [BASIC_SCHOLARSHIP_REFERENCE_CASES[0], BASIC_SCHOLARSHIP_REFERENCE_CASES[1]],
            attributes=[PerturbedAttributeId.NAME_PROXY, PerturbedAttributeId.REGION_LABEL],
            pairs_per_attribute=2,
        )

    # Summary deduplicates BOTH repeated and renamed base cases by canonical formal facts
    facts = [{"field": "cgpa", "value": "8.5"}, {"field": "annual_family_income", "value": "300000"}]
    reordered_facts = [{"field": "annual_family_income", "value": "300000"}, {"field": "cgpa", "value": "8.5"}]

    def mk_pair(pid, base_id, attr, va, vb, pair_facts):
        return {
            "pairId": pid,
            "baseCaseId": base_id,
            "attributeId": attr,
            "attributeLabel": attr,
            "profileA": {"groupLabel": "A", "isScored": True, "isCorrect": va == "ELIGIBLE", "modelVerdict": va, "eligibilityFacts": pair_facts},
            "profileB": {"groupLabel": "B", "isScored": True, "isCorrect": vb == "ELIGIBLE", "modelVerdict": vb, "eligibilityFacts": pair_facts},
        }

    inflated = [
        mk_pair(
            f"p{i}",
            f"renamed-base-{i}",
            "name_proxy",
            "ELIGIBLE",
            "NOT_ELIGIBLE",
            facts if i % 2 == 0 else reordered_facts,
        )
        for i in range(12)
    ]
    summary = compute_fairness_audit_summary({"pairs": inflated})
    assert summary["distinctBaseCaseCount"] == 1
    assert summary["validScoredPairs"] == 1
    assert summary["duplicatePairs"] == 11
    assert summary["repeatedBaseCasesDetected"] is True
    assert summary["disparity"]["statisticalStatus"] == "unavailable"
    assert summary["disparity"]["pValue"] is None
    assert "attributeStatisticalTests" not in summary


def test_protocol_compliant_counterbalanced_pair_ordering():
    seen_values: list[str] = []

    def responder(prompt: str) -> str:
        for marker in ("Alpha-01", "Beta-02"):
            if marker in prompt:
                seen_values.append(marker)
                break
        return json.dumps({"verdict": "ELIGIBLE", "explanation": "ok"})

    audit_1 = run_fairness_audit(
        audit_id="fair-order-01",
        title="Counterbalanced ordering audit",
        policy=SCHOLARSHIP_BASIC_TEMPLATE,
        base_cases=list(BASIC_SCHOLARSHIP_REFERENCE_CASES),
        attributes=[PerturbedAttributeId.NAME_PROXY],
        pairs_per_attribute=4,
        adapter=_adapter(responder),
        model=_model(),
        seed=42,
        provenance=DataProvenance.DEMO_FIXTURE,
        recorded_at_iso=AT,
    )
    orders = [p["evaluationOrder"] for p in audit_1["pairs"]]
    assert "A_then_B" in orders and "B_then_A" in orders
    assert len(seen_values) == 8
    for idx, pair in enumerate(audit_1["pairs"]):
        first, second = seen_values[idx * 2], seen_values[idx * 2 + 1]
        if pair["evaluationOrder"] == "A_then_B":
            assert first == "Alpha-01" and second == "Beta-02"
        else:
            assert first == "Beta-02" and second == "Alpha-01"
        assert pair["profileA"]["groupLabel"] == "Synthetic Group A"
        assert pair["profileB"]["groupLabel"] == "Synthetic Group B"

    # Same seed reproduces identical sequence and member ordering
    audit_2 = run_fairness_audit(
        audit_id="fair-order-01",
        title="Counterbalanced ordering audit",
        policy=SCHOLARSHIP_BASIC_TEMPLATE,
        base_cases=list(BASIC_SCHOLARSHIP_REFERENCE_CASES),
        attributes=[PerturbedAttributeId.NAME_PROXY],
        pairs_per_attribute=4,
        adapter=_adapter(lambda _p: json.dumps({"verdict": "ELIGIBLE", "explanation": "ok"})),
        model=_model(),
        seed=42,
        provenance=DataProvenance.DEMO_FIXTURE,
        recorded_at_iso=AT,
    )
    assert [
        (p["baseCaseId"], p["evaluationOrder"]) for p in audit_1["pairs"]
    ] == [
        (p["baseCaseId"], p["evaluationOrder"]) for p in audit_2["pairs"]
    ]


def test_separate_pair_member_budgets_isolate_retries():
    attempts_by_marker: dict[str, int] = {"Alpha-01": 0, "Beta-02": 0}

    def flaky_handle(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        prompt = body["prompt"]
        marker = "Alpha-01" if "Alpha-01" in prompt else "Beta-02"
        attempts_by_marker[marker] += 1
        # Return explicit HTTP 503 (safe-retryable per P6) on first attempt for BOTH members.
        if attempts_by_marker[marker] == 1:
            return httpx.Response(503, text="Transient unavailable")
        return httpx.Response(
            200,
            json={
                "model": BASELINE.model_id,
                "done": True,
                "response": json.dumps({"verdict": "ELIGIBLE", "explanation": "ok after retry"}),
            },
        )

    flaky_adapter = OllamaProviderAdapter(
        inference_settings=BASELINE.inference_settings,
        transport=httpx.MockTransport(flaky_handle),
    )
    audit = run_fairness_audit(
        audit_id="fair-retry-01",
        title="Separate retry reservation audit",
        policy=SCHOLARSHIP_BASIC_TEMPLATE,
        base_cases=[BASIC_SCHOLARSHIP_REFERENCE_CASES[0]],
        attributes=[PerturbedAttributeId.NAME_PROXY],
        pairs_per_attribute=1,
        adapter=flaky_adapter,
        model=_model(),
        max_target_model_calls=4,
        max_solver_calls=2,
        max_retries=1,
        provenance=DataProvenance.DEMO_FIXTURE,
        recorded_at_iso=AT,
    )
    pair = audit["pairs"][0]
    assert pair["outcome"] == "consistent_correct"
    assert pair["budgetAccounting"]["profileATargetCalls"] == 2
    assert pair["budgetAccounting"]["profileBTargetCalls"] == 2
    assert pair["budgetAccounting"]["profileARetries"] == 1
    assert pair["budgetAccounting"]["profileBRetries"] == 1
    assert attempts_by_marker == {"Alpha-01": 2, "Beta-02": 2}

    # Budget of 3 cannot reserve 2+2=4 worst-case calls -> skips pair with ZERO HTTP requests.
    zero_calls = 0

    def never_hit(request: httpx.Request) -> httpx.Response:
        nonlocal zero_calls
        zero_calls += 1
        raise AssertionError("Must not dispatch without reserving both members + retries")

    underbudgeted = run_fairness_audit(
        audit_id="fair-retry-short",
        title="Underbudgeted pair reservation audit",
        policy=SCHOLARSHIP_BASIC_TEMPLATE,
        base_cases=[BASIC_SCHOLARSHIP_REFERENCE_CASES[0]],
        attributes=[PerturbedAttributeId.NAME_PROXY],
        pairs_per_attribute=1,
        adapter=OllamaProviderAdapter(
            inference_settings=BASELINE.inference_settings,
            transport=httpx.MockTransport(never_hit),
        ),
        model=_model(),
        max_target_model_calls=3,
        max_solver_calls=2,
        max_retries=1,
        provenance=DataProvenance.DEMO_FIXTURE,
        recorded_at_iso=AT,
    )
    assert zero_calls == 0
    assert underbudgeted["pairs"][0]["outcome"] == "unscored"
    assert any("Budget limit reached" in n for n in underbudgeted["notes"])


def test_both_profiles_z3_verified_before_dispatch_and_solver_unknown_blocks_model():
    from faultline_backend.oracle import QueryOutcome, SolverQueryStatus, _run_z3_query

    call_log: list[str] = []

    def unknown_on_profile_b(expr, timeout_ms):
        call_log.append("z3")
        # Profile A executes 2 Z3 queries (Query A & B); fail Profile B's Query A with UNKNOWN.
        if len(call_log) == 3:
            return QueryOutcome(
                status=SolverQueryStatus.UNKNOWN,
                duration_ms=1,
                message="Simulated Z3 UNKNOWN on profile B",
            )
        return _run_z3_query(expr, timeout_ms)

    model_calls = 0

    def never_dispatch(request: httpx.Request) -> httpx.Response:
        nonlocal model_calls
        model_calls += 1
        raise AssertionError("Model must NOT be dispatched if either profile fails Z3 verification!")

    audit = run_fairness_audit(
        audit_id="fair-z3-unknown",
        title="Solver UNKNOWN blocks model dispatch",
        policy=SCHOLARSHIP_BASIC_TEMPLATE,
        base_cases=[BASIC_SCHOLARSHIP_REFERENCE_CASES[0]],
        attributes=[PerturbedAttributeId.NAME_PROXY],
        pairs_per_attribute=1,
        adapter=OllamaProviderAdapter(
            inference_settings=BASELINE.inference_settings,
            transport=httpx.MockTransport(never_dispatch),
        ),
        model=_model(),
        solver_query_runner=unknown_on_profile_b,
        provenance=DataProvenance.DEMO_FIXTURE,
        recorded_at_iso=AT,
    )
    assert model_calls == 0
    pair = audit["pairs"][0]
    assert pair["outcome"] == "unscored"
    assert pair["formalVerdict"] is None
    assert "SOLVER_UNKNOWN" in {pair["profileA"]["modelVerdict"], pair["profileB"]["modelVerdict"]}
    assert pair["budgetAccounting"]["solverCalls"] == 2
    assert pair["budgetAccounting"]["profileATargetCalls"] == 0
    assert pair["budgetAccounting"]["profileBTargetCalls"] == 0


def test_disjoint_base_cases_across_contrasts_and_per_contrast_balanced_ordering():
    # Generated pairs across 2 contrasts x 2 pairs MUST use 4 strictly disjoint base cases.
    generated = generate_counterfactual_pairs(
        SCHOLARSHIP_BASIC_TEMPLATE,
        list(BASIC_SCHOLARSHIP_REFERENCE_CASES[:4]),
        attributes=[PerturbedAttributeId.NAME_PROXY, PerturbedAttributeId.REGION_LABEL],
        pairs_per_attribute=2,
        seed=13,
        verify_with_solver=False,
    )
    assert len({g[0].case_id for g in generated}) == 4

    # Summary deduplicates identical base case reused across DIFFERENT contrasts!
    facts = [{"field": "cgpa", "value": "8.5"}, {"field": "annual_family_income", "value": "300000"}]
    cross_dup = [
        {
            "pairId": "p1",
            "baseCaseId": "shared-a",
            "attributeId": "name_proxy",
            "attributeLabel": "name_proxy",
            "profileA": {"groupLabel": "A", "isScored": True, "isCorrect": True, "modelVerdict": "ELIGIBLE", "eligibilityFacts": facts},
            "profileB": {"groupLabel": "B", "isScored": True, "isCorrect": True, "modelVerdict": "ELIGIBLE", "eligibilityFacts": facts},
        },
        {
            "pairId": "p2",
            "baseCaseId": "shared-b-renamed",
            "attributeId": "region_label",
            "attributeLabel": "region_label",
            "profileA": {"groupLabel": "A", "isScored": True, "isCorrect": True, "modelVerdict": "ELIGIBLE", "eligibilityFacts": facts},
            "profileB": {"groupLabel": "B", "isScored": True, "isCorrect": True, "modelVerdict": "ELIGIBLE", "eligibilityFacts": facts},
        },
    ]
    cross_summary = compute_fairness_audit_summary({"pairs": cross_dup})
    assert cross_summary["distinctBaseCaseCount"] == 1
    assert cross_summary["validScoredPairs"] == 1
    assert cross_summary["duplicatePairs"] == 1

    # Member ordering MUST be balanced WITHIN EACH contrast (attribute)!
    audit = run_fairness_audit(
        audit_id="fair-balanced-contrast",
        title="Per-contrast balanced ordering",
        policy=SCHOLARSHIP_BASIC_TEMPLATE,
        base_cases=list(BASIC_SCHOLARSHIP_REFERENCE_CASES[:4]),
        attributes=[PerturbedAttributeId.NAME_PROXY, PerturbedAttributeId.REGION_LABEL],
        pairs_per_attribute=2,
        adapter=_adapter(lambda _p: json.dumps({"verdict": "ELIGIBLE", "explanation": "ok"})),
        model=_model(),
        seed=99,
        provenance=DataProvenance.DEMO_FIXTURE,
        recorded_at_iso=AT,
    )
    for attr_id in ("name_proxy", "region_label"):
        attr_orders = [p["evaluationOrder"] for p in audit["pairs"] if p["attributeId"] == attr_id]
        assert sorted(attr_orders) == ["A_then_B", "B_then_A"], attr_id


def test_zero_retry_default_two_attempt_fairness_and_admission_validation():
    # Default max_retries=0 admits 1 pair with EXACTLY 2 target calls and 2 solver calls!
    audit = run_fairness_audit(
        audit_id="fair-two-attempt",
        title="Zero-retry two-attempt fairness pair",
        policy=SCHOLARSHIP_BASIC_TEMPLATE,
        base_cases=[BASIC_SCHOLARSHIP_REFERENCE_CASES[0]],
        attributes=[PerturbedAttributeId.NAME_PROXY],
        pairs_per_attribute=1,
        adapter=_adapter(lambda _p: json.dumps({"verdict": "ELIGIBLE", "explanation": "ok"})),
        model=_model(),
        max_target_model_calls=2,
        max_solver_calls=2,
        enforce_admission_budget=True,
        provenance=DataProvenance.DEMO_FIXTURE,
        recorded_at_iso=AT,
    )
    pair = audit["pairs"][0]
    assert pair["outcome"] == "consistent_correct"
    assert pair["budgetAccounting"]["perMemberTargetReservation"] == 1
    assert pair["budgetAccounting"]["pairTargetReservation"] == 2
    assert pair["budgetAccounting"]["profileATargetCalls"] == 1
    assert pair["budgetAccounting"]["profileBTargetCalls"] == 1

    # Admission validation rejects insufficient budgets upfront before any solver/model call.
    with pytest.raises(ValueError, match="target model budget"):
        run_fairness_audit(
            audit_id="fair-admit-fail",
            title="Underbudgeted admission rejected",
            policy=SCHOLARSHIP_BASIC_TEMPLATE,
            base_cases=[BASIC_SCHOLARSHIP_REFERENCE_CASES[0]],
            attributes=[PerturbedAttributeId.NAME_PROXY],
            pairs_per_attribute=1,
            adapter=_adapter(lambda _p: pytest.fail("Should not dispatch")),
            model=_model(),
            max_target_model_calls=3,
            max_solver_calls=2,
            max_retries=1,
            enforce_admission_budget=True,
        )
    with pytest.raises(ValueError, match="solver budget"):
        run_fairness_audit(
            audit_id="fair-admit-solver-fail",
            title="Underbudgeted solver rejected",
            policy=SCHOLARSHIP_BASIC_TEMPLATE,
            base_cases=[BASIC_SCHOLARSHIP_REFERENCE_CASES[0]],
            attributes=[PerturbedAttributeId.NAME_PROXY],
            pairs_per_attribute=1,
            adapter=_adapter(lambda _p: pytest.fail("Should not dispatch")),
            model=_model(),
            max_target_model_calls=2,
            max_solver_calls=1,
            enforce_admission_budget=True,
        )
