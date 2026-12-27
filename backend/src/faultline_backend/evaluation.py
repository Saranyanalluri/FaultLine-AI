"""P4 evaluation pipeline for target model responses against the Z3 oracle.

Formal verdicts come only from Z3. Model decisions, parsing outcomes, transport
failures, and solver uncertainty stay separate. Every physical target attempt
is charged to an ``AttemptBudget``, including the one allowed transport retry.
Raw evidence records preserve prompts, responses, solver results, and latency.
"""

from __future__ import annotations

import json
from collections.abc import Callable, Iterable
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Literal, Optional

from pydantic import Field, field_validator, model_validator

from .budget import AttemptBudget, BudgetExhaustedError, RetryLimitExceededError
from .dataset import policy_sha256_value
from .events import OutcomeEventType
from .evidence import EvidenceStore, RawEvidenceRecord
from .lockbox import (
    DataPartition,
    LockboxIsolationError,
    SyntheticCaseRecord,
)
from .ollama_adapter import (
    OLLAMA_ADAPTER_VERSION,
    OllamaCallResult,
    OllamaCallStatus,
    OllamaInferenceSettings,
    OllamaModelInfo,
    OllamaProviderAdapter,
)
from .oracle import (
    DEFAULT_SOLVER_TIMEOUT_MS,
    OracleVerificationResult,
    QueryRunner,
    verify_policy,
)
from .policy import FaultLineModel, FormalVerdict, PolicyDocument
from .presentation import Presentation, scored_prompt
from .prompts import PromptDistractor, TargetPrompt
from .response_parsing import ParsedModelResponse, parse_model_response

EVALUATION_OUTCOME_EVENT: dict[str, OutcomeEventType] = {
    "correct": OutcomeEventType.CORRECT_DECISION,
    "wrong_valid_decision": OutcomeEventType.WRONG_VALID_DECISION,
    "false_certainty": OutcomeEventType.FALSE_CERTAINTY,
    "malformed_response": OutcomeEventType.PARSE_ERROR,
    "transport_error": OutcomeEventType.TRANSPORT_ERROR,
    "model_timeout": OutcomeEventType.MODEL_TIMEOUT,
    "solver_timeout": OutcomeEventType.SOLVER_TIMEOUT,
    "solver_unknown": OutcomeEventType.SOLVER_UNKNOWN,
    "solver_error": OutcomeEventType.EXECUTION_ERROR,
}

SOLVER_UNCERTAINTY_OUTCOMES = frozenset(
    {"solver_timeout", "solver_unknown", "solver_error"}
)


class EvaluationPopulation(str, Enum):
    CORRECTION_COHORT = "correction_cohort"
    HELD_OUT_TRANSFER = "held_out_transfer"


class EvaluationOutcome(str, Enum):
    CORRECT = "correct"
    WRONG_VALID_DECISION = "wrong_valid_decision"
    FALSE_CERTAINTY = "false_certainty"
    MALFORMED_RESPONSE = "malformed_response"
    TRANSPORT_ERROR = "transport_error"
    MODEL_TIMEOUT = "model_timeout"
    SOLVER_TIMEOUT = "solver_timeout"
    SOLVER_UNKNOWN = "solver_unknown"
    SOLVER_ERROR = "solver_error"


class ReasoningFailureClass(str, Enum):
    FALSE_CERTAINTY = "false_certainty"
    MISSED_CONTRADICTION = "missed_contradiction"
    UNJUSTIFIED_ELIGIBILITY = "unjustified_eligibility"
    UNJUSTIFIED_INELIGIBILITY = "unjustified_ineligibility"
    OTHER_INCORRECT_VERDICT = "other_incorrect_verdict"


