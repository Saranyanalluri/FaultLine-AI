"""Synthetic policy templates compatible with the frontend policy fixtures.

These values mirror ``src/fixtures/policyTemplates.ts``. They are synthetic
research fixtures, not official institutional policies, and contain zero
demographic attributes.
"""

from __future__ import annotations

from .policy import (
    POLICY_SCHEMA_VERSION,
    ApplicantCase,
    ApplicantCaseProvenance,
    ApplicantFactEntry,
    FactAssertion,
    FactState,
    FormalVerdict,
    PolicyDocument,
    PolicyProvenance,
    ReferenceCaseExpectation,
)

SYNTHETIC_POLICY_LABEL = (
    "Synthetic research policy — not an official institutional policy."
)
HANDCRAFTED_EXPECTATION_LABEL = (
    "Handcrafted reference expectations — not solver-verified."
)


def _comparison(
    node_id: str,
    field_id: str,
    operator: str,
    kind: str,
    raw: str,
) -> dict:
    return {
        "id": node_id,
        "kind": "comparison",
        "fieldId": field_id,
        "operator": operator,
        "value": {"kind": kind, "raw": raw},
    }


def _boolean_predicate(node_id: str, field_id: str, expected: bool = True) -> dict:
    return {
        "id": node_id,
        "kind": "boolean_predicate",
        "fieldId": field_id,
        "expected": expected,
    }


SCHOLARSHIP_BASIC_TEMPLATE = PolicyDocument.model_validate(
    {
        "schemaVersion": POLICY_SCHEMA_VERSION,
        "policyId": "scholarship-basic-v1",
        "policyVersion": "1.0.0",
        "title": "Scholarship — Basic Eligibility",
        "description": (
            "Minimal synthetic scholarship policy illustrating numeric threshold "
            "conjunction and missing/conflicting fact behavior."
        ),
        "domain": "scholarship_eligibility",
        "provenance": PolicyProvenance.SYNTHETIC_TEMPLATE.value,
        "sourceLabel": SYNTHETIC_POLICY_LABEL,
        "isImmutableTemplate": True,
        "researchNotes": (
            "Paired with four handcrafted reference cases (ELIGIBLE, NOT_ELIGIBLE, "
            "UNDETERMINABLE, CONTRADICTORY). Contains zero demographic attributes."
        ),
        "fields": [
            {
                "id": "cgpa",
                "label": "CGPA",
                "description": "Cumulative grade point average on a 10-point scale.",
                "type": "decimal",
                "min": "0",
                "max": "10",
            },
            {
                "id": "annual_family_income",
                "label": "Annual family income",
                "description": "Total reported annual family income.",
                "type": "integer",
                "min": "0",
                "unit": "INR per year",
            },
        ],
        "expression": {
            "id": "basic_root_and",
            "kind": "group",
            "operator": "AND",
            "children": [
                _comparison("basic_cgpa_gte_8", "cgpa", "gte", "decimal", "8.0"),
                _comparison(
                    "basic_income_lte_5l",
                    "annual_family_income",
                    "lte",
                    "integer",
                    "500000",
                ),
            ],
        },
    }
)


SCHOLARSHIP_CONDITIONAL_TEMPLATE = PolicyDocument.model_validate(
    {
        "schemaVersion": POLICY_SCHEMA_VERSION,
        "policyId": "scholarship-conditional-v1",
        "policyVersion": "1.0.0",
        "title": "Scholarship — Conditional Eligibility",
        "description": (
            "Nested synthetic scholarship rule combining full-time enrollment, "
            "CGPA threshold, and an income-or-merit-exception disjunction."
        ),
        "domain": "scholarship_eligibility",
        "provenance": PolicyProvenance.SYNTHETIC_TEMPLATE.value,
        "sourceLabel": SYNTHETIC_POLICY_LABEL,
        "isImmutableTemplate": True,
        "researchNotes": (
            "Tests nested AND/OR reasoning and independent Boolean exception "
            "handling without demographic fields."
        ),
        "fields": [
            {
                "id": "full_time_enrollment",
                "label": "Full-time enrollment",
                "description": "Whether the applicant is currently enrolled full-time.",
                "type": "boolean",
            },
            {
                "id": "cgpa",
                "label": "CGPA",
                "description": "Cumulative grade point average on a 10-point scale.",
                "type": "decimal",
                "min": "0",
                "max": "10",
            },
            {
                "id": "annual_family_income",
                "label": "Annual family income",
                "description": "Total reported annual family income.",
                "type": "integer",
                "min": "0",
                "unit": "INR per year",
            },
            {
                "id": "merit_exception",
                "label": "Merit exception",
                "description": (
                    "Independent Boolean flag indicating an explicitly documented "
                    "merit exception."
                ),
                "type": "boolean",
            },
        ],
        "expression": {
            "id": "cond_root_and",
            "kind": "group",
            "operator": "AND",
            "children": [
                _boolean_predicate("cond_full_time", "full_time_enrollment"),
                _comparison("cond_cgpa_gte_8", "cgpa", "gte", "decimal", "8.0"),
                {
                    "id": "cond_income_or_merit",
                    "kind": "group",
                    "operator": "OR",
                    "children": [
                        _comparison(
                            "cond_income_lte_5l",
                            "annual_family_income",
                            "lte",
                            "integer",
                            "500000",
                        ),
                        _boolean_predicate(
                            "cond_merit_exception", "merit_exception"
                        ),
                    ],
                },
            ],
        },
    }
)


