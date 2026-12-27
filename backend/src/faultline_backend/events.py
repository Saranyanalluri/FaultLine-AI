"""Distinct outcome event types for P2 verification and attempt accounting.

Formal verdicts produced by Z3 stay separate from execution and candidate
outcomes. Solver uncertainty, rejected candidates, transport errors, parse
errors, and wrong valid decisions are distinct event types and never collapse
into one another or into a formal verdict.
"""

from __future__ import annotations

from enum import Enum
from typing import Optional

from pydantic import model_validator

from .policy import FaultLineModel, FormalVerdict


class OutcomeEventType(str, Enum):
    FORMAL_VERDICT = "FORMAL_VERDICT"
    CORRECT_DECISION = "CORRECT_DECISION"
    SOLVER_UNKNOWN = "SOLVER_UNKNOWN"
    SOLVER_TIMEOUT = "SOLVER_TIMEOUT"
    CANDIDATE_REJECTED = "CANDIDATE_REJECTED"
    TRANSPORT_ERROR = "TRANSPORT_ERROR"
    MODEL_TIMEOUT = "MODEL_TIMEOUT"
    PARSE_ERROR = "PARSE_ERROR"
    WRONG_VALID_DECISION = "WRONG_VALID_DECISION"
    FALSE_CERTAINTY = "FALSE_CERTAINTY"
    EXECUTION_ERROR = "EXECUTION_ERROR"


NON_VERDICT_EVENT_TYPES = frozenset(
    {
        OutcomeEventType.CORRECT_DECISION,
        OutcomeEventType.SOLVER_UNKNOWN,
        OutcomeEventType.SOLVER_TIMEOUT,
        OutcomeEventType.CANDIDATE_REJECTED,
        OutcomeEventType.TRANSPORT_ERROR,
        OutcomeEventType.MODEL_TIMEOUT,
        OutcomeEventType.PARSE_ERROR,
        OutcomeEventType.WRONG_VALID_DECISION,
        OutcomeEventType.FALSE_CERTAINTY,
        OutcomeEventType.EXECUTION_ERROR,
    }
)


class OutcomeEventRecord(FaultLineModel):
    """Typed event record separating formal verdicts from other outcomes."""

    event_type: OutcomeEventType
    case_id: Optional[str] = None
    formal_verdict: Optional[FormalVerdict] = None
    message: str = ""

    @model_validator(mode="after")
    def _validate_verdict_boundary(self) -> "OutcomeEventRecord":
        if self.event_type is OutcomeEventType.FORMAL_VERDICT:
            if self.formal_verdict is None:
                raise ValueError(
                    "FORMAL_VERDICT events require a formal verdict assigned by Z3."
                )
        elif self.formal_verdict is not None:
            raise ValueError(
                "Non-verdict outcome events must not carry a formal verdict."
            )
        return self

    @property
    def is_formal_verdict(self) -> bool:
        return self.event_type is OutcomeEventType.FORMAL_VERDICT


def event_type_for_oracle_status(status: str, *, verdict_present: bool = False) -> OutcomeEventType:
    """Map an oracle status to its distinct event type."""

    if status == "verdict" and verdict_present:
        return OutcomeEventType.FORMAL_VERDICT
    if status == "timeout":
        return OutcomeEventType.SOLVER_TIMEOUT
    if status == "unknown":
        return OutcomeEventType.SOLVER_UNKNOWN
    if status == "error":
        return OutcomeEventType.EXECUTION_ERROR
    raise ValueError(f"Unsupported oracle status/verdict combination: {status!r}.")


__all__ = [
    "NON_VERDICT_EVENT_TYPES",
    "OutcomeEventRecord",
    "OutcomeEventType",
    "event_type_for_oracle_status",
]
