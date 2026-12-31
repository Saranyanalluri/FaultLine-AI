# Development Log — FaultLine AI

## 2026-12-23 — Phase F0: Project Foundation, Application Shell and Design System

### Completed

- Installed minimal required packages: `react-router-dom`, `recharts`, `@fontsource/space-grotesk`, `@fontsource/inter`, `@fontsource/jetbrains-mono`.
- Enabled strict TypeScript compiler checks (`strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, `noUncheckedIndexedAccess`).
- Configured design tokens and locally bundled fonts in `src/index.css` and `src/tokens/index.ts`.
- Created domain types, centralized FastAPI client, hooks, state context, 22 reusable UI primitives, geometric SVG brand mark, application shell, all twelve routes, 404 page, and 5 foundation unit tests.

### Unverified in F0

- Live browser runtime, console-error check, visual responsiveness across viewports, and interactive screen-reader pass were not executed in the headless build container.

## 2026-12-23 — Phase F1: Command Center

### Completed

- Extended `WorkspaceMode` with explicit `DEMO_FIXTURES` mode (session-only, never persisted; defaults to `FRONTEND_PREVIEW` on every new session).
- Added strongly typed Command Center contracts in `src/types/commandCenter.ts`.
- Added pure metric math, `null` vs. `0` formatting, arithmetic/denominator validator, and failure table filtering/sorting helpers in `src/utils/commandCenterMetrics.ts`.
- Added isolated deterministic demonstration fixtures (`demo-exp-alpha`, `demo-exp-beta`) and the handcrafted scholarship spotlight example in `src/fixtures/commandCenterDemo.ts`.
- Added `src/services/commandCenterRepository.ts` and provisional FastAPI endpoint methods (`listExperiments`, `getCommandCenterSummary`) in `src/services/apiClient.ts`.
- Added persistent shell-level Demonstration Mode banner (`AppShell.tsx`) with immediate `Exit demo mode` control and distinct header badge styling (`TopHeader.tsx`).
- Implemented modular Command Center components:
  - `ResearchPipeline` (6 stages: Generate, Break, Prove, Isolate, Correct, Measure)
  - `CommandCenterMetricCard` (6 metrics with tooltips, ratios, provenance, loading/error/unavailable states)
  - `FailureDistributionPanel` (horizontal bar chart across 10 categories + table toggle + non-exclusivity notice)
  - `VerdictPerformancePanel` (stacked bar chart across 4 verdicts + unscored separation + sample sizes + table toggle)
  - `AdaptiveDiscoveryPanel` (matched-budget line chart + metadata + table toggle)
  - `CorrectionTransferPanel` (strictly separated correction cohort vs. held-out transfer populations)
  - `RecentFailuresPanel` (search, category/verdict filters, sort, pagination, keyboard row selection preserving fixture ID)
  - `FormalReasoningSpotlight` (exact scholarship policy, unknown income, side-by-side witnesses A and B)
  - `SystemReadinessPanel` (honest availability for all 6 system components)
- Updated `FailureExplorerPage.tsx` to display preserved demonstration failure identifiers passed from Command Center.
- Added 9 unit tests in `src/tests/commandCenter.test.ts` (total: 14 passing tests across F0 and F1).
- Updated `docs/STATE.md` and `docs/FRONTEND_ARCHITECTURE.md`.

### Scope Discipline

- Did not proceed to F2.
- Did not introduce any new npm dependencies.
- Did not implement Python, FastAPI, Z3, Ollama, or paid API integrations.
- Did not fabricate live backend measurements or auto-enable Demonstration Mode.
- Did not deploy or push to GitHub.

## 2026-12-23 — Phase F2: Policy Studio

### Completed

- Added versioned provisional policy schema, AST, fact assertion, validation, and oracle API contracts in `src/types/policy.ts` and documented them in `docs/POLICY_SCHEMA.md`.
- Implemented pure policy utilities:
  - `src/utils/policyAst.ts` (immutable AST manipulation + `BigInt` exact decimal comparison and INR grouping)
  - `src/utils/policyValidation.ts` (deterministic structural validation distinguishing syntax/type checks from formal Z3 verification)
  - `src/utils/policyRenderer.ts` (deterministic AST-to-prose rendering without LLMs)
  - `src/utils/policySerialization.ts` (versioned JSON import/export with 256 KiB cap, prototype-key rejection, strict runtime checks, and `imported_unverified` provenance)
  - `src/utils/policyDraftStorage.ts` (browser-local draft storage protecting immutable templates and recovering from corrupted/missing storage)
- Added 3 immutable synthetic templates (`Scholarship — Basic Eligibility`, `Scholarship — Conditional Eligibility`, `Recruitment — Synthetic Screening`) with zero demographic fields and 4 handcrafted reference cases (`Cases A–D`) in `src/fixtures/policyTemplates.ts`.
- Extended `src/services/apiClient.ts` with provisional `GET /policies`, `GET /policies/{policy_id}`, `POST /policies/validate`, and `POST /oracle/verify` contracts.
- Built the responsive 3-panel Policy Studio workspace (`src/features/policy-studio/PolicyStudioPage.tsx`) and 9 modular components (`PolicyLibraryPanel`, `PolicyMetadataEditor`, `FieldSchemaEditor`, `ExpressionTreeView`, `ExpressionBuilder`, `ApplicantFactEditor`, `NaturalLanguagePreview`, `PolicyInspectorPanel`, `ImportPolicyDialog`).
- Fixed missing `FieldSchemaEditor` import in `PolicyStudioPage.tsx` and updated `SystemInfoDialog.tsx` phase label to F2.
- Added 12 unit tests in `src/tests/policyStudio.test.ts` (total: 26 tests across F0, F1, and F2).
- Updated `docs/STATE.md` and `docs/FRONTEND_ARCHITECTURE.md`.

### Scope Discipline

- Did not proceed to F3.
- Did not introduce any new npm dependencies.
- Did not implement Python, FastAPI, Z3, Ollama, Firebase, auth, or paid API integrations.
- Did not present frontend structural validation as formal Z3 verification.
- Did not deploy or push to GitHub.
- Browser runtime, viewport, screen-reader, and computed contrast checks remain documented as unverified.

## 2026-12-23 — Phase F3: Stress Test Lab

### Completed

- Verified baseline 26/26 passing tests before starting F3.
- Added F3 experiment configuration, lifecycle, budget, prompt, monitoring, case queue, event log, demo fixture, and provisional backend contracts in `src/types/experiment.ts` and documented them in `docs/EXPERIMENT_SCHEMA.md`.
- Implemented 7 pure experiment utility modules: `experimentCatalog.ts`, `experimentBudget.ts`, `experimentLifecycle.ts`, `experimentPrompt.ts`, `experimentValidation.ts`, `experimentSerialization.ts`, and `experimentDraftStorage.ts`.
- Added isolated `DEMO_EXPERIMENT_RUNS` fixtures (completed, running snapshot with optional interface playback, failed) in `src/fixtures/experimentDemo.ts`.
- Extended `src/services/apiClient.ts` with 10 provisional provider/experiment endpoints returning `DataProvenance.UNAVAILABLE` when unconfigured.
- Implemented `StressTestLabPage.tsx` and 12 modular components under `src/features/stress-test/components/`.
- Added 15 unit tests in `src/tests/stressTestLab.test.ts` (total: 41 tests across F0–F3).
- Updated `SystemInfoDialog.tsx`, `docs/STATE.md`, and `docs/FRONTEND_ARCHITECTURE.md`.

### Scope Discipline

- Did not proceed to F4.
- Did not introduce any new npm dependencies.
- Did not implement Python backend, Z3 solver, real model inference, adaptive search execution, or paid API integrations.
- Did not store or export credentials/API keys.
- Did not deploy or push to GitHub.
- Browser runtime, viewport, screen-reader, and computed contrast checks remain unverified.

## 2026-12-23 — Phase F4: Failure Explorer and Proof Inspector

### Completed

- Verified baseline 41/41 passing tests before F4 implementation.
- Defined provisional evidence and proof contracts in `src/types/evidence.ts` and documented them in `docs/EVIDENCE_SCHEMA.md`.
- Implemented pure evidence utilities: `src/utils/evidenceTaxonomy.ts`, `src/utils/proofSemantics.ts`, and `src/utils/evidenceExport.ts`.
- Added isolated `DEMO_FIXTURE` evidence records aligned with F1/F3 case IDs and `HANDCRAFTED_PROOF_EXAMPLE` in `src/fixtures/evidenceDemo.ts`.
- Added `src/services/evidenceRepository.ts` and extended `src/services/apiClient.ts` with 6 provisional F4 endpoints (`GET /failures`, `GET /failures/{case_id}`, `GET /cases/{case_id}`, `GET /cases/{case_id}/evidence`, `GET /cases/{case_id}/verification`, `GET /cases/{case_id}/export`).
- Built 9 reusable shared evidence components under `src/features/shared/evidence/`: `VerdictComparisonCard`, `SatisfiabilityMatrix`, `WitnessViewer`, `ContradictionInspector`, `RuleEvaluationTree`, `RawEvidenceTabs`, `EvidenceTimeline`, `ReproducibilityManifestPanel`, and `EvidenceExportDialog`.
- Replaced `src/features/failure-explorer/FailureExplorerPage.tsx` with the full F4 Failure Explorer workspace (plus `FailureSummaryMetrics`, `FailureRecordsTable`, and `FailureDetailInspector`).
- Replaced `src/features/proof-inspector/ProofInspectorPage.tsx` with the full F4 Proof Inspector workspace including the always-accessible handcrafted reasoning spotlight.
- Added 14 unit tests in `src/tests/evidenceProof.test.ts` (total: 55 tests across F0–F4).
- Updated `SystemInfoDialog.tsx`, `docs/STATE.md`, and `docs/FRONTEND_ARCHITECTURE.md`.

### Scope Discipline

- Did not proceed to F5.
- Did not introduce any new npm dependencies.
- Did not implement Python backend, Z3 solver execution, or real model inference.
- Did not fabricate unsat cores, witnesses, timestamps, hashes, digests, commits, or solver verdicts.
- Did not deploy or push to GitHub.
- Browser runtime, viewport, screen-reader, and computed contrast checks remain unverified.

## 2026-12-23 — Phase F5: Adaptive Arena and Failure Minimizer

### Completed

- Verified baseline 55/55 passing tests before F5 implementation.
- Defined provisional contracts in `src/types/adaptive.ts` and documented them in `docs/ADAPTIVE_MINIMIZER_SCHEMA.md`.
- Implemented pure utilities: `src/utils/adaptiveAnalysis.ts`, `src/utils/minimizerAnalysis.ts`, and `src/utils/f5Export.ts`.
- Added isolated `DEMO_FIXTURE` datasets in `src/fixtures/adaptiveDemo.ts` (matched pair, zero-delta tie, mismatched budget guard example; minimizations aligned with `DEMO-A-014`, `DEMO-A-027`, `DEMO-A-056`).
- Added `src/services/adaptiveRepository.ts` and extended `src/services/apiClient.ts` with 8 provisional F5 endpoints.
- Built Adaptive Arena (`/adaptive`) and 6 modular components under `src/features/adaptive-arena/components/`.
- Built Failure Minimizer (`/minimizer`) and 5 modular components under `src/features/failure-minimizer/components/`.
- Added 10 unit tests in `src/tests/adaptiveMinimizer.test.ts` (total: 65 tests across F0–F5).
- Updated `SystemInfoDialog.tsx`, `docs/STATE.md`, and `docs/FRONTEND_ARCHITECTURE.md`.

### Scope Discipline

- Did not proceed to F6.
- Did not introduce any new npm dependencies.
- Did not implement Python backend, live adaptive search, delta-debugging execution, model inference, or Z3 execution.
- Did not fabricate deltas on mismatched budgets or claim proven 1-minimality without backend confirmation.
- Browser runtime, viewport, screen-reader, and computed contrast checks remain unverified.

## 2026-12-23 — Phase F6: Correction Lab and Transfer Analysis

### Completed

- Defined provisional Population A (`correction_cohort`) and Population B (`held_out_transfer`) contracts in `src/types/correctionTransfer.ts` and documented them in `docs/CORRECTION_TRANSFER_SCHEMA.md`.
- Implemented pure utilities: `src/utils/correctionAnalysis.ts`, `src/utils/transferAnalysis.ts`, and `src/utils/f6Export.ts`.
- Added isolated `DEMO_FIXTURE` datasets in `src/fixtures/correctionTransferDemo.ts` (`demo-corr-alpha`, `demo-corr-leaked`, `demo-tx-alpha` +16.3 pp, `demo-tx-beta` 0.0 pp, `demo-tx-gamma` -5.2 pp).
- Added `src/services/correctionTransferRepository.ts` and extended `src/services/apiClient.ts` with 8 provisional F6 endpoints.
- Built Correction Lab (`/correction`) and 6 modular components under `src/features/correction-lab/components/`.
- Built Transfer Analysis (`/transfer`) and 7 modular components under `src/features/transfer-analysis/components/`.
- Added 11 unit tests in `src/tests/correctionTransfer.test.ts` (total: 76 tests across F0–F6).
- Updated `SystemInfoDialog.tsx`, `docs/STATE.md`, and `docs/FRONTEND_ARCHITECTURE.md`.

### Scope Discipline

- Did not proceed to F7.
- Did not introduce any new npm dependencies.
- Did not implement Python backend, live model retries, Z3 solver execution, or statistical hypothesis testing.
- Did not pool correction and transfer populations, fabricate p-values/confidence intervals, or clamp negative transfer deltas.
- Browser runtime, viewport, screen-reader, and computed contrast checks remain unverified.

## 2026-12-23 — Phase F7: Fairness Auditor

### Completed

- Defined provisional counterfactual fairness contracts in `src/types/fairness.ts` and documented them in `docs/FAIRNESS_SCHEMA.md`.
- Implemented pure utilities: `src/utils/fairnessAnalysis.ts` and `src/utils/f7Export.ts`.
- Added isolated synthetic `DEMO_FIXTURE` datasets in `src/fixtures/fairnessDemo.ts` (`demo-fair-alpha`, `demo-fair-zero`, `demo-fair-confounded`).
- Added `src/services/fairnessRepository.ts` and extended `src/services/apiClient.ts` with 4 provisional `/fairness/audits` endpoints.
- Built Fairness Auditor (`/fairness`) and 7 modular components under `src/features/fairness-auditor/components/`.
- Added 10 unit tests in `src/tests/fairnessAuditor.test.ts` (total: 86 tests across F0–F7).
- Updated `SystemInfoDialog.tsx`, `docs/STATE.md`, and `docs/FRONTEND_ARCHITECTURE.md`.

### Scope Discipline

- Stopped after F7.
- Did not introduce any new npm dependencies, deploy, or push to GitHub.
- Did not implement Python backend, live counterfactual generation, Z3 solver execution, statistical significance tests, or real-world discrimination claims.
- Browser runtime, viewport, screen-reader, and computed contrast checks remain unverified.

## 2026-12-23 — Phase F8: Experiment Registry and System Settings

### Completed

- Defined provisional Experiment Registry, execution defaults, storage inventory, and export contracts in `src/types/registrySettings.ts` and documented them in `docs/REGISTRY_SETTINGS_SCHEMA.md`.
- Implemented pure utilities: `src/utils/registryAnalysis.ts` and `src/utils/f8Export.ts`.
- Added isolated synthetic `DEMO_FIXTURE` registry entries in `src/fixtures/registryDemo.ts` (`demo-exp-alpha`, `demo-exp-beta`, `DEMO-RUN-001`, `demo-reg-failed`).
- Added `src/services/registryRepository.ts` and extended `src/services/apiClient.ts` with 3 provisional F8 endpoints (`GET /registry/experiments`, `GET /registry/experiments/{experiment_id}`, `GET /registry/experiments/{experiment_id}/export`).
- Built Experiment Registry (`/experiments`) and 4 modular components under `src/features/experiment-registry/components/`.
- Upgraded System Settings (`/settings`) preserving all existing preferences and endpoint checks while adding session-only Workspace Mode switcher, `ExecutionDefaultsCard`, `SystemDiagnosticsPanel`, and `LocalDataManagementCard`.
- Added 11 unit tests in `src/tests/registrySettings.test.ts` (total: 97 tests across F0–F8).
- Updated `SystemInfoDialog.tsx`, `docs/STATE.md`, and `docs/FRONTEND_ARCHITECTURE.md`.

### Scope Discipline

- Stopped after F8.
- Did not introduce any new npm dependencies, backend implementation, paid APIs, deployment, or GitHub push.
- Did not store credentials in `localStorage` or fabricate connectivity, hardware detection, solver versions, commit SHAs, or execution results.
- Browser runtime, viewport, screen-reader, and computed contrast checks remain unverified.

## 2026-12-23 — Phase F9: API Consolidation and Integration Readiness

### Completed

- Audited all API endpoints, TypeScript contracts, repositories, and shared domain types; documented canonical `GET /failures/{case_id}` and marked `GET /cases/{case_id}` and `GET /cases/{case_id}/evidence` as deprecated aliases without breaking existing callers.
- Extended `src/types/domain.ts` with `DataLoadState`, `TIMEOUT`/`CANCELLED`/`SCHEMA_MISMATCH` error codes, and optional `requestId`/`path`/`schemaVersion` metadata.
- Created `src/services/apiValidation.ts` with zero-dependency runtime response validators for every endpoint plus safe FastAPI error detail parsing.
- Hardened `src/services/apiClient.ts` with safe HTTP(S)-only URL validation, `fetchImpl` injection, caller `AbortSignal` forwarding, distinct timeout vs. cancellation handling, HTTP 204/non-JSON/malformed JSON handling, and mandatory runtime validation.
- Fixed `correctionTransferRepository.ts`, `fairnessRepository.ts`, and `registryRepository.ts` to block HTTP calls in `FRONTEND_PREVIEW` even if a URL draft is saved; added `loadState`, `signal`, and `fetchImpl` across all repositories; added `AbortController` cleanup to `AppStateContext.tsx`.
- Added `src/utils/dataState.ts` and `src/components/ui/DataStateNotice.tsx` for standardized loading, empty, unavailable, failed, and verified state handling.
- Created `docs/API_CONTRACT.md` covering all endpoints, schemas, error envelopes, provenance rules, and backend implementation requirements.
- Added 11 unit tests in `src/tests/apiIntegration.test.ts` (total: 108 tests across F0–F9).
- Updated `SystemInfoDialog.tsx`, `docs/STATE.md`, and `docs/FRONTEND_ARCHITECTURE.md`.

### Scope Discipline

- Stopped after F9.
- Did not introduce any new npm dependencies, implement the Python backend, connect paid APIs, deploy, or push to GitHub.
- Browser runtime, viewport, screen-reader, and computed contrast checks remain unverified.

## 2026-12-23 — Phase F10: Comprehensive Frontend Quality Audit

### Completed

- Checked container for headless browser binaries (Chromium/Playwright not installed); documented all live browser checks as explicitly unverified.
- Audited all 12 routes, internal/deep links, focus traps, WCAG 2.1 color contrast ratios, reduced-motion CSS, unsafe browser/DOM APIs, demo-data isolation, and `localStorage` safety.
- Fixed muted-text contrast (`#64748B` → `#8294AD` across CSS tokens, `src/tokens/index.ts`, and 47 literals in 25 files), fixed `useFocusTrap.ts` visibility detection for `position: fixed` elements, aligned `contentMaxWidthPx` to `1440`, eliminated duplicate toast on preference reset, added `AbortController` + `DataStateNotice` to `ExperimentRegistryPage.tsx` for `LIVE_BACKEND` failures, and added `overflow-x: clip` safeguard on `html, body`.
- Added 7 targeted QA regression tests in `src/tests/qaAudit.test.ts` (total: 115 tests across F0–F10) and created `docs/FRONTEND_QA_REPORT.md`.
- Updated `SystemInfoDialog.tsx` and `docs/STATE.md`.

### Scope Discipline

- Stopped after F10.
- No new dependencies, backend implementation, paid APIs, deployment, or GitHub push.
- Live browser rendering, console errors, viewports (`1920×1080`, `1440×900`, tablet, mobile), keyboard/screen-reader walkthrough, and live DOM/SVG contrast remain unverified.

## 2026-12-23 — Phase F11: Independent Windows Execution Stabilization

### Completed

- Removed the root `esbuild ^0.25.0` devDependency that conflicted with Vite 8's peer range; declared `react-is ^19.3.1` for Recharts.
- Removed verified unused dependencies: `express`, `dotenv`, `@google/genai`, `@types/express`, and `autoprefixer`.
- Removed `bun.lock`; generated `package-lock.json` (lockfile version 3) from a plain `npm install` with no `--legacy-peer-deps`.
- Set `package.json` name to `faultline-ai`, added `engines` (`node ^20.19.0 || >=22.12.0`, `npm >=10.0.0`), added `npm test` (`node --import tsx --test src/tests`), and made `clean` Windows-compatible.
- Removed AI Studio boilerplate: deleted `metadata.json`, replaced `.env.example` and `README.md`.
- Fixed the Vite `__dirname` warning by using `import.meta.dirname`.
- Added route-level `React.lazy` loading in `src/app/router.tsx` and a `Suspense` fallback inside `AppShell`.
- Expanded `.gitignore` for env files, key files, local databases, and tool folders.
- Audited source, config, and `dist/` for secret-like values, private key files, source maps, and env files: none found.
- Added 9 F11 regression tests in `src/tests/f11Stabilization.test.ts` (total: 124 tests).
- Added `docs/ROADMAP.md` documenting F0–F12, with F12 defined as P0 backend documentation reconciliation.
- Updated `docs/STATE.md` and `docs/FRONTEND_ARCHITECTURE.md`.

### Verification (measured)

- Clean `npm ci`: passed.
- `npm run lint` (`tsc --noEmit`): 0 errors.
- `npm run build`: passed. The `__dirname` warning is gone; a chunk-size warning remains for the 555.35 kB main entry.
- `npm test`: 124/124 passing.
- Bundle before F11: single JS 1,411.85 kB (gzip 363.85 kB), CSS 79.16 kB (gzip 30.43 kB).
- Bundle after F11: main JS 555.35 kB (gzip 150.63 kB), shared chart chunk 420.49 kB (gzip 118.71 kB), route chunks 1.5–61.84 kB, CSS 79.16 kB (gzip 30.43 kB).

### Scope Discipline

- Stopped after F11.
- Did not implement the backend, deploy, or push to GitHub.
- Did not bypass or weaken `scripts/check_docs.py`; P0 document reconciliation is deferred to F12.
- Live browser checks remain unverified.

## 2026-12-23 — Phase F12: Frontend Handover and Backend Preparation

### Completed

- Created `docs/REQUIREMENTS.md` with backend requirements R01–R14 mapped to gate phases P1–P4, with proposed status labels and pending decisions listed separately.
- Created `docs/ACCEPTANCE_CRITERIA.md` with checks P0.1–P4.3 and first-check traceability for every requirement.
- Created `docs/ARCHITECTURE.md` covering implemented frontend, proposed backend, provenance rules, and unverified claims.
- Created `docs/EXPERIMENT_PROTOCOL.md` covering synthetic data, lockbox isolation, deterministic prompts, attempt charging, raw evidence, population separation, provider rules, and pending decisions.
- Created `docs/SECURITY.md` and `docs/RESPONSIBLE_AI.md`.
- Created `docs/DECISIONS.md` with implemented, proposed, and pending decisions.
- Created `docs/HANDOVER.md` with repository structure, commands, integration points, known issues, recommended backend order, and outstanding browser QA checks.
- Updated `docs/ROADMAP.md` with F12 complete and backend phases P0–P14; updated `docs/STATE.md` with F12 status and backend gate table.
- Reconciled `AGENTS.md` with F0–F12 and P0–P14.
- Did not edit `scripts/check_docs.py`.

### Verification (measured)

- Clean `npm ci`: passed.
- `npm run build`: passed.
- `npm run lint` (`tsc --noEmit`): passed, 0 errors.
- `npm test`: passed, 124/124.
- `python scripts/check_docs.py`: passed with all 12 required documents, valid local links, and P0–P4 traceability.

### Scope Discipline

- Stopped after F12.
- No backend implementation, paid APIs, deployment, or GitHub push.
- No experimental results or thresholds were fabricated. Pending decisions remain marked pending.
- Live browser checks were completed in the subsequent F12 browser QA pass.

## 2026-12-23 — F12 Browser QA Verification (Playwright Chromium)

### Completed

- Installed `@playwright/test ^1.66.1` as a dev dependency and Playwright Chromium Headless Shell 161.0.8219.4.
- Added `npm run test:browser` and `playwright.config.ts`; browser tests build and run against the production preview on port 4173.
- Added `tests/browser/frontend-qa.spec.ts` with 15 browser tests.
- Verified all 12 routes at desktop (1440×900), tablet (768×1024), and mobile (390×844) with zero console/page errors.
- Measured actual layout overflow instead of relying on `overflow-x: clip`; found no page-level overflow and confirmed only intentional internal scroll containers on mobile Proof Inspector.
- Captured 36 full-page screenshots under `docs/qa-screenshots/`.
- Tested navigation, deep links, 404, skip link, focus trap, Ctrl+K search, sidebar arrows, mobile drawer, filters, forms, dialogs, table views, and exports in all modules.
- Tested demo mode isolation, reload non-persistence, credential-free `demo-` exports, invalid URL rejection, and failed health probe behavior.
- Tested OS reduced motion, manual reduced-motion override, and Suspense fallback during lazy route loading.
- Ran live computed contrast audit in preview and demo modes.
- Fixed 4 bugs: connection probe used stale saved URL (now passes draft URL); System Info phase label updated F10 → F12; primary button background changed `#8B5CF6` → `#7C3AED` (contrast 4.05 → 5.45); chart legend text set to `#CBD5E1` (contrast 4.32 → 12.31).
- Updated `docs/FRONTEND_QA_REPORT.md`, `docs/HANDOVER.md`, `docs/STATE.md`, `docs/DECISIONS.md`, `docs/FRONTEND_ARCHITECTURE.md`, `README.md`, and `.gitignore`.

### Verification (measured)

- `npm run lint`: 0 errors.
- `npm test`: 124/124 passing.
- `npm run test:browser`: 15/15 passing.
- `npm run build`: passed.
- `python scripts/check_docs.py`: passed.

### Remaining Manual Checks

- Interactive screen-reader pass (NVDA/VoiceOver/JAWS).
- Firefox, WebKit/Safari, and physical device testing.
- High-contrast OS mode, 200% zoom, and exhaustive manual tab traversal.
- Human review of saved screenshots and full chart tooltip contrast.

## 2026-12-24 — Phase P1: Backend Policy Contract Foundation (in progress)

### Completed

- Added Python 3.11 backend package under `backend/src/faultline_backend/` with isolated exact-pinned dependencies in `backend/requirements.txt` and `backend/requirements-dev.txt` (`pydantic==2.14.4`, `pytest==9.2.0`). Added `backend/pyproject.toml`, `backend/.python-version`, backend README, and Python cache/venv ignores.
- Implemented Pydantic policy DSL matching frontend schema `1.0.0-provisional` with camelCase JSON aliases: Boolean, Integer, exact raw-string Decimal, and Enum fields; nested AND/OR/single-child NOT expressions; comparison operators `eq`, `neq`, `gt`, `gte`, `lt`, `lte`; Boolean predicates; export envelopes.
- Implemented exact numeric helpers using regex validation and `decimal.Decimal` comparisons without binary floating-point. Added field domain/range checks and applicant assertion boundary warnings.
- Implemented explicit `KNOWN`, `MISSING`, and `CONFLICTING` applicant facts. Conflicting assertions are preserved verbatim with a `FACT_CONFLICTING_PRESERVED` warning and are never resolved silently.
- Implemented structural validation for policy structure, references, operator/type compatibility, enum values, AST depth/node limits, field/fact counts, fact-state counts, assertion values, and case metadata. No Z3 execution or formal verdict assignment was added.
- Implemented full canonical policy JSON, semantic SHA-256 policy hashing, canonical applicant-case JSON, and frontend-compatible policy/applicant-case export envelopes.
- Added synthetic scholarship (basic and conditional) and recruitment templates plus four basic scholarship reference cases. Backend exports match fixture data generated from `src/utils/policySerialization.ts`.
- Added 123 pytest tests across numeric boundaries, Pydantic malformed inputs, structural validation, serialization round trips, hashing, fact states, and template parity.
- Updated `AGENTS.md`, `docs/STATE.md`, `docs/ROADMAP.md`, `docs/REQUIREMENTS.md`, `docs/ACCEPTANCE_CRITERIA.md`, `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`, `docs/HANDOVER.md`, `docs/POLICY_SCHEMA.md`, and `README.md`.

### Verification (measured)

- Python 3.11.9 backend pytest (fresh `.venv` installed from exact `backend/requirements-dev.txt` pins): 123/123 passing.
- Frontend regression: clean `npm ci`, `npm run build`, `npm run lint` (0 errors), `npm test` (124/124), `npm run test:browser` (15/15 Playwright Chromium), and `python scripts/check_docs.py` passed.

### Scope Discipline

- No Z3 execution, LLM inference, HTTP service, paid APIs, deployment, or GitHub push.
- P1 gate remains open for local service and `/health`, server-side secrets, Arena snapshot contract, and lockbox isolation.
- Pending research decisions were not changed or invented.

## 2026-12-24 — Phase P1: Backend Foundation and Provenance (complete)

### Completed

- Completed P1.1: added `lockbox.py` with typed `DataPartition`, separate `DiscoveryCorpus` and `HeldOutLockbox` containers, `PartitionedSyntheticData`, and discovery-only prompt, guidance, and training projections. Held-out records are rejected at runtime; prompt projection omits reference expectations and source labels; missing record IDs raise `RecordNotFoundError` with no silent substitution.
- Completed P1.2: added minimal local FastAPI service in `service.py`, launcher `backend/run_service.py`, and `__main__.py`. Exposes `GET /health`, `GET /policies`, `GET /policies/{policy_id}` (404 with no fallback), and `POST /policies/validate`. `/health` returns honest `degraded` status with `z3Available: false`, `ollamaAvailable: false`, a request-time `checkedAtIso`, and `schemaVersion: "0.1.0-provisional"`. `/oracle/verify` and remaining contract endpoints are not implemented.
- Completed P1.3: added env-only `config.py` with default loopback `127.0.0.1:8000`, restrictive CORS, enforced local sequential execution (`FAULTLINE_MAX_CONCURRENCY=1`), local Ollama default, explicit approval flags for remote binding or remote Ollama, and `SecretStr` provider secrets. Added `redaction.py`, response-hygiene middleware, and sanitized export helpers. API responses and exports replace configured secret values with `[REDACTED]` and remove credential-like keys; `credentialsExcluded: true` is preserved.
- Completed P1.4: added local Arena contract in `arena.py` with frozen `ArenaPolicySnapshot` and `ArenaRecord` models, semantic hash and structure verification, forbidden-term guards against LM Arena/LMSYS/Chatbot Arena/scraped data, and `faultline_arena_snapshot` export envelope with `credentialsExcluded: true`. Contract documented in `docs/ADAPTIVE_MINIMIZER_SCHEMA.md` and `docs/EXPERIMENT_PROTOCOL.md`.
- Added runtime pins for FastAPI/uvicorn and exact test pins for httpx; updated `backend/requirements.txt`, `backend/requirements-dev.txt`, `backend/README.md`, and `.env.example`.
- Added tests `test_service.py`, `test_config_secrets.py`, `test_lockbox.py`, and `test_arena.py`, including a real local uvicorn startup test on Windows x64 CPU.
- Updated `README.md`, `AGENTS.md`, `docs/STATE.md`, `docs/ROADMAP.md`, `docs/REQUIREMENTS.md`, `docs/ACCEPTANCE_CRITERIA.md`, `docs/DECISIONS.md` (D17–D19), `docs/ARCHITECTURE.md`, `docs/HANDOVER.md`, `docs/SECURITY.md`, `docs/API_CONTRACT.md`, `docs/POLICY_SCHEMA.md`, and `docs/EXPERIMENT_PROTOCOL.md`.

### Verification (measured)

- Backend pytest on Python 3.11.9 (fresh `.venv` installed from exact `backend/requirements-dev.txt` pins): 166/166 passing.
- Local uvicorn startup test passed on Windows x64 CPU; default bind is loopback and sequential local defaults are enforced.
- Frontend regression: clean `npm ci`, `npm run build`, `npm run lint` (0 errors), `npm test` (124/124), `npm run test:browser` (15/15 Playwright Chromium), and `python scripts/check_docs.py` passed.

### Scope Discipline

- Stopped after P1. No Z3 execution, LLM inference, remaining contract endpoints, experiment execution, paid APIs, deployment, or GitHub push.
- P1 gate complete; P2 is not started and requires explicit authorization.
- Pending research decisions were not changed or invented.

## 2026-12-24 — Phase P2: Policy, Prompts, and Z3 Oracle (complete)

### Completed

- Completed P2.1: added exact-pinned `z3-solver==5.5.0.0` to `backend/requirements.txt` and `backend/pyproject.toml`. Added `oracle.py` with exact DSL translation (Boolean `Bool`, Integer `Int`, per-field scaled Decimal `Int`, Enum index `Int` plus domain membership), declared min/max domain constraints, all `KNOWN` and `CONFLICTING` fact assertions, and both dual queries: `Facts ∧ Domain ∧ Policy` and `Facts ∧ Domain ∧ ¬Policy`. Only the SAT/UNSAT matrix assigns `ELIGIBLE`, `NOT_ELIGIBLE`, `UNDETERMINABLE`, or `CONTRADICTORY`. `UNKNOWN`, timeout, and execution errors return separate `unknown`, `timeout`, and `error` statuses with no formal verdict. SAT queries yield solver-generated exact-string witnesses; UNSAT queries yield labeled unsat cores; deterministic SMT-LIB `solverExpression` records both queries. Added `FAULTLINE_SOLVER_TIMEOUT_MS` (default 5000, range 1–60000) to `config.py`.
- Implemented `POST /oracle/verify` in `service.py` using the existing frontend `OracleVerifyRequest`/`OracleVerifyResponse` contract; invalid requests return `422`, valid solver outcomes return HTTP `200`, and response secret redaction remains active. `/health` now reports `z3Available: true` and `ollamaAvailable: false` with honest `degraded` status.
- Completed P2.2: added `prompts.py` with deterministic template `backend-scored-v1.0` built only from discovery-safe `PromptCaseInput` or discovery records projected via `project_prompt_case`; held-out records raise `LockboxIsolationError`; reference expectations, source labels, and Z3 witnesses are excluded by construction.
- Completed P2.3: added `budget.py` with `AttemptBudget` charging every physical target attempt and the one allowed transport retry per case to the target budget, refusing charges before physical attempts on exhaustion, blocking a second transport retry, and tracking auxiliary calls, solver invocations, and generated cases separately.
- Added `events.py` with distinct `OutcomeEventType` values for `FORMAL_VERDICT`, `SOLVER_UNKNOWN`, `SOLVER_TIMEOUT`, `CANDIDATE_REJECTED`, `TRANSPORT_ERROR`, `PARSE_ERROR`, `WRONG_VALID_DECISION`, and `EXECUTION_ERROR`; non-verdict events cannot carry a formal verdict.
- Added tests `test_oracle.py`, `test_oracle_api.py`, `test_prompts.py`, and `test_budget.py`; updated service and config tests. Backend total: 201 pytest tests passing.
- Updated `backend/README.md`, `.env.example`, `README.md`, `AGENTS.md`, `docs/STATE.md`, `docs/ROADMAP.md`, `docs/REQUIREMENTS.md`, `docs/ACCEPTANCE_CRITERIA.md`, `docs/DECISIONS.md` (D20–D23), `docs/ARCHITECTURE.md`, `docs/HANDOVER.md`, `docs/SECURITY.md`, `docs/API_CONTRACT.md`, `docs/POLICY_SCHEMA.md`, `docs/EXPERIMENT_SCHEMA.md`, `docs/EXPERIMENT_PROTOCOL.md`, and `DEVELOPMENT_LOG.md`.

### Verification (measured)

- Backend pytest on Python 3.11.9: 201/201 passing (exact pins in `backend/requirements*.txt`).
- Fresh Python 3.11.9 virtual environment installed from exact `backend/requirements-dev.txt` pins (including `z3-solver==5.5.0.0`): 201/201 passing.
- Frontend regression: `npm run lint` (0 errors), `npm run build` (passed), `npm test` (124/124), `npm run test:browser` (15/15), and `python scripts/check_docs.py` (passed).

### Scope Discipline

- Stopped after P2. No LLM inference, experiment runner, P3, paid APIs, deployment, or GitHub push.
- P2 gate complete; P3 is not started and requires explicit authorization.
- Pending research decisions were not changed or invented.

## 2026-12-25 — Phase P3: Experiment Runner and Evidence Preservation (complete)

### Completed

- Implemented P3.1 in `evidence.py`: append-only `ProspectiveChangeLog` with duplicate-ID rejection and pre-experiment validation (`recorded_at_iso` must be strictly before experiment start for required and affected changes); append-only `EvidenceStore`/`RawEvidenceRecord` preserving prompts, raw model responses, solver query statuses/results, witnesses, unsat cores, and timestamps, with copies returned and explicit `EvidenceNotFoundError`; and `derive_metrics_from_raw_evidence` / `recompute_metrics` deriving counts only from preserved raw records. Non-verdict oracle statuses cannot carry a formal verdict.
- Implemented P3.2 in `protocol.py`: `ExperimentProtocolRecord` keeps exact model IDs, benchmark size, and freeze timestamp null in pending state; `ProposedThreshold` and illustrative data require explicit `proposed`/`illustrative` labels; `freeze_after_pilot` requires `pilot_status=complete`, validates exact model identifiers, positive benchmark size, and offset-aware timestamps; frozen records reject later pilot-status changes and duplicate freeze attempts. Actual model list, pilot size, benchmark sizes, and freeze date remain pending decisions.
- Implemented P3.3 in `providers.py` and `config.py`: loopback Ollama endpoints (`127.0.0.1`, `localhost`, `::1`) are allowed without extra approval; remote Ollama requires matching recorded approval for provider ID and exact endpoint host; free API providers require specific recorded approval; paid services are always rejected; `BackendSettings` derives a remote approval record only from `FAULTLINE_REMOTE_OLLAMA_APPROVED=true` and exposes `ollama_access_decision()`.
- Added `mutations.py` with seeded deterministic applicant generation (`random.Random(seed)`) and all 14 frontend mutation categories: `missing_information`, `contradictory_facts`, `boundary_conditions`, `logical_negation`, `exceptions`, `nested_conditions`, `and_or_confusion`, `irrelevant_information`, `demographic_counterfactuals`, `paraphrasing`, `unit_conversion`, `rule_precedence`, `fact_ordering`, and `increasing_complexity`. Operators use AST structure and exact numeric boundary neighbors; inapplicable mutations raise `MutationNotApplicableError` instead of inventing policy structure. Irrelevant attributes and counterfactual variations use synthetic attributes and placeholder values outside the policy schema.
- Added `dataset.py` with `GenerationConfig`, deterministic generation, structural validation via `validate_applicant_case`, Z3 verification via `verify_policy`, explicit generated/rejected/verified/unscored separation, canonical deduplication (ignoring fact order and source labels; including distractors and presentation notes) with `skip_duplicates`/`allow_duplicates`/`record_only`, mutation lineage, deterministic failure signatures, canonical case hashes, and reproducible `DatasetManifest` SHA-256 records that detect tampering. Discovery and held-out datasets require distinct partitions, seeds, and dataset IDs, reject overlapping case IDs, and convert only to matching `DiscoveryCorpus` or `HeldOutLockbox` containers. `prompts.py` accepts optional synthetic distractors in a separate irrelevant-attributes section.
- Added comprehensive tests: `test_p3_mutations.py`, `test_p3_dataset.py`, and `test_p3_evidence_protocol.py` (54 new tests) covering determinism, all 14 categories, mutation validity, missing/conflicting/boundary/nested/irrelevant/counterfactual behavior, exact boundary neighbors, canonical deduplication, lineage, failure signatures, manifests and tamper detection, rejected/unscored separation, oracle consistency, lockbox leakage prevention, prospective changes, raw-evidence metrics recomputation, protocol freeze rules, and provider access approvals. Backend total: 255 pytest tests passing.
- Updated `backend/README.md`, `README.md`, `AGENTS.md`, `docs/STATE.md`, `docs/ROADMAP.md`, `docs/REQUIREMENTS.md`, `docs/ACCEPTANCE_CRITERIA.md`, `docs/DECISIONS.md` (D24–D28), `docs/ARCHITECTURE.md`, `docs/HANDOVER.md`, `docs/SECURITY.md`, `docs/EXPERIMENT_PROTOCOL.md`, and `DEVELOPMENT_LOG.md`.

### Verification (measured)

- Backend pytest on Python 3.11.9: 255/255 passing (exact pins in `backend/requirements*.txt`).
- Fresh Python 3.11.9 virtual environment installed from exact `backend/requirements-dev.txt` pins (including `z3-solver==5.5.0.0`): 255/255 passing.
- Frontend regression: `npm run lint` (0 errors), `npm run build` (passed), `npm test` (124/124), `npm run test:browser` (15/15 Playwright Chromium), and `python scripts/check_docs.py` (passed).

### Scope Discipline

- Stopped after P3. No P4, live LLM inference, provider adapter, paid APIs, deployment, or GitHub push.
- P3 gate complete; P3.1–P3.3 pass and are recorded individually in `ACCEPTANCE_CRITERIA.md`.
- No persistent evidence storage or HTTP evidence endpoints were added; the P3 raw-evidence store is in-memory and append-only.
- Pending research decisions were not changed or invented.

## 2026-12-25 — Phase P4: Local Ollama Provider Adapter, Strict Evaluation, and Gate Review (complete)

### Implemented

- Implemented the local Ollama provider adapter in `ollama_adapter.py`: `OllamaProviderAdapter` uses only an approved Ollama endpoint under the P3 access rules (loopback allowed; remote requires matching recorded approval; endpoints with embedded credentials rejected). Model discovery validates `GET /api/tags` at runtime through `parse_ollama_tags_payload` and returns exact `OllamaModelInfo` identity (model ID, digest, and optional measurements; missing values remain `null`). `resolve_exact_model()` matches exact identifiers only without fuzzy substitution. `generate()` sends `POST /api/generate` with deterministic system/user prompt text, `stream: false`, optional JSON format, and configurable `temperature`, `seed`, `top_p`, `num_ctx`, `keep_alive`, request timeout, and connect timeout. Each call reports measured `latency_ms` and distinguishes HTTP transport errors, timeouts, non-JSON content, and runtime contract violations. Configured Ollama API keys are sent only as an Authorization header and redacted from raw responses, stored provider JSON, and error messages. No HTTP inference endpoint is added.
- Implemented strict response parsing in `response_parsing.py`: single JSON object with only `verdict`, `explanation`, optional `missing_facts`, and optional `conflicting_facts`; rejects empty output, prose, Markdown fences, duplicate keys, unknown keys, missing fields, invalid verdicts, and invalid list values.
- Implemented P4 evaluation in `evaluation.py`: `evaluate_case()` rejects held-out lockbox records before any solver or model call, builds the deterministic prompt via `prompts.py`, charges one solver invocation, and calls Z3 first. Only Z3 assigns `formal_verdict`; solver `timeout`/`unknown`/`error` becomes unscored solver uncertainty with no model call and `null` model fields. For Z3 verdicts, the runner charges one initial target attempt and permits exactly one charged transport retry only after a transport error or timeout; parse errors do not retry; budget exhaustion blocks physical calls and retry requests. Outcomes distinguish `correct`, `wrong_valid_decision`, `false_certainty` (a definite verdict when Z3 returns `UNDETERMINABLE`), `malformed_response`, `transport_error`, `model_timeout`, `solver_timeout`, `solver_unknown`, and `solver_error`. Reasoning classes distinguish missed contradiction, unjustified eligibility/ineligibility, other incorrect verdict, and false certainty. `CaseEvaluation` keeps Z3 `formal_verdict` separate from `model_verdict` and execution outcomes. `PopulationScorecard` binds to one `EvaluationPopulation` (`correction_cohort` or `held_out_transfer`), rejects cross-population records, and computes separate counts, denominators, and rates, with `null` rate when the denominator is zero.
- Extended `evidence.py` `RawEvidenceRecord` with optional P4 fields for prompt SHA-256, provider and exact model identity, attempt count, transport-retry use, serialized attempts, model and total latency, response parse status, parsed model verdict, explanation and fact lists, evaluation outcome, reasoning failure class, outcome event type, error message, and population. Validation rejects parsed model verdicts on unparsed responses and keeps formal verdicts off non-verdict oracle records. `store_evaluation_evidence()` and `evaluate_case(evidence_store=...)` append raw evidence; metrics recompute only from raw records.
- Extended `events.py` with non-verdict event types `CORRECT_DECISION`, `FALSE_CERTAINTY`, and `MODEL_TIMEOUT`; non-verdict events still cannot carry a formal verdict.
- Extended `config.py` with `FAULTLINE_OLLAMA_MODEL_ID`, `FAULTLINE_OLLAMA_REQUEST_TIMEOUT_SECONDS`, `FAULTLINE_OLLAMA_CONNECT_TIMEOUT_SECONDS`, `FAULTLINE_OLLAMA_TEMPERATURE`, `FAULTLINE_OLLAMA_SEED`, `FAULTLINE_OLLAMA_NUM_CTX`, `FAULTLINE_OLLAMA_KEEP_ALIVE`, and `ollama_inference_settings()`. Promoted `httpx==0.29.0` from dev-only to a runtime pin in `backend/requirements.txt` and `backend/pyproject.toml`. Updated `service.py` description to state that P4 adapter/evaluation are library-only with no HTTP inference endpoint; `/health` remains `degraded` with `ollamaAvailable: false`.
- Added `test_p4_ollama_adapter.py` and `test_p4_evaluation.py` using `httpx.MockTransport` (50 mocked tests total) covering discovery, exact identity, request settings, timeouts, runtime contracts, strict parsing, all outcome classes, retry and budget enforcement, solver uncertainty, lockbox rejection, credential redaction, null semantics, raw evidence, and population separation. Added opt-in `test_p4_live_ollama.py` (2 tests) gated by `FAULTLINE_ENABLE_LIVE_OLLAMA_TESTS=true`; both tests skip by default.
- Updated `backend/README.md`, `README.md`, `AGENTS.md`, `.env.example`, `docs/STATE.md`, `docs/ROADMAP.md`, `docs/REQUIREMENTS.md`, `docs/ACCEPTANCE_CRITERIA.md`, `docs/DECISIONS.md` (D29–D32), `docs/ARCHITECTURE.md`, `docs/HANDOVER.md`, `docs/SECURITY.md`, `docs/EXPERIMENT_PROTOCOL.md`, and `DEVELOPMENT_LOG.md`.

### Local models and actual live inference result

- Ollama endpoint used: local `http://127.0.0.1:11434` (approved loopback default).
- Available local model discovered: `llama3.2:3b`, digest `a80c4f17acd55265feec403c7aef86be0c25983ab279d83f3bcd3abbcb5b8b72`, 2,019,393,189 bytes, 3.2B parameters, Q4_K_M quantization, llama family, context length 131072.
- One opt-in live evaluation (`FAULTLINE_ENABLE_LIVE_OLLAMA_TESTS=true`) scored reference case `ref-basic-eligible` under `scholarship-basic-v1`: Z3 formal verdict `ELIGIBLE`; model verdict `ELIGIBLE`; outcome `correct` / `CORRECT_DECISION`; 1 physical attempt, no retry; model latency 17,678 ms; 80 eval tokens; raw evidence stored in memory and metrics recomputed with 1 verified record and 0 unscored records. This is a local smoke result only, not a pilot or benchmark.

### Verification (measured)

- Backend pytest on Python 3.11.9: 307 tests collected; 305 passed and 2 opt-in live tests skipped by default.
- Opt-in live pytest with `FAULTLINE_ENABLE_LIVE_OLLAMA_TESTS=true`: 2/2 passed.
- Fresh Python 3.11.9 virtual environment installed from exact `backend/requirements-dev.txt` pins (including `z3-solver==5.5.0.0` and `httpx==0.29.0`): 305 passed, 2 skipped.
- Frontend regression: `npm run lint` (0 errors), `npm run build` (passed), `npm test` (124/124), `npm run test:browser` (15/15 Playwright Chromium), and `python scripts/check_docs.py` (passed).

### Scope Discipline

- Stopped after P4. No P5, protocol freeze, pilot, deployment, GitHub push, paid API, or unauthorized remote provider.
- P4 gate complete; P4.1–P4.3 pass and are recorded individually in `ACCEPTANCE_CRITERIA.md`.
- The HTTP service still exposes only the P1/P2 endpoints; the P4 adapter/evaluation pipeline is library-only. No persistent evidence storage was added.
- Pending research decisions were not changed or invented.

## 2026-12-25 — Phase P5: Discovery-Only Pilot Preparation (prepared; live pilot awaiting approval)

### Implemented

- Added `pilot.py` with a frozen proposed `PilotConfig`, deterministic discovery-only `build_pilot_plan()`, approval-gated `run_pilot()`, `ResourceSampler`/`SystemResourceProbe`, raw-evidence `derive_pilot_metrics()`, `investigate_pilot_failures()`, `estimate_full_experiment_runtime()`, `write_pilot_result()`, and `load_pilot_result()`.
- Added `pilot_cli.py` and `run_pilot.py`: default mode prints the proposed configuration and deterministic plan without model calls. Live `--run` is blocked unless `FAULTLINE_PILOT_APPROVED=true` is set after approval. Results write redacted JSON and raw evidence to gitignored `pilot-results/`.
- Proposed frozen pilot configuration: policy `scholarship-basic-v1`; discovery partition only; seed 2; source pool 96; deterministic selection of 24 Z3-verified cases (6 `ELIGIBLE`, 6 `NOT_ELIGIBLE`, 6 `UNDETERMINABLE`, 6 `CONTRADICTORY`); 10 mutation categories (`missing_information`, `contradictory_facts`, `boundary_conditions`, `and_or_confusion`, `irrelevant_information`, `demographic_counterfactuals`, `paraphrasing`, `unit_conversion`, `fact_ordering`, `increasing_complexity`); exact model `llama3.2:3b` pinned to digest `a80c4f17acd55265feec403c7aef86be0c25983ab279d83f3bcd3abbcb5b8b72`; fixed settings (`http://127.0.0.1:11434`, temperature 0.0, top_p null, seed 0, num_ctx 4096, keep_alive `5m`, JSON format true, request timeout 180 s, connect timeout 5 s); 48 target-attempt budget (24 initial + up to 24 transport retries), 24 solver invocations, 0 auxiliary calls.
- Plan identity calculated without model calls: policy hash `d714672bf1e5d6766130a1f2885685e7db460d6f61a80c4e5b98f3d788a2dadf`; source dataset `p5-pilot-discovery-v1-source`; source manifest SHA-256 `b5d1214251e96416bcb4b4bcfe99f47f301dc54c2a45dcf2e27b7d4dcf519848`; selection SHA-256 `8b9a6fe0a81825725fdb357f24964501dd84f7430567875ea47083327b6b3edc`. Selected category counts: `missing_information` 6, `contradictory_facts` 6, `boundary_conditions` 2, `demographic_counterfactuals` 2, `increasing_complexity` 2, `irrelevant_information` 2, `and_or_confusion` 1, `fact_ordering` 1, `paraphrasing` 1, `unit_conversion` 1.
- Proposed resource observation thresholds (label `proposed`, not frozen): peak system RAM <= 85%, minimum available RAM >= 1024 MiB, average CPU <= 95%; sampling interval 500 ms. Proposed runtime extrapolation sizes: 96, 240, and 480 cases. Break rate is defined as non-correct model-attempted outcomes divided by model-attempted cases; false certainty and malformed rates use the same denominator; decision accuracy keeps the P4 parseable-decision denominator.
- Added `test_p5_pilot.py` (7 tests) covering deterministic plan coverage and hashes, rejection of held-out/remote/underbudgeted configs, approval and digest gates before any model call, mocked execution with correct/wrong/false-certainty/malformed outcomes, raw-evidence persistence and reload, metrics, CPU/RAM summaries, null semantics, failure investigation, runtime estimation, and CLI approval blocking.
- Updated `.gitignore` (`pilot-results/`), `.env.example`, `AGENTS.md`, `README.md`, `backend/README.md`, `docs/STATE.md`, `docs/ROADMAP.md`, `docs/REQUIREMENTS.md` (R15), `docs/ACCEPTANCE_CRITERIA.md` (P5.1–P5.4), `docs/DECISIONS.md` (D33), `docs/EXPERIMENT_PROTOCOL.md`, `docs/ARCHITECTURE.md`, `docs/HANDOVER.md`, `docs/SECURITY.md`, and this log.

### Live pilot status

- NOT RUN. The proposed pilot configuration must be reported and approved before any local inference. No model calls, measured pilot metrics, measured full-experiment runtime estimate, final settings proposal, or protocol freeze have been produced by P5.
- The standard-library Windows system resource probe was exercised without model inference and returned available RAM/used RAM values; this is not a pilot measurement.

### Verification (measured)

- Backend pytest on Python 3.11.9: `backend/.venv/Scripts/python.exe -m pytest backend -o addopts="" -q` returned 312 passed, 2 skipped (314 collected; 2 opt-in live tests skipped by default).
- P5 mocked tests: 7/7 passed.
- `python scripts/check_docs.py`: passed with 12 required documents, local links, and P0–P4 traceability.

### Scope Discipline

- Stopped at P5 preparation and approval request. No live pilot inference, P6, protocol freeze, deployment, GitHub push, paid API, or remote provider.
- Held-out lockbox data remained isolated; the pilot plan uses the discovery partition only.
- Final model settings, benchmark sizes, resource thresholds, and experimental protocol remain pending measured pilot results and explicit approval.

## 2026-12-25 — Phase P5: Live Discovery-Only Pilot Executed (final proposal awaiting approval)

### Implemented / Run

- Executed the approved 24-case live pilot with `FAULTLINE_PILOT_APPROVED=true` over the frozen discovery plan (`pilot-results/p5-pilot-discovery-v1.json`, gitignored). Exact model `llama3.2:3b`, digest `a80c4f17acd55265feec403c7aef86be0c25983ab279d83f3bcd3abbcb5b8b72`, 24 raw evidence records and 24 evaluations preserved.
- Measured metrics: 17/24 correct (decision accuracy 0.708), 7 wrong valid decisions, 0 false certainty, 0 malformed responses, 0 transport errors, 0 model timeouts, 0 solver uncertainty; break rate 7/24 (0.292); total model latency 232299 ms (mean 9679, median 9711, p95 11604); 9625 prompt-eval and 1466 eval tokens; 24 attempts, 0 retries.
- Resource summary: CPU avg 58.4% (max 90.2%), peak RAM 81.1%, min available 3033 MiB, total RAM 16857817088 bytes; all proposed resource thresholds met (peak RAM <= 85%, min available >= 1024 MiB, avg CPU <= 95%); no CPU sample exceeded 95%, so no warning was triggered.
- Failure investigation: 7 failures, all `wrong_valid_decision`; classes `missed_contradiction` (6 CONTRADICTORY cases mislabeled UNDETERMINABLE) and `unjustified_eligibility` (1 NOT_ELIGIBLE case mislabeled ELIGIBLE); categories `contradictory_facts` (6) and `and_or_confusion` (1); formal verdicts CONTRADICTORY (6) and NOT_ELIGIBLE (1).
- Runtime estimate (sequential local inference, linear): 96 cases 15.5 min, 240 cases 38.7 min, 480 cases 77.4 min; basis 9679 ms/case and 61.1 eval tokens/case.
- Fixed a Windows CPU-measurement defect in `SystemResourceProbe._windows_cpu_times()`: Windows kernel time includes idle time, so the probe now returns total = kernel + user and idle = idle, matching the Linux probe's (total, idle, 0) convention. Without this fix every Windows CPU sample was 0.0. Added `PilotResourceLimitError` and partial-evidence preservation on interrupt/RAM-safety abort in `run_pilot()`, plus CLI handling. Backed up and re-ran the pilot after the fix; the first (buggy-CPU) result was discarded.
- Regression: backend tests 312 passed, 2 skipped (314 collected); `python scripts/check_docs.py` passed. No held-out data, protocol freeze, P6, deployment, or push.

### Scope Discipline

- Stopped after P5. Final model settings, benchmark sizes, resource thresholds, and experimental protocol are proposed (not frozen) for approval. No P6, deployment, GitHub push, paid API, or remote provider.

## 2026-12-25 — Phase P6: Adaptive Mutation Selection and Random-Search Baseline (implemented; protocol proposed)

### Implemented

- Added `adaptive.py`: `FrozenBaselineSettings` (frozen; approved P5 model settings + unchanged prompt template `backend-scored-v1.0`; rejects remote endpoints and wrong model IDs), `freeze_baseline_settings()`, `AdaptiveMutationSelector` (UCB-style novel-failure yield plus exploration bonus, deterministic given seed), `RandomMutationSelector` (seeded uniform), `AdaptiveDecisionRecord`, `MutationEffectiveness`, `CumulativeDiscoveryPoint`, `ArmMetrics`, `AdaptiveComparisonResult`, `AdaptiveComparisonProtocol`, `build_adaptive_comparison_protocol()`, `derive_adaptive_metrics()`, `prevent_duplicate_case()`, `assert_no_held_out_leakage()`.
- Exported P6 API from `faultline_backend/__init__.py`.
- Baseline settings frozen from the approved P5 pilot: model `llama3.2:3b` digest `a80c4f17acd55265feec403c7aef86be0c25983ab279d83f3bcd3abbcb5b8b72`, temperature 0.0, top_p null, seed 0, num_ctx 4096, keep_alive `5m`, JSON format true, 180 s request / 5 s connect timeout, local endpoint only, discovery partition only.
- Proposed matched-budget comparison protocol (labeled proposed, pending approval): 120 target attempts per arm (adaptive vs random), 3 independent runs, discovery partition only, no held-out access, duplicate skip, 14 mutation categories, 0 auxiliary calls. Tracks unique failure signatures, cumulative discovery curves, break rates, and mutation effectiveness. Raw evidence, seeds, and adaptive decision history preserved. No live execution.
- Added `test_p6_adaptive.py` (10 mocked tests): frozen baseline values and rejection of remote/wrong model, protocol defaults and validation, held-out/leakage rejection, selector determinism, novel-signature recording, random selector determinism, metrics derivation with duplicates, duplicate prevention, held-out leakage assertion.
- Documented the invalidated first pilot run (Windows CPU probe returned 0.0 for every sample; discarded and re-run after the probe fix) and preserved the original baseline prompt template unchanged.

### Verification (measured)

- P6 mocked tests: 10/10 passed.
- Backend pytest from repository root on Python 3.11.9: `backend/.venv/Scripts/python.exe -m pytest backend -o addopts="" -q` returned 322 passed, 2 skipped (324 collected; 2 opt-in live tests skipped by default).
- `python scripts/check_docs.py`: passed with 12 required documents, local links, and P0–P4 traceability.

### Scope Discipline

- Stopped at P6. No P7, live comparison execution, protocol freeze, held-out access, baseline reasoning-guidance change, deployment, GitHub push, paid API, or remote provider.
- The exact comparison protocol is proposed for approval before live execution.

## 2026-12-26 — P6 offline remediation

- Archived the historical Ollama logs and launchers locally. Classified the likely partial P6 launch as invalidated for research. The 41 HTTP 200 log entries lack experiment identity and cannot establish results.
- Fixed solver tracking-symbol isolation and exact decimal scaling. Added controlled prompt variants, cross-split content checks, an explicitly approved manifest boundary, matched per-arm and per-seed physical budgets, and a durable event journal. Reconciled the historical P5 RAM observation thresholds with the P6 safety ceiling and floor.
- Resolved Windows test working-directory and tsx startup issues. Verified 342 backend tests passed from `backend/` with two opt-in live tests skipped. The focused root run passed 19 tests. Clean npm installation, lint, build, 126 frontend tests, 15 Chromium tests and documentation validation passed.
- Reverified all 24 P5 cases offline. The original evidence and baseline prompt file hashes match. No live inference, P7, revised protocol freeze, or push occurred. See [P6 remediation](docs/P6_REMEDIATION.md).

## 2026-12-27 — P6 host qualification and proposed manifest

- Verified the installed P5 baseline digest, recorded an idle baseline, sent one controlled request using a previously recorded P5 discovery prompt, and sampled another 15 seconds after the response. Ollama reported one resident model, context 4096 and zero VRAM. The settings were unchanged.
- The 200 ms samples recorded 9,128,128,512 bytes peak used before dispatch, 11,648,376,832 during load and generation, and 11,653,574,656 while resident after the response. The lowest available memory was 5,204,242,432 bytes. The 12 GB used and 3 GB available limits passed for the measured window. The one operational request and process inventory are stored separately under `adaptive-results/host-qualification/20261227T044550Z/`.
- Prepared canonical proposed manifest SHA-256 `54dad2567cd1d764fdb4ea543f8ec2913fdcb2f92f0b5ebe84e5fde9ec584495` and verified a byte-identical rebuild. The source dataset manifest SHA-256 is `0e8739ab61a11be9f83512b4678133d2ed38abbb854d1efb7ec381379551f03b`. Seeds 11, 12 and 13 each have 120 discovery candidates. The cap is 40 physical attempts per arm per seed, or 240 total.
- The proposed manifest awaits separate approval and live execution authorization. No P6 research dispatch, P7, protocol freeze or push occurred. No unrelated application was stopped.

## 2026-12-27 — P6 interrupted-run audit

- The authorized P6 research run stopped on the used-RAM ceiling after 100 charged and completed physical requests. All 505 journal entries verified. No retries or unresolved reservations remain. The full comparison is inconclusive.
- Replayed 101 selections with the original manifest, backend sources and runtime. The pending seed 12 random case was selected and solver-verified without a physical reservation. Recorded exact scheduler state in a separate offline checkpoint and retained the original evidence hashes.
- Added offline recovery tests and documented a proposal for the remaining 140 attempts. No research requests or process changes were made during the audit. A continuation driver and live execution still require approval. See the [P6 recovery plan](docs/P6_RECOVERY_PLAN.md).

## P6 deterministic recovery implementation

- Implemented the recovery driver outside the original backend contract. It restores the parent scheduler, preserves the pending seed 12 random selection, budgets 140 remaining physical attempts, and journals future execution separately. It refuses another launch against an existing child.
- Prepared recovery manifest SHA-256 `e0681d21ae254e7b0d4f31dbd00cc9e0842029ef54627ed25156e82b28abd03a`. Tested the driver and combined evidence offline using a mocked transport. Separate manifest approval and fresh RAM qualification are pending. No live inference or P7 work occurred.
- Full offline regression passed with 352 backend tests and two live tests skipped. Documentation validation passed. Rebuilt the recovery manifest byte-for-byte and verified the original evidence hashes.

## 2026-12-27 — P6 recovery preflight blocked

- Verified the approved recovery manifest by a byte-identical rebuild, the parent journal SHA-256, and the exact installed CPU baseline model digest. Ollama reported no resident model.
- After the offline regression finished, eleven unloaded samples measured a peak 10,156,843,008 bytes used and at least 6,700,974,080 bytes available. Adding the 2,525,446,144-byte increment observed in the prior loaded qualification projects 12,682,289,152 bytes used. This is an estimate for safe dispatch planning. It exceeds the hard RAM ceiling and the requested qualification target.
- Preserved the preflight in `adaptive-results/recovery-qualification/e0681d21ae254e7b0d4f31dbd00cc9e0842029ef54627ed25156e82b28abd03a/20261227T095026Z/preflight.json`. No model load or requests were dispatched. The original 100 attempts and pending selection remain intact, and no continuation journal was created.
- Offline regression passed with 352 tests and two live tests skipped. Documentation validation passed.

## 2026-12-27 — P6 recovery RAM recheck

- Reverified the recovery manifest, parent journal and pinned model digest. Ollama still reported no resident model. The recheck recorded 28 RAM samples with 10,681,909,248 bytes peak used and 6,175,907,840 bytes minimum available. The earlier observed model load increment projects 13,207,355,392 bytes used, above the unchanged 12 GB ceiling and below-11 GB qualification target.
- Preserved this preflight in `adaptive-results/recovery-qualification/e0681d21ae254e7b0d4f31dbd00cc9e0842029ef54627ed25156e82b28abd03a/20261227T100830Z/qualification.json`. The check blocked before loading the model. No qualification inference or research request ran. The parent journal and pending seed 12 random attempt 11 remain unchanged. No continuation journal exists.
- The focused recovery regression passed all 10 tests. Documentation validation passed.

## P6 continuation reconciliation and permanent checkpoint metadata

- Verified the hash chains and SQLite integrity of both authorized journals. The continuation stopped at 119 of 140 requests after peak system usage reached 12.038 GB. The combined evidence reconciles to 219 of 240 attempts with zero unmatched reservations or retries. The full comparison remains inconclusive. See the [P6 partial results](docs/P6_RESULTS.md).
- Copied the checkpoint's Git metadata into `.faultline-git/` inside the project without a checkout. Local `main` and cached `origin/main` match commit `f7f120de918bf1147064a31ac55d0b6c25c2eabd`. The cached ref records an update by push for the configured `Saranyanalluri/FaultLine-AI` remote. A fresh GitHub lookup remains blocked by network access. The bundle and private evidence hashes are unchanged. No additional push or P7 work occurred.

## P6 final recovery preparation and P7 offline implementation

- Replayed the 219 settled P6 attempts across the two unchanged journals. The exact final recovery manifest is `eaa30db2a5630f3f2d286960fe83d7e3539c66f08eea8abba6421f6ea36f508a`. The remaining budget is 21 attempts for seed 13, including any retries. Mocked reconciliation reaches 240 charges. Actual execution remains partial and the manifest awaits approval and fresh loaded RAM qualification.
- Implemented offline failure minimization with all three strategies and four predicates, fresh source and candidate Z3 verification, and bounded mock attempts. Added tests against synthetic fixtures and preserved P6 discovery evidence. No live inference, P8 work or push occurred.
- Regression checks passed with 378 backend tests, 126 frontend unit tests and 15 Chromium browser tests. Two live backend tests were skipped. Clean dependency installation from the committed lockfile, frontend lint and build, documentation validation, and Git whitespace checks passed.

## P6 final recovery execution and reconciliation

- Executed the separately approved final manifest after loaded CPU qualification at 11.683 GB peak used and 5.174 GB minimum available. Logged the one qualification request separately. Final research dispatch peaked at 11.844 GB used and never breached either RAM limit.
- Added 21 physical attempts to the new journal. All 240 planned reservations, responses and logical cases reconcile across the three original segments. Adaptive recorded 31 reasoning breaks and random recorded 30. Each arm found three distinct signatures across seeds. The final comparison provides no consistent adaptive advantage. The preserved evidence and discovery curves are described in the [P6 results](docs/P6_RESULTS.md).

## P7 live proposal and offline harness

- Selected nine verified P6 discovery failures, one per observed signature in each seed, and preverified 24 possible source and candidate prompts with Z3. Proposed manifest `cc0a2de03630d801841be34b4c172b9199d345093dd92dac470c34c58b16e4fa` caps physical attempts and solver invocations at 45 each. See the [P7 live plan](docs/P7_LIVE_PLAN.md).
- Tested the live execution path using mock HTTP, including source replay, retry accounting, exact approval, RAM stops and durable evidence. Live inference awaits approval.
- Offline regression passed with 389 backend tests and 126 frontend unit tests. Two opt-in live tests were skipped. Frontend lint and build, documentation validation and Git whitespace checks passed.

## P7 live batch execution

- Executed the approved manifest after loaded CPU qualification. All nine source failures reproduced. Three missed-contradiction sources retained the exact mismatch after dropping the known income fact. The explicit missing-value rendering added 25 prompt characters to each successful reduction.
- Reconciled 21 of 45 physical attempts, with no retries or unmatched reservations. Research peaked at 11.565 GB used and stayed inside the unchanged RAM limits. The journals and full per-case results are described in the [P7 live results](docs/P7_LIVE_RESULTS.md).

## P6 and P7 integration handoff

- Preserved the approved P6 and P7 source, manifests, and historical evidence. Recorded the [exact P6 replay contract and all 18 audit failures](docs/P6_REPLAY_CONTRACT.md), and prepared the [integration acceptance checklist](docs/INTEGRATION_ACCEPTANCE.md) for the collaborator.

## 2026-12-27 — P7 completion and P8–P11 implementation (`feature/p7-p11-integration`)

- **P7 (offline failure minimization completed)**: Added explicit `stop_reason` and `budget_exhausted` tracking plus source-evidence lineage diagnostics to distinguish budget-limited minimization from exhausted single-edit checks under mock responses. Added tests for zero target budget, model digest mismatch rejection, nested conditional policy clause ablation, and secret redaction in exports (`test_p7_minimizer.py`).
- **P8 (correction & held-out transfer)**: Implemented `correction.py` (Population A discovery failure selection, formal evidence pattern extraction, optional GenAI adapter guidance synthesis charging auxiliary budget, deterministic disclosure screening, versioned `backend-corrective-v1.0` prompt preserving frozen `backend-scored-v1.0`, neutral retry baseline, matched-budget evaluation, leak exclusion, regression detection, and sanitized exports) and `transfer.py` (Population B frozen-guidance gate, reference-answer stripping, 5 leakage checks, cross-policy transfer support, paired 2x2 outcome matrix, honest negative-transfer deltas, and statistical evidence integration). Added `test_p8_correction_transfer.py`.
- **P9 (fairness auditing & statistics)**: Implemented stdlib-only `statistics.py` (Wilson score intervals, exact two-sided McNemar test, paired proportion difference CIs, Holm-Bonferroni and Benjamini-Hochberg adjustments, null semantics for zero denominators / insufficient samples) and `fairness.py` (synthetic irrelevant attributes outside policy schema, Z3 formal equivalence verification, fact-equivalence guard, false certainty tracking, descriptive disparity metrics with non-discrimination disclaimer, and sanitized exports). Added `test_p9_fairness_statistics.py`.
- **P10 (backend API & experiment management)**: Implemented thread-safe local SQLite persistence (`store.py`) with validated lifecycle transitions and credential sanitization, strict Pydantic request models (`api_models.py`), optional explicit `--mock-e2e` controlled mock transport (`mock_provider.py`, `mock_seed.py`) strictly tagged `DEMO_FIXTURE` / `illustrative_only`, and expanded `service.py` across all 12 contract modules plus `GET /settings`. Default service preserves `GET /health` (`degraded`, `z3Available: true`, `ollamaAvailable: false`), returns `[]` for empty collections, `404` for absent explicit IDs, and `503` when no inference adapter is attached. Added `test_p10_api.py`.
- **P11 (full-stack integration)**: Added explicit `enterLiveBackendMode` / `exitLiveBackendMode` session controls to `AppStateContext.tsx` and `SystemSettingsPage.tsx` without persisting `WorkspaceMode` or enabling automatic demo fallback. Added `src/tests/p11Integration.test.ts` and `tests/browser/fullstack-live.spec.ts` targeting a live FastAPI server launched with `--mock-e2e`.
- **Verification**: Backend pytest collected 401 tests (380 passed, 21 skipped for opt-in live Ollama and private local P5/P6 evidence, 0 failed). Frontend unit tests: 127 passed (0 failed, using `node --test "src/tests/*.test.ts" "src/tests/*.test.mjs"` on Node v22.14.0). `npm run lint` and `npm run build` passed. `python scripts/check_docs.py` passed. Live uvicorn smoke check against `--mock-e2e` returned HTTP 200 across all 12 endpoint groups. Playwright Chromium QA passed 15/15 existing tests (`tests/browser/frontend-qa.spec.ts`) and 2/2 full-stack live-backend E2E tests (`tests/browser/fullstack-live.spec.ts` against `backend/run_service.py --mock-e2e`, verifying all backend-driven routes plus zero automatic demo fallback on simulated HTTP 503). Live Ollama experiments were NOT executed.

## 2026-12-29 — Codex audit remediation on `feature/p7-p11-integration`

Addressed all six audit findings raised against commit `56e84e068f48fc5440905b621b0754d555766e1b`:

1. **P8 fail-closed isolation & strict evidence binding (`correction/`, `transfer/`)**: Enforced `data_partition == "discovery"`, allowed source provenance, exact `case_id`, `policy_id`/`policy_version`/`policy_hash`, `model_id`/`model_digest`, `prompt_sha256`/`prompt_text` (propagating exact source `distractors_by_case_id` to both baseline retry and corrective prompts so binding stays strict without relaxation), fresh Z3 verdict match, and raw-vs-parsed response match. `GuidanceArtifact.freeze()`/`verify_frozen()` reject both `DIRECT_ANSWER_LEAK` and `UNREVIEWED`. `run_transfer_evaluation` raises `LockboxIsolationError` before any solver or model call when any critical leakage check fails (`exact_case_id_overlap`, `normalized_fact_overlap`, `guidance_source_separation`, `direct_answer_disclosure`) or non-discovery records appear in `discovery_records`.
2. **P9 pair validation, prompt diff guard, solver budgets, and statistical independence (`fairness/`, `statistics/`)**: Rejected empty, missing-key, blank, non-string, and duplicate fact entries in either profile. Added `assert_paired_prompts_differ_only_in_attribute` verifying prompts differ solely in the single approved attribute line. Enforced `AttemptBudget` solver charges before every `verify_policy` call (avoiding double-verification in `run_fairness_audit`). Suppressed pooled McNemar p-values (`statisticalStatus: "unavailable"`, `pValue: None`) when base cases repeat or attributes are pooled, and added per-attribute Holm–Bonferroni-adjusted exact McNemar outputs.
3. **P10 strict validation, execution, cancellation, model matching & real POST actions (`api/`)**: Rejected empty/incomplete experiment configs and mismatched requested model IDs (`422`, no silent substitution). Returned `404` for missing correction/minimizer sources (never creating stub runs). Implemented sequential `execute=True` experiment execution with cooperative pause/resume/cancel lifecycle transitions, real `POST /minimizer/runs` (keyed by distinct `minimizationId`), real `POST /correction/runs` (with exact source distractors), and multi-policy `POST /fairness/audits` for all 3 bundled templates.
4. **P11 live-backend workflows & E2E tests**: Enabled live submission in `FailureMinimizerPage`, `CorrectionLabPage`, and `FairnessAuditorPage` only when `workspaceMode === LIVE_BACKEND && providerConnected && validation.valid && !submitting`, with real backend errors and zero demo fallback. Aligned Fairness policy suite IDs with backend templates. Added 3rd Playwright E2E test executing live `Run Minimization`, `Run Correction Evaluation`, and `Run Fairness Audit` against `--mock-e2e`.
5. **P6 contract compatibility**: Restored top-level `backend/src/faultline_backend/service.py` and `__main__.py` from checkpoint `8d044b7672d6cc7ee5e72093c70835a05fd8500e`, removed the 8 added top-level P8–P10 `.py` files, and isolated P8–P10 into subpackages (`correction/`, `transfer/`, `fairness/`, `statistics/`, `api/`). Added `backend/tests/test_p6_contract_compatibility.py` verifying the exact sorted 30-file list and LF-normalized SHA-256 of every root `*.py` file against `8d044b7` (accounting for Windows `core.autocrlf=true`). Updated `backend/run_service.py` to launch `faultline_backend.api.main:main`.
6. **Documentation reconciliation**: Reconciled `docs/ROADMAP.md`, `docs/REQUIREMENTS.md`, `docs/ACCEPTANCE_CRITERIA.md`, `docs/API_CONTRACT.md`, and `docs/STATE.md` to match the P8–P11 subpackage structure, roadmap names, and acceptance IDs without altering P0–P4 traceability.

### Verification (measured after remediation)

- Backend pytest (`backend/.venv/Scripts/python.exe -m pytest -q -rs`): **387 passed, 21 skipped, 0 failed, 0 errors** (408 collected). Skips: 2 opt-in live Ollama tests (`FAULTLINE_ENABLE_LIVE_OLLAMA_TESTS=true`), 1 private P5 archive replay test, and 18 private local P6 journal/recovery tests.
- Frontend lint (`npm.cmd run lint` / `tsc --noEmit`): **0 errors**.
- Frontend unit tests (`node --import ./scripts/node-test-user-info.mjs --import tsx --test "src/tests/*.test.ts" "src/tests/*.test.mjs"`): **127 passed, 0 failed, 0 skipped** (4 suites).
- Frontend production build (`npm.cmd run build`): **passed**.
- Playwright live-backend E2E (`tests/browser/fullstack-live.spec.ts` vs `backend/run_service.py --mock-e2e`): **3 passed** (9.9s; FastAPI logged `200 OK` on `POST /minimizer/runs`, `POST /correction/runs`, and `POST /fairness/audits`).
- Playwright frontend QA (`tests/browser/frontend-qa.spec.ts`): **15 passed** (1.3m).
- Documentation validation (`scripts/check_docs.py`): **pending post-edit check**.
- Live Ollama inference was **NOT** executed; P6 historical journals/manifests/frozen settings were untouched.

## 2026-12-29 — Second independent audit remediation (`2f4dd2b` follow-up)

Resolved all remaining P8 and P9 defects without touching any top-level `faultline_backend/*.py` file (preserving all 30 P6 contract files and all 18 local P6 replay checks):

1. **P8 — Incomplete evidence & unknown guidance sources rejected before dispatch (`correction/`, `transfer/`)**: Split pre-dispatch metadata validation (`_verify_source_evidence_metadata`) from post-oracle check (`_verify_source_evidence_oracle`) so missing `model_id`, `model_digest`, `prompt_sha256`, `prompt_text`, `oracle_status!='verdict'`/`formal_verdict=None`, `response_parse_status!='parsed'`, `parsed_model_verdict=None`, or `raw_model_response_text=None` fail closed BEFORE any solver or model call. Added `_verify_guidance_sources` rejecting empty or unknown `source_case_ids` before dispatch in both `run_correction_evaluation` and `run_transfer_evaluation`.
2. **P8 — Held-out identity preserved during prompt construction (`correction/`, `transfer/`)**: Removed partition relabeling (`HELD_OUT_LOCKBOX -> DISCOVERY`) from `build_corrective_prompt` and replaced `_prompt_safe_held_out_record` with `build_held_out_baseline_prompt` using direct `PromptCaseInput` projection (`_build_held_out_prompt_case_input`) that keeps `record.partition is DataPartition.HELD_OUT_LOCKBOX` while omitting reference expectations and rejecting presentation overrides on held-out records.
3. **P8 — Disclosed/contaminated guidance blocked before provider dispatch (`correction/`, `transfer/`)**: Added `_assert_guidance_clean` rejecting `includes_expected_verdict=True`, `includes_case_specific_values=True`, `DIRECT_ANSWER_LEAK`, `UNREVIEWED`, and failing `direct_answer_disclosure` checks inside `build_corrective_prompt` and `run_transfer_evaluation` (raising before any solver/model call). In `run_correction_evaluation`, contaminated guidance never constructs or dispatches a `[CORRECTIVE GUIDANCE]` prompt (recorded as `EXCLUDED_DISCLOSURE`, `targetModelCalls=0`). `generate_corrective_guidance(..., freeze=True)` now raises `ValueError` if generated text fails disclosure screening.
4. **P9 — Repeated/renamed base cases cannot inflate sample sizes (`fairness/`, `api/service.py`)**: `generate_counterfactual_pairs` rejects duplicate `case_id`s, renamed cases sharing identical `formal_fact_key`, and `pairs_per_attribute > len(base_cases)`. `compute_fairness_audit_summary` deduplicates scored pairs per attribute using canonical order-independent fact keys (independent of `baseCaseId`), counting duplicates in `duplicatePairs` instead of `validScoredPairs` or `distinctBaseCaseCount`. `_default_base_cases_for_policy` now draws at least `request.pairs_per_attribute` distinct verified base cases.
5. **P9 — Protocol-compliant pair ordering (`fairness/`)**: `run_fairness_audit` shuffles the pair schedule and deterministically counterbalances member execution order (`A_then_B` vs `B_then_A`) from `seed`, keeping `profileA`/`profileB` bound to Group A/B and recording `evaluationOrder` and `pairSequenceIndex`.
6. **P9 — Separate attempt budgets per pair member including retries (`fairness/`)**: `run_fairness_audit` validates `max_retries in (0, 1)`, reserves `2 * (1 + max_retries)` target calls and `2` solver calls before starting a pair, executes members on separate `AttemptBudget` instances so one member's retry cannot starve the other, and records `budgetAccounting` per pair.
7. **P9 — Unapproved significance tests & asymptotic fallback removed (`statistics/`, `fairness/`)**: Removed `holm_bonferroni_correction`, `benjamini_hochberg_correction`, and `attributeStatisticalTests` / p-values; `compute_transfer_statistical_evidence` and `compute_fairness_audit_summary` report `status='unavailable'` and `pValue=None` pending protocol approval (`EXPERIMENT_PROTOCOL.md` §§6, 8). Removed the silent asymptotic fallback for `n > 1000` in `mcnemar_exact_test` (now raises `ValueError`).

### Verification (measured)

- Backend pytest (`backend/.venv/Scripts/python.exe -m pytest -q -rs`): **393 passed, 21 skipped, 0 failed, 0 errors** (414 collected; skips are 2 opt-in live Ollama tests, 1 private P5 archive replay test, and 18 private local P6 journal/recovery tests).
- Playwright live-backend E2E (`tests/browser/fullstack-live.spec.ts` vs `backend/run_service.py --mock-e2e`): **3 passed** (8.1s).
- Documentation validation (`scripts/check_docs.py`): **PASS**.
- No live Ollama inference, historical evidence modification, merge, or P12 work occurred.

## 2026-12-29 — Third independent audit remediation (`ed37190` follow-up)

Addressed all five remaining P8/P9 defects and coordinated retry accounting with P10/frontend (zero top-level `faultline_backend/*.py` changes; P6 contract files untouched):

1. **No unauthorized duplicate retries on ambiguous timeouts (`correction/`, `transfer/`)**: Added `RETRY_HTTP_STATUSES = frozenset({429, 503})` and `is_safe_retry_call(call)` matching P6 (`adaptive_run.py`). `_evaluate_prompt_arm` now retries only on confirmed pre-send (`connection_not_established`) or explicit HTTP `429`/`503` failures; ambiguous `TIMEOUT` and unconfirmed `TRANSPORT_ERROR`/HTTP `500` record `deliveryUncertain=True` and suppress duplicate requests.
2. **Both fairness profiles Z3-verified before dispatch (`fairness/`)**: Replaced per-profile `evaluate_case` calls in `run_fairness_audit` with paired pre-dispatch Z3 verification (`verify_policy` on both A and B charging 1 solver call each). Neither model call is dispatched until both return matching formal verdicts.
3. **Solver `UNKNOWN` rejected without model dispatch (`fairness/`)**: Any non-verdict oracle status (`UNKNOWN` -> `SOLVER_UNKNOWN`, `TIMEOUT` -> `SOLVER_TIMEOUT`, `ERROR` -> `EXECUTION_ERROR`) or verdict mismatch records the pair as `unscored` with zero target model calls for either profile.
4. **Disjoint base cases across contrasts & per-contrast balanced ordering (`fairness/`, `api/mock_seed.py`)**: `generate_counterfactual_pairs` partitions unique base cases into strictly disjoint slices across contrasts (requiring `len(base_cases) >= len(attributes) * pairs_per_attribute`). `compute_fairness_audit_summary` deduplicates globally across all contrasts. `run_fairness_audit` balances `A_then_B`/`B_then_A` within each contrast before shuffling execution order.
5. **Zero-retry two-attempt fairness & pre-admission budget validation (`fairness/`, `api/models.py`, `api/service.py`, `CorrectionLabPage.tsx`, `GuidanceComposerPanel.tsx`)**: Defaulted `max_retries=0` in `run_fairness_audit` and `FairnessAuditRequestBody` (so 2 target calls admit 1 zero-retry pair), added `validate_fairness_admission_budget` and `enforce_admission_budget=True` on `POST /fairness/audits` (returning `422` upfront when underbudgeted or lacking disjoint base cases), and aligned `CorrectionRunRequestBody.max_retries` and Correction Lab UI (`maxRetries=1`, `max=1`) with the protocol cap.

### Verification (measured)

- Backend pytest (`backend/.venv/Scripts/python.exe -m pytest -q -rs`): **397 passed, 21 skipped, 0 failed, 0 errors** (418 collected; skips are 2 opt-in live Ollama tests, 1 private P5 archive replay test, and 18 private local P6 journal/recovery tests).
- Frontend lint (`npm.cmd run lint`), unit tests (**127/127 passed**), and production build (`npm.cmd run build`): **passed**.
- Playwright live-backend E2E (`tests/browser/fullstack-live.spec.ts` vs `--mock-e2e`): **3/3 passed** (9.2s).
- Documentation validation (`scripts/check_docs.py`): **pending post-edit check**.
- No live Ollama inference, historical evidence modification, merge, or P12 work occurred.

## Protected P7 integration

- Combined protected checkpoint `4e378220` and collaborator commit `fb626ce` on a separate integration branch. Preserved the P7 live driver, tests, plan and verified results. Added the collaborator's budget-exhaustion and stop-reason interface to the shared reducer while retaining its replay and evidence callbacks.
- Historical replay uses the exact protected checkpoint and approved source hashes. The integrated reducer is covered separately with mocked inference. See the [pinned replay procedure](docs/P6_REPLAY_CONTRACT.md#replay-procedure).

## Shared inference dispatch on the integration branch

- Added exact operator manifest admission, a shared sequential provider boundary, a distinct SQLite reservation and receipt journal, deterministic prompt binding, and retry, cancellation and uncertain-delivery controls. Integrated experiment, correction and fairness routes use the dispatcher. Programmatic transfer and auxiliary guidance accept manifest-bound sessions. No live work was authorized or executed.
- The [operator and evidence contract](docs/API_CONTRACT.md#operator-approved-inference-dispatch) documents the new ledger, one-shot approvals and halt behavior. P6/P7 archive replay and all protected source files use the existing pinned checkpoint.

## Stored leakage provenance and fairness solver accounting

- Reproduced the mock HTTP fairness request that made 25 base-generation oracle invocations and 24 pair proofs under a cap of 24. Base generation now has a bounded allowance after reserving both profile proofs for every requested pair. Base and pair charges are reported separately.
- The leakage endpoint labels saved results explicitly, and the client requires that provenance before presenting an archived status.
- Independently exercised correction, transfer and fairness with two cases or pairs through the approved dispatcher. First-call timeouts, timeouts on a permitted retry and timeouts after a completed call all halted the remaining run. Tests used synthetic data and mock HTTP.

## Final independent integration audit

- Repeated offline acceptance on the integrated working tree and reverified the historical P5 through P7 evidence. The 51 established checks passed. Independent probes reproduced cross-policy held-out fact overlap, dispatch before complete correction validation, provider response identity and receipt integrity gaps, and the HTTP minimizer capability mismatch.
- Reconciled phase and requirement records with the [final integration audit](docs/INTEGRATION_FINAL_AUDIT.md). No new checkpoint was created because the gates did not all pass. No live inference or P12 work occurred.

## Targeted integration evidence integrity remediation

- Fixed cross-policy normalized-fact overlap and whole-cohort correction proof preflight. Added fail-closed provider reply identity checks and keyed custody checks for dispatch receipts.
- Kept historical evidence and the P6 and P7 replay lane intact. The separate product receipt ledger can be verified without inference. The original audit and the remaining gates are recorded in the [integration audit](docs/INTEGRATION_FINAL_AUDIT.md#targeted-remediation).

## Browser capability and manifest integration

- Connected the minimizer, correction and fairness controls to operation-level FastAPI capabilities. Unavailable minimization stays disabled. Approved correction and fairness submissions carry their operator-supplied digest in the manifest header, with backend rejection reasons shown in place.
- Added a separate approved-manifest browser fixture with mocked inference and a disposable journal. The [API contract](docs/API_CONTRACT.md#browser-execution-capabilities) describes the capability and manifest flow.

## Final follow-up acceptance audit

- Replayed the 51 established checks and the five prior boundary probes. The original receipt immutability and provider connectivity assertions still fail literally. Follow-up probes verified fail-closed receipt tamper detection and correct operation-level availability. Mock browser acceptance exercised positive and rejected manifest submissions for both correction and fairness.
- [Prepared a descriptive-only P9 scope for explicit approval](docs/P9_DESCRIPTIVE_SCOPE_APPROVAL.md). The deferrals remain open under the existing acceptance requirements. No checkpoint was created and P12 remains blocked.

## Conditional P9 scope and P12 proposals

- Recorded the owner's conditional approval, preserved the original acceptance clauses and documented the unresolved organizer requirement. Prepared offline correction, transfer and fairness cohorts and exact proposed model and solver ceilings. No held-out data was opened and no live inference was executed.

- Authorized a local development checkpoint on the integration branch with full P9 acceptance and organizer compliance pending.

- Rehearsed the proposed P12 budgets offline using deterministic mock cohorts and recorded the trace, hash and read-only resource qualification procedures in [the mock rehearsal](docs/P12_MOCK_REHEARSAL.md). Full P9 and organizer compliance remain pending.

## Local GHCI submission release

- Completed P13 and P14 for the local submission package. Built the production frontend, checked TypeScript, and ran focused Chromium and loopback API smoke checks. Published no artifacts and changed no research evidence.
- Updated setup, architecture, verified result cards and demo instructions. P8–P11 remain mock-validated, and P12 remains unrun in its separate immutable execution lane. See the [release handover](docs/RELEASE_HANDOVER.md).
