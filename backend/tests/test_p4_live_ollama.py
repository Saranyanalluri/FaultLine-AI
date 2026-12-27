"""Opt-in live integration tests for the P4 local Ollama adapter.

These tests are skipped unless ``FAULTLINE_ENABLE_LIVE_OLLAMA_TESTS=true``.
They use only an approved local Ollama endpoint and existing local models.
"""

from __future__ import annotations

import os

import pytest

from faultline_backend import (
    BASIC_SCHOLARSHIP_REFERENCE_CASES,
    SCHOLARSHIP_BASIC_TEMPLATE,
    AttemptBudget,
    DataPartition,
    EvaluationOutcome,
    EvidenceStore,
    ModelNotFoundError,
    OllamaProviderAdapter,
    SyntheticCaseRecord,
    evaluate_case,
    load_settings,
)
from _helpers import clone_case

LIVE_ENV = "FAULTLINE_ENABLE_LIVE_OLLAMA_TESTS"


def _live_enabled() -> bool:
    return os.environ.get(LIVE_ENV, "").strip().lower() in {"1", "true", "yes", "on"}


pytestmark = pytest.mark.skipif(
    not _live_enabled(),
    reason=f"Set {LIVE_ENV}=true to run opt-in live local Ollama tests.",
)


def _live_adapter() -> OllamaProviderAdapter:
    settings = load_settings()
    assert settings.ollama_is_local is True
    assert settings.ollama_access_decision().allowed is True
    return OllamaProviderAdapter(settings=settings)


def test_live_ollama_discovers_exact_local_model_identity() -> None:
    adapter = _live_adapter()
    models = adapter.discover_models()
    assert models, "No local Ollama models are available."
    print("LIVE OLLAMA MODELS:")
    for item in models:
        print(
            f"- model_id={item.model_id} digest={item.digest} "
            f"size_bytes={item.size_bytes} parameter_size={item.parameter_size} "
            f"quantization={item.quantization_level}"
        )
    for item in models:
        resolved = adapter.resolve_exact_model(item.model_id, models=models)
        assert resolved.model_id == item.model_id
        assert resolved.digest == item.digest
    with pytest.raises(ModelNotFoundError):
        adapter.resolve_exact_model("definitely-not-installed-model:0b", models=models)


def test_live_ollama_scores_one_synthetic_case_with_z3_and_raw_evidence() -> None:
    adapter = _live_adapter()
    models = adapter.discover_models()
    if not models:
        pytest.skip("No local Ollama models are available.")

    preferred = os.environ.get("FAULTLINE_LIVE_OLLAMA_MODEL", "llama3.2:3b").strip()
    try:
        model = adapter.resolve_exact_model(preferred, models=models)
    except ModelNotFoundError:
        if os.environ.get("FAULTLINE_LIVE_OLLAMA_MODEL"):
            raise
        model = models[0]

    case = clone_case(BASIC_SCHOLARSHIP_REFERENCE_CASES[0])
    record = SyntheticCaseRecord(
        record_id=f"rec-{case.case_id}",
        partition=DataPartition.DISCOVERY,
        applicant_case=case,
    )
    inference_settings = load_settings().ollama_inference_settings().model_copy(
        update={"model_id": model.model_id}
    )
    store = EvidenceStore()
    budget = AttemptBudget(max_target_model_calls=2, max_solver_invocations=1)
    evaluation = evaluate_case(
        SCHOLARSHIP_BASIC_TEMPLATE,
        record,
        experiment_id="live-ollama-p4",
        mutation_category="live_smoke",
        adapter=adapter,
        model=model,
        budget=budget,
        inference_settings=inference_settings,
        evidence_store=store,
        evidence_id="ev-live-ollama-p4",
    )
    print("LIVE OLLAMA RESULT:")
    print(
        f"- model_id={evaluation.model_id} digest={evaluation.model_digest} "
        f"outcome={evaluation.evaluation_outcome.value} "
        f"event={evaluation.outcome_event_type.value} "
        f"formal_verdict={evaluation.formal_verdict} "
        f"model_verdict={evaluation.model_verdict} "
        f"attempts={evaluation.attempt_count} "
        f"latency_ms={evaluation.model_latency_ms} "
        f"eval_count={evaluation.model_attempts[-1].eval_count if evaluation.model_attempts else None}"
    )
    if evaluation.parsed_model_response is not None:
        print(f"- explanation={evaluation.parsed_model_response.explanation}")
    if evaluation.error_message:
        print(f"- error_message={evaluation.error_message}")

    assert evaluation.oracle_status == "verdict"
    assert budget.solver_invocations == 1
    assert evaluation.model_id == model.model_id
    assert evaluation.model_digest == model.digest
    assert evaluation.attempt_count in (1, 2)
    assert budget.target_model_calls == evaluation.attempt_count
    assert budget.target_retry_calls == (1 if evaluation.attempt_count == 2 else 0)
    assert evaluation.evaluation_outcome in {
        EvaluationOutcome.CORRECT,
        EvaluationOutcome.WRONG_VALID_DECISION,
        EvaluationOutcome.FALSE_CERTAINTY,
        EvaluationOutcome.MALFORMED_RESPONSE,
    }
    assert evaluation.raw_model_response_text is not None
    assert evaluation.model_latency_ms is not None
    assert evaluation.model_latency_ms >= 0
    assert evaluation.total_model_latency_ms is not None
    assert len(store) == 1
    stored = store.get("ev-live-ollama-p4")
    assert stored.model_id == model.model_id
    assert stored.oracle_status == "verdict"
    assert stored.formal_verdict is evaluation.formal_verdict
    metrics = store.recompute_metrics("live-ollama-p4")
    assert metrics.verified_records == 1
    assert metrics.unscored_records == 0
