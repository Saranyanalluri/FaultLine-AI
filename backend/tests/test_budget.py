"""Tests for P2 budget accounting and physical attempt charging."""

from __future__ import annotations

import pytest

from faultline_backend import (
    AttemptBudget,
    BudgetExhaustedError,
    MAX_TRANSPORT_RETRIES_PER_REQUEST,
    OutcomeEventRecord,
    OutcomeEventType,
    RetryLimitExceededError,
    event_type_for_oracle_status,
)


def test_initial_attempt_and_one_allowed_transport_retry_are_both_charged() -> None:
    assert MAX_TRANSPORT_RETRIES_PER_REQUEST == 1
    budget = AttemptBudget(max_target_model_calls=2)
    assert budget.charge_target_attempt("case-1") == 1
    assert budget.target_model_calls == 1
    assert budget.target_retry_calls == 0
    assert budget.remaining_target_calls == 1

    assert budget.charge_transport_retry("case-1") == 2
    assert budget.target_model_calls == 2
    assert budget.target_retry_calls == 1
    assert budget.remaining_target_calls == 0
    assert budget.transport_retries_for_case("case-1") == 1


def test_budget_exhaustion_blocks_physical_attempts_before_charge() -> None:
    budget = AttemptBudget(max_target_model_calls=1)
    budget.charge_target_attempt("case-1")
    with pytest.raises(BudgetExhaustedError):
        budget.charge_transport_retry("case-1")
    assert budget.target_model_calls == 1
    assert budget.target_retry_calls == 0
    assert budget.transport_retries_for_case("case-1") == 0

    empty = AttemptBudget(max_target_model_calls=0)
    with pytest.raises(BudgetExhaustedError):
        empty.charge_target_attempt("case-2")
    assert empty.target_model_calls == 0


def test_transport_retry_is_limited_to_one_per_case() -> None:
    budget = AttemptBudget(max_target_model_calls=5)
    budget.charge_target_attempt("case-1")
    budget.charge_transport_retry("case-1")
    with pytest.raises(RetryLimitExceededError):
        budget.charge_transport_retry("case-1")
    assert budget.target_model_calls == 2
    assert budget.target_retry_calls == 1

    # Another case has its own single transport retry allowance.
    budget.charge_target_attempt("case-2")
    budget.charge_transport_retry("case-2")
    assert budget.target_model_calls == 4
    assert budget.target_retry_calls == 2
    assert budget.remaining_target_calls == 1


def test_auxiliary_solver_and_generated_case_accounting_is_separate() -> None:
    budget = AttemptBudget(
        max_target_model_calls=1,
        max_auxiliary_calls=2,
        max_solver_invocations=2,
        max_generated_cases=1,
    )
    assert budget.charge_auxiliary_attempt() == 1
    assert budget.charge_auxiliary_attempt() == 2
    with pytest.raises(BudgetExhaustedError):
        budget.charge_auxiliary_attempt()
    assert budget.target_model_calls == 0
    assert budget.remaining_target_calls == 1

    assert budget.charge_solver_invocation() == 1
    assert budget.charge_solver_invocation() == 2
    with pytest.raises(BudgetExhaustedError):
        budget.charge_solver_invocation()

    assert budget.charge_generated_case() == 1
    with pytest.raises(BudgetExhaustedError):
        budget.charge_generated_case()

    summary = budget.summary()
    assert summary["targetModelCalls"] == 0
    assert summary["auxiliaryCalls"] == 2
    assert summary["solverInvocations"] == 2
    assert summary["generatedCases"] == 1
    assert summary["remainingTargetCalls"] == 1


def test_budget_validation_and_oracle_status_event_mapping() -> None:
    with pytest.raises(ValueError):
        AttemptBudget(max_target_model_calls=-1)
    with pytest.raises(ValueError):
        AttemptBudget(max_target_model_calls=True)  # type: ignore[arg-type]
    budget = AttemptBudget(max_target_model_calls=1)
    with pytest.raises(ValueError):
        budget.charge_target_attempt("   ")
    with pytest.raises(ValueError):
        budget.charge_transport_retry("   ")

    assert event_type_for_oracle_status("verdict", verdict_present=True) is OutcomeEventType.FORMAL_VERDICT
    assert event_type_for_oracle_status("timeout") is OutcomeEventType.SOLVER_TIMEOUT
    assert event_type_for_oracle_status("unknown") is OutcomeEventType.SOLVER_UNKNOWN
    assert event_type_for_oracle_status("error") is OutcomeEventType.EXECUTION_ERROR
    with pytest.raises(ValueError):
        event_type_for_oracle_status("verdict", verdict_present=False)

    record = OutcomeEventRecord(
        event_type=OutcomeEventType.FORMAL_VERDICT,
        case_id="case-1",
        formal_verdict="ELIGIBLE",
        message="Z3 assigned ELIGIBLE.",
    )
    assert record.is_formal_verdict is True
    assert record.model_dump(by_alias=True, exclude_none=True, mode="json") == {
        "eventType": "FORMAL_VERDICT",
        "caseId": "case-1",
        "formalVerdict": "ELIGIBLE",
        "message": "Z3 assigned ELIGIBLE.",
    }
