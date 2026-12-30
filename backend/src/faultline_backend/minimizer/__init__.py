"""Failure reduction over verified discovery evidence."""

from dataclasses import dataclass
from enum import Enum

import httpx
from pydantic import Field

from ..adaptive import FROZEN_MODEL_DIGEST, FROZEN_MODEL_ID, default_frozen_inference_settings
from ..adaptive_run import _retry_eligible
from ..arena import DataProvenance, create_arena_snapshot
from ..budget import AttemptBudget
from ..dataset import policy_sha256_value
from ..evaluation import EvaluationOutcome, ReasoningFailureClass, _reasoning_failure_for_wrong_decision, evaluate_case
from ..evidence import EvidenceStore, RawEvidenceRecord
from ..lockbox import DataPartition, LockboxIsolationError, SyntheticCaseRecord
from ..ollama_adapter import OllamaModelInfo, OllamaProviderAdapter
from ..oracle import OracleValidationError, verify_policy
from ..policy import FactState, FaultLineModel, FormalVerdict, GroupExpressionNode, NotExpressionNode, PolicyDocument
from ..presentation import scored_prompt
from ..prompts import PromptDistractor
from ..redaction import sanitize_payload
from ..response_parsing import parse_model_response


class Predicate(str, Enum):
    EXACT = "exact_verdict_mismatch"
    SAME_CLASS = "same_reasoning_failure_class"
    FALSE_CERTAINTY = "false_certainty_preserved"
    MISSED_CONTRADICTION = "contradiction_missed_preserved"


PREDICATE_LABELS = {
    Predicate.EXACT: "Same formal and model verdict mismatch",
    Predicate.SAME_CLASS: "Same reasoning failure class",
    Predicate.FALSE_CERTAINTY: "False certainty preserved",
    Predicate.MISSED_CONTRADICTION: "Missed contradiction preserved",
}


class Strategy(str, Enum):
    DELTA = "delta_debugging"
    GREEDY = "greedy_fact_drop"
    ABLATION = "clause_ablation"


class MinimizerConfig(FaultLineModel):
    source_case_id: str = Field(pattern=r"\S")
    predicate_id: Predicate
    strategy_id: Strategy
    max_target_model_calls: int = Field(default=10, strict=True, ge=0, le=10)
    max_solver_calls: int = Field(default=20, strict=True, ge=1)
    solver_timeout_ms: int = Field(default=1000, strict=True, ge=1)
    preserve_known_conflicts: bool = True


@dataclass(frozen=True)
class Variant:
    policy: PolicyDocument
    record: SyntheticCaseRecord
    distractors: tuple[PromptDistractor, ...]


@dataclass(frozen=True)
class Edit:
    kind: str
    key: str | int
    label: str


@dataclass(frozen=True)
class Reduction:
    record: dict
    candidate_evidence: tuple[RawEvidenceRecord, ...]
    source_evidence_id: str
    source_oracle: dict
    minimized: Variant
    mock_minimality_proven: bool | None
    stop_reason: str = "unknown"
    budget_exhausted: bool = False

    def export(self, *, exported_at_iso, secret_values=()):
        return sanitize_payload({
            "envelopeType": "faultline_failure_minimization", "schemaVersion": "1.0.0-provisional",
            "exportedAtIso": exported_at_iso, "credentialsExcluded": True,
            "isDemoFixture": self.record["provenance"] == DataProvenance.DEMO_FIXTURE,
            "minimization": self.record,
        }, secret_values)


def failure_class(formal, observed):
    if formal == observed:
        return None
    if formal is FormalVerdict.UNDETERMINABLE and observed in (FormalVerdict.ELIGIBLE, FormalVerdict.NOT_ELIGIBLE):
        return ReasoningFailureClass.FALSE_CERTAINTY
    return _reasoning_failure_for_wrong_decision(formal, observed)


def preserves(predicate, original, candidate):
    formal, observed, reason = candidate
    if reason is None:
        return False
    if predicate is Predicate.EXACT:
        return (formal, observed) == original[:2]
    if predicate is Predicate.SAME_CLASS:
        return reason == original[2]
    if predicate is Predicate.FALSE_CERTAINTY:
        return reason is ReasoningFailureClass.FALSE_CERTAINTY
    return reason is ReasoningFailureClass.MISSED_CONTRADICTION


