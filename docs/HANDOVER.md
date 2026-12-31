# FaultLine AI | Project Handover through P6 remediation

For the final GHCI handover, see [release handover](RELEASE_HANDOVER.md). The record below preserves the earlier P6 remediation snapshot.

## 1. Historical Status

- Frontend phases F0–F12 and backend P0–P5 are complete. P6 underwent offline remediation after the historical apparent partial launch was invalidated. The revised comparison remains pending. See [P6 remediation](P6_REMEDIATION.md).
- A local FastAPI service exists with `/health`, policy read/validation, and `POST /oracle/verify` endpoints. Z3 is available. P4 adds a library-only local Ollama adapter and Z3 evaluation pipeline; no HTTP inference endpoint or full experiment runner is exposed. Most live-backend experiment actions remain unavailable.
- All 12 modules are implemented with synthetic demonstration fixtures only. Execution controls stay disabled until a verified backend experiment runner exists.
- The original P5 pilot is complete and was independently replayed from its archived evidence. No revised P6 approval manifest exists.

### What is implemented

- React 19 + strict TypeScript + Vite 8 + Tailwind CSS v4 frontend.
- All 12 routes, design system, accessible shell, lazy route loading.
- Typed API client, runtime validators, provenance guards, isolated demo fixtures, and credential-stripping exports.
- npm packaging with committed `package-lock.json`; Node.js `^20.19.0 || >=22.12.0`, npm `>=10.0.0`.
- 126 automated frontend tests, 15 Playwright Chromium browser tests, and documentation checks.
- Python 3.11 P1 backend foundation: Pydantic policy DSL matching schema `1.0.0-provisional`, explicit applicant fact states, structural validation, canonical serialization, semantic SHA-256 hashing, synthetic templates, local FastAPI service and `/health`, server-side env-only secrets and redaction, lockbox isolation, and Arena snapshot contract.
- P2 Z3 oracle: pinned `z3-solver==5.5.0.0`, exact DSL/domain/fact translation, dual-query `/oracle/verify`, separate UNKNOWN/timeout/execution-error handling, exact-string witnesses, labeled unsat cores, reproducible solver queries, deterministic lockbox-safe prompts, distinct outcome event types, and physical attempt accounting.
- P3 generation and evidence layer: seeded synthetic applicant generation, all 14 mutation categories, policy-engine and Z3 validation, canonical deduplication, mutation lineage, deterministic failure signatures and dataset manifests, generated/rejected/verified/unscored separation, discovery/held-out isolation, prospective change log, raw-evidence metric recomputation, pilot-gated protocol freeze, and provider access approval rules.
- P4 local adapter and evaluation layer: `ollama_adapter.py` (approved local endpoint, model discovery, exact model identity, configurable settings/timeouts, runtime contract validation, redaction), `response_parsing.py` (strict JSON verdict parsing), `evaluation.py` (Z3-first scoring, distinct incorrect/false-certainty/malformed/transport/model-timeout/solver-uncertainty outcomes, budget and one-retry enforcement, extended raw evidence with latency, separate correction-cohort/held-out-transfer scorecards). One opt-in live local `llama3.2:3b` run scored `ref-basic-eligible` as `correct` (`ELIGIBLE`).
- P5 pilot preparation layer: `pilot.py` (deterministic 24-case discovery-only plan, frozen proposed config and exact model digest pin, raw-evidence metrics, CPU/RAM sampler, failure investigation, runtime estimator, approval gate), `pilot_cli.py`, and `run_pilot.py`. Verified by 314 collected backend tests (312 pass and 2 opt-in live tests skip by default). The completed discovery-only pilot is archived.

### What is proposed (not implemented)

- Remaining HTTP contract endpoints beyond `/health`, policy read/validation, and `/oracle/verify`.
- HTTP inference and experiment endpoints, public evidence APIs, the minimizer, correction and transfer analysis, live fairness auditing, and registry persistence remain future work. The P6 comparison has a private runner and durable journal for future specifically approved execution.

### What is unverified

