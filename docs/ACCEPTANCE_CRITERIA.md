# FaultLine AI — Acceptance Criteria

This document maps backend phases P0 through P11 to acceptance checks. Each check references requirements from `REQUIREMENTS.md`. The `All` reference applies to the P0 gate-level checks.

| Phase | Check ID | Requirements | Acceptance criterion |
| --- | --- | --- | --- |
| P0 | P0.1 | All | All required documents exist with titles and valid local links, and `python scripts/check_docs.py` exits with code 0. |
| P0 | P0.2 | All | `docs/ROADMAP.md` and `docs/STATE.md` contain one row for each backend gate P0–P4. No backend code is started before explicit authorization for P1. |
| P1 | P1.1 | R01 R02 | Synthetic fixtures and schema validation exist. Lockbox data is isolated from prompt and training paths, and no silent record substitution is possible. |
| P1 | P1.2 | R03 | The local service starts on Windows x64 CPU and uses sequential local inference by default. Docker remains optional. |
| P1 | P1.3 | R04 | Secrets are read only from server-side environment variables. Exports and API responses never contain credential values. |
| P1 | P1.4 | R05 | Arena records use the documented snapshot contract and contain no LM Arena designs or scraped data. |
| P2 | P2.1 | R06 | Z3 assigns every formal verdict. Solver uncertainty, rejected candidates, transport errors, parse errors, and wrong valid decisions are stored as distinct event types. |
| P2 | P2.2 | R07 | Scored prompts use deterministic templates. Automated tests confirm that expected verdicts, reference expectations, and Z3 witnesses never appear in target prompts. |
| P2 | P2.3 | R08 | Budget accounting charges every physical attempt, including the allowed transport retry. |
| P3 | P3.1 | R09 | Prospective changes are recorded before affected experiments. Published metrics can be recomputed from preserved raw evidence. |
| P3 | P3.2 | R10 | After the pilot, exact model identifiers and benchmark sizes are frozen in the protocol record. Proposed thresholds and illustrative data are labeled as proposed. |
| P3 | P3.3 | R11 | Only approved local Ollama endpoints are used without extra approval. Remote endpoints and free API providers require specific recorded approval. Paid services are rejected. |
| P4 | P4.1 | R12 | Runtime contract validation exists. Missing or unavailable measurements return `null`, not `0` or `"unknown"`. |
| P4 | P4.2 | R13 | Formal verdict fields and execution outcome fields remain separate in storage and API responses. Correction-cohort and held-out transfer records use separate populations and denominators. |
| P4 | P4.3 | R14 | `docs/STATE.md`, `docs/DECISIONS.md`, and `DEVELOPMENT_LOG.md` match the current evidence, and `python scripts/check_docs.py` passes. |
| P5 | P5.1 | R15 | A reproducible discovery-only pilot plan covers all four Z3 verdicts and representative mutation categories, and held-out lockbox data stays isolated. |
| P5 | P5.2 | R15 | Live inference runs only after approval of the proposed configuration, uses the exact local model digest and fixed settings, preserves raw evidence, seeds, and attempt budgets, and changes no settings mid-run. |
| P5 | P5.3 | R15 | Metrics for accuracy, break rate, false certainty, malformed responses, latency, token usage, CPU/RAM, failure investigation, and runtime estimate are derived from preserved raw evidence with null semantics. |
| P5 | P5.4 | R15 | State, decision register, protocol, and development log record the proposal and approval status; no protocol freeze, P6, deployment, or push occurs. |
| P6 | P6.1 | R16 | Preserve the P5 model settings and baseline prompt. Reject the wrong endpoint or model digest, altered manifest bytes, and absent approval before inference. |
| P6 | P6.2 | R16 | Reproduce the same discovery-only pools for paired arms, with independent consumption, deterministic visible mutations, deduplication and group separation. |
| P6 | P6.3 | R16 | Verify physical attempt parity, bounded retries, incremental journal replay, interruption and RAM safety, and distinct reasoning, parse and infrastructure metrics. Mark incomplete runs partial. |
| P6 | P6.4 | R16 | Reverify the original P5 archive offline, preserve and invalidate the historical P6 partial launch, and leave the revised protocol awaiting explicit approval. |
| P7 | P7.1 | R02 R06 R07 R17 | Require a verified discovery failure with matching raw evidence and regenerate its scored prompt and Z3 queries. Check every scored reduction with Z3 and isolate held-out records. |
| P7 | P7.2 | R08 R12 R17 | Support all four failure predicates and three reduction strategies. Charge physical retries, distinguish unscored outcomes, and leave one-minimality unproven when evidence is incomplete. |
| P7 | P7.3 | R04 R14 R17 | Record candidate decisions, counts and exact-value diffs. Export a credential-safe envelope with illustrative provenance for mock runs. Update the phase records. |
| P8 | P8.1 | R02 R07 R18 | Bind archived correction evidence strictly to exact case ID, policy hash, prompt hash, oracle verdict, model identity, and allowed provenance. Preserve frozen baseline prompt `backend-scored-v1.0`. |
| P8 | P8.2 | R02 R13 R18 | Require frozen guidance SHA-256 verification and fail closed (before any solver or model call) whenever any critical leakage check fails or discovery/held-out splits overlap. |
| P9 | P9.1 | R06 R08 R19 | Reject duplicate/missing/blank fields in either fairness profile, assert rendered paired prompts differ strictly in the approved attribute line, and enforce solver and target-model budgets across generation and evaluation. Verify controlled contrasts for synthetic names, explicit gender labels, writing style, grammar and information order. |
| P9 | P9.2 | R12 R19 | Suppress pooled McNemar p-values when base cases repeat or multiple attributes are pooled; apply Holm–Bonferroni correction to eligible per-attribute tests; preserve Wilson CI and zero-denominator null semantics. |
| P10 | P10.1 | R03 R04 R08 R20 | Isolate P10 FastAPI code inside `faultline_backend.api` so top-level `*.py` SHA-256 hashes match P6 checkpoint `8d044b7` byte-for-byte. Reject empty/invalid experiment configs (`422`), missing correction sources (`404`), and mismatched model IDs (`422`). |
| P10 | P10.2 | R03 R04 R20 | Execute requested experiments sequentially with cooperative cancellation, execute requested minimization/correction/fairness operations instead of returning cached/empty stubs, and report honest `503` when no inference adapter is attached. |
| P11 | P11.1 | R12 R21 | Require explicit non-persisted `LIVE_BACKEND` activation, enable Minimizer/Correction/Fairness live submissions only when connected to a provider, prevent automatic demo fallback on failure, and verify end-to-end against `--mock-e2e`. |

