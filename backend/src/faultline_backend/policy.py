"""Typed, serializable policy DSL models for FaultLine AI.

The JSON field names and shapes match the frontend policy contract
(``src/types/policy.ts``, schema version ``1.0.0-provisional``). Models use
camelCase aliases for JSON output while Python code uses snake_case names.
"""

from __future__ import annotations

from enum import Enum
from typing import Annotated, Literal, Optional, TypeAlias, Union

from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator
from pydantic.alias_generators import to_camel

from .numeric import (
    is_exact_decimal_string,
    is_exact_integer_string,
    parse_exact_decimal,
)

POLICY_SCHEMA_VERSION = "1.0.0-provisional"

POLICY_LIMITS = {
    "max_import_bytes": 256 * 1024,
    "max_ast_depth": 6,
    "max_ast_nodes": 64,
    "max_fields": 32,
    "max_enum_values": 32,
    "max_assertions_per_field": 12,
}


class FaultLineModel(BaseModel):
    """Shared strict JSON-friendly model configuration."""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        serialize_by_alias=True,
        extra="forbid",
    )


class PolicyFieldType(str, Enum):
    BOOLEAN = "boolean"
    INTEGER = "integer"
    DECIMAL = "decimal"
    ENUM = "enum"


class LogicalGroupOperator(str, Enum):
    AND = "AND"
    OR = "OR"


class ComparisonOperator(str, Enum):
    EQ = "eq"
    NEQ = "neq"
    GT = "gt"
    GTE = "gte"
    LT = "lt"
    LTE = "lte"


class PolicyProvenance(str, Enum):
    SYNTHETIC_TEMPLATE = "synthetic_template"
    LOCAL_DRAFT = "local_draft"
    IMPORTED_UNVERIFIED = "imported_unverified"


class FactState(str, Enum):
    KNOWN = "KNOWN"
    MISSING = "MISSING"
    CONFLICTING = "CONFLICTING"


class ApplicantCaseProvenance(str, Enum):
    HANDCRAFTED_REFERENCE = "handcrafted_reference"
    LOCAL_DRAFT = "local_draft"
    IMPORTED_UNVERIFIED = "imported_unverified"


class FormalVerdict(str, Enum):
    ELIGIBLE = "ELIGIBLE"
    NOT_ELIGIBLE = "NOT_ELIGIBLE"
    UNDETERMINABLE = "UNDETERMINABLE"
    CONTRADICTORY = "CONTRADICTORY"


# ---------------------------------------------------------------------------
# Literals
# ---------------------------------------------------------------------------


class BooleanLiteral(FaultLineModel):
    kind: Literal["boolean"]
    value: StrictBool


class IntegerLiteral(FaultLineModel):
    kind: Literal["integer"]
    raw: str

    @field_validator("raw")
    @classmethod
    def _validate_integer_raw(cls, value: str) -> str:
        if not is_exact_integer_string(value):
            raise ValueError(
                "Integer literal 'raw' must be an exact integer string "
                "matching ^-?\\d+$."
            )
        return value

    @property
    def exact_value(self) -> int:
        return int(self.raw.strip())

    def as_decimal(self):
        return parse_exact_decimal(self.raw)


class DecimalLiteral(FaultLineModel):
    kind: Literal["decimal"]
    raw: str

    @field_validator("raw")
    @classmethod
    def _validate_decimal_raw(cls, value: str) -> str:
        if not is_exact_decimal_string(value):
            raise ValueError(
                "Decimal literal 'raw' must be an exact decimal string "
                "matching ^-?\\d+(?:\\.\\d+)?$."
            )
        return value

    @property
    def exact_value(self):
        decimal_value = parse_exact_decimal(self.raw)
        if decimal_value is None:  # pragma: no cover - validated above
            raise ValueError("Decimal literal is not valid.")
        return decimal_value


class EnumLiteral(FaultLineModel):
    kind: Literal["enum"]
    value: str


PolicyLiteral = Annotated[
    Union[BooleanLiteral, IntegerLiteral, DecimalLiteral, EnumLiteral],
    Field(discriminator="kind"),
]


# ---------------------------------------------------------------------------
# Fields and expressions
# ---------------------------------------------------------------------------


class PolicyField(FaultLineModel):
    id: str
    label: str
    description: str = ""
    type: PolicyFieldType
    unit: Optional[str] = None
    min: Optional[str] = None
    max: Optional[str] = None
    enum_values: Optional[list[str]] = None


class GroupExpressionNode(FaultLineModel):
    id: str
    kind: Literal["group"]
    operator: LogicalGroupOperator
    children: list["ExpressionNode"]


class NotExpressionNode(FaultLineModel):
    id: str
    kind: Literal["not"]
    child: "ExpressionNode"


class ComparisonExpressionNode(FaultLineModel):
    id: str
    kind: Literal["comparison"]
    field_id: str
    operator: ComparisonOperator
    value: PolicyLiteral


class BooleanPredicateNode(FaultLineModel):
    id: str
    kind: Literal["boolean_predicate"]
    field_id: str
    expected: StrictBool


ExpressionNode: TypeAlias = Annotated[
    Union[
        GroupExpressionNode,
        NotExpressionNode,
        ComparisonExpressionNode,
        BooleanPredicateNode,
    ],
    Field(discriminator="kind"),
]


# ---------------------------------------------------------------------------
# Policy document and export envelope
# ---------------------------------------------------------------------------


class PolicyDocument(FaultLineModel):
    schema_version: str
    policy_id: str
    policy_version: str
    title: str
    description: str = ""
    domain: str
    fields: list[PolicyField]
    expression: ExpressionNode
    provenance: PolicyProvenance
    source_label: str
    research_notes: Optional[str] = None
    is_immutable_template: Optional[StrictBool] = None
    updated_at_iso: Optional[str] = None


class PolicyExportEnvelope(FaultLineModel):
    envelope_type: Literal["faultline_policy"]
    schema_version: str
    exported_at_iso: str
    policy: PolicyDocument


# ---------------------------------------------------------------------------
# Applicant cases and fact states
# ---------------------------------------------------------------------------


class FactAssertion(FaultLineModel):
    id: str
    value: str
    source_label: Optional[str] = None


class ApplicantFactEntry(FaultLineModel):
    field_id: str
    state: FactState
    assertions: list[FactAssertion]


class ReferenceCaseExpectation(FaultLineModel):
    verdict: FormalVerdict
    label: str
    applicable: StrictBool
    invalidated_reason: Optional[str] = None


class ApplicantCase(FaultLineModel):
    schema_version: str
    case_id: str
    policy_id: str
    policy_version: str
    label: str
    description: str = ""
    facts: list[ApplicantFactEntry]
    provenance: ApplicantCaseProvenance
    reference_expectation: Optional[ReferenceCaseExpectation] = None


class ApplicantCaseExportEnvelope(FaultLineModel):
    envelope_type: Literal["faultline_applicant_case"]
    schema_version: str
    exported_at_iso: str
    applicant_case: ApplicantCase


# Resolve recursive expression annotations after all types are defined.
GroupExpressionNode.model_rebuild()
NotExpressionNode.model_rebuild()
PolicyDocument.model_rebuild()
PolicyExportEnvelope.model_rebuild()
