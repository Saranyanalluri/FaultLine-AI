"""Tests for canonical serialization, export envelopes, hashing, and frontend parity."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from faultline_backend import (
    BASIC_SCHOLARSHIP_REFERENCE_CASES,
    BUNDLED_POLICY_TEMPLATES,
    SCHOLARSHIP_BASIC_TEMPLATE,
    ApplicantCase,
    ApplicantCaseExportEnvelope,
    BooleanPredicateNode,
    ComparisonExpressionNode,
    ComparisonOperator,
    DecimalLiteral,
    PolicyDocument,
    PolicyExportEnvelope,
    PolicyProvenance,
    canonical_applicant_case_json,
    canonical_policy_dict,
    canonical_policy_json,
    canonical_policy_semantic_dict,
    canonical_policy_semantic_json,
    policy_sha256,
    serialize_applicant_case_export,
    serialize_policy_export,
)
from _helpers import all_operators_policy, clone_case, clone_policy

FIXTURE_PATH = Path(__file__).parent / "fixtures" / "frontend_policy_exports.json"
EXPORTED_AT = "2026-12-23T00:00:00.000Z"

EXPECTED_TEMPLATE_HASHES = {
    "scholarship-basic-v1": "d714672bf1e5d6766130a1f2885685e7db460d6f61a80c4e5b98f3d788a2dadf",
    "scholarship-conditional-v1": "4df85080e55b560029fab7f92f3935c1e0d2c8740d3e860092d5fa06648607f0",
    "recruitment-screening-v1": "7e75b479de178bda0901d0d36728c4a725936e677db1465935d0223f091e3e06",
}


def reverse_mapping_keys(value):
    if isinstance(value, dict):
        return {key: reverse_mapping_keys(value[key]) for key in reversed(list(value))}
    if isinstance(value, list):
        return [reverse_mapping_keys(item) for item in value]
    return value


def test_canonical_json_is_compact_key_sorted_and_round_trips() -> None:
    policy = all_operators_policy()
    canonical = canonical_policy_json(policy)
    parsed = json.loads(canonical)

    assert canonical == json.dumps(
        canonical_policy_dict(policy),
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
    )
    assert list(parsed) == sorted(parsed)
    assert "policyId" in parsed
    assert "policy_id" not in parsed
    assert '"raw":"50.5"' in canonical
    assert PolicyDocument.model_validate_json(canonical) == policy

    basic_canonical = canonical_policy_json(SCHOLARSHIP_BASIC_TEMPLATE)
    assert '"raw":"8.0"' in basic_canonical
    assert PolicyDocument.model_validate_json(basic_canonical) == SCHOLARSHIP_BASIC_TEMPLATE

    # Pydantic JSON schema generation remains available for the recursive DSL.
    schema = PolicyDocument.model_json_schema()
    assert "$defs" in schema
    assert "GroupExpressionNode" in schema["$defs"]


def test_canonical_json_is_independent_of_input_key_order() -> None:
    policy = all_operators_policy()
    canonical = canonical_policy_json(policy)

    reordered = reverse_mapping_keys(json.loads(canonical))
    reordered_json = json.dumps(reordered, indent=2, ensure_ascii=False)
    parsed_from_reordered = PolicyDocument.model_validate_json(reordered_json)

    assert parsed_from_reordered == policy
    assert canonical_policy_json(parsed_from_reordered) == canonical
    assert policy_sha256(parsed_from_reordered) == policy_sha256(policy)


def test_semantic_hash_ignores_provenance_and_authoring_metadata() -> None:
    template = clone_policy(SCHOLARSHIP_BASIC_TEMPLATE)
    imported = clone_policy(template)
    imported.provenance = PolicyProvenance.IMPORTED_UNVERIFIED
    imported.source_label = "Imported JSON — not solver-verified"
    imported.research_notes = "Different notes"
    imported.is_immutable_template = False
    imported.updated_at_iso = "2026-12-24T00:00:00.000Z"

    assert canonical_policy_semantic_dict(template) == canonical_policy_semantic_dict(
        imported
    )
    assert canonical_policy_semantic_json(template) == canonical_policy_semantic_json(
        imported
    )
    assert policy_sha256(template) == policy_sha256(imported)
    # Full canonical serialization still includes the metadata difference.
    assert canonical_policy_json(template) != canonical_policy_json(imported)
    assert "provenance" not in canonical_policy_semantic_dict(template)
    assert "sourceLabel" not in canonical_policy_semantic_dict(template)
    assert "isImmutableTemplate" not in canonical_policy_semantic_dict(template)
    assert "updatedAtIso" not in canonical_policy_semantic_dict(template)


def test_policy_hash_known_vectors_and_format() -> None:
    for policy in BUNDLED_POLICY_TEMPLATES:
        digest = policy_sha256(policy)
        assert digest == EXPECTED_TEMPLATE_HASHES[policy.policy_id]
        assert digest == hashlib.sha256(
            canonical_policy_semantic_json(policy).encode("utf-8")
        ).hexdigest()
        assert len(digest) == 64
        assert digest == digest.lower()
        assert all(char in "0123456789abcdef" for char in digest)


def test_policy_hash_changes_when_semantic_content_changes() -> None:
    base = clone_policy(SCHOLARSHIP_BASIC_TEMPLATE)
    base_hash = policy_sha256(base)

    mutations = []

    changed_policy_id = clone_policy(base)
    changed_policy_id.policy_id = "scholarship-basic-v2"
    mutations.append(changed_policy_id)

    changed_version = clone_policy(base)
    changed_version.policy_version = "1.0.1"
    mutations.append(changed_version)

    changed_title = clone_policy(base)
    changed_title.title = "Scholarship — Basic Eligibility (Changed)"
    mutations.append(changed_title)

    changed_description = clone_policy(base)
    changed_description.description = "Changed description."
    mutations.append(changed_description)

    changed_domain = clone_policy(base)
    changed_domain.domain = "other_domain"
    mutations.append(changed_domain)

    changed_field_label = clone_policy(base)
    changed_field_label.fields[0].label = "CGPA (changed)"
    mutations.append(changed_field_label)

    changed_field_min = clone_policy(base)
    changed_field_min.fields[0].min = "0.1"
    mutations.append(changed_field_min)

    changed_field_unit = clone_policy(base)
    changed_field_unit.fields[1].unit = "USD per year"
    mutations.append(changed_field_unit)

    changed_node_id = clone_policy(base)
    changed_node_id.expression.children[0].id = "basic_cgpa_gte_8_renamed"
    mutations.append(changed_node_id)

    changed_operator = clone_policy(base)
    changed_operator.expression.children[0].operator = ComparisonOperator.GT
    mutations.append(changed_operator)

    changed_value = clone_policy(base)
    changed_value.expression.children[1].value = type(
        base.expression.children[1].value
    )(kind="integer", raw="500001")
    mutations.append(changed_value)

    changed_raw_spelling = clone_policy(base)
    changed_raw_spelling.expression.children[0].value = DecimalLiteral(
        kind="decimal", raw="8.00"
    )
    mutations.append(changed_raw_spelling)

    swapped_children = clone_policy(base)
    swapped_children.expression.children = list(
        reversed(swapped_children.expression.children)
    )
    mutations.append(swapped_children)

    changed_predicate = clone_policy(SCHOLARSHIP_BASIC_TEMPLATE)
    changed_predicate.expression = BooleanPredicateNode(
        id="pred", kind="boolean_predicate", field_id="cgpa", expected=True
    )
    mutations.append(changed_predicate)

    hashes = [policy_sha256(policy) for policy in mutations]
    assert all(digest != base_hash for digest in hashes)
    assert len(set(hashes)) == len(hashes)


def test_policy_hash_preserves_exact_raw_numeric_spelling() -> None:
    policy_a = clone_policy(SCHOLARSHIP_BASIC_TEMPLATE)
    policy_b = clone_policy(SCHOLARSHIP_BASIC_TEMPLATE)
    policy_b.expression.children[0].value = DecimalLiteral(
        kind="decimal", raw="8.00"
    )
    assert policy_a.expression.children[0].value.raw == "8.0"
    assert policy_b.expression.children[0].value.raw == "8.00"
    assert policy_sha256(policy_a) != policy_sha256(policy_b)


def test_export_envelope_format_and_round_trip() -> None:
    template = clone_policy(SCHOLARSHIP_BASIC_TEMPLATE)
    exported = serialize_policy_export(template, EXPORTED_AT)
    parsed = json.loads(exported)

    assert parsed["envelopeType"] == "faultline_policy"
    assert parsed["schemaVersion"] == "1.0.0-provisional"
    assert parsed["exportedAtIso"] == EXPORTED_AT
    assert "isImmutableTemplate" not in parsed["policy"]
    assert parsed["policy"]["researchNotes"] == template.research_notes
    assert "isImmutableTemplate" not in exported
    assert "\n  " in exported

    envelope = PolicyExportEnvelope.model_validate_json(exported)
    assert envelope.envelope_type == "faultline_policy"
    assert envelope.exported_at_iso == EXPORTED_AT
    assert envelope.policy.policy_id == template.policy_id
    assert envelope.policy.is_immutable_template is None
    assert envelope.policy.research_notes == template.research_notes

    # Re-exporting the parsed policy produces identical output.
    assert serialize_policy_export(envelope.policy, EXPORTED_AT) == exported


def test_policy_export_includes_only_optional_metadata_when_present() -> None:
    policy = clone_policy(SCHOLARSHIP_BASIC_TEMPLATE)
    policy.updated_at_iso = "2026-12-24T10:00:00.000Z"
    parsed = json.loads(serialize_policy_export(policy, EXPORTED_AT))
    assert parsed["policy"]["updatedAtIso"] == "2026-12-24T10:00:00.000Z"
    assert parsed["policy"]["researchNotes"] == policy.research_notes

    plain = clone_policy(SCHOLARSHIP_BASIC_TEMPLATE)
    plain.research_notes = None
    plain.updated_at_iso = None
    parsed_plain = json.loads(serialize_policy_export(plain, EXPORTED_AT))
    assert "researchNotes" not in parsed_plain["policy"]
    assert "updatedAtIso" not in parsed_plain["policy"]


def test_frontend_exported_templates_and_cases_match_byte_for_byte_structure() -> None:
    fixture = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    assert fixture["exportedAtIso"] == EXPORTED_AT

    for template in BUNDLED_POLICY_TEMPLATES:
        expected = fixture["policyExports"][template.policy_id]
        actual = json.loads(serialize_policy_export(template, EXPORTED_AT))
        assert actual == expected, f"Policy export differs from frontend: {template.policy_id}"

    for reference_case in BASIC_SCHOLARSHIP_REFERENCE_CASES:
        expected = fixture["applicantCaseExports"][reference_case.case_id]
        actual = json.loads(
            serialize_applicant_case_export(reference_case, EXPORTED_AT)
        )
        assert actual == expected, (
            f"Applicant case export differs from frontend: {reference_case.case_id}"
        )


def test_applicant_case_export_round_trip_preserves_conflicting_assertions() -> None:
    case_d = BASIC_SCHOLARSHIP_REFERENCE_CASES[3]
    exported = serialize_applicant_case_export(case_d, EXPORTED_AT)
    parsed = json.loads(exported)
    assert parsed["envelopeType"] == "faultline_applicant_case"
    assert parsed["schemaVersion"] == "1.0.0-provisional"
    assert parsed["exportedAtIso"] == EXPORTED_AT
    assert parsed["applicantCase"]["referenceExpectation"]["verdict"] == "CONTRADICTORY"

    envelope = ApplicantCaseExportEnvelope.model_validate_json(exported)
    assert envelope.applicant_case == case_d
    conflicting_entry = envelope.applicant_case.facts[1]
    assert conflicting_entry.state.value == "CONFLICTING"
    assert [assertion.value for assertion in conflicting_entry.assertions] == [
        "400000",
        "700000",
    ]

    canonical = canonical_applicant_case_json(case_d)
    assert ApplicantCase.model_validate_json(canonical) == case_d
    assert canonical == canonical_applicant_case_json(envelope.applicant_case)


def test_custom_export_without_reference_expectation_round_trips() -> None:
    case = clone_case(BASIC_SCHOLARSHIP_REFERENCE_CASES[0])
    case.reference_expectation = None
    exported = serialize_applicant_case_export(case, EXPORTED_AT)
    parsed = json.loads(exported)
    assert "referenceExpectation" not in parsed["applicantCase"]
    rebuilt = ApplicantCaseExportEnvelope.model_validate_json(exported)
    assert rebuilt.applicant_case == case