## P1 Acceptance Status (Complete)

All P1 checks pass. Evidence from the completed P1 foundation and `backend/.venv/Scripts/python.exe -m pytest backend` (166 passed at P1 close; 201 after P2; 255 after P3, Python 3.11.9, Windows x64 CPU):
- **P1.1 (pass)**: synthetic policy templates and reference cases exist with schema validation in `backend/src/faultline_backend/templates.py` and `validation.py`; exports match frontend fixtures. `lockbox.py` separates `DiscoveryCorpus` and `HeldOutLockbox`, rejects held-out records in prompt, guidance, and training projections, omits reference expectations and source labels from prompt input, and raises `RecordNotFoundError` instead of substituting records. The service returns `404` for an unknown explicit policy ID. Covered by `test_lockbox.py`, `test_service.py`, `test_templates.py`, and `test_validation.py`.
- **P1.2 (pass)**: `backend/run_service.py` starts the local FastAPI service on Windows x64 CPU with default loopback `127.0.0.1:8000`. `config.py` defaults to `local_sequential` inference and enforces `max_concurrency=1`. At P1 close `/health` returned `degraded` with `z3Available: false` and `ollamaAvailable: false`; after P2 it returns `degraded` with `z3Available: true` and `ollamaAvailable: false`. No Docker is required. A real uvicorn startup test passes in `test_service.py`; config checks are in `test_config_secrets.py`.
- **P1.3 (pass)**: `config.py` reads settings and secrets only from server-side environment variables, never `.env` files, and stores provider secrets as `SecretStr`. `redaction.py` and response middleware remove credential-like keys, replace configured secret values with `[REDACTED]`, preserve `credentialsExcluded: true` on exports, and never expose secret values in `/health` or public configuration. Covered by `test_config_secrets.py` and `test_service.py`.
- **P1.4 (pass)**: `arena.py` implements the documented `ArenaPolicySnapshot` and `ArenaRecord` contract with frozen models, semantic hash and structure verification, forbidden-term guards against LM Arena/LMSYS/Chatbot Arena/scraped data, and the `faultline_arena_snapshot` export envelope with `credentialsExcluded: true`. The contract is documented in `docs/ADAPTIVE_MINIMIZER_SCHEMA.md` and `docs/EXPERIMENT_PROTOCOL.md`. Covered by `test_arena.py`.

