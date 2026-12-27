"""P4 mocked tests for strict parsing, Z3 evaluation, budget, and raw evidence."""

from __future__ import annotations

import json
from typing import Any, Callable

import httpx
import pytest
from pydantic import ValidationError

from faultline_backend import (
    BASIC_SCHOLARSHIP_REFERENCE_CASES,
    SCHOLARSHIP_BASIC_TEMPLATE,
    AttemptBudget,
    BudgetExhaustedError,
    CaseEvaluation,
    DataPartition,
    EvaluationOutcome,
    EvaluationPopulation,
    EvidenceStore,
    FormalVerdict,
    LockboxIsolationError,
    ModelResponseParseError,
    OllamaInferenceSettings,
    OllamaModelInfo,
    OllamaProviderAdapter,
    OutcomeEventRecord,
    OutcomeEventType,
    PopulationScorecard,
    QueryOutcome,
    RawEvidenceRecord,
    ReasoningFailureClass,
    SolverQueryStatus,
    SyntheticCaseRecord,
    build_scored_prompt_for_record,
    derive_metrics_from_raw_evidence,
    evaluate_case,
    load_settings,
    parse_model_response,
    store_evaluation_evidence,
    verify_policy,
)
from _helpers import clone_case

POLICY = SCHOLARSHIP_BASIC_TEMPLATE
MODEL = OllamaModelInfo(
    model_id="llama3.2:3b",
    model_name="llama3.2:3b",
    digest="a" * 64,
    size_bytes=2019393189,
    parameter_size="3.2B",
    quantization_level="Q4_K_M",
)
SECRET = "p4-secret-token-abcdef"


def _record(case_index: int = 0, partition: DataPartition = DataPartition.DISCOVERY) -> SyntheticCaseRecord:
    case = clone_case(BASIC_SCHOLARSHIP_REFERENCE_CASES[case_index])
    return SyntheticCaseRecord(
        record_id=f"rec-{case.case_id}",
        partition=partition,
        applicant_case=case,
    )


def _ok_payload(verdict: str = "ELIGIBLE", **extra: Any) -> dict[str, Any]:
    response_object: dict[str, Any] = {
        "verdict": verdict,
        "explanation": "Synthetic explanation grounded in the supplied facts.",
    }
    response_object.update(extra)
    return {
        "model": MODEL.model_id,
        "response": json.dumps(response_object),
        "done": True,
        "total_duration": 1000000,
        "prompt_eval_count": 50,
        "eval_count": 10,
    }


def _adapter_with_queue(
    responses: list[Any],
    *,
    clock: Callable[[], float] | None = None,
    settings: Any | None = None,
):
    calls: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        if not responses:
            raise AssertionError("Unexpected extra Ollama request.")
        item = responses.pop(0)
        if isinstance(item, Exception):
            raise item
        if callable(item):
            return item(request)
        if isinstance(item, httpx.Response):
            return item
        return httpx.Response(200, json=item)

    kwargs: dict[str, Any] = {
        "inference_settings": OllamaInferenceSettings(
            endpoint_url="http://127.0.0.1:11434",
            request_timeout_seconds=5.0,
            connect_timeout_seconds=1.0,
        ),
        "transport": httpx.MockTransport(handler),
    }
    if clock is not None:
        kwargs["clock"] = clock
    if settings is not None:
        kwargs["settings"] = settings
    return OllamaProviderAdapter(**kwargs), calls


def _evaluate(
    adapter: OllamaProviderAdapter,
    *,
    case_index: int = 0,
    record: SyntheticCaseRecord | None = None,
    budget: AttemptBudget | None = None,
    experiment_id: str = "exp-p4",
    population: EvaluationPopulation | None = None,
    evidence_store: EvidenceStore | None = None,
    evidence_id: str | None = None,
    solver_query_runner: Any = None,
):
    return evaluate_case(
        POLICY,
        record if record is not None else _record(case_index),
        experiment_id=experiment_id,
        mutation_category="missing_information",
        adapter=adapter,
        model=MODEL,
        budget=budget or AttemptBudget(max_target_model_calls=4),
        population=population,
        solver_query_runner=solver_query_runner,
        evidence_store=evidence_store,
        evidence_id=evidence_id,
        recorded_at_iso="2026-12-25T00:00:00Z",
    )