- The P5 archive records the discovery pilot. Demonstration figures remain illustrative. No valid completed P6 benchmark is available.
- No research claim is verified: not failure rates, correction transfer, fairness, minimizer minimality, or adaptive-versus-random comparison.
- The HTTP service exposes no inference endpoint, so `/health` honestly reports `degraded` with `z3Available: true` and `ollamaAvailable: false`. The P4 adapter can call an approved local Ollama endpoint through the Python library only.
- Chromium browser QA is complete; screen-reader, non-Chromium, and physical-device checks remain unverified (section 7).

## 2. Repository Structure

```text
FaultLineAI/
  AGENTS.md                  Contributor and phase rules
  README.md                  Setup and scripts
  DEVELOPMENT_LOG.md         Phase-by-phase change and verification log
  package.json               Scripts, engines, dependencies
  package-lock.json          npm lock file
  vite.config.ts             Vite config
  tsconfig.json              Strict TypeScript config
  scripts/check_docs.py      P0 documentation traceability check
  backend/
    README.md                P1 scope, environment variables, and commands
    pyproject.toml           Python 3.11 package and pytest config
    requirements.txt         Exact runtime pins
    requirements-dev.txt     Exact runtime and test pins
    run_service.py           Local service launcher
    src/faultline_backend/   DSL, validation, canonical I/O, templates, service, secrets, lockbox, Arena, Z3 oracle, prompts, events, budget, mutations, dataset, evidence, protocol, providers, P4 adapter/evaluation, P5 pilot
    run_pilot.py             P5 discovery-only pilot CLI (plan by default; --run requires approval)
    tests/                   314 pytest tests and frontend export fixture
  docs/
    STATE.md                 Current phase, scope, unverified checks
    ROADMAP.md               F0–F12 frontend phases and P0–P14 backend roadmap
    REQUIREMENTS.md          Backend requirements R01–R14
    ACCEPTANCE_CRITERIA.md   Phase gate checks P0.1–P4.3
    ARCHITECTURE.md          Frontend, P1 policy foundation, and proposed backend architecture
    FRONTEND_ARCHITECTURE.md Detailed frontend structure
    API_CONTRACT.md          Provisional HTTP/JSON contract (47 endpoints)
    EXPERIMENT_PROTOCOL.md   Planned experiment rules
    SECURITY.md              Security policy and requirements
    RESPONSIBLE_AI.md        Responsible AI boundaries
    DECISIONS.md             Decision register
    HANDOVER.md              This document
    *_SCHEMA.md              Module data contracts (policy, experiment, evidence, adaptive, correction/transfer, fairness, registry)
    FRONTEND_QA_REPORT.md    F10 audit results
  src/
    app/                     Shell, router (lazy routes), navigation
    components/              UI primitives and layout
    features/                One folder per module + shared evidence components
    services/                API client, validators, repositories
    state/                   App state context
    fixtures/                Synthetic demo data
    tests/                   124 tests (node:test + tsx)
    tokens/                  Design tokens
    types/                   TypeScript contracts
    utils/                   Pure logic and export helpers
```

## 3. Startup and Verification Commands

Run from the repository root on Windows, macOS, or Linux:

```sh
npm ci
npm run dev       # development server on http://localhost:3000
npm run lint      # strict TypeScript check
npm run build     # production build in dist/
npm run preview   # preview the production build
npm test          # run all 124 tests
npm run clean     # remove dist/
python scripts/check_docs.py
```

Use npm only. Do not use `--legacy-peer-deps`.

### Backend P1/P2 checks and local service (Python 3.11)

Windows from the repository root:

```sh
py -3.11 -m venv backend/.venv
backend/.venv/Scripts/python.exe -m pip install -r backend/requirements-dev.txt
backend/.venv/Scripts/python.exe -m pytest backend
backend/.venv/Scripts/python.exe backend/run_service.py
```

POSIX:

```sh
python3.11 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements-dev.txt
backend/.venv/bin/python -m pytest backend
backend/.venv/bin/python backend/run_service.py
```

The service binds `127.0.0.1:8000` by default and reads server-side environment variables only (never `.env` files). Docker is optional.

