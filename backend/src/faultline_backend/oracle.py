"""Z3 formal oracle for FaultLine AI P2.

The oracle translates the policy DSL, declared field domains, and applicant
fact assertions into exact Z3 expressions. Exact decimals and integers are
scaled to integers, so no binary floating-point conversion is used. Both
dual queries are solved:

- Query A: Facts AND Domain AND Policy
- Query B: Facts AND Domain AND NOT Policy

A formal verdict is assigned only from the SAT/UNSAT combination of both
queries. UNKNOWN, timeout, and execution errors stay separate and never yield
a formal verdict.
"""

from __future__ import annotations

from dataclasses import dataclass, field as dataclass_field
import time
from typing import Any, Callable, Literal, Optional

from pydantic import Field, model_validator

from .events import OutcomeEventType, event_type_for_oracle_status
from .numeric import is_exact_decimal_string, is_exact_integer_string
from .policy import (
    POLICY_SCHEMA_VERSION,
    ApplicantCase,
    BooleanLiteral,
    BooleanPredicateNode,
    ComparisonExpressionNode,
    ComparisonOperator,
    DecimalLiteral,
    EnumLiteral,
    ExpressionNode,
    FactState,
    FaultLineModel,
    FormalVerdict,
    GroupExpressionNode,
    IntegerLiteral,
    NotExpressionNode,
    PolicyDocument,
    PolicyField,
    PolicyFieldType,
)
from .validation import ValidationReport, validate_applicant_case, validate_policy_structure

try:  # pragma: no cover - import availability is reported through /health
    import z3 as _z3
except Exception as exc:  # pragma: no cover
    _z3 = None
    _Z3_IMPORT_ERROR = str(exc)
else:
    _Z3_IMPORT_ERROR = None

SOLVER_ID = "z3"
DEFAULT_SOLVER_TIMEOUT_MS = 5000
QUERY_A_LABEL = "Query A: Facts ∧ Domain ∧ Policy"
QUERY_B_LABEL = "Query B: Facts ∧ Domain ∧ ¬Policy"


class OracleValidationError(ValueError):
    """Raised when policy or applicant case structure is invalid."""

    def __init__(self, message: str, report: ValidationReport | None = None) -> None:
        super().__init__(message)
        self.report = report


class SolverQueryStatus(str):
    """Enum-like status values kept as plain strings for JSON compatibility."""

    SAT = "SAT"
    UNSAT = "UNSAT"
    UNKNOWN = "UNKNOWN"
    TIMEOUT = "TIMEOUT"
    ERROR = "ERROR"
    NOT_EXECUTED = "NOT_EXECUTED"


class SolverQueryRecord(FaultLineModel):
    query_id: str
    label: str
    formula_text: str
    status: str
    duration_ms: Optional[int] = None


class WitnessRecord(FaultLineModel):
    witness_id: str
    query_label: Literal["Query A", "Query B"]
    policy_satisfied: bool
    assignments: dict[str, str]
    origin: Literal["solver_generated"] = "solver_generated"


class OracleVerifyRequest(FaultLineModel):
    schema_version: str
    policy: PolicyDocument
    applicant_case: ApplicantCase


class OracleVerifyResponse(FaultLineModel):
    status: Literal["verdict", "timeout", "unknown", "error"]
    verdict: Optional[FormalVerdict] = None
    solver_expression: Optional[str] = None
    unsat_core: Optional[list[str]] = None
    witnesses: Optional[list[dict[str, str]]] = None
    message: Optional[str] = None


class OracleVerificationResult(FaultLineModel):
    status: Literal["verdict", "timeout", "unknown", "error"]
    verdict: Optional[FormalVerdict] = None
    query_a: SolverQueryRecord
    query_b: SolverQueryRecord
    solver_expression: str
    unsat_core: list[str] = Field(default_factory=list)
    witnesses: list[dict[str, str]] = Field(default_factory=list)
    witness_details: list[WitnessRecord] = Field(default_factory=list)
    message: Optional[str] = None
    solver_id: str = SOLVER_ID
    solver_version: Optional[str] = None
    duration_ms: Optional[int] = None
    outcome_event_type: str = OutcomeEventType.SOLVER_UNKNOWN.value

    @model_validator(mode="after")
    def _validate_result_shape(self) -> "OracleVerificationResult":
        if self.status == "verdict" and self.verdict is None:
            raise ValueError("A verdict result requires a formal verdict.")
        if self.status != "verdict" and self.verdict is not None:
            raise ValueError("Non-verdict solver results must not carry a verdict.")
        return self

    def to_response(self) -> OracleVerifyResponse:
        return OracleVerifyResponse(
            status=self.status,
            verdict=self.verdict,
            solver_expression=self.solver_expression,
            unsat_core=self.unsat_core,
            witnesses=self.witnesses,
            message=self.message,
        )


