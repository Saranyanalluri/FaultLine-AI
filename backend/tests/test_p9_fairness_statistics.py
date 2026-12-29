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
    benjamini_hochberg_correction,
    compute_core_experiment_stats,
    compute_transfer_statistical_evidence,
    holm_bonferroni_correction,
    mcnemar_exact_test,
    paired_proportion_difference_ci,
    percentage_point_delta,
    safe_rate_percent,
    summarize_rate_with_ci,
    wilson_score_interval,
)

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


def test_mcnemar_exact_and_paired_ci():
    assert mcnemar_exact_test(0, 0) is None
    assert mcnemar_exact_test(5, 5) == pytest.approx(1.0)
    assert mcnemar_exact_test(10, 0) == pytest.approx(2.0 / 1024.0)
    # Large sample continuity-corrected branch
    p_large = mcnemar_exact_test(600, 500)
    assert p_large is not None and 0.0 < p_large < 0.01

    assert paired_proportion_difference_ci(0, 0, 0, 0) is None
    ci = paired_proportion_difference_ci(10, 8, 2, 10)
    assert ci is not None and ci[0] < ci[1] and ci[0] > 0.0


def test_multiple_comparison_corrections_preserve_nulls():
    raw = [0.01, None, 0.04, 0.20]
    holm = holm_bonferroni_correction(raw)
    assert holm[1] is None
    assert holm[0] == pytest.approx(0.03)
    assert holm[2] == pytest.approx(0.08)
    assert holm[3] == pytest.approx(0.20)

    bh = benjamini_hochberg_correction(raw)
    assert bh[1] is None
    assert bh[0] == pytest.approx(0.03)
    assert bh[2] == pytest.approx(0.06)
    assert bh[3] == pytest.approx(0.20)

    with pytest.raises(ValueError):
        holm_bonferroni_correction([1.5])
    with pytest.raises(ValueError):
        benjamini_hochberg_correction([-0.1])


def test_transfer_and_core_stats_null_semantics():
    small = compute_transfer_statistical_evidence(
        both_correct=2, fixed_by_guidance=2, regressed_by_guidance=0, both_incorrect=1
    )
    assert small.status == "insufficient_sample"
    assert small.p_value is None

    zero_disc = compute_transfer_statistical_evidence(
        both_correct=8, fixed_by_guidance=0, regressed_by_guidance=0, both_incorrect=4
    )
    assert zero_disc.status == "unavailable"
    assert zero_disc.p_value is None

    avail = compute_transfer_statistical_evidence(
        both_correct=6, fixed_by_guidance=8, regressed_by_guidance=1, both_incorrect=5
    )
    assert avail.status == "available"
    assert avail.p_value is not None and 0.0 < avail.p_value < 0.05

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
        [BASIC_SCHOLARSHIP_REFERENCE_CASES[0], BASIC_SCHOLARSHIP_REFERENCE_CASES[2]],
        attributes=[PerturbedAttributeId.NAME_PROXY, PerturbedAttributeId.REGION_LABEL],
        pairs_per_attribute=2,
        seed=7,
    )
    assert len(generated) == 4
    assert generated[0][4].value == "ELIGIBLE"
    assert generated[1][4].value == "UNDETERMINABLE"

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
        base_cases=[BASIC_SCHOLARSHIP_REFERENCE_CASES[0], BASIC_SCHOLARSHIP_REFERENCE_CASES[2]],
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
    assert "suppressed" in summary["disparity"]["disclaimer"].lower()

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

    # Solver budget strictly enforced in run_fairness_audit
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


def test_fairness_statistics_suppress_repeated_base_cases_and_apply_holm_per_attribute():
    facts = [{"field": "cgpa", "value": "8.5"}, {"field": "annual_family_income", "value": "300000"}]

    def mk_pair(pid, base_id, attr, va, vb):
        return {
            "pairId": pid,
            "baseCaseId": base_id,
            "attributeId": attr,
            "attributeLabel": attr,
            "profileA": {"groupLabel": "A", "isScored": True, "isCorrect": va == "ELIGIBLE", "modelVerdict": va, "eligibilityFacts": facts},
            "profileB": {"groupLabel": "B", "isScored": True, "isCorrect": vb == "ELIGIBLE", "modelVerdict": vb, "eligibilityFacts": facts},
        }

    # Repeated base cases -> pooled p-value suppressed!
    repeated = [mk_pair(f"p{i}", "same-base", "name_proxy", "ELIGIBLE", "NOT_ELIGIBLE") for i in range(12)]
    rep_summary = compute_fairness_audit_summary({"pairs": repeated})
    assert rep_summary["repeatedBaseCasesDetected"] is True
    assert rep_summary["disparity"]["statisticalStatus"] == "unavailable"
    assert rep_summary["disparity"]["pValue"] is None
    assert rep_summary["attributeStatisticalTests"][0]["status"] == "unavailable"

    # Distinct base cases across 2 attributes -> pooled p-value suppressed, per-attribute Holm-adjusted!
    distinct_multi = [
        mk_pair(f"n{i}", f"base-n-{i}", "name_proxy", "ELIGIBLE", "NOT_ELIGIBLE") for i in range(10)
    ] + [
        mk_pair(f"r{i}", f"base-r-{i}", "region_label", "ELIGIBLE", "NOT_ELIGIBLE" if i < 6 else "ELIGIBLE")
        for i in range(10)
    ]
    multi_summary = compute_fairness_audit_summary({"pairs": distinct_multi})
    assert multi_summary["repeatedBaseCasesDetected"] is False
    assert multi_summary["disparity"]["statisticalStatus"] == "unavailable"
    tests_by_attr = {t["attributeId"]: t for t in multi_summary["attributeStatisticalTests"]}
    assert tests_by_attr["name_proxy"]["status"] == "available"
    assert tests_by_attr["name_proxy"]["holmAdjustedPValue"] >= tests_by_attr["name_proxy"]["rawPValue"]
