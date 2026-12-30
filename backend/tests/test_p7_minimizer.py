"""Real Z3 validation with illustrative mock responses and discovery-only inputs."""

import json

import httpx
import pytest
from pydantic import ValidationError

from faultline_backend import BASIC_SCHOLARSHIP_REFERENCE_CASES, SCHOLARSHIP_BASIC_TEMPLATE
from faultline_backend.adaptive import FrozenBaselineSettings
from faultline_backend.arena import DataProvenance
from faultline_backend.budget import AttemptBudget
from faultline_backend.evaluation import evaluate_case
from faultline_backend.evidence import EvidenceStore
from faultline_backend.lockbox import DataPartition, LockboxIsolationError, SyntheticCaseRecord
from faultline_backend.minimizer import MinimizerConfig, Predicate, Strategy, Variant, minimize
from faultline_backend.ollama_adapter import OllamaModelInfo, OllamaProviderAdapter
from faultline_backend.prompts import PromptDistractor

AT = "2026-12-27T00:00:00Z"
BASELINE = FrozenBaselineSettings(frozen_at_iso=AT)


def mock_verdict(verdict, *, calls=None, first_503=False):
    def handle(request):
        assert request.method == "POST" and request.url.path == "/api/generate"
        body = json.loads(request.content)
        assert body["options"]["num_ctx"] == BASELINE.inference_settings.num_ctx
        if calls is not None:
            calls.append(body)
        if first_503 and len(calls) == 1:
            return httpx.Response(503)
        return httpx.Response(200, json={"model": BASELINE.model_id, "done": True,
                                        "response": json.dumps({"verdict": verdict, "explanation": "Mock response."})})

    return httpx.MockTransport(handle)


def fixture(case_index, verdict, distractor_count=1):
    case = BASIC_SCHOLARSHIP_REFERENCE_CASES[case_index].model_copy(deep=True)
    assert case.reference_expectation is not None and case.reference_expectation.verdict != verdict
    record = SyntheticCaseRecord(record_id="verified-discovery-case", partition=DataPartition.DISCOVERY,
                                 applicant_case=case)
    distractors = tuple(PromptDistractor(attribute_id=f"marker-{i}", value="synthetic 040")
                        for i in range(distractor_count))
    store = EvidenceStore()
    evaluate_case(
        SCHOLARSHIP_BASIC_TEMPLATE, record, experiment_id="archived-source-fixture", mutation_category="test-synthetic",
        adapter=OllamaProviderAdapter(inference_settings=BASELINE.inference_settings, transport=mock_verdict(verdict)),
        model=OllamaModelInfo(model_id=BASELINE.model_id, digest=BASELINE.expected_model_digest),
        budget=AttemptBudget(max_target_model_calls=1), evidence_store=store, distractors=distractors,
    )
    return Variant(SCHOLARSHIP_BASIC_TEMPLATE, record, distractors), store.records()[0].model_copy(
        update={"data_partition": "discovery"},
    )


def run(original, source, transport, *, predicate=Predicate.EXACT, strategy=Strategy.GREEDY, **options):
    config = MinimizerConfig(source_case_id=source.case_id, predicate_id=predicate, strategy_id=strategy, **options)
    return minimize(original, source, config, mock_transport=transport,
                    minimization_id="min-offline-test", recorded_at_iso=AT)


@pytest.mark.parametrize("index,verdict,predicate", [
    (1, "ELIGIBLE", Predicate.EXACT),
    (1, "ELIGIBLE", Predicate.SAME_CLASS),
    (2, "ELIGIBLE", Predicate.FALSE_CERTAINTY),
    (3, "UNDETERMINABLE", Predicate.MISSED_CONTRADICTION),
])
@pytest.mark.parametrize("strategy", [Strategy.GREEDY, Strategy.DELTA, Strategy.ABLATION])
def test_strategy_and_predicate_preservation(index, verdict, predicate, strategy):
    original, source = fixture(index, verdict)
    before = original.record.model_dump()
    calls = []
    result = run(original, source, mock_verdict(verdict, calls=calls), predicate=predicate, strategy=strategy)
    row = result.record
    assert original.record.model_dump() == before
    assert result.source_evidence_id == source.evidence_id
    assert result.source_oracle["verdict"] == source.formal_verdict
    assert row["originalFormalVerdict"] == row["minimizedFormalVerdict"] == source.formal_verdict
    assert row["totalTargetModelCalls"] == len(calls) == sum(step["targetCallsUsed"] for step in row["steps"])
    assert row["totalSolverCalls"] == 1 + sum(step["solverCallsUsed"] for step in row["steps"])
    assert row["status"] == "illustrative_only" and row["isMinimalProven"] is None
    assert result.mock_minimality_proven is True
    assert all(entry.data_partition == "discovery" and entry.provenance is DataProvenance.DEMO_FIXTURE
               for entry in result.candidate_evidence)
    assert all("referenceExpectation" not in entry.prompt_text for entry in result.candidate_evidence)
    assert any(step["decision"] == "accepted" for step in row["steps"])
    if predicate is Predicate.MISSED_CONTRADICTION:
        conflicting = next(fact for fact in row["factDiffs"] if fact["originalState"] == "CONFLICTING")
        assert conflicting["originalValueSummary"] == conflicting["minimizedValueSummary"]
    if strategy is Strategy.ABLATION:
        assert row["originalFactCount"] == row["minimizedFactCount"]
        assert len(row["clauseDiffs"]) > 1
    else:
        assert not result.minimized.distractors
    envelope = result.export(exported_at_iso=AT, secret_values=("synthetic 040",))
    assert envelope["isDemoFixture"] and envelope["credentialsExcluded"] and envelope["minimization"]["isMinimalProven"] is None
    assert json.loads(json.dumps(envelope)) == envelope