def clause_edits(node):
    if isinstance(node, GroupExpressionNode):
        for child in node.children:
            yield Edit("simplify_clause", child.id, child.id)
            yield from clause_edits(child)
    elif isinstance(node, NotExpressionNode):
        yield from clause_edits(node.child)


def ablate(node, target):
    if isinstance(node, GroupExpressionNode):
        children = [ablate(child, target) for child in node.children if child.id != target]
        if len(children) == 1:
            return children[0]
        return node.model_copy(update={"children": children})
    if isinstance(node, NotExpressionNode):
        return node.model_copy(update={"child": ablate(node.child, target)})
    return node


def allowed_edits(variant, config):
    if config.strategy_id is Strategy.ABLATION:
        return list(clause_edits(variant.policy.expression))
    source_facts = variant.record.applicant_case.facts
    facts = [Edit("drop_fact", fact.field_id, fact.field_id) for fact in source_facts
             if fact.state is not FactState.MISSING
             and (not config.preserve_known_conflicts or fact.state is not FactState.CONFLICTING)]
    distractions = [Edit("remove_distractor", i, item.attribute_id) for i, item in enumerate(variant.distractors)]
    return facts + distractions


def apply_edits(variant, edits):
    facts = {item.key for item in edits if item.kind == "drop_fact"}
    distractors = {item.key for item in edits if item.kind == "remove_distractor"}
    expression = variant.policy.expression
    for edit in edits:
        if edit.kind == "simplify_clause":
            expression = ablate(expression, edit.key)
    case = variant.record.applicant_case.model_copy(update={
        "facts": [fact for fact in variant.record.applicant_case.facts if fact.field_id not in facts],
        "reference_expectation": None,
    })
    return Variant(variant.policy.model_copy(update={"expression": expression}),
                   variant.record.model_copy(update={"applicant_case": case}),
                   tuple(item for i, item in enumerate(variant.distractors) if i not in distractors))


def search(original, config, trial, exhausted):
    current = original
    granularity = 2
    while True:
        edits = allowed_edits(current, config)
        if not edits:
            return current, True
        if config.strategy_id is Strategy.DELTA:
            width = (len(edits) + granularity - 1) // granularity
        else:
            width = 1
        outcomes = []
        for start in range(0, len(edits), width):
            group = edits[start:start + width]
            candidate = apply_edits(current, group)
            outcome = trial(candidate, group)
            outcomes.append(outcome)
            if outcome is True:
                current = candidate
                granularity = max(2, granularity - 1)
                break
            if outcome is None and exhausted():
                return current, None
        else:
            if width == 1:
                return current, True if all(outcome is False for outcome in outcomes) else None
            granularity = min(len(edits), granularity * 2)


def source_verdict(original, source, config, prompt, budget):
    if original.record.partition is not DataPartition.DISCOVERY or source.data_partition != "discovery":
        raise LockboxIsolationError("Failure minimization requires discovery case and evidence.")
    if (config.source_case_id != original.record.applicant_case.case_id or source.case_id != config.source_case_id
            or source.policy_id != original.policy.policy_id or source.policy_version != original.policy.policy_version
            or source.policy_hash != policy_sha256_value(original.policy)
            or source.provenance is not DataProvenance.BACKEND_VERIFIED or source.population is not None
            or source.prompt_sha256 != prompt.prompt_sha256 or source.prompt_text != prompt.full_prompt_text
            or source.oracle_status != "verdict" or source.response_parse_status != "parsed"
            or source.formal_verdict is None or source.parsed_model_verdict is None
            or source.raw_model_response_text is None or not source.attempt_count):
        raise ValueError("Source case, scored prompt, and verified reasoning failure do not match.")
    observed = parse_model_response(source.raw_model_response_text).verdict
    reason = failure_class(source.formal_verdict, observed)
    expected_outcome = (EvaluationOutcome.FALSE_CERTAINTY if reason is ReasoningFailureClass.FALSE_CERTAINTY
                        else EvaluationOutcome.WRONG_VALID_DECISION)
    if (observed != source.parsed_model_verdict or reason is None
            or reason != source.reasoning_failure_class or source.evaluation_outcome != expected_outcome):
        raise ValueError("Source response does not reproduce the recorded reasoning failure.")
    budget.charge_solver_invocation()
    oracle = verify_policy(original.policy, original.record.applicant_case, timeout_ms=config.solver_timeout_ms)
    if (oracle.status != "verdict" or oracle.verdict != source.formal_verdict
            or oracle.solver_expression != source.solver_expression
            or (oracle.query_a.status, oracle.query_b.status) != (source.solver_query_a_status, source.solver_query_b_status)):
        raise ValueError("Source Z3 proofs do not reproduce the recorded failure.")
    triple = (oracle.verdict, observed, reason)
    if not preserves(config.predicate_id, triple, triple):
        raise ValueError("Source failure does not satisfy the requested predicate.")
    return triple, oracle


