# FaultLine AI — Architecture

## Release data flow

```mermaid
flowchart LR
  UI["React dashboard"] --> API["Loopback FastAPI"]
  API --> Z3["Z3 oracle"]
  API --> Demo["In-memory fixtures and mock transport"]
  Research["Approval-bound research runner"] --> Z3
  Research --> Ollama["Pinned local CPU Ollama"]
  Research --> Ledger["Private SQLite attempts and receipts"]
  Ledger --> Summary["Reconciled descriptive results"]
```

The policy DSL and normalized applicant facts feed dual Z3 queries. A proof classifies the case independently of the model response. Deterministic scored prompts project only permitted inputs. The evaluation layer distinguishes wrong valid decisions, malformed replies, infrastructure errors and solver uncertainty.

The release serves production React assets and a loopback FastAPI API with explicit mock provider provenance. Correction, held-out transfer, fairness and integration paths were mock-validated. The product dispatcher provides exact manifest admission and tamper-evident receipts for separately approved inference. P5?P7 aggregates come from the protected research lane. P12 remains unrun and separate from the demo.

The sections below preserve subsystem design history. See [release handover](RELEASE_HANDOVER.md) for the current operating boundary.

This document separates implemented frontend behavior, the completed P1
backend foundation, the completed P2 Z3 oracle, the completed P3
generation/evidence layer, the completed P4 local adapter/evaluation layer, and
the prepared P5 discovery-pilot layer from remaining proposed backend behavior. Detailed references:
- Frontend structure: `FRONTEND_ARCHITECTURE.md`
- HTTP contract: `API_CONTRACT.md`
- Project state: `STATE.md`
- Experiment protocol: `EXPERIMENT_PROTOCOL.md`
- Backend policy package: [backend/README.md](../backend/README.md)

## Implemented: Frontend

- **Stack**: React 19, TypeScript (strict), Vite 8, Tailwind CSS v4, React Router 7, Recharts 3, Lucide icons.
- **Packaging**: npm only with `package-lock.json`. Node.js `^20.19.0 || >=22.12.0`. All 12 module routes use `React.lazy` with a `Suspense` fallback in `AppShell`.
- **Layers**:
  - `src/app/`: shell, router, navigation registry.
  - `src/features/`: one folder per module plus shared evidence components.
  - `src/components/`: reusable UI primitives and layout components.
  - `src/services/`: `FaultLineApiClient`, runtime response validators, and repositories that select data by `WorkspaceMode`.
  - `src/state/`: session workspace mode and persisted UI preferences.
  - `src/fixtures/`: isolated synthetic demonstration data.
  - `src/utils/`: pure validation, analysis, serialization, and export helpers.
  - `src/types/`: TypeScript contracts for all modules.
- **Data modes**:
  - `FRONTEND_PREVIEW` (default, session-only): no HTTP requests; metrics and records show unavailable states.
  - `DEMO_FIXTURES` (explicit user action): isolated synthetic fixtures with `DEMO_FIXTURE` provenance and credential-free `demo-` exports.
  - `LIVE_BACKEND` (only after verified health check): calls the FastAPI contract and never falls back to demo data.
- **Charts**: Recharts with table alternatives. The shared chart chunk loads only when a route needs it.
- **Local P1/P2 service available**: a local FastAPI service exposes `/health`, policy read/validation endpoints, and `/oracle/verify`. It is not connected to all frontend live actions. P4 adds a library-only local Ollama adapter and evaluation pipeline without adding HTTP model endpoints.

## Implemented: Backend P1 Foundation (complete)

Python 3.11 package under `backend/src/faultline_backend/`, with exact pinned
dependencies in `backend/requirements.txt` and `backend/requirements-dev.txt`
(`pydantic==2.14.4`, `fastapi==0.168.4`, `uvicorn==0.58.0`, `z3-solver==5.5.0.0`, `httpx==0.29.0`, `pytest==9.2.0`):

- `policy.py`: typed Pydantic policy DSL with camelCase JSON aliases matching
  frontend schema `1.0.0-provisional`. Supports Boolean, Integer, exact Decimal
  raw strings, and Enum fields, nested `AND`/`OR`/single-child `NOT`, comparison
  operators, Boolean predicates, applicant facts, and export envelopes.
- `numeric.py`: exact numeric-string validation and `decimal.Decimal` comparisons.
  No binary floating-point conversion is used.
- `validation.py`: deterministic structural validation for policy structure,
  field/operator compatibility, complexity limits, and applicant fact states.
  Conflicting assertions are preserved and never resolved silently.
- `canonical.py`: full canonical policy JSON, semantic SHA-256 policy hash,
  canonical applicant-case JSON, and frontend-compatible export envelopes with
  secret redaction support.
- `templates.py`: synthetic scholarship (basic and conditional) and recruitment
  templates plus four basic scholarship reference cases matching frontend fixtures.
- `config.py`: env-only server settings, default loopback binding, sequential
  local inference enforcement, approval flags for remote binding or Ollama, CORS
  origins, `SecretStr` provider secrets, and non-sensitive `public_config()`.
