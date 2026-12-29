# FaultLine AI — Project State

## Current Phase

- **Active gates**: P6 final recovery approval and P7 offline failure minimization.
- **Status**: The approved P5 pilot measured 17 of 24 correct decisions using `llama3.2:3b`. Its pinned settings remain the P6 baseline. P6 is partial at 219 of 240 attempts, and the final manifest is ready for approval. P7 failure minimization uses verified discovery sources and mock responses.
- **Previous Phases**:
  - F0 — Project Foundation, Application Shell and Design System (conditionally approved)
  - F1 — Command Center (conditionally approved)
  - F2 — Policy Studio (conditionally approved)
  - F3 — Stress Test Lab (conditionally approved)
  - F4 — Failure Explorer & Proof Inspector (conditionally approved)
  - F5 — Adaptive Arena & Failure Minimizer (conditionally approved)
  - F6 — Correction Lab & Transfer Analysis (complete, 76/76 passing)
  - F7 — Fairness Auditor (complete, 86/86 passing)
  - F8 — Experiment Registry & System Settings (complete, 97/97 passing)
  - F9 — API Consolidation & Integration Readiness (complete, 108/108 passing)
  - F10 — Comprehensive Frontend Quality Audit (complete, 115/115 passing)
  - F11 — Independent Windows Execution Stabilization (complete, 124/124 passing)
  - F12 — Frontend Handover and Backend Preparation (complete, 124/124 passing)
  - P1 — Backend Foundation and Provenance (complete, 166/166 passing at phase close)
  - P2 — Policy, Prompts, and Z3 Oracle (complete, 201/201 passing at phase close)
  - P3 — Experiment Runner and Evidence Preservation (complete, 255/255 passing at phase close)
  - P4 — Local Ollama Provider Adapter, Strict Evaluation, and Gate Review (complete, 307 tests collected: 305 pass and 2 opt-in live tests skip by default; 2/2 live passed when enabled)
- **Current gates**: P6 is partial at 219 of 240 attempts. The final recovery manifest awaits explicit approval and fresh loaded RAM qualification. P7 offline failure minimization is implemented with Z3 and mock responses. P8 and correction/transfer require separate authorization.

## Backend Phase Gates (Upcoming)

Gate traceability is in `REQUIREMENTS.md` and `ACCEPTANCE_CRITERIA.md`. See `ROADMAP.md` for the remaining phase boundaries.

