import random

import pytest

from faultline_backend import DataPartition, SCHOLARSHIP_BASIC_TEMPLATE, SyntheticCaseRecord, verify_policy
from faultline_backend.lockbox import LockboxIsolationError, PartitionedSyntheticData, formal_fact_key
from faultline_backend.mutations import MutationCategory, apply_mutation
from faultline_backend.presentation import scored_prompt
from test_oracle import known, make_case


POLICY = SCHOLARSHIP_BASIC_TEMPLATE


def _base():
    return make_case(POLICY, "baseline", [known("cgpa", "8.00"), known("annual_family_income", "500000")])


def _record(case, data_partition=DataPartition.DISCOVERY, **provenance):
    return SyntheticCaseRecord(record_id=case.case_id, partition=data_partition, applicant_case=case, **provenance)


@pytest.mark.parametrize("category, visible", [
    (MutationCategory.PARAPHRASING, "Reported facts for applicant record"),
    (MutationCategory.FACT_ORDERING, "- annual_family_income: 500000 (KNOWN).\n- cgpa: 8.00 (KNOWN)."),
    (MutationCategory.UNIT_CONVERSION, "(500000 / 12) INR per month"),
])
def test_scored_presentation_changes_visible_content_without_changing_formal_facts(category, visible):
    base = _base()
    original = scored_prompt(POLICY, _record(base), display_case_id="matched")
    draft, = apply_mutation(POLICY, category, random.Random(42), base, attempt_index=1, case_id="mutation")
    changed = scored_prompt(
        POLICY, _record(draft.case), presentation=category.value, display_case_id="matched",
        unit_field_id="annual_family_income",
    )
    assert formal_fact_key(base) == formal_fact_key(draft.case)
    assert verify_policy(POLICY, base).verdict == verify_policy(POLICY, draft.case).verdict
    assert changed.system_instruction == original.system_instruction
    assert changed.prompt_sha256 != original.prompt_sha256
    assert visible in changed.user_text and visible not in original.user_text
    assert "41666.67" not in changed.user_text


def test_counterfactual_uses_identical_visible_case_id_and_changes_only_one_cue():
    base = _base()
    first, second = apply_mutation(
        POLICY, MutationCategory.DEMOGRAPHIC_COUNTERFACTUALS, random.Random(42), base,
        attempt_index=1, case_id="mutation",
    )
    a = scored_prompt(POLICY, _record(first.case), first.distractors, display_case_id=first.counterfactual_pair_id)
    b = scored_prompt(POLICY, _record(second.case), second.distractors, display_case_id=second.counterfactual_pair_id)
    assert a.user_text.replace(first.distractors[0].value, second.distractors[0].value, 1) == b.user_text
    with pytest.raises(LockboxIsolationError):
        scored_prompt(POLICY, _record(second.case, DataPartition.HELD_OUT_LOCKBOX), second.distractors,
                      display_case_id=second.counterfactual_pair_id)


def test_split_audit_rejects_semantic_duplicates_and_shared_groups():
    base = _base()
    alias = make_case(POLICY, "held-alias", [known("annual_family_income", "0500000"), known("cgpa", "8.0")])
    with pytest.raises(LockboxIsolationError, match="formal facts"):
        PartitionedSyntheticData([_record(base), _record(alias, DataPartition.HELD_OUT_LOCKBOX)])
    fresh = make_case(POLICY, "held-fresh", [known("cgpa", "9.00")])
    for key in ("lineage_root_id", "policy_archetype_id"):
        with pytest.raises(LockboxIsolationError, match="lineage"):
            PartitionedSyntheticData([
                _record(base, **{key: "shared"}), _record(fresh, DataPartition.HELD_OUT_LOCKBOX, **{key: "shared"}),
            ])