def z3_available() -> bool:
    if _z3 is None:
        return False
    try:
        _z3.get_version_string()
        return True
    except Exception:  # pragma: no cover - defensive availability probe
        return False


def z3_version() -> str | None:
    if not z3_available():
        return None
    try:
        return str(_z3.get_version_string())
    except Exception:  # pragma: no cover
        return None


def _safe_comment(text: str) -> str:
    cleaned = "".join(ch if ch.isprintable() else " " for ch in text)
    return " ".join(cleaned.split())


def _fraction_digits(raw: str) -> int:
    text = raw.strip()
    if "." not in text:
        return 0
    return len(text.split(".", 1)[1])


def _scaled_int(raw: str, field_type: PolicyFieldType, scale: int) -> int:
    if field_type is PolicyFieldType.INTEGER:
        if not is_exact_integer_string(raw):
            raise OracleValidationError(f"Invalid integer literal: {raw!r}.")
        return int(raw.strip())
    if field_type is PolicyFieldType.DECIMAL:
        if not is_exact_decimal_string(raw):
            raise OracleValidationError(f"Invalid decimal literal: {raw!r}.")
        text = raw.strip()
        whole, _, fraction = text.partition(".")
        digits = int(whole.lstrip("+-") + fraction)
        shift = scale - len(fraction)
        if shift >= 0:
            scaled, remainder = digits * 10**shift, 0
        else:
            scaled, remainder = divmod(digits, 10**-shift)
        if remainder:
            raise OracleValidationError(
                f"Decimal value {raw!r} does not fit the exact scale 10^{scale}."
            )
        return -scaled if text.startswith("-") else scaled
    raise OracleValidationError(
        f"Field type {field_type.value!r} is not numeric."
    )


def _format_scaled_decimal(scaled: int, scale: int) -> str:
    if scale <= 0:
        return str(scaled)
    sign = "-" if scaled < 0 else ""
    absolute = abs(scaled)
    whole, fraction = divmod(absolute, 10**scale)
    fraction_text = f"{fraction:0{scale}d}".rstrip("0")
    if not fraction_text:
        fraction_text = "0"
    return f"{sign}{whole}.{fraction_text}"


@dataclass
class _FieldEncoding:
    field: PolicyField
    symbol: str
    var: Any
    scale: int
    enum_values: tuple[str, ...] = ()


@dataclass
class _Clause:
    label: str
    expr: Any
    sexpr: str


@dataclass
class PreparedQuery:
    query_id: str
    query_label: str
    formula_text: str
    clauses: list[_Clause]
    encodings: tuple[_FieldEncoding, ...]


@dataclass
class QueryOutcome:
    status: str
    duration_ms: int | None
    assignments: dict[str, str] | None = None
    unsat_core: list[str] = dataclass_field(default_factory=list)
    message: str | None = None


QueryRunner = Callable[[PreparedQuery, int], QueryOutcome]

_VERDICT_MATRIX: dict[tuple[str, str], FormalVerdict] = {
    (SolverQueryStatus.SAT, SolverQueryStatus.UNSAT): FormalVerdict.ELIGIBLE,
    (SolverQueryStatus.UNSAT, SolverQueryStatus.SAT): FormalVerdict.NOT_ELIGIBLE,
    (SolverQueryStatus.SAT, SolverQueryStatus.SAT): FormalVerdict.UNDETERMINABLE,
    (SolverQueryStatus.UNSAT, SolverQueryStatus.UNSAT): FormalVerdict.CONTRADICTORY,
}


def _collect_decimal_scales(
    policy: PolicyDocument, applicant_case: ApplicantCase
) -> dict[str, int]:
    scales: dict[str, int] = {}
    for policy_field in policy.fields:
        if policy_field.type is PolicyFieldType.DECIMAL:
            scales[policy_field.id] = 1  # always render at least one decimal digit
            if policy_field.min:
                scales[policy_field.id] = max(
                    scales[policy_field.id], _fraction_digits(policy_field.min)
                )
            if policy_field.max:
                scales[policy_field.id] = max(
                    scales[policy_field.id], _fraction_digits(policy_field.max)
                )

    def visit(node: ExpressionNode) -> None:
        if isinstance(node, GroupExpressionNode):
            for child in node.children:
                visit(child)
        elif isinstance(node, NotExpressionNode):
            visit(node.child)
        elif isinstance(node, ComparisonExpressionNode):
            if isinstance(node.value, DecimalLiteral):
                current = scales.get(node.field_id, 1)
                scales[node.field_id] = max(
                    current, _fraction_digits(node.value.raw)
                )

    visit(policy.expression)
    for entry in applicant_case.facts:
        if entry.field_id in scales:
            for assertion in entry.assertions:
                scales[entry.field_id] = max(
                    scales[entry.field_id], _fraction_digits(assertion.value)
                )
    return scales