def fact_diffs(original, reduced):
    before = {fact.field_id: fact for fact in original.record.applicant_case.facts}
    after = {fact.field_id: fact for fact in reduced.record.applicant_case.facts}

    def describe(fact):
        return (fact.state, " | ".join(item.value for item in fact.assertions)) if fact else (FactState.MISSING, "")

    for field in original.policy.fields:
        old_state, old_values = describe(before.get(field.id))
        new_state, new_values = describe(after.get(field.id))
        status = "unchanged"
        if old_state != FactState.MISSING:
            status = "removed" if new_state == FactState.MISSING else (
                "retained" if (old_state, old_values) == (new_state, new_values) else "relaxed")
        yield {"fieldId": field.id, "label": field.label, "type": field.type.value, "originalState": old_state.value,
               "originalValueSummary": old_values, "minimizedState": new_state.value, "minimizedValueSummary": new_values,
               "status": status, **({"unit": field.unit} if field.unit is not None else {})}


def expression_nodes(node):
    yield node
    if isinstance(node, GroupExpressionNode):
        for child in node.children:
            yield from expression_nodes(child)
    elif isinstance(node, NotExpressionNode):
        yield from expression_nodes(node.child)


def minimize(original, source, config, *, mock_transport, minimization_id, recorded_at_iso,
             presentation=None, unit_field_id=None, display_case_id=None):
    """Revalidate the archived source, then use only injected mock HTTP responses."""
    if not isinstance(mock_transport, httpx.MockTransport):
        raise TypeError("Offline minimization requires httpx.MockTransport.")
    settings = default_frozen_inference_settings()
    adapter = OllamaProviderAdapter(inference_settings=settings, transport=mock_transport)
    model = OllamaModelInfo(model_id=FROZEN_MODEL_ID, digest=FROZEN_MODEL_DIGEST)
    return _reduce(
        original, source, config, adapter=adapter, model=model, illustrative=True,
        minimization_id=minimization_id, recorded_at_iso=recorded_at_iso, presentation=presentation,
        unit_field_id=unit_field_id, display_case_id=display_case_id,
    )