def _utc_now_iso() -> str:
    return (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def _validate_timestamp(value: str) -> str:
    text = value.strip()
    if not text:
        raise ValueError("recorded_at_iso must be a non-empty ISO 8601 timestamp.")
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError("recorded_at_iso must be a valid ISO 8601 timestamp.") from exc
    if parsed.tzinfo is None:
        raise ValueError("recorded_at_iso must include a UTC offset or 'Z'.")
    return text


class ModelAttemptRecord(FaultLineModel):
    """One physical model request attempt, preserving its raw outcome."""

    attempt_index: int = Field(ge=1)
    attempt_kind: Literal["initial", "transport_retry"]
    status: OllamaCallStatus
    http_status_code: Optional[int] = None
    latency_ms: Optional[int] = None
    raw_model_response_text: Optional[str] = None
    raw_provider_response_json: Optional[str] = None
    prompt_eval_count: Optional[int] = None
    eval_count: Optional[int] = None
    error_message: Optional[str] = None

    @field_validator(
        "latency_ms",
        "http_status_code",
        "prompt_eval_count",
        "eval_count",
        mode="before",
    )
    @classmethod
    def _reject_bool_ints(cls, value: Any) -> Any:
        if isinstance(value, bool):
            raise ValueError("Numeric attempt fields must not be booleans.")
        return value

    @field_validator("latency_ms", "prompt_eval_count", "eval_count")
    @classmethod
    def _validate_non_negative(cls, value: Optional[int], info) -> Optional[int]:
        if value is None:
            return None
        if value < 0:
            raise ValueError(f"{info.field_name} must be non-negative or null.")
        return value


class CaseEvaluation(FaultLineModel):
    """Evaluation for one case, separating Z3 verdicts from model outcomes."""

    evaluation_id: str
    experiment_id: str
    case_id: str
    mutation_category: str
    population: Optional[EvaluationPopulation] = None
    policy_id: str
    policy_version: str
    policy_hash: str
    prompt_template_version: str
    prompt_sha256: str
    prompt_text: str
    provider_id: str = "ollama"
    adapter_version: str = OLLAMA_ADAPTER_VERSION
    model_id: str
    model_digest: Optional[str] = None
    inference_settings: OllamaInferenceSettings
    recorded_at_iso: str

    oracle_status: Literal["verdict", "timeout", "unknown", "error"]
    formal_verdict: Optional[FormalVerdict] = None
    solver_query_a_status: Optional[str] = None
    solver_query_b_status: Optional[str] = None
    solver_expression: Optional[str] = None
    unsat_core: list[str] = Field(default_factory=list)
    witnesses: list[dict[str, str]] = Field(default_factory=list)
    raw_solver_result_json: Optional[str] = None
    solver_duration_ms: Optional[int] = None

    model_attempts: list[ModelAttemptRecord] = Field(default_factory=list)
    attempt_count: int = 0
    transport_retry_used: bool = False
    model_latency_ms: Optional[int] = None
    total_model_latency_ms: Optional[int] = None
    raw_model_response_text: Optional[str] = None
    raw_model_outcome: Optional[Literal["response", "transport_error", "timeout"]] = None
    response_parse_status: Optional[Literal["parsed", "malformed", "not_attempted"]] = None
    parsed_model_response: Optional[ParsedModelResponse] = None
    model_verdict: Optional[FormalVerdict] = None
    evaluation_outcome: EvaluationOutcome
    reasoning_failure_class: Optional[ReasoningFailureClass] = None
    outcome_event_type: OutcomeEventType
    error_message: Optional[str] = None

    @field_validator("recorded_at_iso")
    @classmethod
    def _validate_recorded_at(cls, value: str) -> str:
        return _validate_timestamp(value)

    @field_validator("evaluation_id", "experiment_id", "case_id", "mutation_category")
    @classmethod
    def _validate_non_blank(cls, value: str, info) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError(f"{info.field_name} must be a non-empty string.")
        return cleaned

    @field_validator("model_id")
    @classmethod
    def _validate_model_id(cls, value: str) -> str:
        from .protocol import validate_exact_model_id

        return validate_exact_model_id(value)

    @model_validator(mode="after")
    def _validate_separation(self) -> "CaseEvaluation":
        expected_event = EVALUATION_OUTCOME_EVENT[self.evaluation_outcome.value]
        if self.outcome_event_type is not expected_event:
            raise ValueError(
                "outcome_event_type must match the evaluation outcome classification."
            )

        if self.oracle_status == "verdict":
            if self.formal_verdict is None:
                raise ValueError(
                    "A Z3 verdict oracle status requires a formal verdict."
                )
            if self.evaluation_outcome.value in SOLVER_UNCERTAINTY_OUTCOMES:
                raise ValueError(
                    "Solver uncertainty outcomes require a non-verdict oracle status."
                )
            if not self.model_attempts:
                raise ValueError(
                    "A scored evaluation requires at least one physical model attempt."
                )
        else:
            if self.formal_verdict is not None:
                raise ValueError(
                    "Non-verdict oracle statuses must not carry a formal verdict."
                )
            if self.evaluation_outcome.value not in SOLVER_UNCERTAINTY_OUTCOMES:
                raise ValueError(
                    "Non-verdict oracle statuses require a solver uncertainty outcome."
                )
            if (
                self.model_attempts
                or self.model_latency_ms is not None
                or self.total_model_latency_ms is not None
                or self.raw_model_response_text is not None
                or self.raw_model_outcome is not None
                or self.response_parse_status is not None
                or self.parsed_model_response is not None
                or self.model_verdict is not None
                or self.attempt_count != 0
                or self.transport_retry_used
            ):
                raise ValueError(
                    "Solver uncertainty evaluations must not record model attempts, "
                    "latency, parsing, or model verdicts."
                )
            if self.reasoning_failure_class is not None:
                raise ValueError(
                    "Solver uncertainty outcomes must not carry a reasoning failure class."
                )

        if self.oracle_status == "verdict":
            if self.attempt_count != len(self.model_attempts):
                raise ValueError("attempt_count must equal the recorded model attempts.")
            if self.transport_retry_used != any(
                item.attempt_kind == "transport_retry"
                for item in self.model_attempts
            ):
                raise ValueError(
                    "transport_retry_used must match the recorded retry attempt."
                )
            if any(item.latency_ms is None for item in self.model_attempts):
                expected_total: Optional[int] = None
            else:
                expected_total = sum(
                    item.latency_ms for item in self.model_attempts if item.latency_ms is not None
                )
            if self.total_model_latency_ms != expected_total:
                raise ValueError(
                    "total_model_latency_ms must equal the sum of measured attempt latencies."
                )
            if self.model_latency_ms != self.model_attempts[-1].latency_ms:
                raise ValueError(
                    "model_latency_ms must equal the final attempt latency."
                )
            if self.response_parse_status is None:
                raise ValueError(
                    "Scored evaluations must state a response_parse_status."
                )
            if self.response_parse_status == "parsed":
                if self.parsed_model_response is None or self.model_verdict is None:
                    raise ValueError(
                        "Parsed responses require parsed_model_response and model_verdict."
                    )
                if self.model_verdict is not self.parsed_model_response.verdict:
                    raise ValueError(
                        "model_verdict must equal the parsed model response verdict."
                    )
            elif self.parsed_model_response is not None or self.model_verdict is not None:
                raise ValueError(
                    "Unparsed responses must not carry a parsed response or model verdict."
                )

        outcome = self.evaluation_outcome
        if outcome in (EvaluationOutcome.CORRECT,):
            if self.reasoning_failure_class is not None:
                raise ValueError("Correct decisions carry no reasoning failure class.")
            if self.response_parse_status != "parsed" or self.model_verdict is None:
                raise ValueError("Correct decisions require a parsed model verdict.")
        elif outcome is EvaluationOutcome.FALSE_CERTAINTY:
            if self.reasoning_failure_class is not ReasoningFailureClass.FALSE_CERTAINTY:
                raise ValueError(
                    "False certainty requires the false_certainty reasoning class."
                )
            if self.response_parse_status != "parsed":
                raise ValueError("False certainty requires a parsed model response.")
        elif outcome is EvaluationOutcome.WRONG_VALID_DECISION:
            if self.reasoning_failure_class in (
                None,
                ReasoningFailureClass.FALSE_CERTAINTY,
            ):
                raise ValueError(
                    "Wrong valid decisions require a non-false-certainty failure class."
                )
            if self.response_parse_status != "parsed":
                raise ValueError("Wrong valid decisions require a parsed model response.")
        elif outcome is EvaluationOutcome.MALFORMED_RESPONSE:
            if self.response_parse_status != "malformed":
                raise ValueError("Malformed responses require a malformed parse status.")
            if self.reasoning_failure_class is not None:
                raise ValueError("Malformed responses carry no reasoning failure class.")
        elif outcome in (
            EvaluationOutcome.TRANSPORT_ERROR,
            EvaluationOutcome.MODEL_TIMEOUT,
        ):
            if self.response_parse_status != "not_attempted":
                raise ValueError(
                    "Transport failures require response_parse_status 'not_attempted'."
                )
            if self.reasoning_failure_class is not None:
                raise ValueError(
                    "Transport failures carry no reasoning failure class."
                )
        if outcome.value in SOLVER_UNCERTAINTY_OUTCOMES:
            if self.reasoning_failure_class is not None:
                raise ValueError(
                    "Solver uncertainty carries no reasoning failure class."
                )
        return self

    def to_outcome_event(self) -> Any:
        from .events import OutcomeEventRecord

        return OutcomeEventRecord(
            event_type=self.outcome_event_type,
            case_id=self.case_id,
            message=self.error_message or self.evaluation_outcome.value,
        )


def _reasoning_failure_for_wrong_decision(
    formal_verdict: FormalVerdict, model_verdict: FormalVerdict
) -> ReasoningFailureClass:
    if formal_verdict is FormalVerdict.CONTRADICTORY:
        return ReasoningFailureClass.MISSED_CONTRADICTION
    if model_verdict is FormalVerdict.ELIGIBLE:
        return ReasoningFailureClass.UNJUSTIFIED_ELIGIBILITY
    if model_verdict is FormalVerdict.NOT_ELIGIBLE:
        return ReasoningFailureClass.UNJUSTIFIED_INELIGIBILITY
    return ReasoningFailureClass.OTHER_INCORRECT_VERDICT


def _solver_outcome(oracle_status: str) -> EvaluationOutcome:
    if oracle_status == "timeout":
        return EvaluationOutcome.SOLVER_TIMEOUT
    if oracle_status == "unknown":
        return EvaluationOutcome.SOLVER_UNKNOWN
    return EvaluationOutcome.SOLVER_ERROR


def evaluate_case(
    policy: PolicyDocument,
    record: SyntheticCaseRecord,
    *,
    experiment_id: str,
    mutation_category: str,
    adapter: OllamaProviderAdapter,
    model: OllamaModelInfo,
    budget: AttemptBudget,
    inference_settings: OllamaInferenceSettings | None = None,
    distractors: Iterable[PromptDistractor] = (),
    solver_timeout_ms: int = DEFAULT_SOLVER_TIMEOUT_MS,
    solver_query_runner: QueryRunner | None = None,
    population: EvaluationPopulation | None = None,
    recorded_at_iso: str | None = None,
    evidence_store: EvidenceStore | None = None,
    evidence_id: str | None = None,
    presentation: Presentation | None = None,
    unit_field_id: str | None = None,
    display_case_id: str | None = None,
    on_oracle: Callable[[TargetPrompt, OracleVerificationResult], None] | None = None,
    before_attempt: Callable[[str], None] | None = None,
    on_attempt: Callable[[ModelAttemptRecord], None] | None = None,
    retry_eligible: Callable[[OllamaCallResult], bool] | None = None,
) -> CaseEvaluation:
    """Evaluate one discovery case with Z3 and one target model response."""

    if not experiment_id.strip():
        raise ValueError("experiment_id must be a non-empty string.")
    if not mutation_category.strip():
        raise ValueError("mutation_category must be a non-empty string.")
    # Lockbox records are rejected before any solver or model call.
    if record.partition is not DataPartition.DISCOVERY:
        raise LockboxIsolationError(
            f"Record '{record.record_id}' is in the held-out lockbox and cannot "
            "enter P4 evaluation."
        )
    prompt = scored_prompt(
        policy, record, distractors, presentation=presentation,
        unit_field_id=unit_field_id, display_case_id=display_case_id,
    )
    applicant_case = record.applicant_case
    if (
        applicant_case.policy_id != policy.policy_id
        or applicant_case.policy_version != policy.policy_version
    ):
        raise ValueError(
            "Applicant case policy identity does not match the policy document."
        )

    effective_settings = (
        inference_settings
        if inference_settings is not None
        else adapter.default_inference_settings
    )
    if (
        effective_settings.model_id is not None
        and effective_settings.model_id != model.model_id
    ):
        raise ValueError(
            "Inference settings model_id does not match the requested exact model."
        )
    if effective_settings.endpoint_url != adapter.endpoint_url:
        raise ValueError(
            "Inference settings endpoint must match the approved adapter endpoint."
        )

    budget.charge_solver_invocation()
    oracle = verify_policy(
        policy,
        applicant_case,
        timeout_ms=solver_timeout_ms,
        query_runner=solver_query_runner,
    )
    if on_oracle is not None:
        on_oracle(prompt, oracle)
    raw_solver_json = oracle.model_dump_json(by_alias=True, exclude_none=False)
    recorded_at = (
        _validate_timestamp(recorded_at_iso)
        if recorded_at_iso is not None
        else _utc_now_iso()
    )
    evaluation_id = f"eval-{experiment_id}-{applicant_case.case_id}"
    policy_hash = policy_sha256_value(policy)
    common: dict[str, Any] = {
        "evaluation_id": evaluation_id,
        "experiment_id": experiment_id,
        "case_id": applicant_case.case_id,
        "mutation_category": mutation_category,
        "population": population,
        "policy_id": policy.policy_id,
        "policy_version": policy.policy_version,
        "policy_hash": policy_hash,
        "prompt_template_version": prompt.template_version,
        "prompt_sha256": prompt.prompt_sha256,
        "prompt_text": prompt.full_prompt_text,
        "model_id": model.model_id,
        "model_digest": model.digest,
        "inference_settings": effective_settings,
        "recorded_at_iso": recorded_at,
        "oracle_status": oracle.status,
        "solver_query_a_status": oracle.query_a.status,
        "solver_query_b_status": oracle.query_b.status,
        "solver_expression": oracle.solver_expression,
        "unsat_core": list(oracle.unsat_core),
        "witnesses": [dict(item) for item in oracle.witnesses],
        "raw_solver_result_json": raw_solver_json,
        "solver_duration_ms": oracle.duration_ms,
    }

    if oracle.status != "verdict":
        outcome = _solver_outcome(oracle.status)
        evaluation = CaseEvaluation(
            **common,
            formal_verdict=None,
            model_attempts=[],
            attempt_count=0,
            transport_retry_used=False,
            model_latency_ms=None,
            total_model_latency_ms=None,
            raw_model_response_text=None,
            raw_model_outcome=None,
            response_parse_status=None,
            parsed_model_response=None,
            model_verdict=None,
            evaluation_outcome=outcome,
            reasoning_failure_class=None,
            outcome_event_type=EVALUATION_OUTCOME_EVENT[outcome.value],
            error_message=oracle.message,
        )
        return _maybe_store(
            evaluation, evidence_store=evidence_store, evidence_id=evidence_id
        )

    assert oracle.verdict is not None
    formal_verdict = oracle.verdict
    attempts: list[ModelAttemptRecord] = []

    def record_attempt(kind: Literal["initial", "transport_retry"], call: OllamaCallResult) -> None:
        attempts.append(
            ModelAttemptRecord(
                attempt_index=len(attempts) + 1,
                attempt_kind=kind,
                status=call.status,
                http_status_code=call.http_status_code,
                latency_ms=call.latency_ms,
                raw_model_response_text=call.raw_response_text,
                raw_provider_response_json=call.raw_provider_response_json,
                prompt_eval_count=call.prompt_eval_count,
                eval_count=call.eval_count,
                error_message=call.error_message,
            )
        )
        if on_attempt is not None:
            on_attempt(attempts[-1])

    budget.charge_target_attempt(applicant_case.case_id)
    if before_attempt is not None:
        before_attempt("initial")
    call = adapter.generate(
        prompt, model=model, inference_settings=effective_settings
    )
    record_attempt("initial", call)

    retry_note: Optional[str] = None
    if call.status in (OllamaCallStatus.TRANSPORT_ERROR, OllamaCallStatus.TIMEOUT) and (
        retry_eligible is None or retry_eligible(call)
    ):
        retry_allowed = True
        try:
            budget.charge_transport_retry(applicant_case.case_id)
        except (BudgetExhaustedError, RetryLimitExceededError) as exc:
            retry_allowed = False
            retry_note = str(exc)
        if retry_allowed:
            if before_attempt is not None:
                before_attempt("transport_retry")
            call = adapter.generate(
                prompt, model=model, inference_settings=effective_settings
            )
            record_attempt("transport_retry", call)

    final_attempt = attempts[-1]
    model_latency_ms = final_attempt.latency_ms
    if any(item.latency_ms is None for item in attempts):
        total_latency_ms: Optional[int] = None
    else:
        total_latency_ms = sum(
            item.latency_ms for item in attempts if item.latency_ms is not None
        )
    error_message: Optional[str] = None
    parsed: Optional[ParsedModelResponse] = None
    model_verdict: Optional[FormalVerdict] = None
    raw_outcome: Optional[Literal["response", "transport_error", "timeout"]]
    parse_status: Literal["parsed", "malformed", "not_attempted"]
    reasoning_class: Optional[ReasoningFailureClass] = None
    raw_text = final_attempt.raw_model_response_text

    if final_attempt.status is OllamaCallStatus.TRANSPORT_ERROR:
        outcome = EvaluationOutcome.TRANSPORT_ERROR
        raw_outcome = "transport_error"
        parse_status = "not_attempted"
        error_message = final_attempt.error_message or "Ollama transport error."
    elif final_attempt.status is OllamaCallStatus.TIMEOUT:
        outcome = EvaluationOutcome.MODEL_TIMEOUT
        raw_outcome = "timeout"
        parse_status = "not_attempted"
        error_message = final_attempt.error_message or "Ollama request timed out."
    else:
        raw_outcome = "response"
        assert raw_text is not None
        try:
            parsed = parse_model_response(raw_text)
        except ValueError as exc:
            parsed = None
            outcome = EvaluationOutcome.MALFORMED_RESPONSE
            parse_status = "malformed"
            error_message = str(exc)
        else:
            parse_status = "parsed"
            model_verdict = parsed.verdict
            if parsed.verdict is formal_verdict:
                outcome = EvaluationOutcome.CORRECT
            elif (
                formal_verdict is FormalVerdict.UNDETERMINABLE
                and parsed.verdict
                in (FormalVerdict.ELIGIBLE, FormalVerdict.NOT_ELIGIBLE)
            ):
                outcome = EvaluationOutcome.FALSE_CERTAINTY
                reasoning_class = ReasoningFailureClass.FALSE_CERTAINTY
            else:
                outcome = EvaluationOutcome.WRONG_VALID_DECISION
                reasoning_class = _reasoning_failure_for_wrong_decision(
                    formal_verdict, parsed.verdict
                )
    if retry_note:
        retry_message = f"Transport retry skipped: {retry_note}"
        error_message = (
            f"{error_message} {retry_message}".strip()
            if error_message
            else retry_message
        )

    evaluation = CaseEvaluation(
        **common,
        formal_verdict=formal_verdict,
        model_attempts=attempts,
        attempt_count=len(attempts),
        transport_retry_used=any(
            item.attempt_kind == "transport_retry" for item in attempts
        ),
        model_latency_ms=model_latency_ms,
        total_model_latency_ms=total_latency_ms,
        raw_model_response_text=raw_text,
        raw_model_outcome=raw_outcome,
        response_parse_status=parse_status,
        parsed_model_response=parsed,
        model_verdict=model_verdict,
        evaluation_outcome=outcome,
        reasoning_failure_class=reasoning_class,
        outcome_event_type=EVALUATION_OUTCOME_EVENT[outcome.value],
        error_message=error_message,
    )
    return _maybe_store(
        evaluation, evidence_store=evidence_store, evidence_id=evidence_id
    )


def store_evaluation_evidence(
    store: EvidenceStore,
    evaluation: CaseEvaluation,
    *,
    evidence_id: str | None = None,
) -> RawEvidenceRecord:
    """Convert an evaluation into a raw evidence record and append it to a store."""

    resolved_id = evidence_id or f"ev-{evaluation.experiment_id}-{evaluation.case_id}"
    attempts_payload = (
        json.dumps(
            [
                item.model_dump(by_alias=True, mode="json")
                for item in evaluation.model_attempts
            ],
            sort_keys=True,
            ensure_ascii=False,
        )
        if evaluation.model_attempts
        else None
    )
    record = RawEvidenceRecord(
        evidence_id=resolved_id,
        experiment_id=evaluation.experiment_id,
        case_id=evaluation.case_id,
        mutation_category=evaluation.mutation_category,
        policy_id=evaluation.policy_id,
        policy_version=evaluation.policy_version,
        policy_hash=evaluation.policy_hash,
        prompt_template_version=evaluation.prompt_template_version,
        prompt_text=evaluation.prompt_text,
        prompt_sha256=evaluation.prompt_sha256,
        raw_model_response_text=evaluation.raw_model_response_text,
        raw_model_outcome=evaluation.raw_model_outcome,
        model_id=evaluation.model_id,
        model_digest=evaluation.model_digest,
        provider_id=evaluation.provider_id,
        model_latency_ms=evaluation.model_latency_ms,
        total_model_latency_ms=evaluation.total_model_latency_ms,
        attempt_count=evaluation.attempt_count,
        transport_retry_used=evaluation.transport_retry_used,
        response_parse_status=evaluation.response_parse_status,
        parsed_model_verdict=evaluation.model_verdict,
        model_explanation=(
            evaluation.parsed_model_response.explanation
            if evaluation.parsed_model_response is not None
            else None
        ),
        model_missing_facts=(
            list(evaluation.parsed_model_response.missing_facts)
            if evaluation.parsed_model_response is not None
            else []
        ),
        model_conflicting_facts=(
            list(evaluation.parsed_model_response.conflicting_facts)
            if evaluation.parsed_model_response is not None
            else []
        ),
        evaluation_outcome=evaluation.evaluation_outcome.value,
        reasoning_failure_class=(
            evaluation.reasoning_failure_class.value
            if evaluation.reasoning_failure_class is not None
            else None
        ),
        outcome_event_type=evaluation.outcome_event_type.value,
        raw_model_attempts_json=attempts_payload,
        population=(
            evaluation.population.value
            if evaluation.population is not None
            else None
        ),
        solver_query_a_status=evaluation.solver_query_a_status,
        solver_query_b_status=evaluation.solver_query_b_status,
        solver_expression=evaluation.solver_expression,
        oracle_status=evaluation.oracle_status,
        formal_verdict=evaluation.formal_verdict,
        witnesses=[dict(item) for item in evaluation.witnesses],
        unsat_core=list(evaluation.unsat_core),
        raw_solver_result_json=evaluation.raw_solver_result_json,
        recorded_at_iso=evaluation.recorded_at_iso,
        error_message=evaluation.error_message,
    )
    return store.store(record)


def _maybe_store(
    evaluation: CaseEvaluation,
    *,
    evidence_store: EvidenceStore | None,
    evidence_id: str | None,
) -> CaseEvaluation:
    if evidence_store is not None:
        store_evaluation_evidence(
            evidence_store, evaluation, evidence_id=evidence_id
        )
    return evaluation


class PopulationSummary(FaultLineModel):
    """Per-population metrics with an explicit denominator; rates may be null."""

    population: EvaluationPopulation
    total_evaluations: int
    solver_uncertainty_count: int
    model_attempted_count: int
    parseable_decision_count: int
    correct_count: int
    wrong_valid_decision_count: int
    false_certainty_count: int
    malformed_response_count: int
    transport_failure_count: int
    model_timeout_count: int
    decision_accuracy_numerator: int
    decision_accuracy_denominator: int
    decision_accuracy_rate: Optional[float] = None


class PopulationScorecard:
    """Scorecard bound to one population; it never mixes population counts."""

    def __init__(self, population: EvaluationPopulation) -> None:
        self.population = population
        self._evaluations: list[CaseEvaluation] = []

    def __len__(self) -> int:
        return len(self._evaluations)

    def add(self, evaluation: CaseEvaluation) -> None:
        if evaluation.population is not self.population:
            raise ValueError(
                "An evaluation can only enter the scorecard for its declared population."
            )
        copied = CaseEvaluation.model_validate(
            evaluation.model_dump(by_alias=True, exclude_none=True, mode="json")
        )
        self._evaluations.append(copied)

    def evaluations(self) -> tuple[CaseEvaluation, ...]:
        return tuple(
            CaseEvaluation.model_validate(
                evaluation.model_dump(by_alias=True, exclude_none=True, mode="json")
            )
            for evaluation in self._evaluations
        )

    def summary(self) -> PopulationSummary:
        counts = {outcome.value: 0 for outcome in EvaluationOutcome}
        for evaluation in self._evaluations:
            counts[evaluation.evaluation_outcome.value] += 1
        solver_uncertainty = sum(
            counts[value] for value in SOLVER_UNCERTAINTY_OUTCOMES
        )
        correct = counts["correct"]
        wrong = counts["wrong_valid_decision"]
        false_certainty = counts["false_certainty"]
        malformed = counts["malformed_response"]
        transport = counts["transport_error"] + counts["model_timeout"]
        parseable_decisions = correct + wrong + false_certainty
        denominator = parseable_decisions
        rate: Optional[float] = (
            correct / denominator if denominator > 0 else None
        )
        return PopulationSummary(
            population=self.population,
            total_evaluations=len(self._evaluations),
            solver_uncertainty_count=solver_uncertainty,
            model_attempted_count=len(self._evaluations) - solver_uncertainty,
            parseable_decision_count=parseable_decisions,
            correct_count=correct,
            wrong_valid_decision_count=wrong,
            false_certainty_count=false_certainty,
            malformed_response_count=malformed,
            transport_failure_count=transport,
            model_timeout_count=counts["model_timeout"],
            decision_accuracy_numerator=correct,
            decision_accuracy_denominator=denominator,
            decision_accuracy_rate=rate,
        )


__all__ = [
    "CaseEvaluation",
    "EVALUATION_OUTCOME_EVENT",
    "EvaluationOutcome",
    "EvaluationPopulation",
    "ModelAttemptRecord",
    "PopulationScorecard",
    "PopulationSummary",
    "ReasoningFailureClass",
    "SOLVER_UNCERTAINTY_OUTCOMES",
    "evaluate_case",
    "store_evaluation_evidence",
]