def _build_encodings(
    policy: PolicyDocument, applicant_case: ApplicantCase
) -> dict[str, _FieldEncoding]:
    context = _z3.Context()
    decimal_scales = _collect_decimal_scales(policy, applicant_case)
    encodings: dict[str, _FieldEncoding] = {}
    for policy_field in policy.fields:
        symbol = f"fl_{policy_field.id}"
        if policy_field.type is PolicyFieldType.BOOLEAN:
            encodings[policy_field.id] = _FieldEncoding(
                field=policy_field,
                symbol=symbol,
                var=_z3.Bool(symbol, ctx=context),
                scale=0,
            )
        elif policy_field.type is PolicyFieldType.INTEGER:
            encodings[policy_field.id] = _FieldEncoding(
                field=policy_field,
                symbol=symbol,
                var=_z3.Int(symbol, ctx=context),
                scale=0,
            )
        elif policy_field.type is PolicyFieldType.DECIMAL:
            encodings[policy_field.id] = _FieldEncoding(
                field=policy_field,
                symbol=symbol,
                var=_z3.Int(symbol, ctx=context),
                scale=decimal_scales[policy_field.id],
            )
        elif policy_field.type is PolicyFieldType.ENUM:
            encodings[policy_field.id] = _FieldEncoding(
                field=policy_field,
                symbol=symbol,
                var=_z3.Int(symbol, ctx=context),
                scale=0,
                enum_values=tuple(policy_field.enum_values or ()),
            )
        else:  # pragma: no cover - enum is exhaustive
            raise OracleValidationError(
                f"Unsupported field type: {policy_field.type!r}."
            )
    return encodings


def _literal_term(
    encoding: _FieldEncoding, literal: Any
) -> tuple[Any, str]:
    field_type = encoding.field.type
    if field_type is PolicyFieldType.BOOLEAN:
        if not isinstance(literal, BooleanLiteral):
            raise OracleValidationError(
                f'Boolean field "{encoding.field.id}" requires a Boolean literal.'
            )
        value = bool(literal.value)
        term = _z3.BoolVal(value, ctx=encoding.var.ctx)
        return term, "true" if value else "false"
    if field_type is PolicyFieldType.INTEGER:
        if not isinstance(literal, IntegerLiteral):
            raise OracleValidationError(
                f'Integer field "{encoding.field.id}" requires an integer literal.'
            )
        value = _scaled_int(literal.raw, field_type, 0)
        return _z3.IntVal(value, ctx=encoding.var.ctx), str(value)
    if field_type is PolicyFieldType.DECIMAL:
        if not isinstance(literal, DecimalLiteral):
            raise OracleValidationError(
                f'Decimal field "{encoding.field.id}" requires a decimal literal.'
            )
        value = _scaled_int(literal.raw, field_type, encoding.scale)
        return _z3.IntVal(value, ctx=encoding.var.ctx), str(value)
    if field_type is PolicyFieldType.ENUM:
        if not isinstance(literal, EnumLiteral):
            raise OracleValidationError(
                f'Enum field "{encoding.field.id}" requires an enum literal.'
            )
        try:
            index = encoding.enum_values.index(literal.value)
        except ValueError as exc:
            raise OracleValidationError(
                f'Value "{literal.value}" is not allowed for enum field '
                f'"{encoding.field.id}".'
            ) from exc
        return _z3.IntVal(index, ctx=encoding.var.ctx), str(index)
    raise OracleValidationError("Unsupported field type.")  # pragma: no cover


def _comparison_expr(
    node: ComparisonExpressionNode, encoding: _FieldEncoding
) -> tuple[Any, str]:
    literal_term, literal_text = _literal_term(encoding, node.value)
    operator = node.operator
    field_symbol = encoding.symbol
    if operator is ComparisonOperator.EQ:
        return (
            encoding.var == literal_term,
            f"(= {field_symbol} {literal_text})",
        )
    if operator is ComparisonOperator.NEQ:
        return (
            encoding.var != literal_term,
            f"(not (= {field_symbol} {literal_text}))",
        )
    if operator is ComparisonOperator.GT:
        return (
            encoding.var > literal_term,
            f"(> {field_symbol} {literal_text})",
        )
    if operator is ComparisonOperator.GTE:
        return (
            encoding.var >= literal_term,
            f"(>= {field_symbol} {literal_text})",
        )
    if operator is ComparisonOperator.LT:
        return (
            encoding.var < literal_term,
            f"(< {field_symbol} {literal_text})",
        )
    if operator is ComparisonOperator.LTE:
        return (
            encoding.var <= literal_term,
            f"(<= {field_symbol} {literal_text})",
        )
    raise OracleValidationError(  # pragma: no cover
        f"Unsupported comparison operator: {operator!r}."
    )