- `redaction.py`: recursive credential-like key removal and configured secret
  value replacement with `[REDACTED]`.
- `service.py` and `__main__.py`: local FastAPI app and uvicorn launcher.
  Exposes `GET /health`, `GET /policies`, `GET /policies/{policy_id}`,
  `POST /policies/validate`, and (P2) `POST /oracle/verify`; responses include
  `x-request-id` and JSON hygiene. `/health` reports honest `degraded` status
  with Z3 available and Ollama unavailable.
- `lockbox.py`: separate discovery and held-out lockbox containers, typed
  partitions, discovery-only prompt/guidance/training projections, and explicit
  isolation and missing-record errors with no silent substitution.
- `arena.py`: local Arena snapshot and record contract with frozen models, hash
  and structural integrity checks, independent-content guards, and credential-free
  `faultline_arena_snapshot` export envelope.
- `backend/tests/`: 314 collected pytest tests covering malformed inputs, numeric
  boundaries, serialization round trips, fact states, hashing, frontend export
  parity, service startup and endpoints, secret redaction, lockbox isolation,
  Arena contract integrity, all P2 oracle, prompt, event, and budget tests, all
  P3 generation, mutation, dataset, evidence, protocol, and provider tests, P4
  mocked adapter/evaluation tests plus 2 opt-in live local Ollama tests, and P5
  pilot-plan, mocked-execution, resource, failure, runtime, and approval tests.

## Implemented: Backend P2 Z3 Oracle (complete)

- `oracle.py`: exact Z3 translation of the DSL, field domain constraints, and
  applicant assertions. Decimal fields use per-field exact integer scaling.
  Both Query A (`Facts ∧ Domain ∧ Policy`) and Query B
  (`Facts ∧ Domain ∧ ¬Policy`) are solved. SAT/UNSAT combinations assign the
  four formal verdicts; `UNKNOWN`, timeout, and execution errors stay separate.
  SAT queries yield exact-string witnesses; UNSAT queries yield labeled unsat
  cores; `solverExpression` is a deterministic SMT-LIB script for both queries.
- `prompts.py`: deterministic scored template `backend-scored-v1.0` built only
  from discovery-safe prompt projections. Held-out lockbox records are rejected.
- `events.py`: distinct outcome event types separating formal verdicts from solver
  uncertainty, rejected candidates, transport errors, parse errors, wrong valid
  decisions, timeouts, and execution errors.
- `budget.py`: `AttemptBudget` charges every physical target attempt, including
  the one allowed transport retry, before the attempt occurs.
- `service.py`: `POST /oracle/verify` uses the existing frontend request/response
  contract; `/health` reports `z3Available: true`, `ollamaAvailable: false`.
- `config.py`: `FAULTLINE_SOLVER_TIMEOUT_MS` (default 5000 ms, range 1–60000).

## Implemented: Backend P3 Generation and Evidence (complete)

- `mutations.py`: seeded deterministic applicant generation and all 14 frontend
  mutation categories; AST-aware operators for missing facts, contradictions,
  exact numeric boundaries, negation, exceptions, nested rules, AND/OR confusion,
  irrelevant attributes, counterfactual pairs, paraphrasing, unit presentation,
  precedence, fact ordering, and complexity. Inapplicable mutations raise
  `MutationNotApplicableError`.
- `dataset.py`: `GenerationConfig`, generated/rejected/verified/unscored case
  separation, structural validation and Z3 verification, canonical semantic
  deduplication with three duplicate modes, mutation lineage, deterministic
  failure signatures, reproducible SHA-256 dataset manifests, and isolated
  discovery/held-out dataset conversion into `DiscoveryCorpus` or
  `HeldOutLockbox`.
- `prompts.py`: optional `PromptDistractor` support renders synthetic irrelevant
  attributes in a separate prompt section without changing eligibility logic.
- `evidence.py`: append-only `ProspectiveChangeLog`, immutable-copy
  `EvidenceStore`/`RawEvidenceRecord` preservation, and metrics computed only
  from raw evidence.
- `protocol.py`: pending/frozen `ExperimentProtocolRecord` with explicit
  proposed/illustrative labels, pilot-completion freeze gate, and exact model
  identifier and benchmark-size validation.
- `providers.py` and `config.py`: local Ollama allowed without extra approval;
  remote Ollama and free API providers require specific recorded approval; paid
  services are always rejected. `BackendSettings` derives a remote approval only
  from the existing explicit env flag and exposes `ollama_access_decision()`.

## Implemented: Backend P4 Local Ollama Adapter and Evaluation (complete)

- `ollama_adapter.py`: `OllamaProviderAdapter` for approved Ollama endpoints only
  (local loopback allowed; remote requires matching recorded approval; embedded
  credentials rejected). Runtime-validated `GET /api/tags` model discovery with
  exact model identity and digest; exact lookup without fuzzy substitution;
  `POST /api/generate` with deterministic system/user prompt text, `stream: false`,
  JSON format option, configurable inference options and request/connect
  timeouts; measured latency; distinct transport/timeout/HTTP/contract errors;
  configured-secret redaction in stored text and error messages.