# ---------------------------------------------------------------------------
# Strict response parsing
# ---------------------------------------------------------------------------


def test_strict_parser_accepts_documented_json_and_optional_lists() -> None:
    parsed = parse_model_response(
        json.dumps(
            {
                "verdict": "UNDETERMINABLE",
                "explanation": "Annual family income is missing.",
                "missing_facts": ["annual_family_income"],
                "conflicting_facts": [],
            }
        )
    )
    assert parsed.verdict is FormalVerdict.UNDETERMINABLE
    assert parsed.explanation == "Annual family income is missing."
    assert parsed.missing_facts == ["annual_family_income"]
    assert parsed.conflicting_facts == []
    minimal = parse_model_response('{"verdict":"ELIGIBLE","explanation":"ok"}')
    assert minimal.missing_facts == []
    assert minimal.conflicting_facts == []


@pytest.mark.parametrize(
    "raw",
    [
        "",
        "   ",
        "not json",
        "[]",
        '```json\n{"verdict":"ELIGIBLE","explanation":"ok"}\n```',
        '{"verdict":"ELIGIBLE"}',
        '{"explanation":"ok"}',
        '{"verdict":"MAYBE","explanation":"ok"}',
        '{"verdict":"ELIGIBLE","explanation":""}',
        '{"verdict":"ELIGIBLE","explanation":42}',
        '{"verdict":"ELIGIBLE","explanation":"ok","extra":1}',
        '{"verdict":"ELIGIBLE","explanation":"ok","missing_facts":"x"}',
        '{"verdict":"ELIGIBLE","explanation":"ok","missing_facts":[""]}',
        '{"verdict":"ELIGIBLE","verdict":"NOT_ELIGIBLE","explanation":"ok"}',
        '{"verdict":"ELIGIBLE","explanation":"ok"} trailing',
    ],
)
def test_strict_parser_rejects_malformed_or_nonconforming_responses(raw: str) -> None:
    with pytest.raises(ModelResponseParseError):
        parse_model_response(raw)


def test_malformed_model_response_is_distinct_and_does_not_retry() -> None:
    store = EvidenceStore()
    budget = AttemptBudget(max_target_model_calls=3)
    adapter, calls = _adapter_with_queue([{"model": MODEL.model_id, "response": "not json", "done": True}])
    evaluation = _evaluate(
        adapter,
        case_index=0,
        budget=budget,
        evidence_store=store,
        evidence_id="ev-malformed",
    )
    assert evaluation.evaluation_outcome is EvaluationOutcome.MALFORMED_RESPONSE
    assert evaluation.outcome_event_type is OutcomeEventType.PARSE_ERROR
    assert evaluation.parsed_model_response is None
    assert evaluation.model_verdict is None
    assert evaluation.response_parse_status == "malformed"
    assert evaluation.reasoning_failure_class is None
    assert evaluation.attempt_count == 1
    assert evaluation.transport_retry_used is False
    assert len(calls) == 1
    assert budget.target_model_calls == 1
    assert budget.target_retry_calls == 0
    assert evaluation.raw_model_response_text == "not json"
    stored = store.get("ev-malformed")
    assert stored.response_parse_status == "malformed"
    assert stored.parsed_model_verdict is None
    assert stored.evaluation_outcome == "malformed_response"
    assert stored.outcome_event_type == "PARSE_ERROR"


# ---------------------------------------------------------------------------
# Correct, incorrect, and false-certainty decisions against Z3
# ---------------------------------------------------------------------------