## P2 Acceptance Status (Complete)

All P2 checks pass. Evidence from `backend/.venv/Scripts/python.exe -m pytest backend` (201 passed at P2 close; 255 after P3, Python 3.11.9, Windows x64 CPU, exact pins including `z3-solver==5.5.0.0`):
- **P2.1 (pass)**: `oracle.py` translates the policy DSL, declared field domains, and applicant assertions into exact Z3 expressions. Decimal fields use per-field integer scaling; no binary floating-point conversion is used. Both Query A (`Facts ∧ Domain ∧ Policy`) and Query B (`Facts ∧ Domain ∧ ¬Policy`) are solved, and only the SAT/UNSAT matrix assigns `ELIGIBLE`, `NOT_ELIGIBLE`, `UNDETERMINABLE`, or `CONTRADICTORY`. `UNKNOWN`, solver timeout, and execution errors return separate `unknown`, `timeout`, and `error` statuses with no formal verdict. Witnesses, unsat cores, and reproducible SMT-LIB `solverExpression` queries are extracted. `events.py` defines distinct event types for `SOLVER_UNKNOWN`, `CANDIDATE_REJECTED`, `TRANSPORT_ERROR`, `PARSE_ERROR`, `WRONG_VALID_DECISION`, plus timeout and execution error, and prevents non-verdict events from carrying a formal verdict. Covered by `test_oracle.py`, `test_oracle_api.py`, and `test_budget.py` (event mapping).
- **P2.2 (pass)**: `prompts.py` builds deterministic scored prompts from template `backend-scored-v1.0` using only discovery `PromptCaseInput` or discovery records projected through `project_prompt_case`. Held-out lockbox records raise `LockboxIsolationError`. `test_prompts.py` confirms identical output for repeated calls, rejects lockbox records, and confirms reference expectations, source labels, and Z3 witness fields never appear in target prompts or change them.
- **P2.3 (pass)**: `budget.py` provides `AttemptBudget`, which charges every physical target attempt and the one allowed transport retry per case to the same target-call budget, refuses charges before a physical attempt when budget is exhausted, blocks a second transport retry, and keeps auxiliary calls, solver invocations, and generated cases separate. Covered by `test_budget.py`.

The new `POST /oracle/verify` endpoint uses the existing `OracleVerifyRequest`/`OracleVerifyResponse` frontend contract. Invalid requests return `422`; valid requests return HTTP `200` with `verdict`, `timeout`, `unknown`, or `error` status. Response redaction still removes configured secrets. `/health` reports `z3Available: true` and `ollamaAvailable: false` with `degraded` status.

## P3 Acceptance Status (Complete)

All P3 checks pass. Evidence from `backend/.venv/Scripts/python.exe -m pytest backend` (255 passed, Python 3.11.9, Windows x64 CPU, exact pins including `z3-solver==5.5.0.0`) plus the frontend regression checks:
- **P3.1 (pass)**: `evidence.py` provides an append-only `ProspectiveChangeLog` that rejects duplicate IDs and validates required changes were recorded before an affected experiment started; late, missing, or unrelated changes raise `ProspectiveChangeError`. `RawEvidenceRecord` preserves prompts, raw model responses, solver query statuses/results, witnesses, unsat cores, formal verdicts, and timestamps; non-verdict statuses cannot carry a formal verdict. `EvidenceStore` is append-only with explicit `EvidenceNotFoundError`, and `derive_metrics_from_raw_evidence` / `recompute_metrics` derive counts only from raw records. Covered by `test_p3_evidence_protocol.py`.
- **P3.2 (pass)**: `protocol.py` keeps `exact_model_ids`, `benchmark_size`, and `frozen_at_iso` null while pending. `ProposedThreshold` and the record's illustrative data label require explicit `proposed`/`illustrative` labels. `freeze_after_pilot` rejects pre-pilot freeze and non-exact model identifiers, duplicate models, invalid sizes, and timestamps without offsets; full freeze after pilot completion records exact models and benchmark size. Covered by `test_p3_evidence_protocol.py`.
- **P3.3 (pass)**: `providers.py` allows loopback Ollama endpoints (`127.0.0.1`, `localhost`, `::1`) without extra approval. Remote Ollama endpoints require a matching recorded approval for the exact provider and host; an endpoint mislabelled local is treated as remote. Free API providers require a specific recorded approval for the provider (and host when recorded). Paid services are rejected even when an approval record is supplied. `BackendSettings` derives a remote approval record only from the recorded env flag and exposes an access decision. Covered by `test_p3_evidence_protocol.py`.

