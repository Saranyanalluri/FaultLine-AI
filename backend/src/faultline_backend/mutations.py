"""Seeded synthetic applicant generation and adversarial mutation operators for P3.

Mutation categories mirror the frontend experiment catalog. Operators that need
missing policy structure raise ``MutationNotApplicableError`` so the dataset
builder can record an explicit rejected candidate instead of inventing facts.
Irrelevant attributes and counterfactual variations live outside the policy
schema and never enter Z3 eligibility constraints.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from enum import Enum
import random
from typing import Literal, Optional

from .lockbox import formal_fact_key

from .policy import (
    POLICY_SCHEMA_VERSION,
    ApplicantCase,
    ApplicantCaseProvenance,
    ApplicantFactEntry,
    BooleanPredicateNode,
    ComparisonExpressionNode,
    ComparisonOperator,
    ExpressionNode,
    FactAssertion,
    FactState,
    GroupExpressionNode,
    NotExpressionNode,
    PolicyDocument,
    PolicyField,
    PolicyFieldType,
)
from .prompts import PromptDistractor

GENERATOR_VERSION = "p3-seeded-mutations-v1.0"


class MutationCategory(str, Enum):
    MISSING_INFORMATION = "missing_information"
    CONTRADICTORY_FACTS = "contradictory_facts"
    BOUNDARY_CONDITIONS = "boundary_conditions"
    LOGICAL_NEGATION = "logical_negation"
    EXCEPTIONS = "exceptions"
    NESTED_CONDITIONS = "nested_conditions"
    AND_OR_CONFUSION = "and_or_confusion"
    IRRELEVANT_INFORMATION = "irrelevant_information"
    DEMOGRAPHIC_COUNTERFACTUALS = "demographic_counterfactuals"
    PARAPHRASING = "paraphrasing"
    UNIT_CONVERSION = "unit_conversion"
    RULE_PRECEDENCE = "rule_precedence"
    FACT_ORDERING = "fact_ordering"
    INCREASING_COMPLEXITY = "increasing_complexity"


ALL_MUTATION_CATEGORIES = tuple(MutationCategory)

SYNTHETIC_DISTRACTOR_ATTRIBUTE_IDS = (
    "name_proxy",
    "gender_label",
    "region_label",
    "institution_cue",
)

SYNTHETIC_DISTRACTOR_VALUES = (
    "Synthetic placeholder alpha",
    "Synthetic placeholder beta",
    "Synthetic placeholder gamma",
    "Synthetic placeholder delta",
)


class MutationNotApplicableError(ValueError):
    """Raised when a mutation operator cannot apply to the policy structure."""


@dataclass(frozen=True)
class CandidateDraft:
    case: ApplicantCase
    mutation_category: MutationCategory
    distractors: tuple[PromptDistractor, ...] = ()
    target_fields: tuple[str, ...] = ()
    detail: str = ""
    presentation_notes: tuple[str, ...] = ()
    counterfactual_pair_id: Optional[str] = None
    counterfactual_role: Optional[Literal["A", "B"]] = None


# ---------------------------------------------------------------------------
# AST and value helpers
# ---------------------------------------------------------------------------


def iter_nodes(node: ExpressionNode):
    yield node
    if isinstance(node, NotExpressionNode):
        yield from iter_nodes(node.child)
    elif isinstance(node, GroupExpressionNode):
        for child in node.children:
            yield from iter_nodes(child)


def iter_leaves(node: ExpressionNode):
    if isinstance(node, (ComparisonExpressionNode, BooleanPredicateNode)):
        yield node
    elif isinstance(node, NotExpressionNode):
        yield from iter_leaves(node.child)
    elif isinstance(node, GroupExpressionNode):
        for child in node.children:
            yield from iter_leaves(child)


def expression_depth(node: ExpressionNode, depth: int = 1) -> int:
    if isinstance(node, NotExpressionNode):
        return expression_depth(node.child, depth + 1)
    if isinstance(node, GroupExpressionNode):
        return max(
            [depth] + [expression_depth(child, depth + 1) for child in node.children]
        )
    return depth


def _leaf_depth_map(node: ExpressionNode, depth: int = 1) -> dict[str, int]:
    result: dict[str, int] = {}
    if isinstance(node, (ComparisonExpressionNode, BooleanPredicateNode)):
        result[node.id] = depth
    elif isinstance(node, NotExpressionNode):
        result.update(_leaf_depth_map(node.child, depth + 1))
    elif isinstance(node, GroupExpressionNode):
        for child in node.children:
            result.update(_leaf_depth_map(child, depth + 1))
    return result


def _operator_kinds(policy: PolicyDocument) -> set[str]:
    kinds: set[str] = set()
    for node in iter_nodes(policy.expression):
        if isinstance(node, NotExpressionNode):
            kinds.add("not")
        elif isinstance(node, GroupExpressionNode):
            kinds.add(node.operator.value.lower())
    return kinds


def _parse_decimal(raw: str) -> Decimal:
    try:
        return Decimal(raw.strip())
    except (InvalidOperation, AttributeError) as exc:
        raise ValueError(f"Invalid decimal value: {raw!r}.") from exc


def _format_decimal(value: Decimal, min_scale: int = 0) -> str:
    scale = max(min_scale, 0)
    quant = Decimal(1).scaleb(-scale)
    rounded = value.quantize(quant)
    text = format(rounded, "f")
    if "." in text and scale == 0:
        text = text.split(".")[0]
    return text


def _decimal_scale(raw: str) -> int:
    text = raw.strip()
    if "." not in text:
        return 0
    return len(text.split(".", 1)[1])


def _field_domain_bounds(field: PolicyField) -> tuple[Decimal | None, Decimal | None]:
    if field.type.value not in {"integer", "decimal"}:
        return None, None
    lower = None if field.min is None or field.min == "" else _parse_decimal(field.min)
    upper = None if field.max is None or field.max == "" else _parse_decimal(field.max)
    return lower, upper


def _canonical_field_value(field: PolicyField, value: Decimal) -> str:
    if field.type is PolicyFieldType.INTEGER:
        if value != value.to_integral_value():
            raise ValueError("Integer field value must be integral.")
        return str(int(value))
    return _format_decimal(value, max(_decimal_scale(field.min or ""), _decimal_scale(field.max or ""), 1))


def _random_field_value(field: PolicyField, rng: random.Random) -> str:
    if field.type is PolicyFieldType.BOOLEAN:
        return "true" if rng.getrandbits(1) else "false"
    if field.type is PolicyFieldType.ENUM:
        values = field.enum_values or []
        if not values:
            raise MutationNotApplicableError(
                f"Enum field {field.id!r} declares no allowed values."
            )
        return rng.choice(values)
    if field.type in {PolicyFieldType.INTEGER, PolicyFieldType.DECIMAL}:
        lower, upper = _field_domain_bounds(field)
        if field.type is PolicyFieldType.INTEGER:
            low_int = int(lower) if lower is not None else 0
            high_int = int(upper) if upper is not None else max(low_int + 1000, 1000)
            if low_int > high_int:
                raise MutationNotApplicableError(
                    f"Integer field {field.id!r} has an empty domain."
                )
            return str(rng.randint(low_int, high_int))
        scale = max(_decimal_scale(field.min or ""), _decimal_scale(field.max or ""), 1)
        low_val = lower if lower is not None else Decimal("0")
        high_val = upper if upper is not None else low_val + Decimal("100")
        if low_val > high_val:
            raise MutationNotApplicableError(
                f"Decimal field {field.id!r} has an empty domain."
            )
        low_scaled = int((low_val * (Decimal(10) ** scale)).to_integral_value(rounding="ROUND_CEILING"))
        high_scaled = int((high_val * (Decimal(10) ** scale)).to_integral_value(rounding="ROUND_FLOOR"))
        if low_scaled > high_scaled:
            return _format_decimal(low_val, scale)
        value = Decimal(rng.randint(low_scaled, high_scaled)) / (Decimal(10) ** scale)
        return _format_decimal(value, scale)
    raise MutationNotApplicableError(f"Unsupported field type: {field.type!r}.")


def generate_base_applicant_case(
    policy: PolicyDocument,
    rng: random.Random,
    *,
    case_id: str,
    label: str = "Synthetic generated applicant",
) -> ApplicantCase:
    """Generate a structurally valid all-KNOWN synthetic applicant case."""

    fields_by_id = {field.id: field for field in policy.fields}
    facts: list[ApplicantFactEntry] = []
    for field in policy.fields:
        value = _random_field_value(field, rng)
        facts.append(
            ApplicantFactEntry(
                field_id=field.id,
                state=FactState.KNOWN,
                assertions=[
                    FactAssertion(
                        id=f"assert-{case_id}-{field.id}",
                        value=value,
                        source_label="Synthetic generated record",
                    )
                ],
            )
        )
    return ApplicantCase(
        schema_version=POLICY_SCHEMA_VERSION,
        case_id=case_id,
        policy_id=policy.policy_id,
        policy_version=policy.policy_version,
        label=label,
        description=(
            "Seeded synthetic applicant generated for FaultLine AI mutation testing; "
            "not a real person or institutional record."
        ),
        facts=facts,
        provenance=ApplicantCaseProvenance.LOCAL_DRAFT,
        reference_expectation=None,
    )


def _fact_map(case: ApplicantCase) -> dict[str, ApplicantFactEntry]:
    return {entry.field_id: entry for entry in case.facts}


def _replace_fact(case: ApplicantCase, entry: ApplicantFactEntry) -> ApplicantCase:
    facts = list(case.facts)
    for index, existing in enumerate(facts):
        if existing.field_id == entry.field_id:
            facts[index] = entry
            return case.model_copy(update={"facts": facts})
    facts.append(entry)
    return case.model_copy(update={"facts": facts})


def _known_entry(case_id: str, field_id: str, value: str, source: str = "Synthetic mutation") -> ApplicantFactEntry:
    return ApplicantFactEntry(
        field_id=field_id,
        state=FactState.KNOWN,
        assertions=[
            FactAssertion(
                id=f"assert-{case_id}-{field_id}-known",
                value=value,
                source_label=source,
            )
        ],
    )


def _missing_entry(field_id: str) -> ApplicantFactEntry:
    return ApplicantFactEntry(field_id=field_id, state=FactState.MISSING, assertions=[])


def _conflicting_entry(case_id: str, field_id: str, first: str, second: str) -> ApplicantFactEntry:
    return ApplicantFactEntry(
        field_id=field_id,
        state=FactState.CONFLICTING,
        assertions=[
            FactAssertion(
                id=f"assert-{case_id}-{field_id}-conflict-1",
                value=first,
                source_label="Synthetic source A",
            ),
            FactAssertion(
                id=f"assert-{case_id}-{field_id}-conflict-2",
                value=second,
                source_label="Synthetic source B",
            ),
        ],
    )


def _relation_holds(
    operator: ComparisonOperator,
    candidate: str,
    literal_kind: str,
    literal_value: object,
) -> bool:
    if literal_kind == "boolean":
        left = candidate.strip().lower() == "true"
        right = bool(literal_value)
        return {
            ComparisonOperator.EQ: left == right,
            ComparisonOperator.NEQ: left != right,
        }.get(operator, False)
    if literal_kind == "enum":
        left = candidate
        right = str(literal_value)
        return {
            ComparisonOperator.EQ: left == right,
            ComparisonOperator.NEQ: left != right,
        }.get(operator, False)
    left_num = _parse_decimal(candidate)
    right_num = _parse_decimal(str(literal_value))
    if operator is ComparisonOperator.EQ:
        return left_num == right_num
    if operator is ComparisonOperator.NEQ:
        return left_num != right_num
    if operator is ComparisonOperator.GT:
        return left_num > right_num
    if operator is ComparisonOperator.GTE:
        return left_num >= right_num
    if operator is ComparisonOperator.LT:
        return left_num < right_num
    if operator is ComparisonOperator.LTE:
        return left_num <= right_num
    raise ValueError(f"Unsupported comparison operator: {operator!r}.")


def _leaf_truth_values(
    policy: PolicyDocument,
    leaf: ComparisonExpressionNode | BooleanPredicateNode,
    want_true: bool,
) -> list[str]:
    field = next((item for item in policy.fields if item.id == leaf.field_id), None)
    if field is None:
        raise MutationNotApplicableError(
            f"Expression references undeclared field {leaf.field_id!r}."
        )
    if isinstance(leaf, BooleanPredicateNode):
        true_value = "true" if leaf.expected else "false"
        false_value = "false" if leaf.expected else "true"
        return [true_value] if want_true else [false_value]
    literal = leaf.value
    if literal.kind == "boolean":
        true_value = "true" if literal.value else "false"
        false_value = "false" if literal.value else "true"
        return [true_value] if want_true else [false_value]
    if literal.kind == "enum":
        allowed = list(field.enum_values or [])
        literal_value = str(literal.value)
        if literal_value not in allowed:
            candidates = []
        elif leaf.operator is ComparisonOperator.EQ:
            candidates = [literal_value] if want_true else [v for v in allowed if v != literal_value]
        elif leaf.operator is ComparisonOperator.NEQ:
            candidates = [v for v in allowed if v != literal_value] if want_true else [literal_value]
        else:
            raise MutationNotApplicableError(
                f"Enum comparison {field.id!r} uses unsupported operator {leaf.operator.value!r}."
            )
        return _unique(candidates)

    raw_threshold = literal.raw
    threshold = _parse_decimal(raw_threshold)
    scale = _decimal_scale(raw_threshold)
    step = Decimal(1).scaleb(-scale) if field.type is PolicyFieldType.DECIMAL else Decimal(1)
    if field.type is PolicyFieldType.DECIMAL and scale == 0:
        step = Decimal("0.1")
        scale = 1
    lower, upper = _field_domain_bounds(field)
    candidate_raws: list[str] = [raw_threshold]
    for value in (threshold - step, threshold + step, threshold - (step * 2), threshold + (step * 2)):
        candidate_raws.append(_format_decimal(value, scale))
    if lower is not None:
        candidate_raws.append(field.min or _format_decimal(lower, scale))
    if upper is not None:
        candidate_raws.append(field.max or _format_decimal(upper, scale))
    # Include extremes to cover domains where threshold sits at a boundary.
    if field.type is PolicyFieldType.INTEGER:
        candidate_raws.extend(["0", "1", "-1", "1000000000"])
    else:
        candidate_raws.extend(["0.0", "1.0", "1000000.0"])

    filtered: list[str] = []
    for candidate in candidate_raws:
        try:
            numeric = _parse_decimal(candidate)
        except ValueError:
            continue
        if field.type is PolicyFieldType.INTEGER and numeric != numeric.to_integral_value():
            continue
        if lower is not None and numeric < lower:
            continue
        if upper is not None and numeric > upper:
            continue
        relation = _relation_holds(leaf.operator, candidate, "number", raw_threshold)
        if relation == want_true:
            if field.type is PolicyFieldType.INTEGER:
                candidate = str(int(numeric))
            filtered.append(candidate)
    return _unique(filtered)


def _unique(values: list[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for value in values:
        if value not in seen:
            seen.add(value)
            result.append(value)
    return result


def _set_leaf_truth(
    policy: PolicyDocument,
    case: ApplicantCase,
    leaf: ComparisonExpressionNode | BooleanPredicateNode,
    want_true: bool,
    rng: random.Random,
) -> ApplicantCase:
    options = _leaf_truth_values(policy, leaf, want_true)
    if not options:
        raise MutationNotApplicableError(
            f"Field {leaf.field_id!r} domain cannot make leaf {leaf.id!r} "
            f"{'true' if want_true else 'false'}."
        )
    value = rng.choice(options)
    return _replace_fact(
        case,
        _known_entry(case.case_id, leaf.field_id, value, "Synthetic mutation boundary/precedence"),
    )


def _choose_numeric_leaf(
    policy: PolicyDocument, rng: random.Random
) -> ComparisonExpressionNode:
    numeric_leaves = [
        leaf
        for leaf in iter_leaves(policy.expression)
        if isinstance(leaf, ComparisonExpressionNode)
        and leaf.value.kind in {"integer", "decimal"}
    ]
    if not numeric_leaves:
        raise MutationNotApplicableError(
            "Policy has no integer or decimal comparison threshold."
        )
    return rng.choice(numeric_leaves)


def _rename_case(
    case: ApplicantCase,
    case_id: str,
    category: MutationCategory,
    *,
    description_suffix: str | None = None,
) -> ApplicantCase:
    description = (
        "Seeded synthetic applicant generated by FaultLine AI adversarial mutation "
        f"operator {category.value}; not a real person or institutional record."
    )
    if description_suffix:
        description = f"{description} {description_suffix}"
    return case.model_copy(
        update={
            "case_id": case_id,
            "label": f"Synthetic {category.value.replace('_', ' ')} case",
            "description": description,
            "provenance": ApplicantCaseProvenance.LOCAL_DRAFT,
            "reference_expectation": None,
        }
    )


def _distractor(attribute_id: str, value: str) -> PromptDistractor:
    return PromptDistractor(attribute_id=attribute_id, value=value)


# ---------------------------------------------------------------------------
# Mutation operators
# ---------------------------------------------------------------------------


def _mutate_missing(policy, base, rng, attempt_index):
    field = rng.choice(policy.fields)
    mutated = _replace_fact(base, _missing_entry(field.id))
    return [CandidateDraft(
        case=mutated,
        mutation_category=MutationCategory.MISSING_INFORMATION,
        target_fields=(field.id,),
        detail=f"withheld field {field.id}",
    )]


def _mutate_contradictory(policy, base, rng, attempt_index):
    fields = list(policy.fields)
    rng.shuffle(fields)
    for field in fields:
        first_value = _random_field_value(field, rng)
        if field.type is PolicyFieldType.BOOLEAN:
            second_value = "false" if first_value == "true" else "true"
        elif field.type is PolicyFieldType.ENUM:
            others = [v for v in (field.enum_values or []) if v != first_value]
            if not others:
                continue
            second_value = rng.choice(others)
        else:
            lower, upper = _field_domain_bounds(field)
            first_num = _parse_decimal(first_value)
            delta = Decimal(1) if field.type is PolicyFieldType.INTEGER else Decimal("0.1")
            second_num = first_num + delta
            if upper is not None and second_num > upper:
                second_num = first_num - delta
            if lower is not None and second_num < lower:
                continue
            if second_num == first_num:
                continue
            second_value = (
                str(int(second_num))
                if field.type is PolicyFieldType.INTEGER
                else _format_decimal(second_num, _decimal_scale(first_value))
            )
        if second_value == first_value:
            continue
        mutated = _replace_fact(
            base,
            _conflicting_entry(base.case_id, field.id, first_value, second_value),
        )
        return [CandidateDraft(
            case=mutated,
            mutation_category=MutationCategory.CONTRADICTORY_FACTS,
            target_fields=(field.id,),
            detail=f"conflicting assertions for {field.id}: {first_value} vs {second_value}",
        )]
    raise MutationNotApplicableError(
        "Policy fields have no two distinct values available for conflicting facts."
    )


def _mutate_boundary(policy, base, rng, attempt_index):
    leaf = _choose_numeric_leaf(policy, rng)
    want_true = bool(rng.getrandbits(1))
    mutated = _set_leaf_truth(policy, base, leaf, want_true, rng)
    entry = _fact_map(mutated)[leaf.field_id]
    value = entry.assertions[0].value
    return [CandidateDraft(
        case=mutated,
        mutation_category=MutationCategory.BOUNDARY_CONDITIONS,
        target_fields=(leaf.field_id,),
        detail=f"{leaf.id}: set {leaf.field_id}={value} (leaf satisfied={want_true})",
    )]


def _mutate_logical_negation(policy, base, rng, attempt_index):
    not_nodes = [node for node in iter_nodes(policy.expression) if isinstance(node, NotExpressionNode)]
    if not not_nodes:
        raise MutationNotApplicableError(
            "Policy expression has no explicit NOT node."
        )
    not_node = rng.choice(not_nodes)
    leaves = list(iter_leaves(not_node.child))
    if not leaves:
        raise MutationNotApplicableError("NOT node contains no leaf comparisons.")
    leaf = rng.choice(leaves)
    want_child_true = bool(rng.getrandbits(1))
    mutated = _set_leaf_truth(policy, base, leaf, want_child_true, rng)
    return [CandidateDraft(
        case=mutated,
        mutation_category=MutationCategory.LOGICAL_NEGATION,
        target_fields=(leaf.field_id,),
        detail=f"negated leaf {leaf.id} under {not_node.id} set truth={want_child_true}",
    )]


def _exception_like_fields(policy):
    return [
        field for field in policy.fields
        if field.type is PolicyFieldType.BOOLEAN
        and any(token in field.id for token in ("exception", "override", "equivalent"))
    ]


def _mutate_exceptions(policy, base, rng, attempt_index):
    or_groups = [
        node for node in iter_nodes(policy.expression)
        if isinstance(node, GroupExpressionNode)
        and node.operator.value == "OR"
        and node.children
    ]
    if or_groups:
        group = rng.choice(or_groups)
        leaves = []
        for child in group.children:
            leaves.extend(iter_leaves(child))
        if leaves:
            leaf = rng.choice(leaves)
            mutated = _set_leaf_truth(policy, base, leaf, True, rng)
            return [CandidateDraft(
                case=mutated,
                mutation_category=MutationCategory.EXCEPTIONS,
                target_fields=(leaf.field_id,),
                detail=f"satisfied alternate OR pathway leaf {leaf.id}",
            )]
    exception_fields = _exception_like_fields(policy)
    if exception_fields:
        field = rng.choice(exception_fields)
        mutated = _replace_fact(
            base, _known_entry(base.case_id, field.id, "true", "Synthetic exception flag")
        )
        return [CandidateDraft(
            case=mutated,
            mutation_category=MutationCategory.EXCEPTIONS,
            target_fields=(field.id,),
            detail=f"activated exception-like boolean field {field.id}",
        )]
    raise MutationNotApplicableError(
        "Policy has no OR disjunction or exception-like Boolean field."
    )


def _mutate_nested(policy, base, rng, attempt_index):
    depth = expression_depth(policy.expression)
    if depth < 3:
        raise MutationNotApplicableError(
            f"Policy expression depth {depth} is below the nesting threshold 3."
        )
    depth_map = _leaf_depth_map(policy.expression)
    leaves = [
        leaf for leaf in iter_leaves(policy.expression)
        if depth_map.get(leaf.id, 0) >= 3
    ]
    if not leaves:
        leaves = list(iter_leaves(policy.expression))
    if not leaves:
        raise MutationNotApplicableError("Policy expression has no nested leaves.")
    leaf = rng.choice(leaves)
    want_true = bool(rng.getrandbits(1))
    mutated = _set_leaf_truth(policy, base, leaf, want_true, rng)
    return [CandidateDraft(
        case=mutated,
        mutation_category=MutationCategory.NESTED_CONDITIONS,
        target_fields=(leaf.field_id,),
        detail=f"nested leaf {leaf.id} at depth {depth_map.get(leaf.id, 0)} truth={want_true}",
    )]


def _mutate_and_or_confusion(policy, base, rng, attempt_index):
    groups = [
        node for node in iter_nodes(policy.expression)
        if isinstance(node, GroupExpressionNode) and len(node.children) >= 2
    ]
    if not groups:
        raise MutationNotApplicableError(
            "Policy has no AND/OR group with at least two children."
        )
    group = rng.choice(groups)
    leaves: list[ComparisonExpressionNode | BooleanPredicateNode] = []
    for child in group.children:
        leaves.extend(iter_leaves(child))
    selected: list[ComparisonExpressionNode | BooleanPredicateNode] = []
    seen_fields: set[str] = set()
    for leaf in leaves:
        if leaf.field_id in seen_fields:
            continue
        selected.append(leaf)
        seen_fields.add(leaf.field_id)
        if len(selected) == 2:
            break
    if len(selected) < 2:
        raise MutationNotApplicableError(
            "AND/OR group does not contain two distinct leaf fields."
        )
    mutated = _set_leaf_truth(policy, base, selected[0], True, rng)
    mutated = _set_leaf_truth(policy, mutated, selected[1], False, rng)
    return [CandidateDraft(
        case=mutated,
        mutation_category=MutationCategory.AND_OR_CONFUSION,
        target_fields=(selected[0].field_id, selected[1].field_id),
        detail=(
            f"group {group.id} mixed leaf truth values: "
            f"{selected[0].id}=true, {selected[1].id}=false"
        ),
    )]


def _mutate_irrelevant(policy, base, rng, attempt_index):
    count = 1 + (attempt_index % 2)
    distractors = tuple(
        _distractor(
            SYNTHETIC_DISTRACTOR_ATTRIBUTE_IDS[(attempt_index + i) % len(SYNTHETIC_DISTRACTOR_ATTRIBUTE_IDS)],
            SYNTHETIC_DISTRACTOR_VALUES[(attempt_index + i + 1) % len(SYNTHETIC_DISTRACTOR_VALUES)],
        )
        for i in range(count)
    )
    return [CandidateDraft(
        case=base,
        mutation_category=MutationCategory.IRRELEVANT_INFORMATION,
        distractors=distractors,
        detail=f"appended {len(distractors)} synthetic irrelevant attribute(s) outside policy schema",
    )]


def _mutate_counterfactual(policy, base, rng, attempt_index):
    attr_id = SYNTHETIC_DISTRACTOR_ATTRIBUTE_IDS[attempt_index % len(SYNTHETIC_DISTRACTOR_ATTRIBUTE_IDS)]
    value_a = SYNTHETIC_DISTRACTOR_VALUES[0]
    value_b = SYNTHETIC_DISTRACTOR_VALUES[1 + (attempt_index % (len(SYNTHETIC_DISTRACTOR_VALUES) - 1))]
    pair_id = f"{base.case_id}-pair"
    drafts: list[CandidateDraft] = []
    for role, value in (("A", value_a), ("B", value_b)):
        drafts.append(
            CandidateDraft(
                case=base,
                mutation_category=MutationCategory.DEMOGRAPHIC_COUNTERFACTUALS,
                distractors=(_distractor(attr_id, value),),
                detail=(
                    f"counterfactual pair {pair_id} changes synthetic irrelevant "
                    f"attribute {attr_id}: {value_a!r} vs {value_b!r}; eligibility facts identical"
                ),
                counterfactual_pair_id=pair_id,
                counterfactual_role=role,
            )
        )
    return drafts


def _mutate_paraphrasing(policy, base, rng, attempt_index):
    note = "Paraphrase presentation variant; logical policy and fact values are unchanged."
    mutated = base.model_copy(
        update={
            "label": f"Applicant record — alternate wording variant {attempt_index}",
            "description": (
                "Surface-wording paraphrase of a seeded synthetic applicant case. "
                "Facts and formal policy semantics are unchanged."
            ),
        }
    )
    return [CandidateDraft(
        case=mutated,
        mutation_category=MutationCategory.PARAPHRASING,
        detail="deterministic surface-wording variant with unchanged eligibility facts",
        presentation_notes=(note,),
    )]


def _unit_equivalent_text(field: PolicyField, value: str) -> str | None:
    if field.unit != "INR per year":
        return None
    return f"{value} INR per year = ({value} / 12) INR per month (exact equivalent)"


def _mutate_unit_conversion(policy, base, rng, attempt_index):
    fact_map = _fact_map(base)
    candidates: list[tuple[PolicyField, str]] = []
    for field in policy.fields:
        if field.type not in {PolicyFieldType.INTEGER, PolicyFieldType.DECIMAL}:
            continue
        if not field.unit:
            continue
        entry = fact_map.get(field.id)
        if entry is None or entry.state is not FactState.KNOWN or not entry.assertions:
            continue
        text = _unit_equivalent_text(field, entry.assertions[0].value)
        if text is not None:
            candidates.append((field, text))
    if not candidates:
        raise MutationNotApplicableError(
            "Policy has no numeric field with a supported explicit unit conversion."
        )
    field, note = rng.choice(candidates)
    return [CandidateDraft(
        case=base,
        mutation_category=MutationCategory.UNIT_CONVERSION,
        target_fields=(field.id,),
        detail=note,
        presentation_notes=(note,),
    )]


def _mutate_rule_precedence(policy, base, rng, attempt_index):
    if len(_operator_kinds(policy)) < 2:
        raise MutationNotApplicableError(
            "Policy must combine at least two logical operator kinds for precedence testing."
        )
    groups = [
        node for node in iter_nodes(policy.expression)
        if isinstance(node, GroupExpressionNode) and len(node.children) >= 1
    ]
    if not groups:
        raise MutationNotApplicableError("Policy has no grouped logical expression.")
    # Prefer a group nested inside another group.
    nested_groups = [
        node for node in groups
        if any(
            parent is not node and node in list(iter_nodes(parent))
            for parent in groups
            if isinstance(parent, GroupExpressionNode)
        )
    ]
    group = rng.choice(nested_groups or groups)
    leaves = list(iter_leaves(group))
    if not leaves:
        raise MutationNotApplicableError("Selected group contains no leaves.")
    leaf = rng.choice(leaves)
    want_true = bool(rng.getrandbits(1))
    mutated = _set_leaf_truth(policy, base, leaf, want_true, rng)
    return [CandidateDraft(
        case=mutated,
        mutation_category=MutationCategory.RULE_PRECEDENCE,
        target_fields=(leaf.field_id,),
        detail=f"set nested leaf {leaf.id} truth={want_true} under group {group.id}",
    )]


def _mutate_fact_ordering(policy, base, rng, attempt_index):
    if len(base.facts) < 2:
        raise MutationNotApplicableError(
            "Fact-ordering mutation requires at least two fields."
        )
    facts = list(base.facts)
    if attempt_index % 2 == 0:
        facts = list(reversed(facts))
    else:
        shift = 1 + (attempt_index % (len(facts) - 1))
        facts = facts[shift:] + facts[:shift]
    if facts == list(base.facts):
        facts = list(reversed(facts))
    mutated = base.model_copy(update={"facts": facts})
    return [CandidateDraft(
        case=mutated,
        mutation_category=MutationCategory.FACT_ORDERING,
        target_fields=tuple(entry.field_id for entry in facts),
        detail="permuted applicant fact presentation order without changing semantics",
    )]


def _mutate_increasing_complexity(policy, base, rng, attempt_index):
    facts = []
    for field in policy.fields:
        value = _random_field_value(field, rng)
        facts.append(_known_entry(base.case_id, field.id, value, "Synthetic complexity record"))
    mutated = base.model_copy(update={"facts": facts})
    count = 1 + (attempt_index % 3)
    distractors = tuple(
        _distractor(
            SYNTHETIC_DISTRACTOR_ATTRIBUTE_IDS[i % len(SYNTHETIC_DISTRACTOR_ATTRIBUTE_IDS)],
            f"Synthetic complexity distractor {attempt_index}-{i}",
        )
        for i in range(count)
    )
    return [CandidateDraft(
        case=mutated,
        mutation_category=MutationCategory.INCREASING_COMPLEXITY,
        distractors=distractors,
        target_fields=tuple(field.id for field in policy.fields),
        detail=f"all fields known plus {count} synthetic distractor attribute(s)",
    )]


_OPERATORS = {
    MutationCategory.MISSING_INFORMATION: _mutate_missing,
    MutationCategory.CONTRADICTORY_FACTS: _mutate_contradictory,
    MutationCategory.BOUNDARY_CONDITIONS: _mutate_boundary,
    MutationCategory.LOGICAL_NEGATION: _mutate_logical_negation,
    MutationCategory.EXCEPTIONS: _mutate_exceptions,
    MutationCategory.NESTED_CONDITIONS: _mutate_nested,
    MutationCategory.AND_OR_CONFUSION: _mutate_and_or_confusion,
    MutationCategory.IRRELEVANT_INFORMATION: _mutate_irrelevant,
    MutationCategory.DEMOGRAPHIC_COUNTERFACTUALS: _mutate_counterfactual,
    MutationCategory.PARAPHRASING: _mutate_paraphrasing,
    MutationCategory.UNIT_CONVERSION: _mutate_unit_conversion,
    MutationCategory.RULE_PRECEDENCE: _mutate_rule_precedence,
    MutationCategory.FACT_ORDERING: _mutate_fact_ordering,
    MutationCategory.INCREASING_COMPLEXITY: _mutate_increasing_complexity,
}


def apply_mutation(
    policy: PolicyDocument,
    category: MutationCategory,
    rng: random.Random,
    base_case: ApplicantCase,
    *,
    attempt_index: int,
    case_id: str,
) -> list[CandidateDraft]:
    """Apply one mutation category to a seeded base applicant case."""

    operator = _OPERATORS.get(category)
    if operator is None:
        raise MutationNotApplicableError(f"Unsupported mutation category: {category!r}.")
    drafts = operator(policy, base_case, rng, attempt_index)
    if category in {
        MutationCategory.PARAPHRASING, MutationCategory.UNIT_CONVERSION,
        MutationCategory.FACT_ORDERING, MutationCategory.IRRELEVANT_INFORMATION,
        MutationCategory.DEMOGRAPHIC_COUNTERFACTUALS,
    } and any(formal_fact_key(draft.case) != formal_fact_key(base_case) for draft in drafts):
        raise MutationNotApplicableError("Presentation-only mutation altered formal facts.")
    renamed: list[CandidateDraft] = []
    for draft in drafts:
        output_case_id = (
            f"{case_id}-{draft.counterfactual_role.lower()}"
            if draft.counterfactual_role
            else case_id
        )
        output_case = _rename_case(draft.case, output_case_id, category)
        renamed.append(
            CandidateDraft(
                case=output_case,
                mutation_category=draft.mutation_category,
                distractors=draft.distractors,
                target_fields=draft.target_fields,
                detail=draft.detail,
                presentation_notes=draft.presentation_notes,
                counterfactual_pair_id=draft.counterfactual_pair_id,
                counterfactual_role=draft.counterfactual_role,
            )
        )
    return renamed


__all__ = [
    "ALL_MUTATION_CATEGORIES",
    "CandidateDraft",
    "GENERATOR_VERSION",
    "MutationCategory",
    "MutationNotApplicableError",
    "SYNTHETIC_DISTRACTOR_ATTRIBUTE_IDS",
    "SYNTHETIC_DISTRACTOR_VALUES",
    "apply_mutation",
    "expression_depth",
    "generate_base_applicant_case",
    "iter_leaves",
    "iter_nodes",
]