- `response_parsing.py`: strict single-JSON-object parser for the documented
  verdict response schema; rejects prose, code fences, duplicate keys, unknown
  keys, missing fields, invalid verdicts, and invalid lists.
- `evaluation.py`: `evaluate_case()` rejects held-out lockbox records before any
  solver/model call, builds the deterministic prompt, verifies with Z3 first,
  charges solver and target attempts (including one transport retry), and
  classifies correct decisions, wrong valid decisions, false certainty,
  malformed responses, transport errors, model timeouts, and solver uncertainty.
  `CaseEvaluation` keeps Z3 formal verdicts separate from model verdicts and
  execution outcomes. `PopulationScorecard` keeps correction-cohort and
  held-out-transfer populations and denominators separate; rates are `null`
  with a zero denominator.
- `evidence.py`: `RawEvidenceRecord` extended with prompt hash, exact model
  identity, attempt records, latency, parse status, parsed model verdict,
  outcome classification, error message, and population; raw evidence metrics
  derive only from stored records.
- `events.py`: non-verdict event types `CORRECT_DECISION`, `FALSE_CERTAINTY`, and
  `MODEL_TIMEOUT` added alongside P2 outcome types.
- `config.py`: configurable `FAULTLINE_OLLAMA_*` model, inference, and timeout
  settings; `httpx==0.29.0` is a runtime pin.

## Prepared: Backend P5 Discovery-Only Pilot (live run awaiting approval)

- `pilot.py`: frozen proposed `PilotConfig`, deterministic discovery-only `PilotPlan`
  with 24 Z3-verified cases (6 per verdict) and 10 mutation categories, `run_pilot()`
  approval and model-digest gates, raw-evidence preservation, CPU/RAM sampling
  (`SystemResourceProbe` using standard-library OS interfaces), raw-evidence metrics,
  failure investigation, and runtime estimation.
- `pilot_cli.py` and `run_pilot.py`: default plan output without model calls; live
  `--run` blocked unless `FAULTLINE_PILOT_APPROVED=true` is set after approval.
  Results are written to gitignored `pilot-results/` with redacted JSON.
- P5 live pilot ran and final settings are approved. P6 adaptive comparison is implemented as library code; its protocol is proposed for approval. No protocol freeze or live comparison execution has run. P5 pilot preparation
  is covered by mocked tests; measured pilot results remain pending approval.

P1, P2, P3, and P4 are complete. No HTTP model inference endpoint or remaining
HTTP contract endpoint is implemented. The P4 adapter/evaluation pipeline is
library-only and was verified by mocked tests and one opt-in local smoke run. P5
pilot preparation is library-only and no live pilot has run.

## Proposed: Backend

The remaining backend components are proposed and not implemented. The frontend contract in `API_CONTRACT.md` defines the expected HTTP/JSON surface and runtime validation rules.

Proposed components:
1. **Remaining FastAPI endpoints** in `API_CONTRACT.md` beyond the P1 service and P2 `/oracle/verify`.
2. **Live experiment runner** for fixed, random, and adaptive strategies with budget accounting, retries, case queues, events, and reproducibility manifests (P3 provides seeded generation, datasets, and in-memory evidence components; live model execution remains proposed).
3. **Persistent evidence and proof store** and proof/evidence HTTP endpoints (P3 provides the in-memory raw-evidence store and metric recomputation).
4. **HTTP experiment and inference endpoints** for the P4 local adapter/evaluation library (adapter and evaluation exist as Python modules; no HTTP endpoint is exposed).
5. **Local persistence** for experiments, evidence, and registry records. Database choice is pending.
6. **Registry and export layer** that strips credentials from all exports, extending the P1 redaction helpers.

Implementation order and phase gates are in `ROADMAP.md` and `HANDOVER.md`.

## Provenance and Null Rules

- Every data value carries a provenance state: `BACKEND_VERIFIED`, `DEMO_FIXTURE`, `UNAVAILABLE`, `PENDING`, or `FAILED`.
- Unavailable measurements are `null` and render as `—`. They are never `0`.
- Demo data is never mixed with verified backend data.

## Unverified Claims

- No benchmark or live pilot experiment, HTTP model inference endpoint, or statistical testing has been run. One opt-in local `llama3.2:3b` smoke evaluation ran through the P4 library and is recorded in `DEVELOPMENT_LOG.md`; it is not a pilot or benchmark result. P5 pilot preparation is complete in code and mocked tests, but the proposed live pilot awaits approval and has no measured results. The P2 Z3 oracle operates through `/oracle/verify` and local tests. P3 synthetic cases and counterfactual pairs are deterministic generated artifacts, not live fairness-audit measurements.
- Fairness, correction, transfer, adaptive, and minimizer results shown in the frontend are illustrative fixtures, not research findings.
- The local service starts on Windows x64 CPU with honest degraded health reporting. Z3 availability is true; Ollama availability is false because the HTTP service exposes no inference endpoint.
- Playwright Chromium browser QA completed 15/15 tests with 36 screenshots. Interactive screen-reader, non-Chromium, and physical-device checks remain unverified. See `HANDOVER.md`.