P3 also implements seeded synthetic applicant generation and all 14 mutation categories, structural validation with the policy engine, Z3 oracle verification, canonical deduplication, mutation lineage, deterministic failure signatures and manifests, generated/rejected/verified/unscored separation, and discovery/held-out lockbox isolation. Tests are in `test_p3_mutations.py`, `test_p3_dataset.py`, and `test_p3_evidence_protocol.py`.

## P4 Acceptance Status (Complete)

All P4 checks pass. Evidence from `backend/.venv/Scripts/python.exe -m pytest backend` (307 collected: 305 passed and 2 opt-in live tests skipped by default; 2/2 live passed with `FAULTLINE_ENABLE_LIVE_OLLAMA_TESTS=true`; Python 3.11.9, Windows x64 CPU, exact pins including `z3-solver==5.5.0.0` and `httpx==0.29.0`) plus fresh-venv verification from `backend/requirements-dev.txt` (305 passed, 2 skipped) and frontend regression checks:
- **P4.1 (pass)**: Runtime contract validation exists in `ollama_adapter.py` (`parse_ollama_tags_payload`, `parse_ollama_generate_payload`, strict `OllamaInferenceSettings`/`OllamaModelInfo`/`OllamaCallResult` validation) and in strict response parsing (`response_parsing.py`). Invalid provider payloads raise `ProviderContractError`, `OllamaDiscoveryError`, or return distinct transport statuses; invalid model output raises `ModelResponseParseError`. Missing or unavailable measurements stay `null`, not `0` or `"unknown"`: omitted tag fields, missing Ollama token counts/total duration, skipped model calls under solver uncertainty, unmeasured retry paths, unavailable model identity fields, and a zero-denominator `decision_accuracy_rate` are all `null`. Covered by `test_p4_ollama_adapter.py` and `test_p4_evaluation.py`.
- **P4.2 (pass)**: Formal verdicts and execution outcomes remain separate in storage and API-facing models. `CaseEvaluation` keeps Z3 `formal_verdict` separate from `model_verdict`, parsing status, evaluation outcome, reasoning failure class, and `outcome_event_type`; `RawEvidenceRecord` enforces the same separation and rejects parsed model verdicts on unparsed responses or formal verdicts on non-verdict oracle statuses. Non-verdict outcome events (`CORRECT_DECISION`, `FALSE_CERTAINTY`, `MODEL_TIMEOUT`, and P2 event types) never carry a formal verdict. Outcomes distinguish correct decisions, wrong valid decisions, false certainty, malformed responses, transport errors, model timeouts, and solver uncertainty. `PopulationScorecard` binds to one `EvaluationPopulation` (`correction_cohort` or `held_out_transfer`), rejects cross-population records, and computes separate counts, denominators, and rates. Covered by `test_p4_evaluation.py` and `test_p4_ollama_adapter.py`.
- **P4.3 (pass)**: `docs/STATE.md`, `docs/DECISIONS.md` (D29–D32), and `DEVELOPMENT_LOG.md` record the current P4 evidence; `REQUIREMENTS.md`, `ROADMAP.md`, `ACCEPTANCE_CRITERIA.md`, `ARCHITECTURE.md`, `HANDOVER.md`, `SECURITY.md`, `EXPERIMENT_PROTOCOL.md`, `backend/README.md`, `README.md`, `AGENTS.md`, and `.env.example` are updated. `python scripts/check_docs.py` passes.

The P4 adapter is library-only; no HTTP inference endpoint was added. `GET /health` still reports `ollamaAvailable: false` with `degraded` status because the HTTP service exposes no model call. One opt-in live local run discovered `llama3.2:3b` and scored `ref-basic-eligible` as `correct` (`ELIGIBLE`) with one attempt and 17,678 ms latency. Mocked tests are in `test_p4_ollama_adapter.py` and `test_p4_evaluation.py`; opt-in live tests are in `test_p4_live_ollama.py`. No protocol was frozen.

## P5 Acceptance Status (Complete — live pilot run; final settings approved)