def _expression_expr(
    node: ExpressionNode, encodings: dict[str, _FieldEncoding]
) -> tuple[Any, str]:
    if isinstance(node, GroupExpressionNode):
        children = [
            _expression_expr(child, encodings) for child in node.children
        ]
        if node.operator.value == "AND":
            return _z3.And([expr for expr, _ in children]), (
                "(and " + " ".join(text for _, text in children) + ")"
            )
        return _z3.Or([expr for expr, _ in children]), (
            "(or " + " ".join(text for _, text in children) + ")"
        )
    if isinstance(node, NotExpressionNode):
        child_expr, child_text = _expression_expr(node.child, encodings)
        return _z3.Not(child_expr), f"(not {child_text})"
    if isinstance(node, BooleanPredicateNode):
        encoding = encodings.get(node.field_id)
        if encoding is None:
            raise OracleValidationError(
                f'Condition references unknown field "{node.field_id}".'
            )
        value = bool(node.expected)
        term = encoding.var == _z3.BoolVal(value, ctx=encoding.var.ctx)
        return term, f"(= {encoding.symbol} {'true' if value else 'false'})"
    if isinstance(node, ComparisonExpressionNode):
        encoding = encodings.get(node.field_id)
        if encoding is None:
            raise OracleValidationError(
                f'Condition references unknown field "{node.field_id}".'
            )
        return _comparison_expr(node, encoding)
    raise OracleValidationError(
        f"Unsupported expression node: {type(node).__name__}."
    )


def _domain_clauses(encoding: _FieldEncoding) -> list[_Clause]:
    policy_field = encoding.field
    clauses: list[_Clause] = []
    if policy_field.type is PolicyFieldType.INTEGER:
        if policy_field.min is not None and policy_field.min != "":
            value = _scaled_int(policy_field.min, PolicyFieldType.INTEGER, 0)
            clauses.append(
                _Clause(
                    label=f"domain:{policy_field.id}:min",
                    expr=encoding.var >= _z3.IntVal(value, ctx=encoding.var.ctx),
                    sexpr=f"(>= {encoding.symbol} {value})",
                )
            )
        if policy_field.max is not None and policy_field.max != "":
            value = _scaled_int(policy_field.max, PolicyFieldType.INTEGER, 0)
            clauses.append(
                _Clause(
                    label=f"domain:{policy_field.id}:max",
                    expr=encoding.var <= _z3.IntVal(value, ctx=encoding.var.ctx),
                    sexpr=f"(<= {encoding.symbol} {value})",
                )
            )
    elif policy_field.type is PolicyFieldType.DECIMAL:
        if policy_field.min is not None and policy_field.min != "":
            value = _scaled_int(policy_field.min, PolicyFieldType.DECIMAL, encoding.scale)
            clauses.append(
                _Clause(
                    label=f"domain:{policy_field.id}:min",
                    expr=encoding.var >= _z3.IntVal(value, ctx=encoding.var.ctx),
                    sexpr=f"(>= {encoding.symbol} {value})",
                )
            )
        if policy_field.max is not None and policy_field.max != "":
            value = _scaled_int(policy_field.max, PolicyFieldType.DECIMAL, encoding.scale)
            clauses.append(
                _Clause(
                    label=f"domain:{policy_field.id}:max",
                    expr=encoding.var <= _z3.IntVal(value, ctx=encoding.var.ctx),
                    sexpr=f"(<= {encoding.symbol} {value})",
                )
            )
    elif policy_field.type is PolicyFieldType.ENUM:
        expressions = [
            encoding.var == _z3.IntVal(index, ctx=encoding.var.ctx)
            for index in range(len(encoding.enum_values))
        ]
        if len(expressions) == 1:
            expr = expressions[0]
            sexpr = f"(= {encoding.symbol} 0)"
        else:
            expr = _z3.Or(expressions)
            sexpr = (
                "(or "
                + " ".join(
                    f"(= {encoding.symbol} {index})"
                    for index in range(len(encoding.enum_values))
                )
                + ")"
            )
        clauses.append(
            _Clause(
                label=f"domain:{policy_field.id}:enum",
                expr=expr,
                sexpr=sexpr,
            )
        )
    return clauses


