# FaultLine AI — Requirements

This document defines backend requirements through P11. The completed frontend phases are described in `STATE.md` and `ROADMAP.md`.

Status labels used in this repository:
- **Implemented**: present in the code and covered by tests.
- **Partially implemented**: part of the requirement is present; remaining phase checks are pending.
- **Proposed**: specified for the backend, not built yet.
- **Pending**: unresolved research or design decision. No value is invented.

| ID | Requirement | Phase | Status |
| --- | --- | --- | --- |
| R01 | Use synthetic scholarship and policy data only. Keep real personal data, model weights, and unpublished evaluation data out of source control. | P1 | Implemented (P1: synthetic fixtures, schema validation, source hygiene) |
| R02 | Preserve phase boundaries and lockbox isolation. Never substitute records silently and never expose held-out labels to prompt construction. | P1 | Implemented (P1: `lockbox.py` isolation and explicit record errors) |
| R03 | Keep Windows x64 CPU execution viable. Run local inference sequentially. Keep Docker optional. | P1 | Implemented (P1: local Windows service and sequential defaults; Docker optional) |
| R04 | Keep provider credentials and secrets server-side. Never collect, persist, or export credentials in the browser or in source control. | P1 | Implemented (P1: env-only server secrets and response/export redaction) |
| R05 | Keep the Adaptive Arena independent of LM Arena designs and scraped data, and follow the documented Arena snapshot contract. | P1 | Implemented (P1: `arena.py` contract and guards) |
| R06 | Z3 alone assigns correctness labels. Treat solver uncertainty, rejected candidates, transport errors, parse errors, and wrong valid decisions as separate events. | P2 | Implemented (P2: `oracle.py` dual-query Z3 verdicts, `events.py` distinct outcome event types) |
| R07 | Use deterministic scored templates. Exclude expected verdicts, reference expectations, and Z3 witnesses from target-model prompts. | P2 | Implemented (P2: `prompts.py` deterministic template and lockbox-safe projections) |
| R08 | Charge every physical model attempt to the experiment budget, including the one allowed transport retry. | P2 | Implemented (P2: `budget.py` physical attempt and one-retry accounting) |
| R09 | Record prospective changes before affected experiments. Preserve raw evidence and derive metrics from raw evidence only. | P3 | Implemented (P3: `evidence.py` prospective change log, raw evidence store, metric recomputation) |
| R10 | Freeze exact models and final benchmark sizes after the pilot. Label proposed thresholds and illustrative fixtures as such. | P3 | Implemented (P3: `protocol.py` pending/frozen protocol record with pilot gate and proposed labels) |
| R11 | Use approved local Ollama. Obtain specific approval before any remote Ollama endpoint or free API provider. Paid services are out of scope. | P3 | Implemented (P3: `providers.py` access rules and config-derived remote approval) |
| R12 | Keep honest provenance and null semantics. Unmeasured or unavailable values stay `null`, never `0` or `"unknown"`. | P4 | Implemented (P4: runtime provider contract validation, nullable measurements and rates) |
| R13 | Keep formal verdicts separate from execution outcomes. Keep correction-cohort and held-out transfer populations separate. | P4 | Implemented (P4: `CaseEvaluation`/`RawEvidenceRecord` separation and `PopulationScorecard`) |
| R14 | Update project state, the decision register, and the development log when gates or evidence change, and keep `python scripts/check_docs.py` passing. | P4 | Implemented (P4: state/decisions/log updated and documentation check passing) |
| R15 | Prepare and run a small reproducible discovery-only pilot covering all four Z3 verdicts and representative mutation categories; report and obtain approval before live local inference; preserve raw evidence, exact model digest, settings, seeds, and attempt budgets; measure accuracy, break rate, false certainty, malformed responses, latency, token usage, and CPU/RAM; investigate failures and estimate full-experiment runtime without changing settings mid-run or fabricating results. | P5 | Complete — live pilot run; final settings approved (17/24 correct, break rate 0.292, raw evidence preserved) |
| R16 | Compare adaptive and random selection with the pinned P5 baseline, paired initial candidate pools, and equal physical attempt caps per arm and seed. Require explicit manifest approval, incrementally preserve raw evidence, exclude held-out data, and compute reasoning discovery separately from parse and infrastructure outcomes. | P6 | Complete. All 240 physical attempts reconcile. |
| R17 | Reduce verified discovery failures with deterministic candidates, fresh Z3 verification, explicit failure predicates, bounded physical attempts and solver use, and auditable traces, diffs, and exports. Isolate mock evidence and held-out data. | Implemented and verified for the offline reducer and approved P7 batch |
| R18 | Generate and evaluate Population A evidence-guided corrections bound strictly to verified discovery evidence, and evaluate frozen guidance on Population B held-out splits with fail-closed leakage rejection, cross-policy transfer, and negative-transfer reporting. | Verified offline, including cross-policy fact isolation and full-cohort preflight. Live evaluation remains pending. |
| R19 | Generate synthetic counterfactual pairs differing strictly in approved irrelevant attributes, including synthetic names, explicit gender labels, writing style, grammar and information order. Reject duplicate or missing fact entries, enforce solver and model budgets, and report statistically sound intervals and Holm–Bonferroni-adjusted tests without claiming real-world discrimination. | Partially implemented. Descriptive controls pass. Required contrasts and the approved inferential design remain pending. |
| R20 | Expose the full FastAPI contract in an isolated `faultline_backend.api` subpackage (preserving P6 root `sourceHashes`), with strict config validation, real sequential execution and cooperative cancellation, exact model matching, SQLite persistence, and honest availability reporting. | Partially implemented. Provider reply identity and tamper-evident receipts pass offline. Live capability gates remain open. |
| R21 | Integrate all 12 React routes with the FastAPI backend using explicit non-persisted `LIVE_BACKEND` mode, functional live workflows when a provider is connected, zero automatic demo fallback, and E2E regression tests. | Partially implemented. Mock E2E passes. Approved real-provider workflows remain incomplete. |