P5 implementation, mocked tests, and the approved live pilot are complete. Evidence from `backend/.venv/Scripts/python.exe -m pytest backend -o addopts="" -q` (314 collected: 312 passed, 2 opt-in live skipped by default; Python 3.11.9, Windows x64 CPU):
- **P5.1 (prepared; plan verified)**: `pilot.py` `PilotConfig` forces the discovery partition, rejects held-out, remote, and underbudgeted settings, and builds a deterministic plan with seed 2, pool 96, 24 Z3-verified cases (6 per Z3 verdict), and all 10 configured mutation categories. `assert_plan_held_out_isolated` re-checks the plan. Covered by `test_p5_pilot.py`.
- **P5.2 (approved pilot complete)**: `run_pilot()` blocks without `FAULTLINE_PILOT_APPROVED=true` or `approved=True`, pins exact model ID and digest before any model call, freezes settings in `PilotConfig`, and budgets 48 target attempts and 24 solver invocations. Mocked execution preserves 24 raw evidence records, exact model identity, settings, attempts, and budget counters. The completed pilot is preserved in its original local artifact.
- **P5.3 (prepared; mocked metrics verified)**: `derive_pilot_metrics()` derives accuracy, break rate, false certainty, malformed responses, latency, token counts, and outcome counts from raw evidence; `ResourceSampler` and `SystemResourceProbe` measure system CPU/RAM with null fallbacks; `investigate_pilot_failures()` groups model failures; `estimate_full_experiment_runtime()` extrapolates from measured pilot latency. Covered by `test_p5_pilot.py`.
- **P5.4 (pass)**: `STATE.md`, `DECISIONS.md` (D33, D34), `EXPERIMENT_PROTOCOL.md`, `ROADMAP.md`, `REQUIREMENTS.md`, `HANDOVER.md`, `ARCHITECTURE.md`, `SECURITY.md`, `backend/README.md`, `README.md`, `AGENTS.md`, `.env.example`, and `DEVELOPMENT_LOG.md` record the pilot, its measured results, and the approved final settings. `python scripts/check_docs.py` passes. No protocol freeze occurred.

## P6 acceptance status

P6.1–P6.4 are exercised by offline regression checks. The authorized comparison completed 240 of 240 attempts, with 40 physical attempts per seed and arm and all reservations matched. The earlier invalidated launch is excluded. See the [final evidence reconciliation](P6_RESULTS.md).

## P7 offline acceptance

P7.1–P7.3 apply to the [failure minimizer contract](ADAPTIVE_MINIMIZER_SCHEMA.md#p7-offline-execution). Mocked tests exercise all predicate and strategy combinations, source and lockbox rejection, retry caps, separate unscored outcomes, diffs, trace counts, and illustrative export provenance. Local regression tests also use verified P6 discovery failures from the preserved journals. Backend correction and transfer and the provisional minimizer HTTP routes remain future work.

The [P7 live batch](P7_LIVE_RESULTS.md) completed all nine approved jobs after fresh loaded RAM qualification. The run used exact-mismatch delta debugging and reconciled every physical request within the manifest budget against its approved Z3 semantics. Live one-minimality remains unverified.

## Frontend Acceptance (Complete — regression checks repeated after P2)


The frontend F0–F12 acceptance evidence is recorded in `STATE.md`, `DEVELOPMENT_LOG.md`, and `FRONTEND_QA_REPORT.md`. Current automated checks:
- Clean `npm ci` works without `--legacy-peer-deps`.
- `npm run build` succeeds.
- `npm run lint` (`tsc --noEmit`) reports 0 errors.
- `npm test` passes 124 tests.
- `python scripts/check_docs.py` passes.

## Unverified Checks

Playwright Chromium browser QA completed 15/15 tests with 36 screenshots. Interactive screen-reader walkthrough, Firefox/WebKit and physical-device tests, high-contrast/zoom checks, and human review of screenshots remain unverified. See `HANDOVER.md` for the full list.

## Independent integration acceptance status

The [final independent integration audit](INTEGRATION_FINAL_AUDIT.md) maps each P7 through P11 criterion to its result. The 51 established independent checks passed. The follow-up audit records remediation of the P8, P10 and P11 boundary issues and successful current-contract verification. Full P9 still lacks required contrasts and approved inferential criteria.

P9.2 retains the multiplicity requirement for a future authorized inferential design. The [experiment protocol](EXPERIMENT_PROTOCOL.md#6-populations-and-analyses) requires inferential outputs to remain unavailable pending approval. Descriptive grouping, null denominators and Wilson utility checks do not complete the inferential gate.

The project owner conditionally approved the [P9 descriptive-only scope](P9_DESCRIPTIVE_SCOPE_APPROVAL.md). The scoped technical gates use synthetic names, explicit gender labels and descriptive reporting. The organizer requirements check remains open. R19, P9.1 and P9.2 remain in force.
