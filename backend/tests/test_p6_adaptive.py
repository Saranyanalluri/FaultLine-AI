"""P6 tests for adaptive mutation selection and random-search baseline."""

from __future__ import annotations

import tempfile
from datetime import datetime, timezone
from pathlib import Path

import pytest

from faultline_backend import (
    P6_SCHEMA_VERSION,
    AdaptiveConfigError,
    AdaptiveDecisionRecord,
    AdaptiveMutationSelector,
    FrozenBaselineSettings,
    MutationCategory,
    RandomMutationSelector,
    DataPartition,
    FormalVerdict,
    OllamaInferenceSettings,
    assert_no_held_out_leakage,
    build_adaptive_comparison_protocol,
    derive_adaptive_metrics,
    freeze_baseline_settings,
    prevent_duplicate_case,
)
from faultline_backend.adaptive import (
    DEFAULT_ATTEMPTS_PER_ARM,
    DEFAULT_INDEPENDENT_RUNS,
    default_frozen_inference_settings,
)
from faultline_backend.pilot import PILOT_SCHEMA_VERSION, PROPOSED_MODEL_DIGEST, PROPOSED_MODEL_ID


def test_frozen_baseline_settings_match_approved_p5_values() -> None:
    baseline = freeze_baseline_settings(frozen_at_iso="2026-12-25T00:00:00Z")
    assert baseline.label == "frozen"
    assert baseline.model_id == PROPOSED_MODEL_ID
    assert baseline.expected_model_digest == PROPOSED_MODEL_DIGEST
    assert baseline.inference_settings == default_frozen_inference_settings()
    assert baseline.inference_settings.temperature == 0.0
    assert baseline.inference_settings.top_p is None
    assert baseline.inference_settings.seed == 0
    assert baseline.inference_settings.num_ctx == 4096
    assert baseline.prompt_template_version == "backend-scored-v1.0"
    assert baseline.partition is DataPartition.DISCOVERY
    assert baseline.frozen_at_iso == "2026-12-25T00:00:00Z"


def test_frozen_baseline_settings_reject_remote_and_wrong_model() -> None:
    with pytest.raises(Exception):
        FrozenBaselineSettings(
            model_id="other:1b",
            frozen_at_iso="2026-12-25T00:00:00Z",
        )
    remote = default_frozen_inference_settings().model_copy(
        update={"endpoint_url": "http://192.0.2.10:11434"}
    )
    with pytest.raises(Exception):
        FrozenBaselineSettings(
            inference_settings=remote,
            frozen_at_iso="2026-12-25T00:00:00Z",
        )


def test_comparison_protocol_defaults_and_validation() -> None:
    protocol = build_adaptive_comparison_protocol(
        frozen_at_iso="2026-12-25T00:00:00Z"
    )
    assert protocol.approval_status == "proposed"
    assert protocol.label == "proposed"
    assert protocol.attempts_per_arm == DEFAULT_ATTEMPTS_PER_ARM == 40
    assert protocol.independent_runs == DEFAULT_INDEPENDENT_RUNS == 3
    assert sorted(protocol.arms) == ["adaptive", "random"]
    assert protocol.partition is DataPartition.DISCOVERY
    assert protocol.held_out_access is False
    assert protocol.duplicate_handling == "skip_duplicates"
    from faultline_backend.adaptive import DEFAULT_MUTATION_CATEGORIES

    assert protocol.mutation_categories == DEFAULT_MUTATION_CATEGORIES


def test_comparison_protocol_rejects_held_out_and_bad_arms() -> None:
    baseline = freeze_baseline_settings(frozen_at_iso="2026-12-25T00:00:00Z")
    from faultline_backend.adaptive import AdaptiveComparisonProtocol

    with pytest.raises(Exception):
        AdaptiveComparisonProtocol(
            baseline=baseline,
            held_out_access=True,
        )
    # arms are fixed to the two comparison arms; cannot be overridden.
    assert build_adaptive_comparison_protocol(
        baseline=baseline,
        frozen_at_iso="2026-12-25T00:00:00Z",
    ).arms == ("adaptive", "random")


def test_adaptive_selector_is_deterministic_and_covers_categories() -> None:
    cats = [MutationCategory.MISSING_INFORMATION, MutationCategory.CONTRADICTORY_FACTS]
    first = AdaptiveMutationSelector(cats, seed=42)
    second = AdaptiveMutationSelector(cats, seed=42)
    seq1 = [first.select().value for _ in range(5)]
    seq2 = [second.select().value for _ in range(5)]
    assert seq1 == seq2