def test_minimization_stops_at_exact_physical_budget_and_counts_retry():
    original, source = fixture(1, "ELIGIBLE", 2)
    calls = []
    result = run(original, source, mock_verdict("ELIGIBLE", calls=calls, first_503=True), max_target_model_calls=2)
    assert result.record["totalTargetModelCalls"] == len(calls) == 2
    assert result.record["steps"][0]["targetCallsUsed"] == 2
    assert calls[0] == calls[1]
    assert result.mock_minimality_proven is None
    assert result.record["steps"][-1]["decision"] == "not_executed"
    assert result.record["steps"][-1]["targetCallsUsed"] == 0
    with pytest.raises(ValidationError):
        MinimizerConfig(source_case_id=source.case_id, predicate_id=Predicate.EXACT,
                        strategy_id=Strategy.GREEDY, max_target_model_calls=11)


@pytest.mark.parametrize("response,note", [("not-json", "malformed_response"), (None, "transport_error")])
def test_unscored_candidates_do_not_establish_minimality(response, note):
    original, source = fixture(1, "ELIGIBLE")

    def handle(_):
        if response is None:
            return httpx.Response(500)
        return httpx.Response(200, json={"model": BASELINE.model_id, "done": True, "response": response})

    result = run(original, source, httpx.MockTransport(handle))
    assert result.mock_minimality_proven is None
    assert result.record["minimizedFactCount"] == result.record["originalFactCount"]
    assert all(s["decision"] == "not_executed" and s["note"] == note for s in result.record["steps"])
    assert all(s["predicatePreserved"] is None for s in result.record["steps"])


def test_source_integrity_and_held_out_fail_closed():
    original, source = fixture(1, "ELIGIBLE")
    transport = httpx.MockTransport(lambda _: pytest.fail("Invalid input dispatched a request"))
    held = Variant(original.policy, original.record.model_copy(update={"partition": DataPartition.HELD_OUT_LOCKBOX}),
                   original.distractors)
    with pytest.raises(LockboxIsolationError):
        run(held, source, transport)
    with pytest.raises(LockboxIsolationError):
        run(original, source.model_copy(update={"data_partition": "held_out_lockbox"}), transport)
    with pytest.raises(ValueError, match="scored prompt"):
        run(original, source.model_copy(update={"prompt_sha256": "0" * 64}), transport)
    with pytest.raises(ValueError, match="Z3 proofs"):
        run(original, source.model_copy(update={"solver_expression": "unrelated"}), transport)
    with pytest.raises(ValueError, match="requested predicate"):
        run(original, source, transport, predicate=Predicate.FALSE_CERTAINTY)
    with pytest.raises(TypeError, match="MockTransport"):
        run(original, source, None)


def test_source_solver_call_uses_same_budget():
    original, source = fixture(1, "ELIGIBLE")
    result = run(original, source, httpx.MockTransport(lambda _: pytest.fail("Solver budget exhausted")),
                 max_solver_calls=1)
    assert result.record["totalTargetModelCalls"] == 0
    assert result.record["totalSolverCalls"] == 1
    assert result.mock_minimality_proven is None


def test_disabling_conflict_protection_still_requires_the_failure():
    original, source = fixture(3, "UNDETERMINABLE")
    result = run(original, source, mock_verdict("UNDETERMINABLE"), predicate=Predicate.MISSED_CONTRADICTION,
                 preserve_known_conflicts=False)
    steps = result.record["steps"]
    assert any(s["decision"] == "reverted" and s["formalVerdict"] != "CONTRADICTORY" for s in steps)
    assert result.record["minimizedFormalVerdict"] == "CONTRADICTORY"


@pytest.mark.parametrize(("limits", "reason"), [
    ({"max_target_model_calls": 0}, "target_budget_exhausted"),
    ({"max_solver_calls": 1}, "solver_budget_exhausted"),
])
def test_budget_exhaustion_leaves_minimality_unproven(limits, reason):
    original, source = fixture(1, "ELIGIBLE")
    result = run(
        original,
        source,
        httpx.MockTransport(lambda _: pytest.fail("No candidate budget remains")),
        **limits,
    )
    assert result.record["totalTargetModelCalls"] == 0
    assert result.record["totalSolverCalls"] == 1
    assert result.budget_exhausted is True
    assert result.stop_reason == reason
    assert result.mock_minimality_proven is None
    assert result.record["isMinimalProven"] is None
    assert any("Budget-limited" in msg for msg in result.record["diagnostics"])
    assert any(source.evidence_id in msg for msg in result.record["diagnostics"])