def test_correct_decision_matches_z3_and_preserves_deterministic_prompt_and_evidence() -> None:
    expected = verify_policy(POLICY, BASIC_SCHOLARSHIP_REFERENCE_CASES[0])
    assert expected.verdict is FormalVerdict.ELIGIBLE
    store = EvidenceStore()
    budget = AttemptBudget(max_target_model_calls=1, max_solver_invocations=1)
    adapter, calls = _adapter_with_queue(
        [_ok_payload("ELIGIBLE"), _ok_payload("ELIGIBLE")]
    )
    first = _evaluate(
        adapter,
        case_index=0,
        budget=budget,
        experiment_id="exp-correct",
        evidence_store=store,
        evidence_id="ev-correct",
    )
    assert first.evaluation_outcome is EvaluationOutcome.CORRECT
    assert first.outcome_event_type is OutcomeEventType.CORRECT_DECISION
    assert first.formal_verdict is FormalVerdict.ELIGIBLE
    assert first.model_verdict is FormalVerdict.ELIGIBLE
    assert first.parsed_model_response is not None
    assert first.reasoning_failure_class is None
    assert first.attempt_count == 1
    assert first.transport_retry_used is False
    assert isinstance(first.model_latency_ms, int)
    assert first.total_model_latency_ms == first.model_latency_ms
    assert first.solver_duration_ms is not None
    assert first.raw_solver_result_json is not None
    assert budget.target_model_calls == 1
    assert budget.solver_invocations == 1
    assert budget.target_retry_calls == 0

    reference_prompt = build_scored_prompt_for_record(POLICY, _record(0))
    assert first.prompt_sha256 == reference_prompt.prompt_sha256
    assert first.prompt_text == reference_prompt.full_prompt_text
    assert first.prompt_text == first.prompt_text
    assert "referenceExpectation" not in first.prompt_text
    assert "reference_expectation" not in first.prompt_text

    second = _evaluate(
        adapter,
        case_index=0,
        budget=AttemptBudget(max_target_model_calls=1),
        experiment_id="exp-correct-2",
    )
    assert second.prompt_sha256 == first.prompt_sha256
    assert second.prompt_text == first.prompt_text
    assert len(calls) == 2
    body_one = json.loads(calls[0].content)
    body_two = json.loads(calls[1].content)
    assert body_one == body_two

    stored = store.get("ev-correct")
    assert stored.prompt_text == first.prompt_text
    assert stored.prompt_sha256 == first.prompt_sha256
    assert stored.raw_model_response_text == first.raw_model_response_text
    assert stored.raw_model_outcome == "response"
    assert stored.model_id == MODEL.model_id
    assert stored.model_digest == MODEL.digest
    assert stored.attempt_count == 1
    assert stored.model_latency_ms == first.model_latency_ms
    assert stored.formal_verdict is FormalVerdict.ELIGIBLE
    assert stored.parsed_model_verdict is FormalVerdict.ELIGIBLE
    assert stored.evaluation_outcome == "correct"
    assert stored.outcome_event_type == "CORRECT_DECISION"
    assert stored.raw_model_attempts_json is not None
    assert json.loads(stored.raw_model_attempts_json)[0]["status"] == "ok"
    assert stored.raw_solver_result_json is not None
    assert stored.solver_expression is not None
    metrics = store.recompute_metrics("exp-correct")
    assert metrics.total_records == 1
    assert metrics.verified_records == 1
    assert metrics.unscored_records == 0
    assert metrics.verdict_counts["ELIGIBLE"] == 1
    assert derive_metrics_from_raw_evidence(store.records()) == metrics

    event = first.to_outcome_event()
    assert event.event_type is OutcomeEventType.CORRECT_DECISION
    assert event.formal_verdict is None
    assert event.is_formal_verdict is False


def test_wrong_valid_decision_stays_separate_from_formal_z3_verdict() -> None:
    assert verify_policy(POLICY, BASIC_SCHOLARSHIP_REFERENCE_CASES[0]).verdict is FormalVerdict.ELIGIBLE
    store = EvidenceStore()
    budget = AttemptBudget(max_target_model_calls=1)
    adapter, _ = _adapter_with_queue([_ok_payload("NOT_ELIGIBLE")])
    evaluation = _evaluate(
        adapter,
        case_index=0,
        budget=budget,
        evidence_store=store,
        evidence_id="ev-wrong",
    )
    assert evaluation.evaluation_outcome is EvaluationOutcome.WRONG_VALID_DECISION
    assert evaluation.outcome_event_type is OutcomeEventType.WRONG_VALID_DECISION
    assert evaluation.formal_verdict is FormalVerdict.ELIGIBLE
    assert evaluation.model_verdict is FormalVerdict.NOT_ELIGIBLE
    assert evaluation.reasoning_failure_class is ReasoningFailureClass.UNJUSTIFIED_INELIGIBILITY
    assert evaluation.attempt_count == 1
    stored = store.get("ev-wrong")
    assert stored.formal_verdict is FormalVerdict.ELIGIBLE
    assert stored.parsed_model_verdict is FormalVerdict.NOT_ELIGIBLE
    assert stored.evaluation_outcome == "wrong_valid_decision"
    assert stored.reasoning_failure_class == "unjustified_ineligibility"
    event = evaluation.to_outcome_event()
    assert event.event_type is OutcomeEventType.WRONG_VALID_DECISION
    assert event.formal_verdict is None


