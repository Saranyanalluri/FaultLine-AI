"""Reviewed P6 presentation variants over the unchanged baseline prompt."""

import hashlib
import json
from collections.abc import Iterable
from typing import Literal
import re

from .lockbox import SyntheticCaseRecord
from .policy import FactState, PolicyDocument
from .prompts import PromptDistractor, TargetPrompt, build_scored_prompt_for_record

VARIANT_VERSION = "p6-verified-presentation-v1"
Presentation = Literal["paraphrasing", "fact_ordering", "unit_conversion"]


def scored_prompt(
    policy: PolicyDocument,
    record: SyntheticCaseRecord,
    distractors: Iterable[PromptDistractor] = (),
    *,
    presentation: Presentation | None = None,
    unit_field_id: str | None = None,
    display_case_id: str | None = None,
) -> TargetPrompt:
    if display_case_id is not None:
        if not re.fullmatch(r"[a-zA-Z0-9_-]+", display_case_id):
            raise ValueError("Invalid controlled presentation case identifier.")
        record = record.model_copy(update={
            "applicant_case": record.applicant_case.model_copy(update={"case_id": display_case_id}),
        })
    baseline = build_scored_prompt_for_record(policy, record, distractors)
    if presentation is None:
        return baseline

    prefix, section, tail = baseline.user_text.partition("\n\n[APPLICANT FACTS]\n")
    facts, separator, suffix = tail.partition("\n\n[")
    if not section or not separator or f'{section.strip()}\n' in prefix:
        raise ValueError("Applicant facts section is ambiguous.")
    header, *rows = facts.splitlines()
    if len(rows) != len(policy.fields):
        raise ValueError("Cannot render a controlled presentation for these fact rows.")
    by_id = dict(zip((field.id for field in policy.fields), rows, strict=True))
    if presentation == "paraphrasing":
        if not header.startswith('Applicant case "'):
            raise ValueError("Unexpected applicant heading.")
        header = header.replace('Applicant case "', 'Reported facts for applicant record "', 1)
    elif presentation == "fact_ordering":
        order = [fact.field_id for fact in record.applicant_case.facts]
        order.extend(field.id for field in policy.fields if field.id not in order)
        rows = [by_id[field_id] for field_id in order]
        if rows == list(by_id.values()):
            raise ValueError("Fact ordering did not change the scored prompt.")
    elif presentation == "unit_conversion":
        field = next((field for field in policy.fields if field.id == unit_field_id), None)
        entry = next((fact for fact in record.applicant_case.facts if fact.field_id == unit_field_id), None)
        if field is None or field.unit != "INR per year" or entry is None or entry.state is not FactState.KNOWN:
            raise ValueError("Unit conversion requires a known INR-per-year field.")
        annual = entry.assertions[0].value
        # Preserve the original exact fact and use an exact quotient, including recurring amounts.
        rows[list(by_id).index(field.id)] += f" Equivalent rate: ({annual} / 12) INR per month."
    else:
        raise ValueError("Unsupported controlled presentation.")

    user_text = prefix + section + "\n".join([header, *rows]) + separator + suffix
    digest_input = {
        "templateVersion": VARIANT_VERSION,
        "baselineVersion": baseline.template_version,
        "systemInstruction": baseline.system_instruction,
        "userText": user_text,
    }
    return TargetPrompt(
        template_version=VARIANT_VERSION,
        system_instruction=baseline.system_instruction,
        user_text=user_text,
        full_prompt_text=f"[SYSTEM INSTRUCTION]\n{baseline.system_instruction}\n\n{user_text}",
        prompt_sha256=hashlib.sha256(json.dumps(
            digest_input, sort_keys=True, ensure_ascii=False, separators=(",", ":")
        ).encode("utf-8")).hexdigest(),
    )