def _assertion_value_expr(
    encoding: _FieldEncoding, raw_value: str
) -> tuple[Any, str]:
    policy_field = encoding.field
    trimmed = raw_value.strip()
    if policy_field.type is PolicyFieldType.BOOLEAN:
        if trimmed not in ("true", "false"):
            raise OracleValidationError(
                f'Boolean assertion "{raw_value}" for "{policy_field.id}" is invalid.'
            )
        value = trimmed == "true"
        return (
            encoding.var == _z3.BoolVal(value, ctx=encoding.var.ctx),
            f"(= {encoding.symbol} {trimmed})",
        )
    if policy_field.type is PolicyFieldType.INTEGER:
        value = _scaled_int(trimmed, PolicyFieldType.INTEGER, 0)
        return (
            encoding.var == _z3.IntVal(value, ctx=encoding.var.ctx),
            f"(= {encoding.symbol} {value})",
        )
    if policy_field.type is PolicyFieldType.DECIMAL:
        value = _scaled_int(trimmed, PolicyFieldType.DECIMAL, encoding.scale)
        return (
            encoding.var == _z3.IntVal(value, ctx=encoding.var.ctx),
            f"(= {encoding.symbol} {value})",
        )
    if policy_field.type is PolicyFieldType.ENUM:
        try:
            index = encoding.enum_values.index(trimmed)
        except ValueError as exc:
            raise OracleValidationError(
                f'Enum assertion "{raw_value}" is not allowed for "{policy_field.id}".'
            ) from exc
        return (
            encoding.var == _z3.IntVal(index, ctx=encoding.var.ctx),
            f"(= {encoding.symbol} {index})",
        )
    raise OracleValidationError("Unsupported field type.")  # pragma: no cover


def _fact_clauses(
    applicant_case: ApplicantCase, encodings: dict[str, _FieldEncoding]
) -> list[_Clause]:
    clauses: list[_Clause] = []
    for entry in applicant_case.facts:
        encoding = encodings.get(entry.field_id)
        if encoding is None:
            raise OracleValidationError(
                f'Applicant fact references unknown field "{entry.field_id}".'
            )
        if entry.state is FactState.MISSING:
            continue
        seen_ids: dict[str, int] = {}
        for assertion in entry.assertions:
            expr, sexpr = _assertion_value_expr(encoding, assertion.value)
            base_label = f"fact:{entry.field_id}:{assertion.id}"
            occurrence = seen_ids.get(base_label, 0) + 1
            seen_ids[base_label] = occurrence
            label = base_label if occurrence == 1 else f"{base_label}#{occurrence}"
            clauses.append(_Clause(label=label, expr=expr, sexpr=sexpr))
    return clauses


def _declaration_lines(encodings: dict[str, _FieldEncoding]) -> list[str]:
    lines: list[str] = []
    for encoding in encodings.values():
        policy_field = encoding.field
        if policy_field.type is PolicyFieldType.BOOLEAN:
            lines.append(f"(declare-const {encoding.symbol} Bool)")
        elif policy_field.type is PolicyFieldType.INTEGER:
            lines.append(f"(declare-const {encoding.symbol} Int)")
        elif policy_field.type is PolicyFieldType.DECIMAL:
            lines.append(
                f"(declare-const {encoding.symbol} Int) "
                f"; decimal {policy_field.id} scaled by 10^{encoding.scale}"
            )
        elif policy_field.type is PolicyFieldType.ENUM:
            mapping = ", ".join(
                f"{index}={_safe_comment(value)}"
                for index, value in enumerate(encoding.enum_values)
            )
            lines.append(
                f"(declare-const {encoding.symbol} Int) "
                f"; enum {policy_field.id}: {mapping}"
            )
    return lines


def _query_script(
    policy: PolicyDocument,
    applicant_case: ApplicantCase,
    query_id: str,
    query_label: str,
    encodings: dict[str, _FieldEncoding],
    clauses: list[_Clause],
) -> str:
    lines = [
        f"; {query_label}",
        f"; policy: {_safe_comment(policy.policy_id)}@{_safe_comment(policy.policy_version)}",
        f"; case: {_safe_comment(applicant_case.case_id)}",
    ]
    lines.extend(_declaration_lines(encodings))
    for clause in clauses:
        lines.append(f"; {_safe_comment(clause.label)}")
        lines.append(f"(assert {clause.sexpr})")
    lines.append("(check-sat)")
    return "\n".join(lines)


def _prepare_query(
    policy: PolicyDocument,
    applicant_case: ApplicantCase,
    query_id: str,
    query_label: str,
    encodings: dict[str, _FieldEncoding],
    base_clauses: list[_Clause],
    policy_expr: Any,
    policy_sexpr: str,
    *,
    negate_policy: bool,
) -> PreparedQuery:
    if negate_policy:
        policy_clause = _Clause(
            label=f"policy_negated:{policy.policy_id}@{policy.policy_version}",
            expr=_z3.Not(policy_expr),
            sexpr=f"(not {policy_sexpr})",
        )
    else:
        policy_clause = _Clause(
            label=f"policy:{policy.policy_id}@{policy.policy_version}",
            expr=policy_expr,
            sexpr=policy_sexpr,
        )
    clauses = [*base_clauses, policy_clause]
    formula_text = _query_script(
        policy,
        applicant_case,
        query_id,
        query_label,
        encodings,
        clauses,
    )
    return PreparedQuery(
        query_id=query_id,
        query_label=query_label,
        formula_text=formula_text,
        clauses=clauses,
        encodings=tuple(encodings.values()),
    )