def test_adaptive_selector_records_novel_signatures() -> None:
    cats = [MutationCategory.MISSING_INFORMATION]
    selector = AdaptiveMutationSelector(cats, seed=1)
    assert selector.select() is MutationCategory.MISSING_INFORMATION
    is_new = selector.record(
        MutationCategory.MISSING_INFORMATION,
        is_break=True,
        failure_signature="sig-a",
    )
    assert is_new is True
    is_new2 = selector.record(
        MutationCategory.MISSING_INFORMATION,
        is_break=True,
        failure_signature="sig-a",
    )
    assert is_new2 is False
    assert selector.unique_signature_count == 1
    eff = selector.effectiveness()
    assert eff[0].attempts == 2
    assert eff[0].unique_failure_signatures == 1
    assert eff[0].break_count == 2
    assert eff[0].break_rate == 1.0


def test_random_selector_is_deterministic() -> None:
    cats = [MutationCategory.MISSING_INFORMATION, MutationCategory.BOUNDARY_CONDITIONS]
    first = RandomMutationSelector(cats, seed=7)
    second = RandomMutationSelector(cats, seed=7)
    assert [first.select().value for _ in range(10)] == [
        second.select().value for _ in range(10)
    ]


def test_derive_adaptive_metrics_tracks_discovery_and_duplicates() -> None:
    from faultline_backend.evidence import RawEvidenceRecord

    raw = RawEvidenceRecord(
        evidence_id="raw-1", experiment_id="p6", case_id="case-1",
        mutation_category="missing_information", data_partition="discovery",
        policy_id="scholarship-basic-v1", policy_version="1.0.0", policy_hash="a" * 64,
        attempt_count=2, raw_model_attempts_json='[{"status":"transport_error"},{"status":"ok"}]',
        oracle_status="verdict", formal_verdict=FormalVerdict.ELIGIBLE,
        evaluation_outcome="wrong_valid_decision", recorded_at_iso="2026-12-25T00:00:00Z",
    )
    decisions = [
        AdaptiveDecisionRecord(
            run_id="run-1",
            arm_id="adaptive",
            attempt_index=1,
            mutation_category=MutationCategory.MISSING_INFORMATION,
            selection_reason="initial",
            case_id="case-1",
            evidence_id="raw-1",
            evaluation_outcome="correct",
            is_duplicate=False,
            is_new_failure_signature=True,
            recorded_at_iso="2026-12-25T00:00:00Z",
        ),
        AdaptiveDecisionRecord(
            run_id="run-1",
            arm_id="adaptive",
            attempt_index=2,
            mutation_category=MutationCategory.MISSING_INFORMATION,
            selection_reason="repeat",
            formal_verdict=FormalVerdict.ELIGIBLE,
            evaluation_outcome="correct",
            failure_signature=None,
            is_duplicate=True,
            is_new_failure_signature=False,
            recorded_at_iso="2026-12-25T00:00:01Z",
        ),
    ]
    with pytest.raises(AdaptiveConfigError, match="matching"):
        derive_adaptive_metrics([], decisions, arm_id="adaptive", run_id="run-1")
    metrics = derive_adaptive_metrics([raw], decisions, arm_id="adaptive", run_id="run-1")
    assert metrics.attempts == 2
    assert metrics.unique_failure_signatures == 1
    assert metrics.break_count == 1
    assert metrics.break_rate == pytest.approx(0.5)
    assert metrics.duplicate_count == 1
    assert len(metrics.cumulative_discovery) == 2
    assert metrics.cumulative_discovery[0].unique_failure_signatures == 0
    assert metrics.cumulative_discovery[-1].unique_failure_signatures == 1


def test_prevent_duplicate_case() -> None:
    seen: set[str] = set()
    assert prevent_duplicate_case("hash-a", seen) is False
    assert prevent_duplicate_case("hash-a", seen) is True
    assert prevent_duplicate_case("hash-b", seen) is False


def test_assert_no_held_out_leakage_raises() -> None:
    from faultline_backend.evidence import RawEvidenceRecord

    record = RawEvidenceRecord(
        evidence_id="ev-leak",
        experiment_id="ordinary_experiment",
        data_partition="held_out_lockbox",
        case_id="case-1",
        mutation_category="missing_information",
        policy_id="scholarship-basic-v1",
        policy_version="1.0.0",
        policy_hash="a" * 64,
        recorded_at_iso="2026-12-25T00:00:00Z",
    )
    with pytest.raises(AdaptiveConfigError):
        assert_no_held_out_leakage([record])

    clean = RawEvidenceRecord(
        evidence_id="ev-ok",
        experiment_id="reviewing-lockbox-wording",
        data_partition="discovery",
        case_id="case-2",
        mutation_category="missing_information",
        policy_id="scholarship-basic-v1",
        policy_version="1.0.0",
        policy_hash="a" * 64,
        recorded_at_iso="2026-12-25T00:00:00Z",
    )
    assert_no_held_out_leakage([clean])  # no raise
