"""Attempt and budget accounting for P2.

Every physical model attempt must be charged, including the one allowed
transport retry. A charge is refused before any physical attempt when the
relevant budget is exhausted.
"""

from __future__ import annotations

from enum import Enum

MAX_TRANSPORT_RETRIES_PER_REQUEST = 1


class BudgetExhaustedError(RuntimeError):
    """Raised before a physical attempt when the configured budget is spent."""


class RetryLimitExceededError(RuntimeError):
    """Raised when more than the allowed transport retries are requested."""


class AttemptKind(str, Enum):
    TARGET_INITIAL = "target_initial"
    TARGET_TRANSPORT_RETRY = "target_transport_retry"
    AUXILIARY = "auxiliary"
    SOLVER = "solver"
    GENERATED_CASE = "generated_case"


def _require_non_negative_int(value: int, name: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"{name} must be an integer.")
    if value < 0:
        raise ValueError(f"{name} must be non-negative.")
    return value


class AttemptBudget:
    """Deterministic counters for physical attempts.

    Target attempts include the initial call and the one allowed transport
    retry for each request. Auxiliary calls, solver invocations, and generated
    cases are tracked separately and never reduce the target call budget.
    """

    def __init__(
        self,
        *,
        max_target_model_calls: int,
        max_auxiliary_calls: int = 0,
        max_solver_invocations: int | None = None,
        max_generated_cases: int | None = None,
    ) -> None:
        self.max_target_model_calls = _require_non_negative_int(
            max_target_model_calls, "max_target_model_calls"
        )
        self.max_auxiliary_calls = _require_non_negative_int(
            max_auxiliary_calls, "max_auxiliary_calls"
        )
        self.max_solver_invocations = (
            None
            if max_solver_invocations is None
            else _require_non_negative_int(
                max_solver_invocations, "max_solver_invocations"
            )
        )
        self.max_generated_cases = (
            None
            if max_generated_cases is None
            else _require_non_negative_int(max_generated_cases, "max_generated_cases")
        )
        self.target_model_calls = 0
        self.target_retry_calls = 0
        self.auxiliary_calls = 0
        self.solver_invocations = 0
        self.generated_cases = 0
        self._transport_retries_by_case: dict[str, int] = {}

    @property
    def remaining_target_calls(self) -> int:
        return self.max_target_model_calls - self.target_model_calls

    @property
    def remaining_auxiliary_calls(self) -> int:
        return self.max_auxiliary_calls - self.auxiliary_calls

    def transport_retries_for_case(self, case_id: str) -> int:
        return self._transport_retries_by_case.get(case_id, 0)

    def charge_target_attempt(self, case_id: str) -> int:
        """Charge one initial target-model physical attempt."""

        if not case_id.strip():
            raise ValueError("case_id is required for target attempt accounting.")
        if self.remaining_target_calls <= 0:
            raise BudgetExhaustedError(
                "Target model call budget is exhausted before the physical attempt."
            )
        self.target_model_calls += 1
        return self.target_model_calls

    def charge_transport_retry(self, case_id: str) -> int:
        """Charge the one allowed transport retry as a physical attempt.

        The retry is charged to the same target-call budget. More than one
        transport retry per case is rejected before any physical attempt.
        """

        if not case_id.strip():
            raise ValueError("case_id is required for transport retry accounting.")
        used = self._transport_retries_by_case.get(case_id, 0)
        if used >= MAX_TRANSPORT_RETRIES_PER_REQUEST:
            raise RetryLimitExceededError(
                f"Case {case_id!r} already used the allowed transport retry."
            )
        if self.remaining_target_calls <= 0:
            raise BudgetExhaustedError(
                "Target model call budget is exhausted before the transport retry."
            )
        self.target_model_calls += 1
        self.target_retry_calls += 1
        self._transport_retries_by_case[case_id] = used + 1
        return self.target_model_calls

    def charge_auxiliary_attempt(self) -> int:
        """Charge one auxiliary physical attempt."""

        if self.remaining_auxiliary_calls <= 0:
            raise BudgetExhaustedError("Auxiliary call budget is exhausted.")
        self.auxiliary_calls += 1
        return self.auxiliary_calls

    def charge_solver_invocation(self) -> int:
        """Charge one solver invocation."""

        if (
            self.max_solver_invocations is not None
            and self.solver_invocations >= self.max_solver_invocations
        ):
            raise BudgetExhaustedError("Solver invocation budget is exhausted.")
        self.solver_invocations += 1
        return self.solver_invocations

    def charge_generated_case(self) -> int:
        """Charge one generated case."""

        if (
            self.max_generated_cases is not None
            and self.generated_cases >= self.max_generated_cases
        ):
            raise BudgetExhaustedError("Generated case budget is exhausted.")
        self.generated_cases += 1
        return self.generated_cases

    def summary(self) -> dict[str, int | None]:
        return {
            "maxTargetModelCalls": self.max_target_model_calls,
            "targetModelCalls": self.target_model_calls,
            "targetRetryCalls": self.target_retry_calls,
            "remainingTargetCalls": self.remaining_target_calls,
            "maxAuxiliaryCalls": self.max_auxiliary_calls,
            "auxiliaryCalls": self.auxiliary_calls,
            "maxSolverInvocations": self.max_solver_invocations,
            "solverInvocations": self.solver_invocations,
            "maxGeneratedCases": self.max_generated_cases,
            "generatedCases": self.generated_cases,
        }


__all__ = [
    "AttemptBudget",
    "AttemptKind",
    "BudgetExhaustedError",
    "MAX_TRANSPORT_RETRIES_PER_REQUEST",
    "RetryLimitExceededError",
]