def _extract_assignments(model: Any, encodings: tuple[_FieldEncoding, ...]) -> dict[str, str]:
    assignments: dict[str, str] = {}
    for encoding in encodings:
        value = model.eval(encoding.var, model_completion=True)
        policy_field = encoding.field
        if policy_field.type is PolicyFieldType.BOOLEAN:
            if _z3.is_true(value):
                assignments[policy_field.id] = "true"
            elif _z3.is_false(value):
                assignments[policy_field.id] = "false"
            else:
                raise ValueError(
                    f"Boolean model value for {policy_field.id} is not a Boolean constant."
                )
            continue
        if _z3.is_int_value(value):
            numeric = value.as_long()
        else:
            text = str(value)
            try:
                numeric = int(text)
            except ValueError as exc:
                raise ValueError(
                    f"Model value for {policy_field.id} is not an integer constant: {text}."
                ) from exc
        if policy_field.type is PolicyFieldType.INTEGER:
            assignments[policy_field.id] = str(numeric)
        elif policy_field.type is PolicyFieldType.DECIMAL:
            assignments[policy_field.id] = _format_scaled_decimal(
                numeric, encoding.scale
            )
        elif policy_field.type is PolicyFieldType.ENUM:
            if numeric < 0 or numeric >= len(encoding.enum_values):
                raise ValueError(
                    f"Enum model value for {policy_field.id} is outside its domain."
                )
            assignments[policy_field.id] = encoding.enum_values[numeric]
    return assignments


def _elapsed_ms(start: float) -> int:
    return max(0, int(round((time.perf_counter() - start) * 1000)))


def _run_z3_query(query: PreparedQuery, timeout_ms: int) -> QueryOutcome:
    start = time.perf_counter()
    if _z3 is None:
        return QueryOutcome(
            status=SolverQueryStatus.ERROR,
            duration_ms=_elapsed_ms(start),
            message=f"Z3 is unavailable: {_Z3_IMPORT_ERROR or 'import failed'}.",
        )
    try:
        solver = _z3.Solver(ctx=query.clauses[-1].expr.ctx)
        solver.set(timeout=timeout_ms)
        track_indices: dict[str, int] = {}
        for index, clause in enumerate(query.clauses):
            # Policy variables use the disjoint 'fl_' namespace.
            track_var = _z3.Bool(f"faultline_internal_track_{index}", ctx=solver.ctx)
            track_indices[str(track_var)] = index
            solver.assert_and_track(clause.expr, track_var)
        result = solver.check()
        duration_ms = _elapsed_ms(start)
        if result == _z3.sat:
            model = solver.model()
            assignments = _extract_assignments(model, query.encodings)
            return QueryOutcome(
                status=SolverQueryStatus.SAT,
                duration_ms=duration_ms,
                assignments=assignments,
            )
        if result == _z3.unsat:
            core_labels: list[str] = []
            seen: set[str] = set()
            core_indices = [track_indices[str(item)] for item in solver.unsat_core()]
            for order in sorted(core_indices):
                label = query.clauses[order].label
                if label not in seen:
                    seen.add(label)
                    core_labels.append(label)
            return QueryOutcome(
                status=SolverQueryStatus.UNSAT,
                duration_ms=duration_ms,
                unsat_core=core_labels,
            )
        reason = ""
        try:
            reason = str(solver.reason_unknown() or "")
        except Exception:  # pragma: no cover - defensive
            reason = ""
        lowered = reason.lower()
        if "timeout" in lowered or "canceled" in lowered or "cancelled" in lowered:
            return QueryOutcome(
                status=SolverQueryStatus.TIMEOUT,
                duration_ms=duration_ms,
                message=f"Z3 timed out after {timeout_ms} ms ({reason or 'timeout'}).",
            )
        return QueryOutcome(
            status=SolverQueryStatus.UNKNOWN,
            duration_ms=duration_ms,
            message=f"Z3 returned unknown ({reason or 'no reason reported'}).",
        )
    except Exception as exc:
        return QueryOutcome(
            status=SolverQueryStatus.ERROR,
            duration_ms=_elapsed_ms(start),
            message=f"Z3 execution error: {type(exc).__name__}: {exc}",
        )