## 4. Integration Points for Backend Development

- **Contract**: `API_CONTRACT.md` lists all endpoints, error formats, timeouts, provenance rules, and backend requirements.
- **Client**: `src/services/apiClient.ts` builds and validates requests. `src/services/apiValidation.ts` holds runtime response validators.
- **Repositories**: `src/services/*Repository.ts` select data based on `WorkspaceMode` and never fall back to demo data.
- **Types**: `src/types/` contains the request and response contracts. Schema documents in `docs/` describe fields.
- **Frontend URL setting**: the backend URL is entered in System Settings and saved as a browser-local draft only.
- **Health check**: `GET /health` returns `status`, `z3Available`, `ollamaAvailable`, `checkedAtIso`, and optional `schemaVersion`. The P2 service returns `status: "degraded"` with `z3Available: true` and `ollamaAvailable: false`; frontend live-backend behavior must respect this honest result.
- **Oracle endpoint**: `POST /oracle/verify` accepts `OracleVerifyRequest` and returns `OracleVerifyResponse` with `status` (`verdict`, `timeout`, `unknown`, `error`), optional `verdict`, `solverExpression`, `unsatCore`, `witnesses`, and `message`. Invalid input returns `422`.
- **Error handling**: return `404` for missing explicit IDs, `422` for validation errors, and `500`/`503` for provider failures. `/oracle/verify` returns HTTP `200` with `status: "timeout" | "unknown" | "error"` for solver failures to match the existing frontend response contract. Return HTTP `200` with `[]` for empty collections.
- **Provenance**: keep `null` for unavailable values. Do not coerce missing values to `0` or `"unknown"`.
- **Exports**: strip credentials recursively and return `schemaVersion`, `exportedAtIso`, and `credentialsExcluded: true`.

## 5. Known Issues and Limitations

- Only the P1/P2 HTTP service exists. All live experiment execution features in the frontend are disabled. P4 adds a library-only local Ollama adapter and evaluation pipeline; no HTTP inference endpoint is exposed.
- `docs/API_CONTRACT.md` remains provisional and may change during P4. Record material changes in `DECISIONS.md`.
- The Vite build warns that the 555.35 kB main chunk is above 500 kB. No functional impact.
- Playwright Chromium browser QA is complete; manual checks remain (section 7).
- Pending research decisions (statistical methods, thresholds, pilot size, model freeze, fairness metrics) are unresolved and must not be invented. See `DECISIONS.md`.
- The frontend has no authentication. Multi-user deployment design is pending.
- The frontend uses synthetic fixtures only. Do not present fixture values as measurements.

## 6. Recommended Backend Implementation Order

Follow the P0–P14 roadmap in `ROADMAP.md`. Recommended order:

1. **P1 Foundation (complete)**: policy contract, minimal local FastAPI service and `/health`, server-side config/secrets, lockbox isolation, and Arena snapshot contract are implemented in `backend/`.
2. **P2 Policy, Prompts, and Z3 Oracle (complete)**: deterministic prompt templates, exact Z3 oracle with `/oracle/verify`, distinct outcome event types, and physical attempt accounting are implemented in `backend/`.
3. **P3 Experiment Runner and Evidence Preservation (complete)**: seeded generation and all 14 mutations, dataset validation/deduplication/lineage/signatures/manifests, lockbox isolation, prospective change log, raw evidence and metric recomputation, protocol freeze gate, and provider access approvals are implemented in `backend/`.
4. **P4 Local Ollama Adapter, Strict Evaluation, and Gate Review (complete)**: library-only local Ollama adapter, strict response parsing, Z3 evaluation with distinct outcomes, attempt-budget and raw-evidence integration, null semantics, population scorecards, mocked tests, and opt-in live local tests are implemented. P4.1–P4.3 pass; the HTTP service remains P1/P2 only.
5. **P5 Discovery-Only Pilot (complete)**: the approved live pilot ran on `llama3.2:3b`; final settings and benchmark sizes are approved as the P6 baseline. Raw evidence preserved in `pilot-results/p5-pilot-discovery-v1.json`.
6. **P6 Adaptive search comparison (partial)**: 219 of 240 attempts are reconciled. The final 21-attempt manifest awaits approval and loaded RAM qualification. See the [recovery plan](P6_RECOVERY_PLAN.md).
7. **P7 Failure Minimization (offline implemented)**: reduce verified discovery failures using Z3 and mocked responses. Live minimization, correction and transfer require separate authorization.
8. **P8 Fairness Auditor**: counterfactual pairs with fact-equivalence checks; no real-world claims.
9. **P9 Registry**: persisted experiment registry and exports.
10. **P10 Local Ollama (delivered in P4)**: approved local provider adapter, sequential inference, model discovery, and exact model identity. Any remote endpoint or free provider still needs recorded approval.
11. **P11–P14**: reporting and evidence preservation, protocol and benchmark freeze, security and operations hardening, final verification and release handover.

