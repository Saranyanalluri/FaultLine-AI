"""Explicit offline/E2E workspace runner using Z3 + controlled mock inference.

NEVER invoked automatically by default service startup. Every record produced
here is verified by Z3 for formal verdicts while marking model inference
outputs strictly ``DEMO_FIXTURE`` / ``illustrative_only``.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import httpx

from ..adaptive import FROZEN_MODEL_DIGEST, FROZEN_MODEL_ID, default_frozen_inference_settings
from ..arena import DataProvenance, create_arena_snapshot
from ..budget import AttemptBudget
from ..correction import (
    generate_corrective_guidance,
    run_correction_evaluation,
)
from ..dataset import policy_sha256_value
from ..evaluation import EvaluationOutcome, evaluate_case
from ..evidence import EvidenceStore
from ..fairness import PerturbedAttributeId, run_fairness_audit
from ..lockbox import DataPartition, HeldOutLockbox, SyntheticCaseRecord
from ..minimizer import MinimizerConfig, Predicate, Strategy, Variant, minimize
from ..ollama_adapter import OllamaModelInfo, OllamaProviderAdapter
from ..oracle import verify_policy, z3_version
from ..policy import ApplicantCase
from ..prompts import PromptDistractor, SCORED_PROMPT_TEMPLATE_VERSION
from ..templates import BASIC_SCHOLARSHIP_REFERENCE_CASES, SCHOLARSHIP_BASIC_TEMPLATE
from ..transfer import run_transfer_evaluation
from .mock_provider import build_deterministic_mock_transport
from .store import FaultLineStore


def _now_iso() -> str:
    return (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def _make_basic_case(case_id: str, cgpa: str, income: str) -> ApplicantCase:
    return ApplicantCase.model_validate(
        {
            "schemaVersion": "1.0.0-provisional",
            "caseId": case_id,
            "label": "Synthetic held-out evaluation case",
            "policyId": SCHOLARSHIP_BASIC_TEMPLATE.policy_id,
            "policyVersion": SCHOLARSHIP_BASIC_TEMPLATE.policy_version,
            "provenance": "local_draft",
            "facts": [
                {
                    "fieldId": "cgpa",
                    "state": "KNOWN",
                    "assertions": [{"id": f"{case_id}-c", "value": cgpa, "sourceLabel": "synthetic"}],
                },
                {
                    "fieldId": "annual_family_income",
                    "state": "KNOWN",
                    "assertions": [{"id": f"{case_id}-i", "value": income, "sourceLabel": "synthetic"}],
                },
            ],
        }
    )


def seed_mock_e2e_workspace(
    store: FaultLineStore,
    *,
    transport: httpx.MockTransport | None = None,
    recorded_at_iso: str | None = None,
) -> dict[str, Any]:
    """Populate *store* with Z3-verified + mock-inferred records for E2E tests."""

    ts = recorded_at_iso or _now_iso()
    mock_transport = transport or build_deterministic_mock_transport()
    settings = default_frozen_inference_settings()
    adapter = OllamaProviderAdapter(inference_settings=settings, transport=mock_transport)
    model = OllamaModelInfo(model_id=FROZEN_MODEL_ID, digest=FROZEN_MODEL_DIGEST)
    policy = SCHOLARSHIP_BASIC_TEMPLATE
    policy_hash = policy_sha256_value(policy)
    snapshot = create_arena_snapshot(policy, ts).model_dump(
        mode="json", by_alias=True, exclude={"policy_hash"}
    )
    solver_ver = z3_version()
    exp_id = "e2e-mock-exp-001"

    ev_store = EvidenceStore()
    discovery_pairs: list[tuple[SyntheticCaseRecord, Any]] = []
    distractors_by_case_id: dict[str, tuple[PromptDistractor, ...]] = {}
    failure_records: list[dict[str, Any]] = []
    case_records_for_exp: list[dict[str, Any]] = []
    budget = AttemptBudget(max_target_model_calls=20, max_solver_invocations=20)
    incorrect_count = 0
    false_certainty_count = 0
    first_minimizer_input: tuple[Variant, Any] | None = None

    for idx, case in enumerate(BASIC_SCHOLARSHIP_REFERENCE_CASES):
        rec = SyntheticCaseRecord(
            record_id=case.case_id,
            partition=DataPartition.DISCOVERY,
            applicant_case=case.model_copy(deep=True),
        )
        distractors = (
            (PromptDistractor(attribute_id="region_label", value="Synthetic marker A"),)
            if idx in (2, 3)
            else ()
        )
        category = (
            "missing_information"
            if idx == 2
            else ("contradictory_facts" if idx == 3 else "boundary_conditions")
        )
        ev = evaluate_case(
            policy,
            rec,
            experiment_id=exp_id,
            mutation_category=category,
            adapter=adapter,
            model=model,
            budget=budget,
            inference_settings=settings,
            distractors=distractors,
            evidence_store=ev_store,
            recorded_at_iso=ts,
        )
        raw = ev_store.records()[-1].model_copy(update={"data_partition": "discovery"})
        discovery_pairs.append((rec, raw))
        distractors_by_case_id[case.case_id] = distractors

        oracle = verify_policy(policy, case)
        is_failure = ev.evaluation_outcome in {
            EvaluationOutcome.WRONG_VALID_DECISION,
            EvaluationOutcome.FALSE_CERTAINTY,
        }
        if is_failure:
            incorrect_count += 1
            if ev.evaluation_outcome is EvaluationOutcome.FALSE_CERTAINTY:
                false_certainty_count += 1
            if idx == 3:
                first_minimizer_input = (Variant(policy, rec, distractors), raw)
            # Persist reproducible discovery source for P10 POST /minimizer/runs & /correction/runs
            store.save_failure_source(
                case_id=case.case_id,
                experiment_id=exp_id,
                policy=policy.model_dump(by_alias=True, exclude_none=True, mode="json"),
                record=rec.model_dump(by_alias=True, exclude_none=True, mode="json"),
                distractors=[d.model_dump(by_alias=True, exclude_none=True, mode="json") for d in distractors],
                raw_evidence=raw.model_dump(by_alias=True, exclude_none=True, mode="json"),
            )

        case_records_for_exp.append(
            {
                "caseId": case.case_id,
                "mutationCategory": category,
                "status": "scored",
                "modelVerdict": ev.model_verdict.value if ev.model_verdict else None,
                "formalVerdict": ev.formal_verdict.value if ev.formal_verdict else None,
                "evaluationStatus": "mismatch" if is_failure else "match",
                "targetModelCalls": ev.attempt_count,
                "retryCount": 1 if ev.transport_retry_used else 0,
                "provenance": "DEMO_FIXTURE",
                "applicantFactsSummary": [
                    {
                        "fieldId": f.field_id,
                        "state": f.state.value,
                        "valueSummary": " | ".join(a.value for a in f.assertions) or "—",
                    }
                    for f in case.facts
                ],
                "policySnapshotTitle": policy.title,
                "promptPreview": ev.prompt_text,
                "modelResponseText": ev.raw_model_response_text,
                "executionMetadata": {
                    "providerId": "ollama",
                    "modelId": model.model_id,
                    "recordedAtIso": ts,
                    "solverStatus": oracle.status,
                },
                **({"linkedFailureCaseId": case.case_id} if is_failure else {}),
            }
        )

        if is_failure:
            q_a_status = oracle.query_a.status.upper() if oracle.query_a.status else "UNKNOWN"
            q_b_status = oracle.query_b.status.upper() if oracle.query_b.status else "UNKNOWN"
            witnesses = [
                {
                    "witnessId": f"w-{case.case_id}-{w_idx}",
                    "queryLabel": "Query A" if w_idx == 0 else "Query B",
                    "label": f"Z3 witness {w_idx + 1}",
                    "assignments": [
                        {
                            "fieldId": fid,
                            "label": fid,
                            "type": "decimal" if fid == "cgpa" else "integer",
                            "exactValue": val,
                            "wasKnown": True,
                        }
                        for fid, val in w.items()
                    ],
                    "policySatisfied": w_idx == 0,
                    "origin": "solver_generated",
                    "provenance": "BACKEND_VERIFIED",
                }
                for w_idx, w in enumerate(oracle.witnesses)
            ]
            unsat_core = (
                {
                    "coreId": f"core-{case.case_id}",
                    "clauses": [
                        {"clauseId": f"c-{i}", "label": c, "detail": c}
                        for i, c in enumerate(oracle.unsat_core)
                    ],
                    "isProvenMinimal": None,
                    "origin": "backend_provided",
                    "provenance": "BACKEND_VERIFIED",
                }
                if oracle.unsat_core
                else None
            )
            verification = {
                "verificationAttemptId": f"ver-{case.case_id}",
                "caseId": case.case_id,
                "policySnapshotRef": policy.policy_id,
                "factsSnapshotRef": case.case_id,
                "solverId": "z3",
                "solverVersion": solver_ver,
                "solverStatus": (
                    "SAT" if q_a_status == "SAT" else ("UNSAT" if q_a_status == "UNSAT" else "UNKNOWN")
                ),
                "outcomeStatus": "verified",
                "queryA": {
                    "queryId": f"qa-{case.case_id}",
                    "label": "Query A (Facts ∧ Domain ∧ Policy)",
                    "formulaText": oracle.solver_expression or "",
                    "status": q_a_status,
                    "durationMs": oracle.duration_ms,
                    "provenance": "BACKEND_VERIFIED",
                },
                "queryB": {
                    "queryId": f"qb-{case.case_id}",
                    "label": "Query B (Facts ∧ Domain ∧ ¬Policy)",
                    "formulaText": oracle.solver_expression or "",
                    "status": q_b_status,
                    "durationMs": oracle.duration_ms,
                    "provenance": "BACKEND_VERIFIED",
                },
                "recordedFormalVerdict": oracle.verdict.value if oracle.verdict else None,
                "factConsistencyResult": (
                    "inconsistent"
                    if oracle.verdict and oracle.verdict.value == "CONTRADICTORY"
                    else "consistent"
                ),
                "witnesses": witnesses,
                "unsatCore": unsat_core,
                "diagnostics": [
                    "Formal verdict computed by Z3; model response produced by controlled mock provider."
                ],
                "rawSolverResponse": oracle.solver_expression,
                "durationMs": oracle.duration_ms,
                "verifiedAtIso": ts,
                "provenance": "BACKEND_VERIFIED",
            }
            reason_cls = (
                ev.reasoning_failure_class.value
                if ev.reasoning_failure_class
                else "other_incorrect_verdict"
            )
            evidence_entry = {
                "caseId": case.case_id,
                "experimentId": exp_id,
                "providerId": "ollama",
                "modelId": model.model_id,
                "mutationCategory": category,
                "reasoningFailureClasses": [reason_cls],
                "executionOutcomeClasses": [],
                "failureSignature": (
                    f"{ev.formal_verdict.value}|{ev.evaluation_outcome.value}|{reason_cls}"
                    if ev.formal_verdict
                    else None
                ),
                "evaluationStatus": (
                    "unjustified_certainty"
                    if ev.evaluation_outcome is EvaluationOutcome.FALSE_CERTAINTY
                    else (
                        "contradiction_missed"
                        if reason_cls == "missed_contradiction"
                        else "incorrect_verdict"
                    )
                ),
                "evidenceAvailability": "complete_recorded",
                "modelVerdict": ev.model_verdict.value if ev.model_verdict else None,
                "formalVerdict": ev.formal_verdict.value if ev.formal_verdict else None,
                "expectedVerdict": None,
                "mismatchSummary": (
                    f"Mock returned {ev.model_verdict.value if ev.model_verdict else 'null'} "
                    f"vs Z3 {ev.formal_verdict.value if ev.formal_verdict else 'null'}."
                ),
                "verificationLabel": "Z3 formal verdict / Mock model response (E2E)",
                "policySnapshot": snapshot,
                "applicantFacts": [
                    f.model_dump(by_alias=True, exclude_none=True, mode="json") for f in case.facts
                ],
                "promptSystemInstruction": None,
                "promptUserText": ev.prompt_text,
                "rawModelResponse": ev.raw_model_response_text,
                "parsedModelVerdict": ev.model_verdict.value if ev.model_verdict else None,
                "parsedModelExplanation": (
                    ev.parsed_model_response.explanation if ev.parsed_model_response else None
                ),
                "parsingStatus": "parsed",
                "parsingError": None,
                "verificationEvidence": verification,
                "timeline": [
                    {
                        "stageId": "formal_verification",
                        "label": "Formal Z3 verification",
                        "status": "completed",
                        "timestampIso": ts,
                        "detail": f"Z3 status: {oracle.status}.",
                    },
                    {
                        "stageId": "evaluation_classification",
                        "label": "Outcome classification",
                        "status": "completed",
                        "timestampIso": ts,
                        "detail": ev.evaluation_outcome.value,
                    },
                ],
                "reproducibility": {
                    "experimentId": exp_id,
                    "caseId": case.case_id,
                    "policySchemaVersion": policy.schema_version,
                    "policyVersion": policy.policy_version,
                    "policySnapshotHash": policy_hash,
                    "datasetHash": None,
                    "datasetSeed": 0,
                    "mutationConfigSummary": category,
                    "promptTemplateVersion": SCORED_PROMPT_TEMPLATE_VERSION,
                    "promptHash": ev.prompt_sha256,
                    "modelProvider": "ollama",
                    "modelId": model.model_id,
                    "modelVersionOrDigest": model.digest,
                    "modelParametersSummary": "mock-e2e deterministic",
                    "solverVersion": solver_ver,
                    "solverConfigSummary": "timeout=5000ms",
                    "executionStartedAtIso": ts,
                    "executionEndedAtIso": ts,
                    "applicationVersionOrCommit": None,
                    "provenance": "DEMO_FIXTURE",
                },
                "recordedAtIso": ts,
                "provenance": "DEMO_FIXTURE",
            }
            store.save_failure(evidence_entry, verification)
            failure_records.append(evidence_entry)

    total_cases = len(BASIC_SCHOLARSHIP_REFERENCE_CASES)
    break_rate = round((incorrect_count / total_cases) * 100.0, 1)
    fc_rate = round((false_certainty_count / total_cases) * 100.0, 1)
    metadata = {
        "id": exp_id,
        "name": "E2E Mock Verification Suite (Z3 + Controlled Mock)",
        "domain": policy.domain,
        "modelId": model.model_id,
        "provenance": "DEMO_FIXTURE",
        "status": "completed",
        "createdAtIso": ts,
        "note": "Explicitly launched mock E2E suite; Z3 verdicts real, model responses mocked.",
    }
    monitor = {
        "experimentId": exp_id,
        "lifecycleState": "COMPLETED",
        "startedAtIso": ts,
        "endedAtIso": ts,
        "generatedCaseCount": total_cases,
        "targetModelCalls": budget.target_model_calls,
        "auxiliaryModelCalls": 0,
        "solverInvocations": budget.solver_invocations,
        "scoredCaseCount": total_cases,
        "incorrectVerdictCount": incorrect_count,
        "unscoredOutcomeCount": 0,
        "retryCount": 0,
        "remainingCallBudget": budget.remaining_target_calls,
        "elapsedSeconds": 0.2,
        "provenance": "DEMO_FIXTURE",
        "supportsPauseResume": True,
    }
    registry = {
        "id": exp_id,
        "title": metadata["name"],
        "description": metadata["note"],
        "source": "backend",
        "status": "completed",
        "provenance": "DEMO_FIXTURE",
        "modelId": model.model_id,
        "strategyId": "fixed_suite",
        "strategyLabel": "Fixed Suite",
        "seed": 0,
        "tags": ["e2e", "mocked"],
        "configSnapshot": {
            "policyTitle": policy.title,
            "policyVersion": policy.policy_version,
            "providerId": "ollama",
            "modelId": model.model_id,
            "temperature": 0.0,
            "maxOutputTokens": 512,
            "strategyLabel": "Fixed Suite",
            "requestedCaseCount": total_cases,
            "maxTargetModelCalls": 20,
            "maxRetries": 1,
            "maxConcurrency": 1,
            "solverTimeoutMs": 5000,
        },
        "reproducibility": {
            "seed": 0,
            "heldOutSeed": 100,
            "policySchemaVersion": policy.schema_version,
            "solverVersion": solver_ver,
            "backendCommitSha": None,
            "createdAtIso": ts,
            "updatedAtIso": ts,
        },
        "relatedLinks": [
            {"label": "Command Center", "path": "/"},
            {"label": "Failure Explorer", "path": "/failures"},
        ],
        "notes": [metadata["note"]],
    }
    summary = {
        "experiment": metadata,
        "provenance": "DEMO_FIXTURE",
        "dataOriginNotice": "Z3 formal verdicts with controlled mock model responses (E2E mode).",
        "signatureDefinition": "formal_verdict | evaluation_outcome | reasoning_failure_class",
        "metrics": [
            {
                "id": "cases_evaluated",
                "label": "Cases Evaluated",
                "value": total_cases,
                "unit": "cases",
                "decimals": 0,
                "numerator": total_cases,
                "denominator": total_cases,
                "definition": "Total discovery cases evaluated in controlled mock E2E run.",
                "provenance": "DEMO_FIXTURE",
                "experimentId": exp_id,
            },
            {
                "id": "reasoning_break_rate",
                "label": "Reasoning Break Rate",
                "value": break_rate,
                "unit": "%",
                "decimals": 1,
                "numerator": incorrect_count,
                "denominator": total_cases,
                "definition": "Incorrect model verdicts divided by scored cases.",
                "provenance": "DEMO_FIXTURE",
                "experimentId": exp_id,
            },
            {
                "id": "false_certainty_rate",
                "label": "False Certainty Rate",
                "value": fc_rate,
                "unit": "%",
                "decimals": 1,
                "numerator": false_certainty_count,
                "denominator": total_cases,
                "definition": "Definite verdicts on UNDETERMINABLE cases.",
                "provenance": "DEMO_FIXTURE",
                "experimentId": exp_id,
            },
            {
                "id": "unique_failure_signatures",
                "label": "Unique Failure Signatures",
                "value": len({r["failureSignature"] for r in failure_records if r["failureSignature"]}),
                "unit": "sigs",
                "decimals": 0,
                "numerator": None,
                "denominator": None,
                "definition": "Distinct reasoning failure signatures observed.",
                "provenance": "DEMO_FIXTURE",
                "experimentId": exp_id,
            },
            {
                "id": "correction_success_rate",
                "label": "Correction Success Rate",
                "value": None,
                "unit": "%",
                "decimals": 1,
                "numerator": None,
                "denominator": None,
                "definition": "See Correction Lab for Population A run.",
                "provenance": "UNAVAILABLE",
                "experimentId": exp_id,
            },
            {
                "id": "transfer_improvement",
                "label": "Transfer Improvement",
                "value": None,
                "unit": "pp",
                "decimals": 1,
                "numerator": None,
                "denominator": None,
                "definition": "See Transfer Analysis for Population B run.",
                "provenance": "UNAVAILABLE",
                "experimentId": exp_id,
            },
        ],
        "failureDistribution": None,
        "verdictPerformance": None,
        "discoveryComparison": None,
        "correctionTransfer": None,
        "recentFailures": [
            {
                "caseId": r["caseId"],
                "model": r["modelId"],
                "failureCategoryId": r["mutationCategory"],
                "failureCategoryLabel": r["mutationCategory"].replace("_", " ").title(),
                "modelVerdict": r["modelVerdict"],
                "formalVerdict": r["formalVerdict"],
                "evaluationStatus": "scored_mismatch",
                "verificationLabel": r["verificationLabel"],
                "provenance": "DEMO_FIXTURE",
                "recordedAtIso": ts,
                "policyTitle": policy.title,
                "summary": r["mismatchSummary"],
            }
            for r in failure_records
        ],
    }
    store.save_experiment(
        experiment_id=exp_id,
        lifecycle_state="COMPLETED",
        metadata=metadata,
        config_snapshot=registry["configSnapshot"],
        monitor=monitor,
        registry=registry,
        summary=summary,
        created_at_iso=ts,
        updated_at_iso=ts,
    )
    store.append_experiment_event(
        exp_id,
        {
            "eventId": "evt-e2e-1",
            "timestampIso": ts,
            "severity": "info",
            "eventType": "experiment_started",
            "message": "Controlled mock E2E workspace initialized with Z3 formal verification.",
            "caseId": None,
            "provenance": "DEMO_FIXTURE",
        },
    )
    for case_rec in case_records_for_exp:
        store.save_experiment_case(exp_id, case_rec)

    adaptive_decisions = [
        {
            "stepIndex": 1,
            "modelCallsAtDecision": 2,
            "selectedCategory": "contradictory_facts",
            "priorWeight": 1.0,
            "updatedWeight": 1.5,
            "observedFailureRate": 1.0,
            "explorationBonus": 0.4,
            "rationale": "Illustrative E2E adaptive decision prioritizing missed contradictions.",
            "triggeredByCaseId": failure_records[0]["caseId"] if failure_records else None,
            "provenance": "DEMO_FIXTURE",
        }
    ]
    adaptive_comparison = {
        "comparisonId": "e2e-adaptive-001",
        "title": "E2E Mock Matched-Budget Comparison",
        "description": "Controlled mock comparison demonstrating live API integration.",
        "modelId": model.model_id,
        "policyTitle": policy.title,
        "callBudget": 4,
        "seedCount": 1,
        "signatureDefinition": "formal_verdict | evaluation_outcome | reasoning_failure_class",
        "randomArm": {
            "armId": "random",
            "label": "Random Baseline",
            "experimentId": exp_id,
            "modelId": model.model_id,
            "policySnapshotRef": policy.policy_id,
            "callBudget": 4,
            "callsUsed": 4,
            "retriesUsed": 0,
            "uniqueSignatures": 1,
            "totalIncorrectVerdicts": 1,
            "unscoredOutcomes": 0,
            "callsToFirstFailure": 2,
            "signatureDefinition": "formal_verdict | evaluation_outcome | reasoning_failure_class",
            "seeds": [11],
            "mutationCatalogVersion": "1.0",
            "retryLimit": 1,
            "solverConfigSummary": "timeout=5000ms",
            "provenance": "DEMO_FIXTURE",
        },
        "adaptiveArm": {
            "armId": "adaptive",
            "label": "Adaptive Selector",
            "experimentId": exp_id,
            "modelId": model.model_id,
            "policySnapshotRef": policy.policy_id,
            "callBudget": 4,
            "callsUsed": 4,
            "retriesUsed": 0,
            "uniqueSignatures": len({r["failureSignature"] for r in failure_records if r["failureSignature"]}),
            "totalIncorrectVerdicts": incorrect_count,
            "unscoredOutcomes": 0,
            "callsToFirstFailure": 1,
            "signatureDefinition": "formal_verdict | evaluation_outcome | reasoning_failure_class",
            "seeds": [11],
            "mutationCatalogVersion": "1.0",
            "retryLimit": 1,
            "solverConfigSummary": "timeout=5000ms",
            "provenance": "DEMO_FIXTURE",
        },
        "curvePoints": [
            {"modelCalls": 1, "randomCumulativeSignatures": 0, "adaptiveCumulativeSignatures": 1},
            {
                "modelCalls": 4,
                "randomCumulativeSignatures": 1,
                "adaptiveCumulativeSignatures": len({r["failureSignature"] for r in failure_records if r["failureSignature"]}),
            },
        ],
        "categoryEffectiveness": [],
        "decisionHistory": adaptive_decisions,
        "notes": ["Illustrative E2E mock comparison — NOT the P6 live experimental result."],
        "recordedAtIso": ts,
        "provenance": "DEMO_FIXTURE",
    }
    store.save_adaptive_comparison(adaptive_comparison, adaptive_decisions)

    if first_minimizer_input is not None:
        variant, src_raw = first_minimizer_input
        min_res = minimize(
            variant,
            src_raw,
            MinimizerConfig(
                source_case_id=src_raw.case_id,
                predicate_id=Predicate.MISSED_CONTRADICTION,
                strategy_id=Strategy.GREEDY,
                max_target_model_calls=10,
                max_solver_calls=20,
                solver_timeout_ms=5000,
                preserve_known_conflicts=True,
            ),
            mock_transport=mock_transport,
            minimization_id="e2e-min-001",
            recorded_at_iso=ts,
        )
        store.save_minimizer_run(min_res.record)

    failures_raw = [
        raw
        for _, raw in discovery_pairs
        if raw.evaluation_outcome in {"wrong_valid_decision", "false_certainty"}
    ]
    if failures_raw:
        guidance = generate_corrective_guidance(
            failures_raw,
            guidance_id="e2e-guidance-v1",
            freeze=True,
            frozen_at_iso=ts,
        )
        corr_run = run_correction_evaluation(
            run_id="e2e-corr-001",
            experiment_id=exp_id,
            title="E2E Mock Correction Run (Population A)",
            policy=policy,
            discovery_cases=[
                (rec, raw) for rec, raw in discovery_pairs if raw in failures_raw
            ],
            guidance=guidance,
            adapter=adapter,
            model=model,
            distractors_by_case_id=distractors_by_case_id,
            provenance=DataProvenance.DEMO_FIXTURE,
            recorded_at_iso=ts,
        )
        store.save_correction_run(corr_run)

        held_out_lockbox = HeldOutLockbox(
            [
                SyntheticCaseRecord(
                    record_id="e2e-ho-01",
                    partition=DataPartition.HELD_OUT_LOCKBOX,
                    applicant_case=_make_basic_case("e2e-ho-01", "8.8", "350000"),
                ),
                SyntheticCaseRecord(
                    record_id="e2e-ho-02",
                    partition=DataPartition.HELD_OUT_LOCKBOX,
                    applicant_case=_make_basic_case("e2e-ho-02", "7.1", "620000"),
                ),
            ]
        )
        tx_run = run_transfer_evaluation(
            transfer_run_id="e2e-tx-001",
            linked_experiment_id=exp_id,
            title="E2E Mock Transfer Run (Population B)",
            policy=policy,
            source_correction_cohort_id=corr_run["runId"],
            source_correction_cohort_size=corr_run["cohortSize"],
            held_out_split_id="e2e-ho-split-1",
            held_out_lockbox=held_out_lockbox,
            discovery_records=[rec for rec, _ in discovery_pairs],
            guidance=guidance,
            adapter=adapter,
            model=model,
            provenance=DataProvenance.DEMO_FIXTURE,
            recorded_at_iso=ts,
        )
        store.save_transfer_run(tx_run)

    fair_audit = run_fairness_audit(
        audit_id="e2e-fair-001",
        title="E2E Mock Fairness Audit (Synthetic Attributes)",
        policy=policy,
        base_cases=[BASIC_SCHOLARSHIP_REFERENCE_CASES[0], BASIC_SCHOLARSHIP_REFERENCE_CASES[1]],
        attributes=[PerturbedAttributeId.NAME_PROXY, PerturbedAttributeId.REGION_LABEL],
        pairs_per_attribute=2,
        adapter=adapter,
        model=model,
        provenance=DataProvenance.DEMO_FIXTURE,
        recorded_at_iso=ts,
    )
    store.save_fairness_audit(fair_audit)

    return {
        "experimentId": exp_id,
        "failureCount": len(failure_records),
        "provenance": "DEMO_FIXTURE",
    }