def _safe_run_query(
    runner: QueryRunner, query: PreparedQuery, timeout_ms: int
) -> QueryOutcome:
    try:
        outcome = runner(query, timeout_ms)
    except Exception as exc:
        return QueryOutcome(
            status=SolverQueryStatus.ERROR,
            duration_ms=None,
            message=f"Solver runner error: {type(exc).__name__}: {exc}",
        )
    valid_statuses = {
        SolverQueryStatus.SAT,
        SolverQueryStatus.UNSAT,
        SolverQueryStatus.UNKNOWN,
        SolverQueryStatus.TIMEOUT,
        SolverQueryStatus.ERROR,
    }
    if outcome.status not in valid_statuses:
        return QueryOutcome(
            status=SolverQueryStatus.ERROR,
            duration_ms=outcome.duration_ms,
            message=f"Unsupported solver query status: {outcome.status!r}.",
        )
    return outcome


def _validate_inputs(policy: PolicyDocument, applicant_case: ApplicantCase) -> None:
    policy_report = validate_policy_structure(policy)
    if not policy_report.valid:
        errors = "; ".join(
            issue.message
            for issue in policy_report.issues
            if issue.severity == "error"
        )
        raise OracleValidationError(
            f"Policy is structurally invalid: {errors}", policy_report
        )
    case_report = validate_applicant_case(policy, applicant_case)
    if not case_report.valid:
        errors = "; ".join(
            issue.message for issue in case_report.issues if issue.severity == "error"
        )
        raise OracleValidationError(
            f"Applicant case is structurally invalid: {errors}", case_report
        )


def verify_policy(
    policy: PolicyDocument,
    applicant_case: ApplicantCase,
    *,
    timeout_ms: int = DEFAULT_SOLVER_TIMEOUT_MS,
    query_runner: QueryRunner | None = None,
) -> OracleVerificationResult:
    """Run both dual queries with Z3 and return a structured result."""

    if isinstance(timeout_ms, bool) or not isinstance(timeout_ms, int) or timeout_ms < 1:
        raise ValueError("timeout_ms must be a positive integer.")
    if not z3_available():
        return _failure_result(
            policy,
            applicant_case,
            status="error",
            message=f"Z3 is unavailable: {_Z3_IMPORT_ERROR or 'import failed'}.",
            timeout_ms=timeout_ms,
        )
    _validate_inputs(policy, applicant_case)
    encodings = _build_encodings(policy, applicant_case)
    base_clauses: list[_Clause] = []
    for encoding in encodings.values():
        base_clauses.extend(_domain_clauses(encoding))
    base_clauses.extend(_fact_clauses(applicant_case, encodings))
    policy_expr, policy_sexpr = _expression_expr(policy.expression, encodings)
    query_a = _prepare_query(
        policy,
        applicant_case,
        "A",
        QUERY_A_LABEL,
        encodings,
        base_clauses,
        policy_expr,
        policy_sexpr,
        negate_policy=False,
    )
    query_b = _prepare_query(
        policy,
        applicant_case,
        "B",
        QUERY_B_LABEL,
        encodings,
        base_clauses,
        policy_expr,
        policy_sexpr,
        negate_policy=True,
    )
    solver_expression = "\n\n".join(
        [
            (
                "; FaultLine AI reproducible Z3 oracle queries\n"
                f"; solver: z3 {z3_version() or 'unavailable'}\n"
                f"; policy: {_safe_comment(policy.policy_id)}"
                f"@{_safe_comment(policy.policy_version)}\n"
                f"; case: {_safe_comment(applicant_case.case_id)}"
            ),
            query_a.formula_text,
            query_b.formula_text,
        ]
    )
    runner = query_runner if query_runner is not None else _run_z3_query
    started = time.perf_counter()
    outcome_a = _safe_run_query(runner, query_a, timeout_ms)
    outcome_b = _safe_run_query(runner, query_b, timeout_ms)
    total_duration_ms = _elapsed_ms(started)

    record_a = SolverQueryRecord(
        query_id="A",
        label=QUERY_A_LABEL,
        formula_text=query_a.formula_text,
        status=outcome_a.status,
        duration_ms=outcome_a.duration_ms,
    )
    record_b = SolverQueryRecord(
        query_id="B",
        label=QUERY_B_LABEL,
        formula_text=query_b.formula_text,
        status=outcome_b.status,
        duration_ms=outcome_b.duration_ms,
    )

    statuses = (outcome_a.status, outcome_b.status)
    verdict: FormalVerdict | None = None
    message: str | None = None
    if SolverQueryStatus.ERROR in statuses:
        status = "error"
        parts = [
            f"Query {record.query_id} ERROR: {outcome.message or 'unknown error'}"
            for record, outcome in ((record_a, outcome_a), (record_b, outcome_b))
            if outcome.status == SolverQueryStatus.ERROR
        ]
        message = "; ".join(parts)
    elif SolverQueryStatus.TIMEOUT in statuses:
        status = "timeout"
        parts = [
            f"Query {record.query_id} TIMEOUT: {outcome.message or 'timeout'}"
            for record, outcome in ((record_a, outcome_a), (record_b, outcome_b))
            if outcome.status == SolverQueryStatus.TIMEOUT
        ]
        message = "; ".join(parts)
    elif SolverQueryStatus.UNKNOWN in statuses:
        status = "unknown"
        parts = [
            f"Query {record.query_id} UNKNOWN: {outcome.message or 'unknown'}"
            for record, outcome in ((record_a, outcome_a), (record_b, outcome_b))
            if outcome.status == SolverQueryStatus.UNKNOWN
        ]
        message = "; ".join(parts)
    else:
        status = "verdict"
        verdict = _VERDICT_MATRIX[(outcome_a.status, outcome_b.status)]
        message = None

    if status != "verdict":
        return OracleVerificationResult(
            status=status,
            verdict=None,
            query_a=record_a,
            query_b=record_b,
            solver_expression=solver_expression,
            unsat_core=[],
            witnesses=[],
            witness_details=[],
            message=message,
            solver_version=z3_version(),
            duration_ms=total_duration_ms,
            outcome_event_type=event_type_for_oracle_status(status).value,
        )

    witness_details: list[WitnessRecord] = []
    if outcome_a.status == SolverQueryStatus.SAT and outcome_a.assignments is not None:
        witness_details.append(
            WitnessRecord(
                witness_id=f"{applicant_case.case_id}-witness-A",
                query_label="Query A",
                policy_satisfied=True,
                assignments=dict(outcome_a.assignments),
            )
        )
    if outcome_b.status == SolverQueryStatus.SAT and outcome_b.assignments is not None:
        witness_details.append(
            WitnessRecord(
                witness_id=f"{applicant_case.case_id}-witness-B",
                query_label="Query B",
                policy_satisfied=False,
                assignments=dict(outcome_b.assignments),
            )
        )
    unsat_core: list[str] = []
    if verdict is FormalVerdict.CONTRADICTORY:
        candidates = [outcome_a.unsat_core, outcome_b.unsat_core]
        if any(candidates):
            chosen = min(
                (core for core in candidates if core),
                key=lambda core: (
                    any(label.startswith("policy") for label in core),
                    len(core),
                ),
            )
            unsat_core = list(chosen)
    else:
        seen_core: set[str] = set()
        for outcome in (outcome_a, outcome_b):
            if outcome.status == SolverQueryStatus.UNSAT:
                for label in outcome.unsat_core:
                    if label not in seen_core:
                        seen_core.add(label)
                        unsat_core.append(label)
    return OracleVerificationResult(
        status="verdict",
        verdict=verdict,
        query_a=record_a,
        query_b=record_b,
        solver_expression=solver_expression,
        unsat_core=unsat_core,
        witnesses=[dict(item.assignments) for item in witness_details],
        witness_details=witness_details,
        message=None,
        solver_version=z3_version(),
        duration_ms=total_duration_ms,
        outcome_event_type=event_type_for_oracle_status(
            "verdict", verdict_present=verdict is not None
        ).value,
    )