For each phase: implement, preserve raw evidence, run checks, update `STATE.md`, `DEVELOPMENT_LOG.md`, and `DECISIONS.md`.

## 7. Browser QA Status

Playwright Chromium QA was completed on 2026-12-23. Results are recorded in `FRONTEND_QA_REPORT.md`. Screenshots are in `qa-screenshots/`. Browser tests live in `../tests/browser/frontend-qa.spec.ts` and run with `npm run test:browser`.

### Completed automatically (Chromium)

- [x] All 12 routes at `1440×900`, `768×1024`, and `390×844`. Checked layout, table containment, drawer behavior, and horizontal overflow using element measurements.
- [x] Route-level lazy loading shows the Suspense fallback and then renders the module.
- [x] Console errors and page errors are zero while navigating all routes, `/does-not-exist`, search, System Info, export dialogs, and confirmation dialogs.
- [x] OS reduced motion and the manual override both stop transitions and animations.
- [x] Representative keyboard checks: skip link, sidebar arrow keys, Ctrl+K search, focus trap, Escape close, mobile drawer.
- [x] Live computed contrast for preview text, primary buttons, and chart legend labels. Fixed button and legend contrast issues.
- [x] Demo mode banner appears only after explicit activation and disappears on exit; demo mode is not persisted.
- [x] Backend-disconnected states show unavailable notices and disable execution controls.
- [x] Filters, forms, dialogs, and exports across all 12 modules; demo exports use the `demo-` prefix and exclude credentials.

### Still manual (not performed)

- [ ] Interactive screen-reader pass (NVDA, VoiceOver, or JAWS) on the shell, navigation, dialogs, and data tables.
- [ ] Full manual tab traversal of every form control on every route.
- [ ] Firefox, WebKit/Safari, and physical tablet/phone testing.
- [ ] High-contrast OS mode, 200% zoom, and touch gestures.
- [ ] Human visual review of the saved screenshots.
- [ ] Full chart tooltip and SVG label contrast in every populated demo chart.

## 8. Verification Record (F12 + P1–P4 Complete)

- Clean `npm ci`: passed.
- `npm run build`: passed.
- `npm run lint`: passed, 0 errors.
- `npm test`: passed, 124/124.
- `npm run test:browser`: passed, 15/15 (Playwright Chromium, production preview).
- 36 screenshots saved under `qa-screenshots/`.
- Backend pytest on Python 3.11.9 at P5 preparation close: 314 collected, 312 passed, 2 opt-in live skipped (exact pins in `backend/requirements*.txt`, including `z3-solver==5.5.0.0` and `httpx==0.29.0`).
- Local uvicorn startup test: passed on Windows x64 CPU.
- P1.1–P1.4, P2.1–P2.3, P3.1–P3.3, and P4.1–P4.3 evidence is recorded in `ACCEPTANCE_CRITERIA.md` and `DEVELOPMENT_LOG.md`; P5 preparation status is recorded there and in `DECISIONS.md` D33.
- Frontend export parity: backend policy and applicant-case exports match fixture output generated from `src/utils/policySerialization.ts`.
- `python scripts/check_docs.py`: passed with all required documents, local links, and P0–P4 traceability.