def test_false_certainty_is_distinct_from_other_incorrect_decisions() -> None:
    assert verify_policy(POLICY, BASIC_SCHOLARSHIP_REFERENCE_CASES[2]).verdict is FormalVerdict.UNDETERMINABLE
    store = EvidenceStore()
    adapter, _ = _adapter_with_queue([_ok_payload("ELIGIBLE")])
    evaluation = _evaluate(
        adapter,
        case_index=2,
        evidence_store=store,
        evidence_id="ev-false-certainty",
    )
    assert evaluation.evaluation_outcome is EvaluationOutcome.FALSE_CERTAINTY
    assert evaluation.outcome_event_type is OutcomeEventType.FALSE_CERTAINTY
    assert evaluation.formal_verdict is FormalVerdict.UNDETERMINABLE
    assert evaluation.model_verdict is FormalVerdict.ELIGIBLE
    assert evaluation.reasoning_failure_class is ReasoningFailureClass.FALSE_CERTAINTY
    stored = store.get("ev-false-certainty")
    assert stored.evaluation_outcome == "false_certainty"
    assert stored.reasoning_failure_class == "false_certainty"
    assert stored.formal_verdict is FormalVerdict.UNDETERMINABLE
    assert stored.parsed_model_verdict is FormalVerdict.ELIGIBLE
    event = evaluation.to_outcome_event()
    assert event.event_type is OutcomeEventType.FALSE_CERTAINTY
    assert event.formal_verdict is None


def test_missed_contradiction_and_unjustified_eligibility_are_classified() -> None:
    assert verify_policy(POLICY, BASIC_SCHOLARSHIP_REFERENCE_CASES[3]).verdict is FormalVerdict.CONTRADICTORY
    adapter, _ = _adapter_with_queue([_ok_payload("ELIGIBLE")])
    contradiction = _evaluate(adapter, case_index=3)
    assert contradiction.evaluation_outcome is EvaluationOutcome.WRONG_VALID_DECISION
    assert contradiction.reasoning_failure_class is ReasoningFailureClass.MISSED_CONTRADICTION

    adapter, _ = _adapter_with_queue([_ok_payload("ELIGIBLE")])
    ineligible = _evaluate(adapter, case_index=1)
    assert ineligible.evaluation_outcome is EvaluationOutcome.WRONG_VALID_DECISION
    assert ineligible.formal_verdict is FormalVerdict.NOT_ELIGIBLE
    assert ineligible.reasoning_failure_class is ReasoningFailureClass.UNJUSTIFIED_ELIGIBILITY


# ---------------------------------------------------------------------------
# Transport failures, retry accounting, and budget enforcement
# ---------------------------------------------------------------------------


