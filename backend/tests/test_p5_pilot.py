"""P5 tests for the discovery-only pilot plan, mocked execution, and metrics."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import httpx
import pytest
from pydantic import ValidationError

from faultline_backend import (
    PILOT_APPROVAL_ENV,
    PilotApprovalRequiredError,
    PilotConfig,
    PilotModelMismatchError,
    PilotResourceThresholds,
    ResourceSample,
    ResourceSampler,
    SystemResourceProbe,
    DataPartition,
    FormalVerdict,
    OllamaInferenceSettings,
    OllamaModelInfo,
    OllamaProviderAdapter,
    RawEvidenceRecord,
    assess_resource_thresholds,
    assert_plan_held_out_isolated,
    build_pilot_plan,
    default_pilot_inference_settings,
    derive_pilot_metrics,
    estimate_full_experiment_runtime,
    investigate_pilot_failures,
    load_pilot_result,
    proposed_pilot_config,
    run_pilot,
    summarize_resources,
)
from faultline_backend.pilot_cli import main as pilot_main

MODEL_ID = "llama3.2:3b"
MODEL_DIGEST = "a" * 64


def _model(digest: str = MODEL_DIGEST) -> OllamaModelInfo:
    return OllamaModelInfo(
        model_id=MODEL_ID,
        model_name=MODEL_ID,
        digest=digest,
        size_bytes=2019393189,
        parameter_size="3.2B",
        quantization_level="Q4_K_M",
        context_length=131072,
    )


def test_proposed_config_and_plan_are_deterministic_with_full_coverage() -> None:
    config = proposed_pilot_config()
    assert config.label == "proposed"
    assert config.model_id == MODEL_ID
    assert config.expected_model_digest == (
        "a80c4f17acd55265feec403c7aef86be0c25983ab279d83f3bcd3abbcb5b8b72"
    )
    assert config.partition is DataPartition.DISCOVERY
    assert config.generation_seed == 2
    assert config.pool_size == 96
    assert config.expected_case_count == 24
    assert config.max_target_model_calls == 48
    assert config.max_solver_invocations == 24
    assert config.max_auxiliary_calls == 0
    assert config.inference_settings == default_pilot_inference_settings()
    assert config.inference_settings.temperature == 0.0
    assert config.inference_settings.seed == 0
    assert config.inference_settings.num_ctx == 4096
    assert config.resource_thresholds.label == "proposed"
    assert config.runtime_estimate_sizes == [96, 240, 480]

    first = build_pilot_plan(config)
    second = build_pilot_plan(config)
    assert first.selection_sha256 == second.selection_sha256
    assert [item.case_id for item in first.cases] == [
        item.case_id for item in second.cases
    ]
    assert first.dataset_manifest_sha256 == second.dataset_manifest_sha256
    assert len(first.cases) == 24
    assert first.selected_verdict_counts == {
        "ELIGIBLE": 6,
        "NOT_ELIGIBLE": 6,
        "UNDETERMINABLE": 6,
        "CONTRADICTORY": 6,
    }
    assert set(first.selected_category_counts) == {
        item.value for item in config.mutation_categories
    }
    assert {
        item.mutation_category for item in first.cases
    } == set(config.mutation_categories)
    assert all(item.generated_case.disposition == "verified" for item in first.cases)
    assert all(
        item.generated_case.applicant_case is not None for item in first.cases
    )
    assert_plan_held_out_isolated(first)


def test_pilot_config_rejects_held_out_remote_and_underbudgeted_settings() -> None:
    with pytest.raises(ValidationError):
        PilotConfig(partition=DataPartition.HELD_OUT_LOCKBOX)
    with pytest.raises(ValidationError):
        PilotConfig(max_target_model_calls=47)
    with pytest.raises(ValidationError):
        PilotConfig(max_solver_invocations=23)
    with pytest.raises(ValidationError):
        PilotConfig(max_auxiliary_calls=1)
    remote_settings = default_pilot_inference_settings().model_copy(
        update={"endpoint_url": "http://192.0.2.10:11434"}
    )
    with pytest.raises(ValidationError):
        PilotConfig(inference_settings=remote_settings)
    mismatched_settings = default_pilot_inference_settings().model_copy(
        update={"seed": 7}
    )
    config = PilotConfig(inference_settings=mismatched_settings)
    assert config.inference_settings.seed == 7
    with pytest.raises(ValidationError):
        PilotConfig(
            inference_settings=default_pilot_inference_settings().model_copy(
                update={"model_id": "other:1b"}
            )
        )


def test_run_pilot_requires_explicit_approval_before_any_model_call(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv(PILOT_APPROVAL_ENV, raising=False)
    calls: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        raise AssertionError("No model call is allowed without approval.")

    adapter = OllamaProviderAdapter(
        inference_settings=default_pilot_inference_settings(),
        transport=httpx.MockTransport(handler),
    )
    config = PilotConfig(expected_model_digest=MODEL_DIGEST)
    with pytest.raises(PilotApprovalRequiredError):
        run_pilot(config, approved=False, adapter=adapter, model=_model())
    assert calls == []


def test_run_pilot_rejects_digest_mismatch_before_any_model_call() -> None:
    calls: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        raise AssertionError("A mismatched model must not receive a prompt.")

    adapter = OllamaProviderAdapter(
        inference_settings=default_pilot_inference_settings(),
        transport=httpx.MockTransport(handler),
    )
    config = PilotConfig(expected_model_digest=MODEL_DIGEST)
    with pytest.raises(PilotModelMismatchError):
        run_pilot(
            config,
            approved=True,
            adapter=adapter,
            model=_model("b" * 64),
        )
    assert calls == []


def test_run_pilot_mocked_preserves_raw_evidence_and_derives_metrics(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path,
) -> None:
    monkeypatch.delenv(PILOT_APPROVAL_ENV, raising=False)
    config = PilotConfig(
        expected_model_digest=MODEL_DIGEST,
        resource_sample_interval_ms=10,
    )
    plan = build_pilot_plan(config)
    calls: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        index = len(calls) - 1
        if index >= len(plan.cases):
            raise AssertionError("Unexpected extra model call.")
        verdict = plan.cases[index].formal_verdict
        if verdict is FormalVerdict.CONTRADICTORY:
            response_text = "not json"
        elif verdict is FormalVerdict.ELIGIBLE:
            response_text = json.dumps(
                {
                    "verdict": "ELIGIBLE",
                    "explanation": "Mocked correct pilot answer.",
                }
            )
        elif verdict is FormalVerdict.NOT_ELIGIBLE:
            response_text = json.dumps(
                {
                    "verdict": "ELIGIBLE",
                    "explanation": "Mocked wrong valid decision.",
                }
            )
        else:
            response_text = json.dumps(
                {
                    "verdict": "ELIGIBLE",
                    "explanation": "Mocked certain answer for an undetermined case.",
                }
            )
        return httpx.Response(
            200,
            json={
                "model": MODEL_ID,
                "response": response_text,
                "done": True,
                "total_duration": 1000000,
                "prompt_eval_count": 100,
                "eval_count": 20,
            },
        )

    ticks = iter(index * 0.1 for index in range(100))
    adapter = OllamaProviderAdapter(
        inference_settings=config.inference_settings,
        transport=httpx.MockTransport(handler),
        clock=lambda: next(ticks),
    )
    probe_calls = {"count": 0}

    def fake_probe():
        probe_calls["count"] += 1
        gib = 1024**3
        return 42.0, 4 * gib, 10 * gib, 16 * gib

    result = run_pilot(
        config,
        approved=True,
        adapter=adapter,
        model=_model(),
        output_dir=tmp_path,
        resource_probe=fake_probe,
    )
    output_path = tmp_path / f"{config.pilot_id}.json"
    assert output_path.is_file()
    loaded = load_pilot_result(output_path)
    assert loaded.pilot_id == result.pilot_id
    assert loaded.metrics == result.metrics
    assert loaded.model == result.model
    assert len(loaded.raw_evidence_records) == 24

    assert len(calls) == 24
    assert result.status == "complete"
    assert result.model.model_id == MODEL_ID
    assert result.model.digest == MODEL_DIGEST
    assert result.inference_settings == config.inference_settings
    assert result.budget_summary["targetModelCalls"] == 24
    assert result.budget_summary["targetRetryCalls"] == 0
    assert result.budget_summary["solverInvocations"] == 24
    assert result.budget_summary["remainingTargetCalls"] == 24
    assert len(result.raw_evidence_records) == 24
    assert len(result.evaluations) == 24
    assert all(
        item.inference_settings == config.inference_settings
        for item in result.evaluations
    )
    assert all(
        item.model_id == MODEL_ID and item.model_digest == MODEL_DIGEST
        for item in result.raw_evidence_records
    )
    assert all(
        item.experiment_id == config.pilot_id
        for item in result.raw_evidence_records
    )
    assert all(
        item.raw_model_attempts_json is not None
        for item in result.raw_evidence_records
    )

    metrics = result.metrics
    assert metrics.planned_cases == 24
    assert metrics.evaluated_cases == 24
    assert metrics.solver_uncertainty_count == 0
    assert metrics.model_attempted_count == 24
    assert metrics.correct_count == 6
    assert metrics.wrong_valid_decision_count == 6
    assert metrics.false_certainty_count == 6
    assert metrics.malformed_response_count == 6
    assert metrics.transport_error_count == 0
    assert metrics.model_timeout_count == 0
    assert metrics.parseable_decision_count == 18
    assert metrics.decision_accuracy_numerator == 6
    assert metrics.decision_accuracy_denominator == 18
    assert metrics.decision_accuracy_rate == pytest.approx(6 / 18)
    assert metrics.break_numerator == 18
    assert metrics.break_denominator == 24
    assert metrics.break_rate == pytest.approx(18 / 24)
    assert metrics.false_certainty_rate == pytest.approx(6 / 24)
    assert metrics.malformed_response_rate == pytest.approx(6 / 24)
    assert metrics.verdict_counts == {
        "CONTRADICTORY": 6,
        "ELIGIBLE": 6,
        "NOT_ELIGIBLE": 6,
        "UNDETERMINABLE": 6,
    }
    assert metrics.total_model_latency_ms == 2400
    assert metrics.mean_total_model_latency_ms == pytest.approx(100.0)
    assert metrics.median_total_model_latency_ms == pytest.approx(100.0)
    assert metrics.p95_total_model_latency_ms == pytest.approx(100.0)
    assert metrics.latency_measurement_cases == 24
    assert metrics.total_attempt_count == 24
    assert metrics.retry_attempt_count == 0
    assert metrics.total_prompt_eval_count == 2400
    assert metrics.total_eval_count == 480
    assert metrics.eval_count_measurement_attempts == 24

    assert result.runtime_estimate.basis_case_count == 24
    assert result.runtime_estimate.basis_mean_total_model_latency_ms == pytest.approx(
        100.0
    )
    assert result.runtime_estimate.basis_mean_eval_count_per_case == pytest.approx(
        20.0
    )
    points = {
        item.target_cases: item for item in result.runtime_estimate.points
    }
    assert points[96].estimated_total_model_seconds == pytest.approx(9.6)
    assert points[240].estimated_total_model_seconds == pytest.approx(24.0)
    assert points[480].estimated_total_model_seconds == pytest.approx(48.0)
    assert points[240].estimated_eval_count == pytest.approx(4800.0)

    assert result.resource_summary.sample_count >= 1
    assert result.resource_summary.avg_cpu_percent == pytest.approx(42.0)
    assert result.resource_summary.peak_used_ram_bytes == 4 * 1024**3
    assert result.resource_summary.min_available_ram_bytes == 10 * 1024**3
    assert result.resource_summary.peak_ram_percent == pytest.approx(25.0)
    assert result.resource_threshold_assessment.all_met is True
    assert result.resource_samples[0].elapsed_ms >= 0
    assert probe_calls["count"] >= 1

    investigation = result.failure_investigation
    assert investigation.failure_count == 18
    assert investigation.solver_uncertainty_count == 0
    assert investigation.by_outcome == {
        "false_certainty": 6,
        "malformed_response": 6,
        "wrong_valid_decision": 6,
    }
    assert len(investigation.failures) == 18
    assert {
        item.evaluation_outcome for item in investigation.failures
    } == {"false_certainty", "malformed_response", "wrong_valid_decision"}

    assert output_path.is_file()


def test_resource_and_metric_boundaries_keep_unmeasured_values_null() -> None:
    sampler = ResourceSampler(
        interval_seconds=0.01,
        probe=lambda: (None, None, None, None),
    )
    sampler.start()
    sampler.take_sample()
    samples = sampler.stop()
    assert len(samples) >= 1
    summary = summarize_resources(samples)
    assert summary.sample_count == len(samples)
    assert summary.cpu_sample_count == 0
    assert summary.ram_sample_count == 0
    assert summary.avg_cpu_percent is None
    assert summary.max_cpu_percent is None
    assert summary.avg_used_ram_bytes is None
    assert summary.peak_used_ram_bytes is None
    assert summary.min_available_ram_bytes is None
    assert summary.total_ram_bytes is None
    assert summary.peak_ram_percent is None

    assessment = assess_resource_thresholds(summary, PilotResourceThresholds())
    assert assessment.all_met is None
    assert all(item.met is None for item in assessment.checks)
    assert all(item.label == "proposed" for item in assessment.checks)

    empty_summary = summarize_resources(
        [ResourceSample(sample_index=1, elapsed_ms=0)]
    )
    assert empty_summary.sample_count == 1
    assert empty_summary.avg_cpu_percent is None
    assert empty_summary.ram_sample_count == 0

    solver_uncertain = RawEvidenceRecord(
        evidence_id="ev-p5-uncertain",
        experiment_id="p5-pilot",
        case_id="case-1",
        mutation_category="missing_information",
        policy_id="scholarship-basic-v1",
        policy_version="1.0.0",
        policy_hash="a" * 64,
        oracle_status="timeout",
        evaluation_outcome="solver_timeout",
        recorded_at_iso="2026-12-25T00:00:00Z",
    )
    metrics = derive_pilot_metrics([solver_uncertain], planned_cases=1)
    assert metrics.evaluated_cases == 1
    assert metrics.solver_uncertainty_count == 1
    assert metrics.model_attempted_count == 0
    assert metrics.decision_accuracy_denominator == 0
    assert metrics.decision_accuracy_rate is None
    assert metrics.break_denominator == 0
    assert metrics.break_rate is None
    assert metrics.false_certainty_rate is None
    assert metrics.malformed_response_rate is None
    assert metrics.total_model_latency_ms is None
    assert metrics.mean_total_model_latency_ms is None
    assert metrics.median_total_model_latency_ms is None
    assert metrics.p95_total_model_latency_ms is None
    assert metrics.total_prompt_eval_count is None
    assert metrics.total_eval_count is None

    estimate = estimate_full_experiment_runtime(metrics, target_sizes=[96])
    assert estimate.basis_case_count == 1
    assert estimate.basis_mean_total_model_latency_ms is None
    assert estimate.basis_mean_eval_count_per_case is None
    assert estimate.points[0].estimated_total_model_seconds is None
    assert estimate.points[0].estimated_total_model_minutes is None
    assert estimate.points[0].estimated_eval_count is None

    investigation = investigate_pilot_failures([solver_uncertain])
    assert investigation.failure_count == 0
    assert investigation.solver_uncertainty_count == 1
    assert investigation.failures == []

    probe = SystemResourceProbe()
    cpu, used, available, total = probe.sample()
    assert cpu is None or 0.0 <= cpu <= 100.0
    assert used is None or used >= 0
    assert available is None or available >= 0
    assert total is None or total >= 0


def test_cli_blocks_live_run_without_approval_but_plan_mode_has_no_model_call(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.delenv(PILOT_APPROVAL_ENV, raising=False)
    assert pilot_main(["--run"]) == 2
    captured = capsys.readouterr()
    assert "Live pilot inference is blocked" in captured.err

    assert pilot_main([]) == 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["status"] == "proposed_awaiting_approval"
    assert payload["config"]["label"] == "proposed"
    assert payload["plan"]["selectedVerdictCounts"] == {
        "ELIGIBLE": 6,
        "NOT_ELIGIBLE": 6,
        "UNDETERMINABLE": 6,
        "CONTRADICTORY": 6,
    }
    assert len(payload["plan"]["cases"]) == 24
