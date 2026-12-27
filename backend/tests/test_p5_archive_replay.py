"""Offline verification of the untouched, local P5 result bundle."""

import hashlib
from decimal import Decimal
from itertools import product
from pathlib import Path

import pytest
import z3

from faultline_backend import DataPartition, SCHOLARSHIP_BASIC_TEMPLATE, SyntheticCaseRecord, verify_policy
from faultline_backend.pilot import _compute_selection_sha256, derive_pilot_metrics, load_pilot_result, summarize_resources
from faultline_backend.prompts import build_scored_prompt_for_record
from faultline_backend.response_parsing import parse_model_response


ARCHIVE = Path(__file__).resolve().parents[2] / "pilot-results" / "p5-pilot-discovery-v1.json"
ARCHIVE_SHA256 = "279afa72d2ff85e3db156ec838d5f3419acf64fdd76924565a67f7cc1fb873b8"


def _independent_label(case):
    facts = {
        fact.field_id: {Decimal(assertion.value) for assertion in fact.assertions}
        for fact in case.facts
    }

    def representatives(field, default):
        values = facts.get(field, set())
        return tuple(values) if len(values) == 1 else (() if values else default)

    cgpas = representatives("cgpa", (Decimal(0), Decimal(10)))
    incomes = representatives("annual_family_income", (Decimal(0), Decimal(500001)))
    outcomes = {cgpa >= 8 and income <= 500000 for cgpa, income in product(cgpas, incomes) if 0 <= cgpa <= 10 and income >= 0}
    return {
        frozenset(): "CONTRADICTORY", frozenset({True}): "ELIGIBLE",
        frozenset({False}): "NOT_ELIGIBLE", frozenset({True, False}): "UNDETERMINABLE",
    }[frozenset(outcomes)]


@pytest.mark.skipif(not ARCHIVE.is_file(), reason="Local P5 evidence is intentionally excluded from source control")
def test_saved_pilot_hash_labels_prompts_responses_and_metrics():
    assert hashlib.sha256(ARCHIVE.read_bytes()).hexdigest() == ARCHIVE_SHA256
    result = load_pilot_result(ARCHIVE)
    plan = result.plan
    assert plan.selection_sha256 == _compute_selection_sha256(
        plan.config, plan.policy_hash, plan.dataset_manifest_sha256, [item.case_id for item in plan.cases],
    )
    assert derive_pilot_metrics(result.raw_evidence_records, planned_cases=24) == result.metrics
    assert summarize_resources(result.resource_samples) == result.resource_summary
    assert result.metrics.correct_count == 17 and result.metrics.total_attempt_count == 24
    by_case = {item.case_id: item for item in result.raw_evidence_records}
    assert len(by_case) == len(plan.cases) == 24
    for item in plan.cases:
        raw = by_case[item.case_id]
        candidate = item.generated_case
        case = candidate.applicant_case
        assert _independent_label(case) == raw.formal_verdict.value == item.formal_verdict.value
        assert verify_policy(SCHOLARSHIP_BASIC_TEMPLATE, case).verdict == raw.formal_verdict
        record = SyntheticCaseRecord(record_id=case.case_id, partition=DataPartition.DISCOVERY, applicant_case=case)
        prompt = build_scored_prompt_for_record(SCHOLARSHIP_BASIC_TEMPLATE, record, candidate.distractors)
        assert prompt.prompt_sha256 == raw.prompt_sha256 and prompt.full_prompt_text == raw.prompt_text
        assert parse_model_response(raw.raw_model_response_text).verdict == raw.parsed_model_verdict
        query_a, query_b = raw.solver_expression.split("; Query B:", 1)
        for query, expected in ((query_a, raw.solver_query_a_status), ("; Query B:" + query_b, raw.solver_query_b_status)):
            solver = z3.Solver()
            solver.from_string(query.replace("(check-sat)", ""))
            assert str(solver.check()).upper() == expected