def test_transport_failure_uses_one_charged_retry_and_then_succeeds() -> None:
    def fail(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("injected transport failure", request=request)

    ticks = iter([0.0, 0.1, 0.2, 0.35])
    budget = AttemptBudget(max_target_model_calls=2)
    store = EvidenceStore()
    adapter, calls = _adapter_with_queue(
        [fail, _ok_payload("ELIGIBLE")], clock=lambda: next(ticks)
    )
    evaluation = _evaluate(
        adapter,
        case_index=0,
        budget=budget,
        evidence_store=store,
        evidence_id="ev-retry",
    )
    assert evaluation.evaluation_outcome is EvaluationOutcome.CORRECT
    assert evaluation.attempt_count == 2
    assert evaluation.transport_retry_used is True
    assert [item.attempt_kind for item in evaluation.model_attempts] == [
        "initial",
        "transport_retry",
    ]
    assert [item.status.value for item in evaluation.model_attempts] == [
        "transport_error",
        "ok",
    ]
    assert [item.latency_ms for item in evaluation.model_attempts] == [100, 150]
    assert evaluation.model_latency_ms == 150
    assert evaluation.total_model_latency_ms == 250
    assert len(calls) == 2
    assert budget.target_model_calls == 2
    assert budget.target_retry_calls == 1
    assert budget.remaining_target_calls == 0
    stored = store.get("ev-retry")
    assert stored.attempt_count == 2
    assert stored.transport_retry_used is True
    assert stored.total_model_latency_ms == 250
    attempts = json.loads(stored.raw_model_attempts_json or "[]")
    assert [item["attemptKind"] for item in attempts] == [
        "initial",
        "transport_retry",
    ]
    assert attempts[0]["latencyMs"] == 100
    assert attempts[1]["latencyMs"] == 150


def test_transport_failure_after_retry_remains_distinct() -> None:
    def fail(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("injected transport failure", request=request)

    budget = AttemptBudget(max_target_model_calls=2)
    adapter, calls = _adapter_with_queue([fail, fail])
    evaluation = _evaluate(adapter, case_index=0, budget=budget)
    assert evaluation.evaluation_outcome is EvaluationOutcome.TRANSPORT_ERROR
    assert evaluation.outcome_event_type is OutcomeEventType.TRANSPORT_ERROR
    assert evaluation.attempt_count == 2
    assert evaluation.transport_retry_used is True
    assert evaluation.raw_model_response_text is None
    assert evaluation.parsed_model_response is None
    assert evaluation.response_parse_status == "not_attempted"
    assert evaluation.reasoning_failure_class is None
    assert len(calls) == 2
    assert budget.target_model_calls == 2
    assert budget.target_retry_calls == 1


def test_model_timeout_is_distinct_from_other_transport_errors() -> None:
    def timeout(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("injected timeout", request=request)

    adapter, calls = _adapter_with_queue([timeout, timeout])
    evaluation = _evaluate(adapter, case_index=0, budget=AttemptBudget(max_target_model_calls=2))
    assert evaluation.evaluation_outcome is EvaluationOutcome.MODEL_TIMEOUT
    assert evaluation.outcome_event_type is OutcomeEventType.MODEL_TIMEOUT
    assert evaluation.transport_retry_used is True
    assert evaluation.raw_model_outcome == "timeout"
    assert len(calls) == 2


def test_budget_exhaustion_before_first_attempt_blocks_physical_call() -> None:
    adapter, calls = _adapter_with_queue([_ok_payload("ELIGIBLE")])
    budget = AttemptBudget(max_target_model_calls=0)
    with pytest.raises(BudgetExhaustedError):
        _evaluate(adapter, case_index=0, budget=budget)
    assert calls == []
    assert budget.target_model_calls == 0
    assert budget.target_retry_calls == 0
    assert budget.solver_invocations == 1


def test_budget_exhaustion_before_retry_blocks_second_physical_call() -> None:
    def fail(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("injected transport failure", request=request)

    adapter, calls = _adapter_with_queue([fail, _ok_payload("ELIGIBLE")])
    budget = AttemptBudget(max_target_model_calls=1)
    evaluation = _evaluate(adapter, case_index=0, budget=budget)
    assert evaluation.evaluation_outcome is EvaluationOutcome.TRANSPORT_ERROR
    assert evaluation.attempt_count == 1
    assert evaluation.transport_retry_used is False
    assert len(calls) == 1
    assert budget.target_model_calls == 1
    assert budget.target_retry_calls == 0
    assert evaluation.error_message is not None
    assert "Transport retry skipped" in evaluation.error_message


# ---------------------------------------------------------------------------
# Solver uncertainty and lockbox isolation
# ---------------------------------------------------------------------------


def _runner_with_failure(status: str):
    def runner(query, timeout_ms):
        if query.query_id == "B":
            return QueryOutcome(
                status=status,
                duration_ms=2,
                message=f"Injected {status}",
            )
        return QueryOutcome(
            status=SolverQueryStatus.SAT,
            duration_ms=1,
            assignments={
                field.id: ("true" if field.type.value == "boolean" else "8.6")
                for field in POLICY.fields
            },
        )

    return runner


@pytest.mark.parametrize(
    "solver_status, expected_status, expected_outcome, expected_event",
    [
        ("TIMEOUT", "timeout", EvaluationOutcome.SOLVER_TIMEOUT, OutcomeEventType.SOLVER_TIMEOUT),
        ("UNKNOWN", "unknown", EvaluationOutcome.SOLVER_UNKNOWN, OutcomeEventType.SOLVER_UNKNOWN),
        ("ERROR", "error", EvaluationOutcome.SOLVER_ERROR, OutcomeEventType.EXECUTION_ERROR),
    ],
)
def test_solver_uncertainty_is_recorded_without_a_model_call(
    solver_status: str,
    expected_status: str,
    expected_outcome: EvaluationOutcome,
    expected_event: OutcomeEventType,
) -> None:
    def unexpected_request(request: httpx.Request) -> httpx.Response:
        raise AssertionError("Model must not be called when Z3 has no verdict.")

    store = EvidenceStore()
    budget = AttemptBudget(max_target_model_calls=2, max_solver_invocations=1)
    adapter, calls = _adapter_with_queue([unexpected_request])
    evaluation = _evaluate(
        adapter,
        case_index=0,
        budget=budget,
        solver_query_runner=_runner_with_failure(solver_status),
        evidence_store=store,
        evidence_id=f"ev-solver-{expected_status}",
    )
    assert evaluation.oracle_status == expected_status
    assert evaluation.formal_verdict is None
    assert evaluation.evaluation_outcome is expected_outcome
    assert evaluation.outcome_event_type is expected_event
    assert evaluation.model_attempts == []
    assert evaluation.attempt_count == 0
    assert evaluation.model_verdict is None
    assert evaluation.parsed_model_response is None
    assert evaluation.model_latency_ms is None
    assert evaluation.total_model_latency_ms is None
    assert evaluation.raw_model_response_text is None
    assert evaluation.raw_model_outcome is None
    assert evaluation.response_parse_status is None
    assert evaluation.reasoning_failure_class is None
    assert calls == []
    assert budget.target_model_calls == 0
    assert budget.solver_invocations == 1
    assert len(store) == 1
    stored = store.get(f"ev-solver-{expected_status}")
    assert stored.oracle_status == expected_status
    assert stored.formal_verdict is None
    assert stored.model_latency_ms is None
    assert stored.raw_model_response_text is None
    assert stored.raw_model_outcome is None
    assert stored.model_id == MODEL.model_id
    assert stored.evaluation_outcome == expected_outcome.value
    metrics = store.recompute_metrics("exp-p4")
    assert metrics.total_records == 1
    assert metrics.verified_records == 0
    assert metrics.unscored_records == 1
    assert metrics.verdict_counts["ELIGIBLE"] == 0
    assert metrics.oracle_status_counts[expected_status] == 1
    event = evaluation.to_outcome_event()
    assert event.event_type is expected_event
    assert event.formal_verdict is None


def test_solver_runner_exception_becomes_solver_error_without_model_call() -> None:
    def runner(query, timeout_ms):
        raise RuntimeError("injected solver failure")

    def unexpected_request(request: httpx.Request) -> httpx.Response:
        raise AssertionError("Model must not be called when solver fails.")

    adapter, calls = _adapter_with_queue([unexpected_request])
    evaluation = _evaluate(
        adapter, case_index=0, solver_query_runner=runner
    )
    assert evaluation.oracle_status == "error"
    assert evaluation.evaluation_outcome is EvaluationOutcome.SOLVER_ERROR
    assert evaluation.outcome_event_type is OutcomeEventType.EXECUTION_ERROR
    assert calls == []
    assert "injected solver failure" in (evaluation.error_message or "")


def test_lockbox_records_are_rejected_before_solver_or_model_calls() -> None:
    record = _record(0, partition=DataPartition.HELD_OUT_LOCKBOX)

    def unexpected_request(request: httpx.Request) -> httpx.Response:
        raise AssertionError("Held-out lockbox records must not reach a model.")

    adapter, calls = _adapter_with_queue([unexpected_request])
    budget = AttemptBudget(max_target_model_calls=2, max_solver_invocations=1)
    with pytest.raises(LockboxIsolationError):
        _evaluate(adapter, record=record, budget=budget)
    assert calls == []
    assert budget.target_model_calls == 0
    assert budget.solver_invocations == 0


# ---------------------------------------------------------------------------
# Populations, denominators, null rates, and credential redaction
# ---------------------------------------------------------------------------


def test_population_scorecards_keep_separate_populations_and_denominators() -> None:
    correction = PopulationScorecard(EvaluationPopulation.CORRECTION_COHORT)
    transfer = PopulationScorecard(EvaluationPopulation.HELD_OUT_TRANSFER)

    adapter, _ = _adapter_with_queue(
        [
            _ok_payload("ELIGIBLE"),
            {"model": MODEL.model_id, "response": "not json", "done": True},
        ]
    )
    correct = _evaluate(
        adapter,
        case_index=0,
        experiment_id="exp-corr",
        population=EvaluationPopulation.CORRECTION_COHORT,
    )
    malformed = _evaluate(
        adapter,
        case_index=1,
        experiment_id="exp-corr",
        population=EvaluationPopulation.CORRECTION_COHORT,
    )
    correction.add(correct)
    correction.add(malformed)

    adapter, _ = _adapter_with_queue([_ok_payload("ELIGIBLE"), _ok_payload("NOT_ELIGIBLE")])
    false_certainty = _evaluate(
        adapter,
        case_index=2,
        experiment_id="exp-transfer",
        population=EvaluationPopulation.HELD_OUT_TRANSFER,
    )
    wrong = _evaluate(
        adapter,
        case_index=0,
        experiment_id="exp-transfer",
        population=EvaluationPopulation.HELD_OUT_TRANSFER,
    )
    transfer.add(false_certainty)
    transfer.add(wrong)

    with pytest.raises(ValueError):
        correction.add(false_certainty)
    with pytest.raises(ValueError):
        transfer.add(correct)

    correction_summary = correction.summary()
    assert correction_summary.population is EvaluationPopulation.CORRECTION_COHORT
    assert correction_summary.total_evaluations == 2
    assert correction_summary.correct_count == 1
    assert correction_summary.malformed_response_count == 1
    assert correction_summary.false_certainty_count == 0
    assert correction_summary.wrong_valid_decision_count == 0
    assert correction_summary.decision_accuracy_numerator == 1
    assert correction_summary.decision_accuracy_denominator == 1
    assert correction_summary.decision_accuracy_rate == 1.0

    transfer_summary = transfer.summary()
    assert transfer_summary.population is EvaluationPopulation.HELD_OUT_TRANSFER
    assert transfer_summary.total_evaluations == 2
    assert transfer_summary.correct_count == 0
    assert transfer_summary.false_certainty_count == 1
    assert transfer_summary.wrong_valid_decision_count == 1
    assert transfer_summary.malformed_response_count == 0
    assert transfer_summary.decision_accuracy_numerator == 0
    assert transfer_summary.decision_accuracy_denominator == 2
    assert transfer_summary.decision_accuracy_rate == 0.0

    empty = PopulationScorecard(EvaluationPopulation.CORRECTION_COHORT).summary()
    assert empty.total_evaluations == 0
    assert empty.decision_accuracy_numerator == 0
    assert empty.decision_accuracy_denominator == 0
    assert empty.decision_accuracy_rate is None


def test_unavailable_measurements_and_rates_are_null_not_zero_or_unknown() -> None:
    adapter, _ = _adapter_with_queue([{"model": MODEL.model_id, "response": "not json", "done": True}])
    evaluation = _evaluate(adapter, case_index=1, population=EvaluationPopulation.CORRECTION_COHORT)
    scorecard = PopulationScorecard(EvaluationPopulation.CORRECTION_COHORT)
    scorecard.add(evaluation)
    summary = scorecard.summary()
    assert summary.malformed_response_count == 1
    assert summary.decision_accuracy_denominator == 0
    assert summary.decision_accuracy_rate is None
    payload = evaluation.model_dump(by_alias=True, exclude_none=True, mode="json")
    assert "modelLatencyMs" in payload or "modelLatencyMs" not in payload
    assert isinstance(evaluation.model_latency_ms, int)


def test_credentials_are_redacted_from_evaluation_and_stored_evidence() -> None:
    payload = _ok_payload("ELIGIBLE")
    response_object = json.loads(payload["response"])
    response_object["explanation"] = f"Accidentally includes {SECRET} in explanation."
    payload["response"] = json.dumps(response_object)
    settings = load_settings(
        {
            "FAULTLINE_OLLAMA_API_KEY": SECRET,
            "FAULTLINE_OLLAMA_BASE_URL": "http://127.0.0.1:11434",
        }
    )
    store = EvidenceStore()
    adapter, _ = _adapter_with_queue([payload], settings=settings)
    evaluation = _evaluate(
        adapter,
        case_index=0,
        evidence_store=store,
        evidence_id="ev-redacted",
    )
    assert evaluation.parsed_model_response is not None
    assert SECRET not in evaluation.parsed_model_response.explanation
    assert "[REDACTED]" in evaluation.parsed_model_response.explanation
    assert SECRET not in (evaluation.raw_model_response_text or "")
    stored = store.get("ev-redacted")
    stored_json = stored.model_dump_json(by_alias=True, exclude_none=True)
    assert SECRET not in stored_json
    assert "[REDACTED]" in (stored.model_explanation or "")

    def fail(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError(f"transport failed with {SECRET}", request=request)

    adapter, _ = _adapter_with_queue([fail, fail], settings=settings)
    failed = _evaluate(adapter, case_index=0)
    assert failed.evaluation_outcome is EvaluationOutcome.TRANSPORT_ERROR
    assert SECRET not in (failed.error_message or "")
    assert "[REDACTED]" in (failed.error_message or "")
    assert SECRET not in failed.model_dump_json(by_alias=True, exclude_none=True)


def test_raw_evidence_rejects_unparsed_model_verdicts_and_duplicate_store_ids() -> None:
    with pytest.raises(ValidationError):
        RawEvidenceRecord(
            evidence_id="ev-bad",
            experiment_id="exp-1",
            case_id="case-1",
            mutation_category="missing_information",
            policy_id="scholarship-basic-v1",
            policy_version="1.0.0",
            policy_hash="a" * 64,
            oracle_status="verdict",
            formal_verdict=FormalVerdict.ELIGIBLE,
            response_parse_status="malformed",
            parsed_model_verdict=FormalVerdict.ELIGIBLE,
            recorded_at_iso="2026-12-25T00:00:00Z",
        )
    adapter, _ = _adapter_with_queue([_ok_payload("ELIGIBLE")])
    evaluation = _evaluate(adapter, case_index=0)
    store = EvidenceStore()
    store_evaluation_evidence(store, evaluation, evidence_id="ev-dup")
    with pytest.raises(ValueError):
        store_evaluation_evidence(store, evaluation, evidence_id="ev-dup")
    with pytest.raises(ValidationError):
        CaseEvaluation.model_validate(
            {
                **evaluation.model_dump(by_alias=True, mode="json"),
                "formalVerdict": None,
            }
        )


def test_outcome_event_record_requires_no_formal_verdict_for_p4_events() -> None:
    for event_type in (
        OutcomeEventType.CORRECT_DECISION,
        OutcomeEventType.FALSE_CERTAINTY,
        OutcomeEventType.MODEL_TIMEOUT,
    ):
        record = OutcomeEventRecord(
            event_type=event_type,
            case_id="case-1",
            message="Synthetic P4 outcome event.",
        )
        payload = record.model_dump(by_alias=True, exclude_none=True, mode="json")
        assert "formalVerdict" not in payload
        with pytest.raises(ValidationError):
            OutcomeEventRecord(
                event_type=event_type,
                case_id="case-1",
                formal_verdict=FormalVerdict.ELIGIBLE,
            )