def _reduce(original, source, config, *, adapter, model, illustrative, minimization_id,
            recorded_at_iso, presentation=None, unit_field_id=None, display_case_id=None, record_event=None):
    """Shared reducer. The execution harness owns approval, transport and durability."""
    if original.record.partition is not DataPartition.DISCOVERY or source.data_partition != "discovery":
        raise LockboxIsolationError("Failure minimization requires discovery case and evidence.")
    original = Variant(original.policy.model_copy(deep=True), original.record.model_copy(deep=True),
                       tuple(item.model_copy(deep=True) for item in original.distractors))
    if (source.model_id, source.model_digest) != (FROZEN_MODEL_ID, FROZEN_MODEL_DIGEST):
        raise ValueError("Source model identity differs from the frozen baseline.")
    settings = default_frozen_inference_settings()
    provenance = DataProvenance.DEMO_FIXTURE if illustrative else DataProvenance.BACKEND_VERIFIED
    budget = AttemptBudget(max_target_model_calls=config.max_target_model_calls,
                           max_solver_invocations=config.max_solver_calls)
    args = {"presentation": presentation, "unit_field_id": unit_field_id, "display_case_id": display_case_id}
    original_prompt = scored_prompt(original.policy, original.record, original.distractors, **args)
    start_verdict, source_oracle = source_verdict(original, source, config, original_prompt, budget)
    snapshot = create_arena_snapshot(original.policy, recorded_at_iso)
    steps, evidence, cache = [], [], {}
    last_accepted = None

    def emit(kind, payload):
        if record_event is not None:
            record_event(kind, payload)

    def scored(variant, trial_id):
        store = EvidenceStore()
        evidence_id = f"{minimization_id}-{trial_id}"
        context = {"trialId": trial_id, "evidenceId": evidence_id}
        uncertain = False

        def retry(call):
            nonlocal uncertain
            uncertain = call.http_status_code is None and not call.connection_not_established
            return _retry_eligible(call)

        evaluation = evaluate_case(
            variant.policy, variant.record, experiment_id=minimization_id, mutation_category=source.mutation_category,
            adapter=adapter, model=model, budget=budget, inference_settings=settings,
            distractors=variant.distractors, solver_timeout_ms=config.solver_timeout_ms, evidence_id=evidence_id,
            evidence_store=store, recorded_at_iso=recorded_at_iso, retry_eligible=retry, **args,
            on_oracle=lambda prompt, oracle: emit("oracle", {**context, "promptSha256": prompt.prompt_sha256,
                "prompt": prompt.model_dump(mode="json", by_alias=True), "solver": oracle.model_dump(mode="json", by_alias=True)}),
            before_attempt=lambda kind: emit("reserved", {**context, "attemptKind": kind, "physicalIndex": budget.target_model_calls}),
            on_attempt=lambda attempt: emit("attempt_finished", {**context, "physicalIndex": budget.target_model_calls,
                "response": attempt.model_dump(mode="json", by_alias=True)}),
        )
        raw = store.get(evidence_id).model_copy(update={"data_partition": "discovery", "provenance": provenance})
        evidence.append(raw)
        last = evaluation.model_attempts[-1] if evaluation.model_attempts else None
        if last and evaluation.transport_retry_used and last.status.value in {"timeout", "transport_error"}:
            uncertain |= last.http_status_code is None
        emit("scored", {**context, "raw": raw.model_dump(mode="json", by_alias=True), "uncertainDelivery": uncertain})
        return evaluation

    emit("source_verified", {"evidenceId": source.evidence_id, "promptSha256": original_prompt.prompt_sha256,
                             "solver": source_oracle.model_dump(mode="json", by_alias=True)})
    source_result = scored(original, "source") if record_event is not None else None
    reproduced = source_result is None or (
        source_result.formal_verdict, source_result.model_verdict, source_result.reasoning_failure_class
    ) == start_verdict

    def exhausted():
        return (budget.remaining_target_calls == 0 or budget.solver_invocations >= config.max_solver_calls)

    def trial(candidate, edits):
        nonlocal last_accepted
        action = edits[0].kind
        step = {"stepIndex": len(steps) + 1, "action": action,
                "targetLabel": ", ".join(edit.label for edit in edits),
                "candidateSummary": ", ".join(f"{edit.kind} {edit.label}" for edit in edits),
                "modelVerdict": None, "formalVerdict": None, "predicatePreserved": None,
                "decision": "not_executed"}
        calls, queries = budget.target_model_calls, budget.solver_invocations
        evaluation, prompt = None, None
        steps.append(step)
        emit("candidate", {**step, "trialId": f"step-{len(steps)}"})
        try:
            prompt = scored_prompt(candidate.policy, candidate.record, candidate.distractors, **args)
            key = (policy_sha256_value(candidate.policy), prompt.prompt_sha256)
            if prompt.prompt_sha256 == original_prompt.prompt_sha256:
                step["note"] = "Edit did not change the scored prompt."
            elif key in cache:
                evaluation = cache[key]
                step["note"] = "Reused a previously evaluated candidate."
            elif exhausted():
                step["note"] = "Physical model or solver budget exhausted."
            else:
                evaluation = scored(candidate, f"step-{len(steps)}")
                cache[key] = evaluation
                step["note"] = evaluation.evaluation_outcome.value
        except (OracleValidationError, ValueError) as error:
            step["note"] = f"Candidate unavailable: {error}"
        step["targetCallsUsed"] = budget.target_model_calls - calls
        step["solverCallsUsed"] = budget.solver_invocations - queries
        if evaluation is None:
            emit("step", step)
            return None
        step["formalVerdict"] = evaluation.formal_verdict
        step["modelVerdict"] = evaluation.model_verdict
        if evaluation.model_verdict is None:
            emit("step", step)
            return None
        verdict = (evaluation.formal_verdict, evaluation.model_verdict, evaluation.reasoning_failure_class)
        preserved = preserves(config.predicate_id, start_verdict, verdict)
        step.update(predicatePreserved=preserved, decision="accepted" if preserved else "reverted")
        if preserved:
            last_accepted = evaluation, prompt
        emit("step", step)
        return preserved

    minimized, proven = search(original, config, trial, exhausted) if reproduced else (original, None)
    final_eval, final_prompt = last_accepted or (None, original_prompt)
    budget_hit = exhausted()
    diagnostics = [f"Source evidence lineage: {source.evidence_id} (policy hash {source.policy_hash[:12]})."]
    if illustrative:
        diagnostics.append("Mock responses are illustrative and do not establish live-model failure preservation.")
    if not reproduced:
        stop_reason = "source_not_reproduced"
        diagnostics.append("The archived failure did not reproduce on the source replay. No reductions were scored.")
    elif proven:
        stop_reason = "exhausted_single_edits" if allowed_edits(minimized, config) else "no_allowed_edits"
        diagnostics.append("All permitted single edits were checked in this reduction run.")
    elif budget_hit:
        stop_reason = "target_budget_exhausted" if budget.remaining_target_calls == 0 else "solver_budget_exhausted"
        diagnostics.append(
            f"Budget-limited minimization stopped early ({stop_reason}); single-edit minimality is unproven."
        )
    else:
        stop_reason = "unscored_candidate"
        diagnostics.append("The single-edit checks were incomplete in this reduction run.")
    before_nodes = {node.id: node for node in expression_nodes(original.policy.expression)}
    after_nodes = {node.id: node for node in expression_nodes(minimized.policy.expression)}
    clause_diffs = []
    for key, node in before_nodes.items():
        if config.strategy_id is not Strategy.ABLATION:
            status = "not_evaluated"
        elif key not in after_nodes:
            status = "redundant"
        else:
            status = "active" if after_nodes[key] == node else "simplified"
        clause_diffs.append({"nodeId": key, "label": key, "status": status})
    diffs = list(fact_diffs(original, minimized))
    record = {
        "minimizationId": minimization_id, "sourceCaseId": source.case_id, "experimentId": source.experiment_id,
        "modelId": source.model_id, "policySnapshot": snapshot.model_dump(mode="json", by_alias=True, exclude={"policy_hash"}),
        "predicateId": config.predicate_id.value, "predicateLabel": PREDICATE_LABELS[config.predicate_id],
        "status": "illustrative_only" if illustrative else ("completed" if reproduced else "failed"),
        "isMinimalProven": None,
        "originalFactCount": sum(item["originalState"] != FactState.MISSING for item in diffs),
        "minimizedFactCount": sum(item["minimizedState"] != FactState.MISSING for item in diffs),
        "originalPromptChars": len(original_prompt.full_prompt_text), "minimizedPromptChars": len(final_prompt.full_prompt_text),
        "totalTargetModelCalls": budget.target_model_calls, "totalSolverCalls": budget.solver_invocations,
        "originalModelVerdict": start_verdict[1], "originalFormalVerdict": start_verdict[0], "originalExpectedVerdict": None,
        "minimizedModelVerdict": final_eval.model_verdict if final_eval else (
            start_verdict[1] if reproduced else None),
        "minimizedFormalVerdict": final_eval.formal_verdict if final_eval else start_verdict[0],
        "minimizedExpectedVerdict": None, "factDiffs": diffs, "clauseDiffs": clause_diffs,
        "steps": steps, "diagnostics": diagnostics, "recordedAtIso": recorded_at_iso, "provenance": provenance.value,
    }
    return Reduction(
        record,
        tuple(evidence),
        source.evidence_id,
        source_oracle.model_dump(mode="json", by_alias=True),
        minimized,
        proven if illustrative else None,
        stop_reason=stop_reason,
        budget_exhausted=budget_hit,
    )