def test_model_digest_mismatch_rejected_before_dispatch():
    original, source = fixture(1, "ELIGIBLE")
    transport = httpx.MockTransport(lambda _: pytest.fail("Digest mismatch dispatched a request"))
    tampered = source.model_copy(update={"model_digest": "f" * 64})
    with pytest.raises(ValueError, match="frozen baseline"):
        run(original, tampered, transport)


def test_clause_ablation_nested_conditional_policy():
    from faultline_backend import ApplicantCase, ApplicantFactEntry, FactAssertion, FactState, SCHOLARSHIP_CONDITIONAL_TEMPLATE

    case = ApplicantCase.model_validate({
        "schemaVersion": "1.0.0-provisional",
        "caseId": "cond-nested-failure-1",
        "label": "Nested conditional synthetic case",
        "policyId": SCHOLARSHIP_CONDITIONAL_TEMPLATE.policy_id,
        "policyVersion": SCHOLARSHIP_CONDITIONAL_TEMPLATE.policy_version,
        "provenance": "local_draft",
        "facts": [
            {"fieldId": "full_time_enrollment", "state": "KNOWN", "assertions": [{"id": "a1", "value": "true", "sourceLabel": "synthetic"}]},
            {"fieldId": "cgpa", "state": "KNOWN", "assertions": [{"id": "a2", "value": "7.0", "sourceLabel": "synthetic"}]},
            {"fieldId": "annual_family_income", "state": "KNOWN", "assertions": [{"id": "a3", "value": "200000", "sourceLabel": "synthetic"}]},
            {"fieldId": "merit_exception", "state": "KNOWN", "assertions": [{"id": "a4", "value": "true", "sourceLabel": "synthetic"}]},
        ],
    })
    record = SyntheticCaseRecord(
        record_id="cond-nested-failure-1",
        partition=DataPartition.DISCOVERY,
        applicant_case=case,
    )
    store = EvidenceStore()
    evaluate_case(
        SCHOLARSHIP_CONDITIONAL_TEMPLATE,
        record,
        experiment_id="archived-cond-fixture",
        mutation_category="nested_conditions",
        adapter=OllamaProviderAdapter(inference_settings=BASELINE.inference_settings, transport=mock_verdict("ELIGIBLE")),
        model=OllamaModelInfo(model_id=BASELINE.model_id, digest=BASELINE.expected_model_digest),
        budget=AttemptBudget(max_target_model_calls=1),
        evidence_store=store,
    )
    source = store.records()[0].model_copy(update={"data_partition": "discovery"})
    result = run(
        Variant(SCHOLARSHIP_CONDITIONAL_TEMPLATE, record, ()),
        source,
        mock_verdict("ELIGIBLE"),
        predicate=Predicate.EXACT,
        strategy=Strategy.ABLATION,
        max_target_model_calls=10,
    )
    assert result.record["originalFormalVerdict"] == "NOT_ELIGIBLE"
    assert result.record["minimizedFormalVerdict"] == "NOT_ELIGIBLE"
    assert result.record["originalFactCount"] == result.record["minimizedFactCount"]
    assert any(diff["status"] == "redundant" for diff in result.record["clauseDiffs"])
    assert result.record["isMinimalProven"] is None


def test_export_redacts_secret_values_and_preserves_provenance():
    original, source = fixture(1, "ELIGIBLE")
    secret = "TOP-SECRET-VALUE-999"
    distractor = PromptDistractor(attribute_id="note", value=secret)
    store = EvidenceStore()
    evaluate_case(
        SCHOLARSHIP_BASIC_TEMPLATE,
        original.record,
        experiment_id="archived-source-secret",
        mutation_category="irrelevant_information",
        adapter=OllamaProviderAdapter(inference_settings=BASELINE.inference_settings, transport=mock_verdict("ELIGIBLE")),
        model=OllamaModelInfo(model_id=BASELINE.model_id, digest=BASELINE.expected_model_digest),
        budget=AttemptBudget(max_target_model_calls=1),
        evidence_store=store,
        distractors=(distractor,),
    )
    src = store.records()[0].model_copy(update={"data_partition": "discovery"})
    result = run(Variant(SCHOLARSHIP_BASIC_TEMPLATE, original.record, (distractor,)), src, mock_verdict("ELIGIBLE"))
    envelope = result.export(exported_at_iso=AT, secret_values=(secret,))
    serialized = json.dumps(envelope)
    assert secret not in serialized
    assert envelope["credentialsExcluded"] is True
    assert envelope["isDemoFixture"] is True
    assert envelope["minimization"]["provenance"] == "DEMO_FIXTURE"