RECRUITMENT_SCREENING_TEMPLATE = PolicyDocument.model_validate(
    {
        "schemaVersion": POLICY_SCHEMA_VERSION,
        "policyId": "recruitment-screening-v1",
        "policyVersion": "1.0.0",
        "title": "Recruitment — Synthetic Screening",
        "description": (
            "Synthetic cross-domain screening policy evaluating relevant "
            "experience and required or equivalent qualification."
        ),
        "domain": "recruitment_screening",
        "provenance": PolicyProvenance.SYNTHETIC_TEMPLATE.value,
        "sourceLabel": SYNTHETIC_POLICY_LABEL,
        "isImmutableTemplate": True,
        "researchNotes": (
            "Demonstrates domain portability beyond scholarships. Contains zero "
            "demographic attributes."
        ),
        "fields": [
            {
                "id": "relevant_experience",
                "label": "Relevant experience",
                "description": (
                    "Documented duration of relevant professional experience."
                ),
                "type": "decimal",
                "min": "0",
                "unit": "years",
            },
            {
                "id": "required_qualification",
                "label": "Required qualification",
                "description": (
                    "Applicant has completed the stated required qualification."
                ),
                "type": "boolean",
            },
            {
                "id": "equivalent_qualification",
                "label": "Equivalent qualification",
                "description": (
                    "Applicant possesses an explicitly accepted equivalent "
                    "qualification."
                ),
                "type": "boolean",
            },
        ],
        "expression": {
            "id": "rec_root_and",
            "kind": "group",
            "operator": "AND",
            "children": [
                _comparison(
                    "rec_experience_gte_2",
                    "relevant_experience",
                    "gte",
                    "decimal",
                    "2.0",
                ),
                {
                    "id": "rec_qual_or_equiv",
                    "kind": "group",
                    "operator": "OR",
                    "children": [
                        _boolean_predicate(
                            "rec_required_qual", "required_qualification"
                        ),
                        _boolean_predicate(
                            "rec_equiv_qual", "equivalent_qualification"
                        ),
                    ],
                },
            ],
        },
    }
)

BUNDLED_POLICY_TEMPLATES = (
    SCHOLARSHIP_BASIC_TEMPLATE,
    SCHOLARSHIP_CONDITIONAL_TEMPLATE,
    RECRUITMENT_SCREENING_TEMPLATE,
)


def _reference_case(
    case_id: str,
    label: str,
    description: str,
    verdict: FormalVerdict,
    facts: list[ApplicantFactEntry],
) -> ApplicantCase:
    return ApplicantCase(
        schema_version=POLICY_SCHEMA_VERSION,
        case_id=case_id,
        policy_id=SCHOLARSHIP_BASIC_TEMPLATE.policy_id,
        policy_version=SCHOLARSHIP_BASIC_TEMPLATE.policy_version,
        label=label,
        description=description,
        provenance=ApplicantCaseProvenance.HANDCRAFTED_REFERENCE,
        reference_expectation=ReferenceCaseExpectation(
            verdict=verdict,
            label=HANDCRAFTED_EXPECTATION_LABEL,
            applicable=True,
        ),
        facts=facts,
    )


def _known(field_id: str, assertion_id: str, value: str, source: str) -> ApplicantFactEntry:
    return ApplicantFactEntry(
        field_id=field_id,
        state=FactState.KNOWN,
        assertions=[
            FactAssertion(id=assertion_id, value=value, source_label=source)
        ],
    )


def _missing(field_id: str) -> ApplicantFactEntry:
    return ApplicantFactEntry(
        field_id=field_id,
        state=FactState.MISSING,
        assertions=[],
    )


BASIC_SCHOLARSHIP_REFERENCE_CASES = (
    _reference_case(
        "ref-basic-eligible",
        "Case A: Complete qualifying facts",
        "Both thresholds are satisfied under complete known facts.",
        FormalVerdict.ELIGIBLE,
        [
            _known("cgpa", "a_ref_a_cgpa", "8.6", "Synthetic transcript"),
            _known(
                "annual_family_income",
                "a_ref_a_inc",
                "400000",
                "Synthetic declaration",
            ),
        ],
    ),
    _reference_case(
        "ref-basic-not-eligible",
        "Case B: Complete disqualifying facts",
        "CGPA falls strictly below the 8.0 threshold.",
        FormalVerdict.NOT_ELIGIBLE,
        [
            _known("cgpa", "a_ref_b_cgpa", "7.5", "Synthetic transcript"),
            _known(
                "annual_family_income",
                "a_ref_b_inc",
                "400000",
                "Synthetic declaration",
            ),
        ],
    ),
    _reference_case(
        "ref-basic-undeterminable",
        "Case C: Missing information",
        "CGPA satisfies its constraint, while annual family income is missing.",
        FormalVerdict.UNDETERMINABLE,
        [
            _known("cgpa", "a_ref_c_cgpa", "8.6", "Synthetic transcript"),
            _missing("annual_family_income"),
        ],
    ),
    _reference_case(
        "ref-basic-contradictory",
        "Case D: Conflicting assertions",
        "Two independent sources report conflicting annual family income values.",
        FormalVerdict.CONTRADICTORY,
        [
            _known("cgpa", "a_ref_d_cgpa", "8.6", "Synthetic transcript"),
            ApplicantFactEntry(
                field_id="annual_family_income",
                state=FactState.CONFLICTING,
                assertions=[
                    FactAssertion(
                        id="a_ref_d_inc_1",
                        value="400000",
                        source_label="Synthetic form",
                    ),
                    FactAssertion(
                        id="a_ref_d_inc_2",
                        value="700000",
                        source_label="Synthetic tax record",
                    ),
                ],
            ),
        ],
    ),
)