## P1 Status (Complete)

The Python 3.11 backend in `backend/` implements the full P1 foundation: synthetic policy templates and reference cases, Pydantic schema validation, explicit fact states, canonical serialization, deterministic policy hashing, minimal local FastAPI service and `/health`, server-side env-only secrets and redaction, lockbox isolation, and the Arena snapshot contract. All P1 checks pass.

## P2 Status (Complete)

P2 adds `z3-solver==5.5.0.0` and implements the exact Z3 oracle (`oracle.py`) with dual-query verdicts, separate UNKNOWN/timeout/execution-error handling, witnesses, unsat cores, reproducible solver queries, and `POST /oracle/verify`. It adds deterministic lockbox-safe scored prompts (`prompts.py`), distinct outcome event types (`events.py`), and physical attempt accounting including one allowed transport retry (`budget.py`). All 201 backend pytest tests passed at P2 close.

## P3 Status (Complete)

P3 adds seeded synthetic applicant generation and all 14 adversarial mutation categories (`mutations.py`), policy-engine and Z3 validation, canonical deduplication, mutation lineage, deterministic failure signatures and reproducible dataset manifests, generated/rejected/verified/unscored separation, and discovery/held-out isolation (`dataset.py`). It adds prospective change records and raw evidence metric recomputation (`evidence.py`), pilot-gated protocol freeze records with proposed labels (`protocol.py`), and provider access approval rules (`providers.py`, config integration). All 255 backend pytest tests passed at P3 close. P3.1–P3.3 are complete.

## P4 Status (Complete)

P4 adds a library-only local Ollama provider adapter (`ollama_adapter.py`) with model discovery, exact model identity, configurable inference settings and timeouts, runtime contract validation, and credential redaction. It adds strict response parsing (`response_parsing.py`) and Z3 evaluation (`evaluation.py`) that distinguishes correct decisions, wrong valid decisions, false certainty, malformed responses, transport failures, model timeouts, and solver uncertainty. Every physical attempt and the one allowed transport retry are charged to `AttemptBudget`; raw evidence records preserve prompts, responses, attempts, solver results, and latency. Formal verdicts stay separate from model decisions and execution outcomes, and correction-cohort and held-out-transfer populations use separate scorecards and denominators. Mocked provider tests and opt-in live local `llama3.2:3b` tests pass. All 307 backend tests pass with the live flag enabled (305 pass and 2 opt-in live tests skip by default). P4.1–P4.3 are complete; P5 pilot preparation is recorded in the P5 Status section below, and P6 and later phases remain proposed. No protocol freeze or benchmark was run.

## P5 Status (Complete — live pilot run; final settings approved)

P5 adds `pilot.py`, `pilot_cli.py`, and `run_pilot.py` for a discovery-only pilot. The configuration uses policy `scholarship-basic-v1`, seed 2, source pool 96, 24 selected Z3-verified cases (6 per Z3 verdict), 10 mutation categories, exact `llama3.2:3b` digest pin `a80c4f17acd55265feec403c7aef86be0c25983ab279d83f3bcd3abbcb5b8b72`, frozen inference settings, and a 48-call target budget (24 initial attempts plus up to 24 transport retries). The approved live pilot ran on 2026-12-25: 17/24 correct, break rate 0.292, 0 false certainty/malformed/transport errors, mean latency 9679 ms, peak RAM 81.1%, max CPU 90.2%. Raw evidence preserved in `pilot-results/p5-pilot-discovery-v1.json`. Final model settings and benchmark sizes approved as the P6 baseline. No protocol freeze occurred.

## P6 Status (Implemented — comparison protocol proposed for approval)

P6 uses disjoint seed pools shared across the two arms, separate physical attempt ledgers and durable SQLite evidence. Its revised settings are proposed. Match case selection to deterministic scored content and exclude the invalidated partial launch. See [P6 remediation](P6_REMEDIATION.md).

## Frontend Requirements (Implemented)

The frontend F0–F12 scope is implemented and verified by `npm run lint`, `npm run build`, and `npm test`. Detailed module contracts are in `POLICY_SCHEMA.md`, `EXPERIMENT_SCHEMA.md`, `EVIDENCE_SCHEMA.md`, `ADAPTIVE_MINIMIZER_SCHEMA.md`, `CORRECTION_TRANSFER_SCHEMA.md`, `FAIRNESS_SCHEMA.md`, `REGISTRY_SETTINGS_SCHEMA.md`, and `API_CONTRACT.md`.

## Pending Decisions

The following items are unresolved and must not be invented during backend work:
- Statistical test choice, confidence intervals, and p-value reporting for transfer and fairness analyses.
- Pilot size, benchmark sizes, exact model list, and freeze date.
- Final threshold values for any diagnostic or readiness rule.
- Backend deployment and authentication design beyond local single-user execution.