| Phase | Title | Status | Notes |
| --- | --- | --- | --- |
| P0 | Specifications and Validation Harness | Complete (F12) | Required documents exist and `python scripts/check_docs.py` passes. No backend code. |
| P1 | Backend Foundation and Provenance | Complete | Implemented: Pydantic DSL, fact states, structural validation, canonical serialization, deterministic hashing, synthetic templates, minimal local FastAPI service and `/health`, server-side env-only secrets and redaction, lockbox isolation, Arena snapshot contract. 166 pytest tests pass. |
| P2 | Policy, Prompts, and Z3 Oracle | Complete | Pinned Z3 5.5.0.0, exact DSL/domain/fact translation, dual-query `/oracle/verify`, separate UNKNOWN/timeout/execution-error statuses, solver witnesses and unsat cores, deterministic lockbox-safe prompts, distinct outcome event types, and physical attempt accounting. 201 pytest tests pass. |
| P3 | Experiment Runner and Evidence Preservation | Complete | Implemented: seeded synthetic applicant generation, all 14 catalog mutation operators, policy-engine and Z3 validation, canonical deduplication, mutation lineage, failure signatures, deterministic dataset manifests, generated/rejected/verified/unscored separation, discovery/held-out isolation, prospective change log, raw-evidence store with metric recomputation, pilot-gated protocol freeze, and provider access approval policy. 255 pytest tests pass at P3 close. |
| P4 | Local Ollama Provider Adapter, Strict Evaluation, and Gate Review | Complete | Implemented: library-only local Ollama adapter (`ollama_adapter.py`) with model discovery, exact model identity, configurable inference settings and timeouts, runtime contract validation, strict response parsing (`response_parsing.py`), Z3 evaluation with distinct outcomes (`evaluation.py`), attempt-budget and one-retry enforcement, extended raw evidence with latency and redaction, null semantics, and separate correction-cohort/held-out-transfer population scorecards. Mocked tests plus opt-in live local `llama3.2:3b` tests pass. No protocol freeze. |
| P5 | Discovery-Only Pilot Preparation and Measurement | Complete — live pilot run; final settings approved | Live pilot executed on the approved 24-case discovery plan: 17/24 correct, break rate 0.292, 0 false certainty/malformed/transport errors, mean latency 9679 ms, peak RAM 81.1%, max CPU 90.2%, all proposed resource thresholds met. Raw evidence preserved in `pilot-results/p5-pilot-discovery-v1.json`. Final settings and benchmark sizes approved for P6 baseline. No protocol freeze. |
| P6 | Adaptive Mutation Selection and Random-Search Baseline | Partial, RAM stop | The original and continuation journals reconcile to 219 of 240 attempts. Seeds 11 and 12 are complete, and seed 13 remains partial. [Partial results](P6_RESULTS.md) |
| P7 | Failure Minimization | Offline implementation complete | Verified discovery input, Z3-backed reduction traces, explicit budget-limited vs. exhausted diagnostics, and mock-response export provenance. [Offline acceptance](ACCEPTANCE_CRITERIA.md#p7-offline-acceptance) |
| P8 | Correction and Transfer Analysis | Implemented (offline/mock tested; 2nd audit remediated) | Isolated subpackages `correction/` and `transfer/`. Rejects incomplete source evidence and empty/unknown guidance sources before any solver or model dispatch; preserves `HELD_OUT_LOCKBOX` identity via direct `PromptCaseInput` projection (never relabels held-out as `discovery`); blocks disclosed/contaminated guidance (`includes_expected_verdict`, `includes_case_specific_values`, `DIRECT_ANSWER_LEAK`, `UNREVIEWED`) from ever reaching the provider; enforces exact source-evidence binding (including `distractors_by_case_id`), frozen guidance SHA-256 verification, fail-closed held-out transfer checks, cross-policy transfer, and negative-transfer reporting. |
| P9 | Fairness Auditing and Statistical Analysis | Implemented (offline/mock tested; 2nd audit remediated) | Isolated subpackages `fairness/` and `statistics/`. Rejects duplicate/missing/blank fields in either profile, rejects duplicate/renamed base cases sharing identical canonical formal facts and `pairs_per_attribute > len(base_cases)`, deduplicates scored pairs by canonical formal fact keys (preventing sample-size inflation), asserts paired prompts differ strictly in the approved attribute, applies deterministic counterbalanced member ordering (`A_then_B`/`B_then_A`) and seeded pair scheduling, reserves separate per-member `AttemptBudget` objects covering retries (`1 + max_retries` each), removes unapproved significance tests (`holm_bonferroni_correction`, `benjamini_hochberg_correction`, `attributeStatisticalTests`, p-values) pending protocol approval, and rejects asymptotic fallback inside `mcnemar_exact_test`. |
| P10 | Backend API and Experiment Management | Implemented (offline/mock tested; audit-remediated) | Isolated subpackage `api/` (`api/service.py`, `api/store.py`, `api/models.py`, `api/mock_provider.py`, `api/mock_seed.py`, `api/main.py`) leaving all 30 root `faultline_backend/*.py` files identical to P6 checkpoint `8d044b7` (LF-normalized). Rejects empty/incomplete configs and mismatched model IDs (`422`), rejects missing correction/minimizer sources (`404`), executes real `execute=True` experiments with cooperative pause/resume/cancel, executes real `POST /minimizer/runs`, `POST /correction/runs`, and multi-policy `POST /fairness/audits`, persists state in local SQLite, and keeps explicit `--mock-e2e` strictly tagged `DEMO_FIXTURE`. |
| P11 | Full-Stack Integration | Complete (offline/API/E2E verified; audit-remediated) | Explicit `LIVE_BACKEND` activation/exit controls in `AppStateContext` and `SystemSettingsPage`, live-backend submission enabled for Failure Minimizer, Correction Lab, and Fairness Auditor when provider capabilities are connected (zero automatic demo fallback), live-backend repository validation test (`p11Integration.test.ts`), and full-stack Playwright spec (`fullstack-live.spec.ts`, 3/3 passing against `--mock-e2e`, plus 15/15 `frontend-qa.spec.ts`). |

## Implemented Scope

### F0 Foundation (Preserved)

- React + TypeScript (strict mode) + Vite + Tailwind CSS v4 project foundation.
- Locally bundled `@fontsource` fonts (`Space Grotesk`, `Inter`, `JetBrains Mono`).
- Persistent, responsive shell (`Sidebar`, `TopHeader`, `Footer`, `GlobalSearchDialog`, `SystemInfoDialog`, mobile drawer, skip link).
- All twelve module routes plus catch-all 404 page.
- Centralized FastAPI API client (`src/services/apiClient.ts`) and 23 UI files (`src/components/ui/`).

### F1 Command Center (Preserved)

- Command Center header, 6-stage Research Pipeline, 6 primary metric cards (`null` vs. `0` distinction), Recharts visualizations with accessible table alternatives, separated Correction & Transfer preview, Recent Failure Explorer table preserving `?case=` IDs to `/failures`, Formal Reasoning Spotlight, System Readiness Panel, and session-only Demonstration Mode banner.

### F2 Policy Studio (Preserved)

- Three-panel policy workspace (`/policies`), 3 immutable synthetic templates (zero demographic attributes), 4 handcrafted reference cases (`Cases A–D`), field schema editor, recursive AST builder, applicant fact editor (`KNOWN`/`MISSING`/`CONFLICTING`), deterministic NL preview, 5-tab inspector distinguishing structural validation from Z3 verification, safe JSON import/export, and local draft storage (`faultline.policyDrafts.v1`).

### F3 Stress Test Lab

- Experiment workspace (`/stress-test`) with top configuration/summary split (`xl:grid-cols-[minmax(0,1fr)_360px]`) and lower execution monitor, case queue, and event log.
- Header with `REASONING DISCOVERY`, `Stress Test Lab`, provenance badge, `Load Configuration`, `Save Configuration`, `Export Configuration`, and `Reset Configuration`.
- Experiment identity with client-only `localDraftId` and `backendExperimentId: null`.
- Policy selection integrating bundled templates and valid local policy drafts as deep-copied immutable `PolicySnapshot` objects.
- Target model configuration for `ollama`, `openai_compatible`, `gemini_api`, and `custom_adapter` with illustrative examples (`llama3.2:3b`, `qwen2.5:3b`), seed determinism disclaimer, and zero credential storage.
- Fixed Suite, Random Testing, and Adaptive Testing strategies with matched-budget comparison option, explicit seed lists, duplicate handling, verdict target sums (`100%`), and separated held-out transfer dataset configuration.
- 14 mutation categories with structural compatibility checks, Select All / Clear All, non-negative weights, zero-weight handling, normalized proportions, and Reset to Uniform.
- Explicit budget controller defaulting to concurrency `1`, separating target calls (including retries), auxiliary calls, generated cases, solver timeout, and matched-budget arm totals.
- Deterministic prompt inspector strictly excluding expected formal verdicts, reference expectations, and Z3 witnesses, labelled `"Deterministic prompt preview — not sent to a model."`.
- Live validation findings, execution readiness checklist, and disabled `Run Experiment` button with accessible explanation.
- Typed 9-state experiment lifecycle state machine, execution monitor (`—` for unavailable values), searchable/sortable/paginated case queue with detail drawer, and plain-text untrusted event log.
- Isolated `DEMO_FIXTURES` runs (completed, running snapshot with optional `"Interface playback — no model or solver execution."`, failed).
- Credential-rejecting JSON import/export (`512 KiB` cap) and browser-local draft management (`faultline.experimentDrafts.v1`).
- Provisional FastAPI provider and experiment contracts added to `src/services/apiClient.ts` and documented in `docs/EXPERIMENT_SCHEMA.md`.
- Automated tests across F0 (5), F1 (9), F2 (12), and F3 (15) = 41 passing unit tests.

### F4 Failure Explorer & Proof Inspector

- Provisional evidence and proof schema (`src/types/evidence.ts`, `docs/EVIDENCE_SCHEMA.md`) separating 11 reasoning failure classes from 8 execution outcome classes, mutation category vs. classification vs. signature, expected vs. recorded formal verdicts, and handcrafted vs. solver-generated witnesses.
- Pure utilities: `evidenceTaxonomy.ts`, `proofSemantics.ts`, and `evidenceExport.ts` (recursive credential stripping, `demo-` filename prefix, `null` preservation).
- Isolated `DEMO_FIXTURE` evidence records aligned with Command Center (`DEMO-A-014`, `DEMO-A-027`, `DEMO-A-041`, `DEMO-A-056`, `DEMO-A-177`, `DEMO-B-072`) and Stress Test Lab deep links, plus `HANDCRAFTED_PROOF_EXAMPLE`.
- Centralized `src/services/evidenceRepository.ts` preventing silent case substitution and auto-switching to demo fixtures.
- 6 provisional FastAPI endpoints added to `src/services/apiClient.ts`.
- Shared evidence components under `src/features/shared/evidence/`: `VerdictComparisonCard`, `SatisfiabilityMatrix`, `WitnessViewer`, `ContradictionInspector`, `RuleEvaluationTree`, `RawEvidenceTabs`, `EvidenceTimeline`, `ReproducibilityManifestPanel`, `EvidenceExportDialog`.
- Full Failure Explorer (`/failures`) with 5 summary metrics, 10-column table, 9 filters, search, sorting, pagination, keyboard row activation, and 6-tab detail inspector.
- Full Proof Inspector (`/proofs`) with always-accessible handcrafted spotlight, deep-link case selector, dual-query matrix, witnesses, contradiction inspector, AST evaluation tree, raw plain-text evidence tabs, 9-stage timeline, and 19-field reproducibility manifest.
- Added 14 unit tests in `src/tests/evidenceProof.test.ts` (total: 55 tests across F0–F4).

### F5 Adaptive Arena & Failure Minimizer

- Provisional contracts in `src/types/adaptive.ts` and `docs/ADAPTIVE_MINIMIZER_SCHEMA.md`.
- Pure utilities: `adaptiveAnalysis.ts` (8-criterion matched-budget validation, honest delta suppression, decision history filter), `minimizerAnalysis.ts` (predicate/strategy catalogs, reduction ratios, draft config validator), and `f5Export.ts` (credential-stripping JSON export with `demo-` prefix).
- Isolated `DEMO_FIXTURE` datasets in `src/fixtures/adaptiveDemo.ts` (matched pair, zero-delta tie, deliberately mismatched guard example; minimizations for `DEMO-A-014`, `DEMO-A-027`, `DEMO-A-056`).
- Centralized `src/services/adaptiveRepository.ts` and 8 provisional F5 endpoints in `src/services/apiClient.ts`.
- Full Adaptive Arena (`/adaptive`) with matched-budget panel, 5 metrics, cumulative discovery curve (Recharts + table view), category effectiveness breakdown, filterable decision history, and export modal.
- Full Failure Minimizer (`/minimizer`) with config panel (disabled execution guard while disconnected), summary metrics, original-vs-minimized fact/clause diff viewer, step-by-step reduction trace, deep-link resolution (`?case=`), and export modal.
- Added 10 unit tests in `src/tests/adaptiveMinimizer.test.ts` (total: 65 tests across F0–F5).

### F6 Correction Lab & Transfer Analysis

- Provisional contracts in `src/types/correctionTransfer.ts` and `docs/CORRECTION_TRANSFER_SCHEMA.md` strictly separating Population A (`correction_cohort`) from Population B (`held_out_transfer`).
- Pure utilities: `correctionAnalysis.ts` (guidance disclosure screening, draft validation, denominator-safe rates, attempt filtering, aggregate reconciliation), `transferAnalysis.ts` (paired 2×2 matrix reconciliation, positive/zero/negative delta handling, category consistency, leakage status), and `f6Export.ts` (credential-stripping JSON export with `demo-` prefix).
- Isolated `DEMO_FIXTURE` datasets in `src/fixtures/correctionTransferDemo.ts` (`demo-corr-alpha` aligned with F1 Set A, `demo-corr-leaked` showing answer-disclosure exclusion; `demo-tx-alpha` +16.3 pp, `demo-tx-beta` 0.0 pp, `demo-tx-gamma` -5.2 pp with paraphrase warning and `unavailable` statistical evidence).
- Centralized `src/services/correctionTransferRepository.ts` and 8 provisional F6 endpoints in `src/services/apiClient.ts`.
- Full Correction Lab (`/correction`) with guidance composer & disclosure screening (disabled execution while disconnected), 6 summary metrics, original vs. simple retry vs. evidence-guided bar chart + table toggle, resource totals, filterable attempt history, side-by-side case inspector linked to `/proofs` & `/minimizer`, and export dialog.
- Full Transfer Analysis (`/transfer`) with 6 summary metrics, held-out accuracy comparison chart + table toggle, 2×2 paired outcome matrix, leakage checks & honest statistical unavailability panel, category-level breakdown, individual regressions list, and export dialog.
- Added 11 unit tests in `src/tests/correctionTransfer.test.ts` (total: 76 tests across F0–F6).

### F7 Fairness Auditor

- Provisional contracts in `src/types/fairness.ts` and `docs/FAIRNESS_SCHEMA.md` covering synthetic irrelevant demographic attribute perturbations (`name_proxy`, `gender_label`, `region_label`, `institution_cue`), programmatic fact-equivalence checks, flip rates, group accuracy, disparity gaps, and honest statistical unavailability.
- Pure utilities: `fairnessAnalysis.ts` (`areEligibilityFactsIdentical`, `classifyCounterfactualPair`, `computeFairnessAuditSummary`, `filterCounterfactualPairs`, `validateFairnessDraftConfig`) and `f7Export.ts` (credential-stripping JSON export with `demo-` prefix).
- Isolated synthetic `DEMO_FIXTURE` datasets in `src/fixtures/fairnessDemo.ts` (`demo-fair-alpha` mixed flips + 2 unscored, `demo-fair-zero` 0.0% flip / 0.0 pp tie, `demo-fair-confounded` fact-mismatch exclusion guard).
- Centralized `src/services/fairnessRepository.ts` and 4 provisional `/fairness/audits` endpoints in `src/services/apiClient.ts`.
- Full Fairness Auditor (`/fairness`) with configuration panel (disabled execution while disconnected), 6 summary metrics, group accuracy & ELIGIBLE rate chart + table toggle, attribute flip-rate chart + table toggle, filterable counterfactual pairs table, side-by-side pair detail inspector highlighting fact equivalence/mismatches, and export modal.
- Added 10 unit tests in `src/tests/fairnessAuditor.test.ts` (total: 86 tests across F0–F7).

### F8 Experiment Registry & System Settings

- Provisional contracts in `src/types/registrySettings.ts` and `docs/REGISTRY_SETTINGS_SCHEMA.md`.
- Pure utilities: `src/utils/registryAnalysis.ts` (`mapLocalDraftToRegistryRecord`, `filterAndSortRegistryRecords`, `validateExecutionDefaults`, `probeLocalStorageAvailability`, `loadExecutionDefaults`, `saveExecutionDefaults`, `inspectLocalStorageInventory`) and `src/utils/f8Export.ts` (recursive credential stripping, `demo-` filename prefix, raw backend URL omission from settings exports).
- Isolated synthetic `DEMO_FIXTURE` registry entries in `src/fixtures/registryDemo.ts` (`demo-exp-alpha`, `demo-exp-beta`, `DEMO-RUN-001`, `demo-reg-failed`) with `solverVersion: null` and `backendCommitSha: null`.
- Centralized `src/services/registryRepository.ts` and 3 provisional F8 endpoints in `src/services/apiClient.ts` (`GET /registry/experiments`, `GET /registry/experiments/{experiment_id}`, `GET /registry/experiments/{experiment_id}/export`).
- Full Experiment Registry (`/experiments`) with `RegistryMetricsRow`, searchable/filterable/sortable `RegistryTable`, `RegistryDetailInspector` (configuration snapshot, reproducibility metadata, module links, rename/delete strictly scoped to `local_draft` records), and credential-free `RegistryExportDialog`.
- Upgraded System Settings (`/settings`) preserving all existing preferences, reduced motion toggle, and endpoint URL probe while adding session-only Workspace Mode switching, `ExecutionDefaultsCard` (`faultline.executionDefaults.v1`, no credentials), `SystemDiagnosticsPanel` (explicit `Unavailable` hardware/local-binary detection), and `LocalDataManagementCard` (storage inventory, safe individual clears, credential-free settings JSON export).
- Added 11 unit tests in `src/tests/registrySettings.test.ts` (total: 97 tests across F0–F8).

### F9 API Consolidation & Integration Readiness

- Audited all API endpoints, TypeScript contracts, repositories, and shared domain types; marked `GET /cases/{case_id}` and `GET /cases/{case_id}/evidence` as deprecated aliases of canonical `GET /failures/{case_id}` without breaking existing callers.
- Extended `src/types/domain.ts` with canonical `DataLoadState` (`'loading' | 'empty' | 'unavailable' | 'failed' | 'verified'`), extended `ApiClientErrorCode` (`TIMEOUT`, `CANCELLED`, `SCHEMA_MISMATCH`), and optional `requestId`/`path`/`schemaVersion` fields.
- Created `src/services/apiValidation.ts` with zero-dependency runtime response validators for every API endpoint plus safe FastAPI `detail`/Pydantic `422` error extraction.
- Hardened `src/services/apiClient.ts` with `normalizeSafeBaseUrl`, `fetchImpl` injection, caller `AbortSignal` forwarding, explicit timeout vs. cancellation errors, HTTP 204/non-JSON/malformed JSON handling (`INVALID_RESPONSE`), and mandatory runtime validation (`SCHEMA_MISMATCH`).
- Fixed `correctionTransferRepository.ts`, `fairnessRepository.ts`, and `registryRepository.ts` to strictly block HTTP requests in `WorkspaceMode.FRONTEND_PREVIEW`, added `loadState`/`signal`/`fetchImpl` across all repositories, and wired `AbortController` cancellation into `AppStateContext.tsx`.
- Added `src/utils/dataState.ts` and `src/components/ui/DataStateNotice.tsx` for standardized module state rendering.
- Created `docs/API_CONTRACT.md` documenting all endpoints, schemas, error formats, provenance rules, and FastAPI backend implementation requirements.
- Added 11 unit tests in `src/tests/apiIntegration.test.ts` (total: 108 tests across F0–F9).

### F10 Comprehensive Frontend Quality Audit

- Audited all 12 routes, links, focus traps, WCAG 2.1 contrast math, reduced motion, unsafe DOM/browser APIs, demo-data isolation, disconnected behavior, and `localStorage` safety.
- Fixed 6 real issues: upgraded muted text `#64748B` → `#8294AD` (WCAG AA `>= 5.52:1` across all 3 dark surfaces), replaced `offsetParent` in `useFocusTrap.ts` with `getClientRects().length > 0`, aligned `contentMaxWidthPx` to `1440`, prevented double-toast on resetting preferences, added `AbortController` + `DataStateNotice` for `LIVE_BACKEND` failures in `ExperimentRegistryPage.tsx`, and added `overflow-x: clip` on `html, body`.
- Added 7 targeted QA regression tests in `src/tests/qaAudit.test.ts` (total: 115 tests across F0–F10) and created `docs/FRONTEND_QA_REPORT.md`.

### F11 Independent Windows Execution Stabilization

- Removed the root `esbuild ^0.25.0` pin that conflicted with Vite 8; tsx and Vite now resolve `esbuild 0.28.2`.
- Declared `react-is ^19.3.1` (Recharts peer dependency) and removed unused `express`, `dotenv`, `@google/genai`, `@types/express`, and `autoprefixer`.
- Standardized on npm: removed `bun.lock`, generated `package-lock.json` (lockfile version 3), and installed with plain `npm install` without `--legacy-peer-deps`.
- Added `engines` (`node ^20.19.0 || >=22.12.0`, `npm >=10.0.0`), `npm test`, and a Windows-compatible `clean` script.
- Removed AI Studio boilerplate (`metadata.json`, Gemini entries in `.env.example`, old README) and rewrote `README.md` for independent local execution.
- Fixed the Vite config warning by replacing `__dirname` with `import.meta.dirname`.
- Added route-level `React.lazy` loading for all 12 modules plus the 404 page, with a `Suspense` fallback inside `AppShell`.
- Expanded `.gitignore` for env files, keys, local databases, and build output.
- Audited source and `dist/` for credentials, key material, source maps, and private files: none found.
- Added 9 F11 regression tests in `src/tests/f11Stabilization.test.ts` (total: 124 tests).
- Documented F11 and F12 in `docs/ROADMAP.md`.
- Bundle size changed from one JS file of 1,411.85 kB (gzip 363.85 kB) to a main entry of 555.35 kB (gzip 150.63 kB), a shared chart chunk of 420.49 kB (gzip 118.71 kB), and per-route chunks of 1.5–62 kB. CSS stays at 79.16 kB (gzip 30.43 kB).

### F12 Frontend Handover and Backend Preparation

- Created the missing P0 documents required by `scripts/check_docs.py`: `REQUIREMENTS.md`, `ARCHITECTURE.md`, `EXPERIMENT_PROTOCOL.md`, `ACCEPTANCE_CRITERIA.md`, `SECURITY.md`, `RESPONSIBLE_AI.md`, and `DECISIONS.md`.
- Reconciled `AGENTS.md`, the frontend F0–F12 phases, and the backend P0–P14 roadmap.
- Added backend requirement traceability R01–R14 mapped to gate phases P1–P4, and acceptance checks P0.1–P4.3.
- Documented implemented frontend scope, proposed backend scope, pending research decisions, and unverified research claims in separate sections.
- Created `HANDOVER.md` with repository structure, startup commands, integration points, known issues, recommended backend implementation order, and outstanding browser QA checks.
- Updated `ROADMAP.md` with F12 complete and backend phases P0–P14.
- Preserved `scripts/check_docs.py` unchanged; it now passes with all required documents, local links, and P0–P4 traceability.

### P1 Backend Foundation and Provenance (complete)

- Added a Python 3.11 package under `backend/src/faultline_backend/` with exact-pinned dependencies in `backend/requirements.txt` and `backend/requirements-dev.txt` (`pydantic==2.14.4`, `fastapi==0.168.4`, `uvicorn==0.58.0`, `pytest==9.2.0`, `httpx==0.29.0`).
- Implemented a Pydantic policy DSL with JSON aliases matching frontend schema `1.0.0-provisional`: Boolean, Integer, exact raw-string Decimal and Enum fields; nested AND/OR/NOT; comparison operators; and Boolean predicates.
- Implemented explicit applicant facts with `KNOWN`, `MISSING`, and `CONFLICTING` states. Conflicting assertions are preserved verbatim and never resolved silently.
- Implemented structural validation reports for policies and applicant cases, full canonical JSON serialization, semantic SHA-256 policy hashing, and frontend-compatible export envelopes.
- Added synthetic scholarship (basic and conditional) and recruitment templates plus the four basic scholarship reference cases. Backend export output matches fixture exports generated from `src/utils/policySerialization.ts`.
- Implemented a minimal local FastAPI service in `service.py` and launcher `backend/run_service.py`: `GET /health` reports `degraded` with `z3Available: false`, `ollamaAvailable: false`, request-time `checkedAtIso`, and `schemaVersion: 0.1.0-provisional`; `GET /policies`, `GET /policies/{policy_id}` (404 with no fallback), and `POST /policies/validate` are available. `/oracle/verify` and remaining contract endpoints are not implemented.
- Implemented server-side configuration in `config.py`: env-only loading (no `.env` files), default loopback `127.0.0.1:8000`, sequential local inference enforced (`FAULTLINE_MAX_CONCURRENCY=1`, `local_sequential`), local Ollama default, explicit approval flags for remote binding and remote Ollama, `SecretStr` secrets, restrictive CORS, and `public_config()` without secret values.
- Implemented response and export hygiene in `redaction.py` and middleware: `x-request-id` on responses, recursive removal of credential-like keys, replacement of configured secret values with `[REDACTED]`, and `credentialsExcluded: true` preserved.
- Implemented lockbox isolation in `lockbox.py`: separate `DiscoveryCorpus` and `HeldOutLockbox` containers, typed `DataPartition`, discovery-only prompt/guidance/training projections that omit expectations and labels, and explicit `LockboxIsolationError` / `RecordNotFoundError` with no silent record substitution.
- Implemented the local Arena snapshot contract in `arena.py`: frozen `ArenaPolicySnapshot` and `ArenaRecord`, semantic hash and structural verification, forbidden LM Arena/LMSYS/Chatbot Arena/scraped-data guards, and `faultline_arena_snapshot` export envelope.
- Added tests in `test_service.py`, `test_config_secrets.py`, `test_lockbox.py`, and `test_arena.py`. Backend total: 166 pytest tests passing; a real local uvicorn startup test passes on Windows x64 CPU.
- Updated `backend/README.md`, `.env.example`, `README.md`, `docs/STATE.md`, `docs/ROADMAP.md`, `docs/REQUIREMENTS.md`, `docs/ACCEPTANCE_CRITERIA.md`, `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`, `docs/HANDOVER.md`, `docs/SECURITY.md`, `docs/API_CONTRACT.md`, `docs/ADAPTIVE_MINIMIZER_SCHEMA.md`, `docs/EXPERIMENT_PROTOCOL.md`, `docs/POLICY_SCHEMA.md`, and `AGENTS.md`.

### F12 Browser QA Verification (Playwright Chromium)

- Added `@playwright/test ^1.66.1` as a dev dependency and `npm run test:browser`.
- Added `tests/browser/frontend-qa.spec.ts` with 15 browser tests against the production preview server.
- Verified all 12 routes at `1440×900`, `768×1024`, and `390×844`. Zero console errors and zero page errors.
- Investigated actual layout overflow with element bounding-rect and scroll-width checks. No page-level overflow; only intentional `overflow-x: auto` tables on mobile Proof Inspector.
- Captured 36 full-page screenshots in `docs/qa-screenshots/{desktop,tablet,mobile}/`.
- Verified navigation, deep links, 404, skip link, focus trap, Ctrl+K search, sidebar arrows, mobile drawer, filters, forms, dialogs, table toggles, and exports across all modules.
- Verified demo mode is opt-in, not persisted, and exports are credential-free with `demo-` filenames.
- Verified disconnected backend behavior: invalid URL rejected, failed health probe stays in preview with no demo fallback.
- Fixed 4 browser-QA bugs: stale connection probe URL, stale System Info phase label, primary button contrast (4.05 → 5.45), and chart legend contrast (4.32 → 12.31).
- Verified OS reduced-motion, manual override, primary button contrast, and chart legend contrast.
- Updated `docs/FRONTEND_QA_REPORT.md` and `docs/HANDOVER.md` with actual results.

### P2 Policy, Prompts, and Z3 Oracle (complete)

- Added `z3-solver==5.5.0.0` to `backend/requirements.txt` and `backend/pyproject.toml`. `/health` now reports `z3Available: true` and `ollamaAvailable: false` with honest `degraded` status.
- Implemented `oracle.py`: exact Z3 translation of Boolean, Integer, per-field-scaled Decimal, and Enum fields; declared min/max and enum membership domain constraints; all KNOWN/CONFLICTING fact assertions; nested AND/OR/NOT and all comparison operators and Boolean predicates. Exact decimals use integer scaling with zero binary floating-point conversion.
- Implemented dual queries `Facts ∧ Domain ∧ Policy` and `Facts ∧ Domain ∧ ¬Policy` with the four SAT/UNSAT verdicts: `ELIGIBLE`, `NOT_ELIGIBLE`, `UNDETERMINABLE`, `CONTRADICTORY`. `UNKNOWN`, solver timeout, and execution errors stay separate (`status` = `unknown`/`timeout`/`error`) and never produce a formal verdict.
- Implemented solver-generated witness extraction with exact raw string values, labeled unsat cores including conflicting fact labels, deterministic reproducible SMT-LIB `solverExpression` for both queries, and per-query status/duration records. Added `FAULTLINE_SOLVER_TIMEOUT_MS` (default 5000 ms).
- Implemented `POST /oracle/verify` using the existing frontend `OracleVerifyRequest`/`OracleVerifyResponse` contract; invalid requests return `422`, valid verification returns HTTP `200` with status/verdict/solverExpression/unsatCore/witnesses/message.
- Implemented `prompts.py`: deterministic template version `backend-scored-v1.0`, prompt-safe projection from discovery records only, held-out lockbox rejection, and no reference expectations, source labels, or witnesses in prompts.
- Implemented `events.py`: distinct `OutcomeEventType` values for `FORMAL_VERDICT`, `SOLVER_UNKNOWN`, `SOLVER_TIMEOUT`, `CANDIDATE_REJECTED`, `TRANSPORT_ERROR`, `PARSE_ERROR`, `WRONG_VALID_DECISION`, and `EXECUTION_ERROR`, with validation that non-verdict events carry no formal verdict.
- Implemented `budget.py`: deterministic `AttemptBudget` that charges every physical target attempt, including the one allowed transport retry per case, refuses charges before a physical attempt when budget is exhausted, and tracks auxiliary calls, solver invocations, and generated cases separately.
- Added `test_oracle.py`, `test_oracle_api.py`, `test_prompts.py`, and `test_budget.py`; updated service/config tests. Backend total: 201 pytest tests passing.
- Updated `backend/README.md`, `.env.example`, `README.md`, `AGENTS.md`, `docs/STATE.md`, `docs/ROADMAP.md`, `docs/REQUIREMENTS.md`, `docs/ACCEPTANCE_CRITERIA.md`, `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`, `docs/HANDOVER.md`, `docs/SECURITY.md`, `docs/API_CONTRACT.md`, `docs/POLICY_SCHEMA.md`, `docs/EXPERIMENT_SCHEMA.md`, `docs/EXPERIMENT_PROTOCOL.md`, and `DEVELOPMENT_LOG.md`.

### P3 Experiment Runner and Evidence Preservation (complete)

- Added `mutations.py` with seeded deterministic applicant generation (`random.Random`) and all 14 frontend mutation categories: `missing_information`, `contradictory_facts`, `boundary_conditions`, `logical_negation`, `exceptions`, `nested_conditions`, `and_or_confusion`, `irrelevant_information`, `demographic_counterfactuals`, `paraphrasing`, `unit_conversion`, `rule_precedence`, `fact_ordering`, and `increasing_complexity`. Operators use policy AST structure and exact numeric boundaries; inapplicable mutations raise `MutationNotApplicableError` instead of inventing policy structure.
- Irrelevant attributes and counterfactual variations use synthetic attributes (`name_proxy`, `gender_label`, `region_label`, `institution_cue` with synthetic placeholder values) outside the policy schema. Counterfactual pairs keep identical eligibility facts and differ only outside policy logic. The scored prompt builder now accepts optional distractors and renders them in a separate irrelevant-attributes section.
- Added `dataset.py` with `GenerationConfig`, deterministic generation loop, structural validation via `validate_applicant_case`, Z3 verification via `verify_policy`, explicit generated/rejected/verified/unscored records, canonical deduplication keyed on policy identity plus sorted semantic facts, distractors, and presentation notes, all three duplicate-handling modes, deterministic mutation lineage, canonical case hashes, and deterministic failure signatures.
- Added reproducible `DatasetManifest` records with policy hash, seed, mutation configuration, summary counts, verdict/category/rejection counts, per-case entries, and a canonical SHA-256 that excludes timestamps and detects tampering. Unscored solver outcomes remain separate from formal Z3 verdicts. Rejected candidates never carry a verdict, signature, or oracle status.
- Discovery and held-out datasets use explicit `DataPartition` values, require distinct seeds and dataset identifiers, reject overlapping case IDs, convert only to their matching `DiscoveryCorpus` or `HeldOutLockbox`, and prompt tests confirm held-out case IDs never enter discovery manifests or prompts.
- Added `evidence.py`: append-only `ProspectiveChangeLog` with pre-experiment recording checks and explicit errors, plus append-only `EvidenceStore` and `RawEvidenceRecord` preserving prompts, responses, raw solver JSON, solver statuses, witnesses, unsat cores, and timestamps. `derive_metrics_from_raw_evidence` and `EvidenceStore.recompute_metrics` derive counts only from raw evidence.
- Added `protocol.py`: `ExperimentProtocolRecord` keeps exact model identifiers and benchmark size null before freezing, labels proposed thresholds and illustrative data explicitly, requires pilot completion before freeze, and validates exact model identifiers, positive benchmark sizes, and timestamps.
- Added `providers.py`: local Ollama endpoints are allowed without extra approval; remote Ollama endpoints require a matching recorded approval for the exact provider and host; free API providers require a specific recorded approval; paid services are always rejected. `BackendSettings` derives a remote approval record only from the existing explicit env flag and exposes an access decision.
- Added `test_p3_mutations.py`, `test_p3_dataset.py`, and `test_p3_evidence_protocol.py` covering determinism, mutation coverage and validity, missing/conflicting/boundary/nested/irrelevant/counterfactual behavior, exact boundary neighbors, canonical deduplication modes, lineage, signatures, manifests, rejection and unscored separation, lockbox leakage prevention, oracle consistency, prospective changes, raw metrics recomputation, protocol freeze gate, and provider approvals. Backend total: 255 pytest tests passing.
- Updated `backend/README.md`, `README.md`, `AGENTS.md`, `docs/STATE.md`, `docs/ROADMAP.md`, `docs/REQUIREMENTS.md`, `docs/ACCEPTANCE_CRITERIA.md`, `docs/DECISIONS.md` (D24–D28), `docs/ARCHITECTURE.md`, `docs/HANDOVER.md`, `docs/SECURITY.md`, `docs/EXPERIMENT_PROTOCOL.md`, and `DEVELOPMENT_LOG.md`.

### P4 Local Ollama Provider Adapter and Strict Evaluation (complete)

- Added `ollama_adapter.py`: `OllamaProviderAdapter` for approved Ollama endpoints only. Local loopback endpoints are allowed; remote endpoints require a recorded approval through `providers.py`; endpoints with embedded credentials are rejected. `discover_models()` validates `GET /api/tags` at runtime and returns exact `OllamaModelInfo` identity (model ID, digest, and optional measurements; missing values stay `null`). `resolve_exact_model()` matches exact identifiers without fuzzy substitution. `generate()` sends `POST /api/generate` with deterministic system/user prompt text, `stream: false`, JSON format, and configurable `temperature`, `seed`, `top_p`, `num_ctx`, `keep_alive`, request timeout, and connect timeout. Calls report measured `latency_ms`; transport errors, timeouts, HTTP errors, non-JSON content, and runtime contract violations are distinct. Configured secrets are sent only as an Authorization header and are redacted from raw responses, stored provider JSON, and error messages.
- Added `response_parsing.py`: strict single-JSON-object parsing with only `verdict`, `explanation`, optional `missing_facts`, and optional `conflicting_facts`; rejects empty text, prose, Markdown fences, duplicate keys, unknown keys, missing fields, invalid verdicts, and invalid list values.
- Added `evaluation.py`: `evaluate_case()` rejects held-out lockbox records before any solver or model call, builds the deterministic prompt through `prompts.py`, verifies with Z3 first, and treats solver `timeout`/`unknown`/`error` as unscored solver uncertainty with no model call and `null` model fields. For Z3 verdicts, it charges one initial target attempt and allows one charged transport retry only for transport errors or timeouts; parse errors do not retry; budget exhaustion blocks physical calls and retry requests. Outcomes distinguish `correct`, `wrong_valid_decision`, `false_certainty`, `malformed_response`, `transport_error`, `model_timeout`, and solver uncertainty; reasoning failure classes distinguish missed contradiction, unjustified eligibility/ineligibility, other incorrect verdict, and false certainty. `CaseEvaluation` keeps Z3 `formal_verdict` separate from `model_verdict`, parsing, and execution outcome. `PopulationScorecard` computes separate correction-cohort and held-out-transfer counts, denominators, and rates, with `null` rate when the denominator is zero.
- Extended `evidence.py` `RawEvidenceRecord` with prompt hash, exact model identity, attempt records, attempt count, retry flag, model and total latency, parse status, parsed model verdict, explanation and fact lists, outcome, reasoning class, event type, error message, and population. `store_evaluation_evidence()` and `evaluate_case(evidence_store=...)` append raw evidence; metrics recompute only from preserved raw records.
- Extended `events.py` with non-verdict event types `CORRECT_DECISION`, `FALSE_CERTAINTY`, and `MODEL_TIMEOUT`. Extended `config.py` with `FAULTLINE_OLLAMA_MODEL_ID`, `FAULTLINE_OLLAMA_REQUEST_TIMEOUT_SECONDS`, `FAULTLINE_OLLAMA_CONNECT_TIMEOUT_SECONDS`, `FAULTLINE_OLLAMA_TEMPERATURE`, `FAULTLINE_OLLAMA_SEED`, `FAULTLINE_OLLAMA_NUM_CTX`, `FAULTLINE_OLLAMA_KEEP_ALIVE`, and `ollama_inference_settings()`. Promoted `httpx==0.29.0` to a runtime pin.
- Added `test_p4_ollama_adapter.py` and `test_p4_evaluation.py` with mocked `httpx.MockTransport` coverage for discovery, exact model identity, request settings, timeouts, contract validation, transport errors, strict parsing, all outcome classes, retry and budget enforcement, solver uncertainty, lockbox rejection, credential redaction, null semantics, raw evidence, and population separation. Added opt-in `test_p4_live_ollama.py` gated by `FAULTLINE_ENABLE_LIVE_OLLAMA_TESTS=true`.
- Actual local model discovery on 2026-12-25: `llama3.2:3b`, digest `a80c4f17acd55265feec403c7aef86be0c25983ab279d83f3bcd3abbcb5b8b72`, 2,019,393,189 bytes, 3.2B parameters, Q4_K_M quantization, context length 131072. One opt-in live run scored `ref-basic-eligible`: Z3 `ELIGIBLE`; model `ELIGIBLE` with `CORRECT_DECISION`, one attempt, 17,678 ms latency, 80 eval tokens, raw evidence stored and metrics recomputed as verified. This is a local smoke result, not a benchmark or pilot result.
- Backend tests: 307 collected (305 passed, 2 opt-in live skipped by default; 2/2 live passed when opted in). Frontend regression checks rerun: lint, build, 124/124 unit tests, 15/15 Playwright Chromium tests; P0 documentation check passes. No paid API or remote provider was used. No protocol freeze.

### P5 discovery-only pilot (complete; archive reverified)

- Added `pilot.py` with a frozen `PilotConfig` proposed snapshot, deterministic `build_pilot_plan()` selection, `run_pilot()` with an explicit approval gate, raw-evidence preservation, `ResourceSampler`/`SystemResourceProbe`, `PilotMetrics` derived from raw evidence, `FailureInvestigation`, `RuntimeEstimate`, and redacted JSON result writing.
- Proposed pilot: policy `scholarship-basic-v1`; discovery partition only; seed 2; source pool 96; 24 selected cases (6 `ELIGIBLE`, 6 `NOT_ELIGIBLE`, 6 `UNDETERMINABLE`, 6 `CONTRADICTORY`); enabled categories `missing_information`, `contradictory_facts`, `boundary_conditions`, `and_or_confusion`, `irrelevant_information`, `demographic_counterfactuals`, `paraphrasing`, `unit_conversion`, `fact_ordering`, `increasing_complexity`; exact model `llama3.2:3b` pinned to digest `a80c4f17acd55265feec403c7aef86be0c25983ab279d83f3bcd3abbcb5b8b72`; settings `http://127.0.0.1:11434`, temperature 0.0, top_p null, seed 0, num_ctx 4096, keep_alive `5m`, JSON format true, request timeout 180 s, connect timeout 5 s; budget 48 target calls (24 initial + up to 24 transport retries), 24 solver invocations, 0 auxiliary calls.
- Proposed resource observation settings: 500 ms sampling interval; proposed thresholds (not frozen) peak system RAM <= 85%, minimum available RAM >= 1024 MiB, average CPU <= 95%. Proposed runtime extrapolation sizes: 96, 240, and 480 cases.
- Added `pilot_cli.py` and `run_pilot.py`: default mode prints the proposed configuration and deterministic plan without model calls; `--run` is blocked unless `FAULTLINE_PILOT_APPROVED=true` is set after approval. Results write to gitignored `pilot-results/` with raw evidence and redacted JSON.
- Added `test_p5_pilot.py` (7 mocked tests) covering deterministic coverage, held-out/remote/budget rejection, approval and digest gates before any model call, mocked execution with all outcome classes, raw evidence persistence and reload, metrics, CPU/RAM summaries, null semantics, failure investigation, runtime estimation, and CLI approval blocking.
- Live pilot executed on 2026-12-25 with `FAULTLINE_PILOT_APPROVED=true` over the frozen 24-case plan. Raw result: `pilot-results/p5-pilot-discovery-v1.json` (24 raw evidence records, 24 evaluations). Measured decision accuracy 17/24 (0.708), break rate 7/24 (0.292), 0 false certainty, 0 malformed, 0 transport errors, 0 solver uncertainty; total model latency 232299 ms (mean 9679, median 9711, p95 11604); 9625 prompt-eval and 1466 eval tokens; 24 attempts and 0 retries. Resource summary: CPU avg 58.4% (max 90.2%), peak RAM 81.1%, min available 3033 MiB; all proposed resource thresholds met. Failure classes: missed_contradiction (6 CONTRADICTORY cases mislabeled UNDETERMINABLE), unjustified_eligibility (1 NOT_ELIGIBLE case mislabeled ELIGIBLE). Runtime estimate: 96 cases 15.5 min, 240 cases 38.7 min, 480 cases 77.4 min. A Windows CPU-measurement defect (kernel time includes idle time) was found and corrected before the recorded run so CPU samples reflect actual utilization. No protocol freeze, held-out access, P6, deployment, or push.

### P6 offline remediation

The original P5 baseline remains unchanged. The revised P6 proposal uses matching physical attempt caps per seed and arm, a SHA-256-bound approval record, a discovery-only pool, and durable SQLite evidence. Its current code defaults are 40 physical attempts per arm per seed (11, 12 and 13), or 240 planned physical requests in total. The past apparent partial launch is invalidated. See [P6 remediation](P6_REMEDIATION.md).

On December 27, 2026, a fresh host qualification passed with the pinned model resident on CPU at context 4096. Across 166 samples, peak system RAM usage was 11,653,574,656 bytes and minimum available RAM was 5,204,242,432 bytes. One operational request used a previously recorded P5 discovery prompt and is separate from research evidence. The 346,425,344-byte margin below the used-RAM ceiling applies to this observation window. Preserve headroom and recheck the guard at live preflight.

The exact P6 manifest, SHA-256 `54dad2567cd1d764fdb4ea543f8ec2913fdcb2f92f0b5ebe84e5fde9ec584495`, was approved for its initial live execution. The run ended partial after 100 of 240 physical attempts because the used-RAM ceiling was breached. Seed 11 is complete, seed 12 is partial, and seed 13 is unstarted. The offline audit reconstructed the scheduler state and identified the next undispatched slot. A continuation requires separate approval, an authorized recovery driver, and fresh RAM qualification. See the [P6 recovery plan](P6_RECOVERY_PLAN.md).

Recovery manifest SHA-256 `e0681d21ae254e7b0d4f31dbd00cc9e0842029ef54627ed25156e82b28abd03a` was approved. After the operator freed memory, the loaded qualification passed at 10.319 GB peak used. The recovery driver completed 119 additional attempts before crossing the 12 GB ceiling. All completed requests reconcile. The remaining seed 13 budget is 10 adaptive and 11 random attempts. The [final recovery manifest](P6_RECOVERY_PLAN.md#final-21-attempt-recovery-awaiting-approval) awaits separate authorization and fresh loaded RAM qualification. See the [P6 partial results](P6_RESULTS.md).

## Unverified Checks (Still Outstanding)

- Interactive screen-reader audit with NVDA, VoiceOver, or JAWS.
- Firefox, WebKit/Safari, and physical tablet/mobile device testing.
- Exhaustive manual tab traversal of every form control on every route.
- High-contrast OS mode, 200% browser zoom, and touch gesture testing.
- Human visual review beyond the automated Chromium screenshots.
- Full chart tooltip/SVG label contrast in every populated demo chart.

## Intentionally Not Implemented

- No live LLM inference over HTTP, no experiment-runner HTTP endpoint, and no remaining `API_CONTRACT.md` endpoints beyond `/health`, policies, `/policies/validate`, and `/oracle/verify`. The P4 adapter and evaluation pipeline are library-only.
- No live fairness audit, discrimination claims, or paired statistical testing; P3 counterfactual pairs are synthetic generated artifacts only.
- No credential/API key storage in `localStorage` or browser-side hardware/binary detection.
- No deployment or GitHub push.
- The P5 pilot remains the approved baseline. The original apparent launch remains invalidated. Both authorized segments are preserved as reconciled partial evidence.
- Pending research decisions remain unresolved: statistical methods, final thresholds, final model settings, final benchmark sizes, model freeze date, fairness metrics, and persistence choice.