def _failure_result(
    policy: PolicyDocument,
    applicant_case: ApplicantCase,
    *,
    status: Literal["timeout", "unknown", "error"],
    message: str,
    timeout_ms: int,
) -> OracleVerificationResult:
    empty = SolverQueryRecord(
        query_id="A",
        label=QUERY_A_LABEL,
        formula_text="",
        status=SolverQueryStatus.ERROR,
        duration_ms=None,
    )
    empty_b = SolverQueryRecord(
        query_id="B",
        label=QUERY_B_LABEL,
        formula_text="",
        status=SolverQueryStatus.ERROR,
        duration_ms=None,
    )
    return OracleVerificationResult(
        status=status,
        verdict=None,
        query_a=empty,
        query_b=empty_b,
        solver_expression="",
        unsat_core=[],
        witnesses=[],
        witness_details=[],
        message=message,
        solver_version=z3_version(),
        duration_ms=None,
        outcome_event_type=event_type_for_oracle_status(status).value,
    )


__all__ = [
    "DEFAULT_SOLVER_TIMEOUT_MS",
    "OracleValidationError",
    "OracleVerificationResult",
    "OracleVerifyRequest",
    "OracleVerifyResponse",
    "PreparedQuery",
    "QUERY_A_LABEL",
    "QUERY_B_LABEL",
    "QueryOutcome",
    "QueryRunner",
    "SOLVER_ID",
    "SolverQueryRecord",
    "SolverQueryStatus",
    "WitnessRecord",
    "verify_policy",
    "z3_available",
    "z3_version",
]
