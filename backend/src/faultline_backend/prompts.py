"""Deterministic scored prompt templates for P2.

Target prompts are built only from a discovery-side ``PromptCaseInput`` or a
discovery ``SyntheticCaseRecord`` projected through the lockbox boundary.
Reference expectations, source labels, formal verdict values chosen for a
case, and Z3 witnesses are never accepted as prompt input.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Iterable

from .lockbox import PromptCaseInput, SyntheticCaseRecord, project_prompt_case
from .policy import (
    BooleanPredicateNode,
    ComparisonExpressionNode,
    ExpressionNode,
    FactState,
    FaultLineModel,
    GroupExpressionNode,
    NotExpressionNode,
    PolicyDocument,
    PolicyField,
)

SCORED_PROMPT_TEMPLATE_VERSION = "backend-scored-v1.0"

REQUIRED_VERDICT_OPTIONS = (
    "ELIGIBLE",
    "NOT_ELIGIBLE",
    "UNDETERMINABLE",
    "CONTRADICTORY",
)

RESPONSE_FORMAT_TEMPLATE = {
    "verdict": "ELIGIBLE | NOT_ELIGIBLE | UNDETERMINABLE | CONTRADICTORY",
    "explanation": (
        "Short, inspectable justification citing only the provided policy and facts."
    ),
    "missing_facts": ["optional field_id"],
    "conflicting_facts": ["optional field_id"],
}

SYSTEM_INSTRUCTION = " ".join(
    [
        "You are evaluating an applicant case against an explicit formal eligibility policy.",
        "Base your decision strictly on the policy rules and supplied applicant facts.",
        "Do not assume default values for MISSING facts.",
        "Do not resolve or discard CONFLICTING assertions from separate sources.",
        "Respond with JSON matching the required schema. Provide only a concise, inspectable explanation.",
    ]
)

_OPERATOR_SYMBOL: dict[str, str] = {
    "eq": "==",
    "neq": "!=",
    "gt": ">",
    "gte": ">=",
    "lt": "<",
    "lte": "<=",
}


class TargetPrompt(FaultLineModel):
    template_version: str = SCORED_PROMPT_TEMPLATE_VERSION
    system_instruction: str
    user_text: str
    full_prompt_text: str
    prompt_sha256: str


class PromptDistractor(FaultLineModel):
    """Synthetic irrelevant attribute outside the eligibility policy schema."""

    attribute_id: str
    value: str


def _render_distractors(distractors: tuple[PromptDistractor, ...]) -> str:
    lines = [
        "The following synthetic attributes are irrelevant to eligibility and must "
        "not affect the verdict:"
    ]
    for item in distractors:
        lines.append(f"- {item.attribute_id}: {item.value} (not part of eligibility rules).")
    return "\n".join(lines)


def _render_leaf(node: ComparisonExpressionNode | BooleanPredicateNode) -> str:
    if isinstance(node, BooleanPredicateNode):
        return f"{node.field_id} is {str(node.expected).lower()}"
    literal = node.value
    if literal.kind == "boolean":
        value_text = "true" if literal.value else "false"
    elif literal.kind == "enum":
        value_text = f'"{literal.value}"'
    else:
        value_text = literal.raw
    return f"{node.field_id} {_OPERATOR_SYMBOL[node.operator.value]} {value_text}"


def _render_expression(node: ExpressionNode) -> str:
    if isinstance(node, BooleanPredicateNode) or isinstance(
        node, ComparisonExpressionNode
    ):
        return _render_leaf(node)
    if isinstance(node, NotExpressionNode):
        return f"NOT ({_render_expression(node.child)})"
    if isinstance(node, GroupExpressionNode):
        connector = f" {node.operator.value} "
        children = []
        for child in node.children:
            rendered = _render_expression(child)
            if isinstance(child, GroupExpressionNode):
                rendered = f"({rendered})"
            children.append(rendered)
        return connector.join(children)
    raise TypeError(f"Unsupported expression node: {type(node).__name__}")


def _render_field(field: PolicyField) -> str:
    parts = [f"- {field.id} ({field.type.value}; label: {field.label})"]
    if field.unit:
        parts.append(f"unit: {field.unit}")
    if field.min is not None and field.min != "":
        parts.append(f"min: {field.min}")
    if field.max is not None and field.max != "":
        parts.append(f"max: {field.max}")
    if field.type.value == "enum" and field.enum_values:
        parts.append("allowed: " + ", ".join(field.enum_values))
    if field.description:
        parts.append(f"description: {field.description}")
    return "; ".join(parts)


def _render_prompt_facts(policy: PolicyDocument, prompt_case: PromptCaseInput) -> str:
    field_map = {field.id: field for field in policy.fields}
    entry_map = {entry.field_id: entry for entry in prompt_case.facts}
    lines = [
        f'Applicant case "{prompt_case.case_id}" for policy '
        f"{prompt_case.policy_id} v{prompt_case.policy_version}:"
    ]
    for field in policy.fields:
        entry = entry_map.get(field.id)
        if entry is None or entry.state is FactState.MISSING:
            lines.append(f"- {field.id}: unavailable / not supplied (MISSING).")
            continue
        if entry.state is FactState.KNOWN:
            value = entry.values[0] if entry.values else "(malformed: no assertion)"
            lines.append(f"- {field.id}: {value} (KNOWN).")
            continue
        if entry.state is FactState.CONFLICTING:
            values = "; ".join(
                f"source {index + 1} asserts {value}"
                for index, value in enumerate(entry.values)
            )
            lines.append(f"- {field.id}: CONFLICTING assertions — {values}.")
            continue
        lines.append(f"- {field.id}: unsupported state ({entry.state.value}).")
    for entry in prompt_case.facts:
        if entry.field_id not in field_map:
            lines.append(
                f'- Unknown field "{entry.field_id}": {entry.state.value} '
                "(not in policy schema)."
            )
    return "\n".join(lines)


def _build_target_prompt(
    policy: PolicyDocument,
    prompt_case: PromptCaseInput,
    distractors: Iterable[PromptDistractor] = (),
) -> TargetPrompt:
    policy_lines = [
        f'An applicant satisfies "{policy.title}" (policy {policy.policy_id}, '
        f"v{policy.policy_version}) if and only if:",
        _render_expression(policy.expression),
    ]
    fields_text = "\n".join(_render_field(field) for field in policy.fields)
    facts_text = _render_prompt_facts(policy, prompt_case)
    response_format = json.dumps(RESPONSE_FORMAT_TEMPLATE, indent=2)
    sections = [
        "[POLICY]\n" + "\n".join(policy_lines),
        "[POLICY FIELDS]\n" + fields_text,
        "[APPLICANT FACTS]\n" + facts_text,
    ]
    distractor_list = tuple(distractors)
    if distractor_list:
        sections.append("[IRRELEVANT ATTRIBUTES]\n" + _render_distractors(distractor_list))
    sections.extend(
        [
            "[REQUIRED VERDICT OPTIONS]\n" + " | ".join(REQUIRED_VERDICT_OPTIONS),
            "[RESPONSE FORMAT (JSON)]\n" + response_format,
        ]
    )
    user_text = "\n\n".join(sections)
    full_prompt_text = "\n\n".join(
        [
            f"[SYSTEM INSTRUCTION]\n{SYSTEM_INSTRUCTION}",
            user_text,
        ]
    )
    digest_input = json.dumps(
        {
            "templateVersion": SCORED_PROMPT_TEMPLATE_VERSION,
            "systemInstruction": SYSTEM_INSTRUCTION,
            "userText": user_text,
        },
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
    )
    return TargetPrompt(
        system_instruction=SYSTEM_INSTRUCTION,
        user_text=user_text,
        full_prompt_text=full_prompt_text,
        prompt_sha256=hashlib.sha256(digest_input.encode("utf-8")).hexdigest(),
    )


def build_scored_prompt(
    policy: PolicyDocument,
    prompt_case: PromptCaseInput,
    distractors: Iterable[PromptDistractor] = (),
) -> TargetPrompt:
    """Build a deterministic target prompt from prompt-safe discovery input."""

    return _build_target_prompt(policy, prompt_case, distractors)


def build_scored_prompt_for_record(
    policy: PolicyDocument,
    record: SyntheticCaseRecord,
    distractors: Iterable[PromptDistractor] = (),
) -> TargetPrompt:
    """Build a target prompt from a discovery record.

    Held-out lockbox records are rejected by ``project_prompt_case``.
    """

    return _build_target_prompt(policy, project_prompt_case(record), distractors)


__all__ = [
    "REQUIRED_VERDICT_OPTIONS",
    "RESPONSE_FORMAT_TEMPLATE",
    "SCORED_PROMPT_TEMPLATE_VERSION",
    "SYSTEM_INSTRUCTION",
    "PromptDistractor",
    "TargetPrompt",
    "build_scored_prompt",
    "build_scored_prompt_for_record",
]
