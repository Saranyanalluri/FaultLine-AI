# FaultLine AI Backend

Use the [local release setup](../docs/RELEASE_SETUP.md) for the integrated FastAPI mock demonstration, or the [release handover](../docs/RELEASE_HANDOVER.md) for protected research replay and the separate P12 lane. The older phase notes below preserve backend development history.

Python 3.11 backend for the completed P1 foundation, P2 Z3 oracle, P3
generation and evidence layer, P4 local Ollama adapter and evaluation layer, and
prepared P5 discovery-only pilot.
P1 includes the typed policy DSL, applicant fact representation, structural
validation, canonical serialization, deterministic policy hashing, synthetic
templates, a minimal local FastAPI service, server-side secret handling, lockbox
isolation, and the Arena snapshot contract. P2 adds the pinned Z3 oracle, exact
DSL/domain/fact translation, dual-query verdicts, witnesses and unsat cores,
deterministic scored prompts, distinct outcome event types, and physical attempt
accounting. P3 adds seeded synthetic applicant generation, all 14 mutation
categories, validation/deduplication/lineage/signatures/manifests,
generated/rejected/verified/unscored separation, discovery/held-out isolation,
prospective changes and raw-evidence metrics, pilot-gated protocol freeze, and
provider access approval rules. P4 adds a library-only local Ollama adapter with
model discovery and exact model identity, configurable inference settings and
timeouts, strict response parsing, Z3 evaluation with distinct outcomes,
extended raw evidence with latency and redaction, null semantics, and separate
population scorecards. P5 adds a prepared discovery-only pilot with a
deterministic 24-case plan, exact model digest pin, frozen settings, raw-evidence
preservation, system CPU/RAM sampling, failure investigation, runtime estimation,
mocked execution tests, and an explicit approval gate. No live pilot inference
has run.

No HTTP model inference endpoint or full experiment runner is included. The HTTP
service still exposes only the P1/P2 endpoints.

## Scope implemented in P1

- Pydantic v2 policy DSL matching frontend schema `1.0.0-provisional`.
- Boolean, Integer, exact Decimal (raw string plus `Decimal` parsing), and Enum fields.
- Nested `AND` / `OR` groups, single-child `NOT`, comparisons (`eq`, `neq`, `gt`,
  `gte`, `lt`, `lte`), and Boolean predicates.
- Applicant facts with explicit `KNOWN`, `MISSING`, and `CONFLICTING` states.
  Conflicting assertions are preserved verbatim and never resolved silently.
- Structural validation reports for policies and applicant cases.
- Canonical JSON serialization, frontend-compatible export envelopes, and
  SHA-256 policy hashing.
- Synthetic scholarship and recruitment templates matching the frontend fixtures,
  plus the four basic scholarship reference cases.
- Minimal local FastAPI service exposing only:
  - `GET /health` — honest status: `status: "degraded"`, `z3Available: true`,
    `ollamaAvailable: false`, a request-time `checkedAtIso`, and
    `schemaVersion: "0.1.0-provisional"`. Status stays `degraded` because the
    HTTP service exposes no model inference endpoint.
  - `GET /policies` — bundled synthetic templates.
  - `GET /policies/{policy_id}` — explicit lookup with `404` when absent; no fallback.
  - `POST /policies/validate` — structural validation report.
  - `POST /oracle/verify` — Z3 formal verification with `OracleVerifyRequest`
    and `OracleVerifyResponse` from the frontend contract.
  - All other contract endpoints are not implemented.
- Response middleware adds `x-request-id` and sanitizes JSON responses
  recursively (credential-like keys removed, configured secret values replaced
  with `[REDACTED]`). Export helpers apply the same hygiene.
- Lockbox isolation: `DataPartition`, `DiscoveryCorpus`, `HeldOutLockbox`,
  `PartitionedSyntheticData`, prompt/guidance/training projections, and explicit
  errors for held-out leakage and missing record IDs.
- Arena snapshot contract: frozen `ArenaPolicySnapshot` and `ArenaRecord` models,
  semantic hash verification, forbidden-field/term guards, and
  `faultline_arena_snapshot` export envelope with `credentialsExcluded: true`.

## Scope implemented in P2

- **Pinned Z3 dependency:** `z3-solver==5.5.0.0` in `backend/requirements.txt` and
  `backend/pyproject.toml`. `/health` reports `z3Available: true` when Z3 imports
  and returns its version.
- **Exact translation (`oracle.py`):** Boolean fields use Z3 `Bool`; Integer fields
  use Z3 `Int`; Decimal fields use Z3 `Int` scaled per field by the maximum exact
  fractional digit count; Enum fields use Z3 `Int` indices with membership
  constraints. No binary floating-point conversion is used. Domain constraints
  (`min`, `max`, enum membership) and every fact assertion are asserted with
  stable clause labels.
- **Dual queries:** Query A is `Facts ∧ Domain ∧ Policy`; Query B is
  `Facts ∧ Domain ∧ ¬Policy`. Only the SAT/UNSAT matrix assigns a formal verdict:
  `(SAT, UNSAT) → ELIGIBLE`, `(UNSAT, SAT) → NOT_ELIGIBLE`,
  `(SAT, SAT) → UNDETERMINABLE`, `(UNSAT, UNSAT) → CONTRADICTORY`.
- **Separate failure handling:** `UNKNOWN`, solver timeout, and execution errors
  return `status` values `unknown`, `timeout`, and `error` with no formal verdict.
  A solver timeout is configured by `FAULTLINE_SOLVER_TIMEOUT_MS` (default `5000`,
  range `1–60000`).
- **Evidence:** SAT queries return solver-generated witness assignments with exact
  raw string values for every policy field. UNSAT queries return labeled unsat
  cores; `CONTRADICTORY` returns the base conflict core when available.
  `solverExpression` returns a deterministic reproducible SMT-LIB script for both
  queries with the Z3 version and policy/case identifiers.
- **Deterministic prompts (`prompts.py`):** `build_scored_prompt` and
  `build_scored_prompt_for_record` use template version `backend-scored-v1.0`.
  They accept only discovery-side `PromptCaseInput` or discovery records projected
  through `project_prompt_case`; held-out records raise `LockboxIsolationError`.
  Reference expectations, source labels, and Z3 witnesses never enter prompts.
- **Distinct outcomes and attempts (`events.py`, `budget.py`):** `OutcomeEventType`
  separates formal verdicts from solver uncertainty, rejected candidates,
  transport errors, parse errors, wrong valid decisions, timeouts, and execution
  errors. `AttemptBudget` charges every physical target attempt, including the one
  allowed transport retry per case, and refuses charges before a physical attempt
  when the budget is spent.

## Scope implemented in P3

- **Mutations (`mutations.py`):** deterministic seeded applicant generation and all
  14 frontend mutation categories. AST-aware operators cover missing facts,
  contradictions, exact numeric boundary neighbors, negation, exceptions, nested
  rules, AND/OR confusion, irrelevant attributes, synthetic demographic
  counterfactual pairs, paraphrasing, unit presentation, rule precedence, fact
  ordering, and increasing complexity. Inapplicable mutations raise
  `MutationNotApplicableError` instead of inventing structure.
- **Datasets (`dataset.py`):** `GenerationConfig` and `generate_dataset` validate
  generated cases with the policy engine and verify valid cases with Z3. Records
  are separated into `rejected`, `verified`, and `unscored`; only verified cases
  carry a formal verdict and deterministic failure signature. Canonical
  deduplication ignores fact order and source labels and supports
  `skip_duplicates`, `allow_duplicates`, and `record_only`. Mutation lineage,
  canonical case hashes, and reproducible `DatasetManifest` SHA-256 records are
  deterministic. Discovery and held-out datasets use explicit partitions,
  distinct seeds and IDs, and separate `DiscoveryCorpus`/`HeldOutLockbox`
  conversion.
- **Prompts (`prompts.py`):** optional `PromptDistractor` values render in a
  separate irrelevant-attributes section without changing eligibility logic.
- **Evidence (`evidence.py`):** append-only `ProspectiveChangeLog` with explicit
  pre-experiment checks, append-only `EvidenceStore`/`RawEvidenceRecord` with
  raw prompt, response, solver, witness, and timestamp preservation, and metric
  recomputation derived only from raw evidence.
- **Protocol (`protocol.py`):** pending/frozen `ExperimentProtocolRecord` keeps
  exact model IDs and benchmark sizes null until pilot completion, labels
  proposed thresholds and illustrative data explicitly, and validates freeze
  inputs.
- **Providers (`providers.py`, `config.py`):** loopback Ollama endpoints are
  allowed without extra approval; remote Ollama and free API providers require
  specific recorded approval; paid services are rejected. `BackendSettings`
  derives a remote approval only from `FAULTLINE_REMOTE_OLLAMA_APPROVED=true` and
  exposes `ollama_access_decision()`.

## Scope implemented in P4

- **Local Ollama adapter (`ollama_adapter.py`):** `OllamaProviderAdapter` calls
  only an approved Ollama endpoint. Local loopback endpoints are allowed; remote
  endpoints require matching recorded approval; endpoints with embedded
  credentials are rejected. `discover_models()` validates `GET /api/tags` at
  runtime and returns exact model identity and digest. `resolve_exact_model()`
  requires an exact identifier and never substitutes a similar model.
  `generate()` sends `POST /api/generate` with deterministic system/user prompt
  text, `stream: false`, optional JSON format, and configurable `temperature`,
  `seed`, `top_p`, `num_ctx`, `keep_alive`, request timeout, and connect timeout.
  Calls report measured `latency_ms`; missing measurements remain `null`.
  Transport errors, timeouts, HTTP errors, non-JSON content, and runtime contract
  violations are distinct. Configured secrets are sent only as an Authorization
  header and are redacted from stored text and error messages.
- **Strict parsing (`response_parsing.py`):** parses one JSON object with
  `verdict`, `explanation`, optional `missing_facts`, and optional
  `conflicting_facts`; rejects prose, code fences, duplicate keys, unknown keys,
  missing fields, invalid verdicts, and invalid lists.
- **Evaluation (`evaluation.py`):** `evaluate_case()` rejects held-out lockbox
  records before any solver or model call, builds the deterministic prompt via
  `prompts.py`, verifies with Z3 first, and treats solver `timeout`/`unknown`/
  `error` as unscored solver uncertainty with no model call and `null` model
  fields. For Z3 verdicts, it charges one initial target attempt and permits one
  charged transport retry only after a transport error or timeout. Parse errors
  do not retry. Outcomes distinguish `correct`, `wrong_valid_decision`,
  `false_certainty`, `malformed_response`, `transport_error`, `model_timeout`,
  and solver uncertainty. `CaseEvaluation` keeps Z3 `formal_verdict` separate
  from `model_verdict` and execution outcomes. `PopulationScorecard` keeps
  correction-cohort and held-out-transfer counts and denominators separate;
  rates are `null` when the denominator is zero.
- **Raw evidence (`evidence.py`):** `RawEvidenceRecord` adds prompt hash, exact
  model identity, attempt records, attempt count, retry flag, model and total
  latency, parse status, parsed model verdict, explanation and fact lists,
  outcome, reasoning class, event type, error message, and population.
  `store_evaluation_evidence()` and `evaluate_case(evidence_store=...)` append
  raw evidence; metrics derive only from stored records.
- **Events and configuration (`events.py`, `config.py`):** non-verdict event
  types `CORRECT_DECISION`, `FALSE_CERTAINTY`, and `MODEL_TIMEOUT` added.
  `FAULTLINE_OLLAMA_MODEL_ID`, `FAULTLINE_OLLAMA_REQUEST_TIMEOUT_SECONDS`,
  `FAULTLINE_OLLAMA_CONNECT_TIMEOUT_SECONDS`, `FAULTLINE_OLLAMA_TEMPERATURE`,
  `FAULTLINE_OLLAMA_SEED`, `FAULTLINE_OLLAMA_NUM_CTX`, and
  `FAULTLINE_OLLAMA_KEEP_ALIVE` configure inference. `httpx==0.29.0` is a runtime
  pin. No HTTP inference endpoint is added.

## Scope prepared in P5

- **Pilot configuration and plan (`pilot.py`):** frozen proposed `PilotConfig` for
  `scholarship-basic-v1` on the discovery partition only. Seed 2, pool 96, 24
  Z3-verified selected cases (6 `ELIGIBLE`, 6 `NOT_ELIGIBLE`, 6 `UNDETERMINABLE`,
  6 `CONTRADICTORY`), and 10 mutation categories: `missing_information`,
  `contradictory_facts`, `boundary_conditions`, `and_or_confusion`,
  `irrelevant_information`, `demographic_counterfactuals`, `paraphrasing`,
  `unit_conversion`, `fact_ordering`, `increasing_complexity`. Selection is
  deterministic and recorded with a selection SHA-256 and source manifest SHA-256.
- **Model and budget pin:** exact model `llama3.2:3b` with digest
  `a80c4f17acd55265feec403c7aef86be0c25983ab279d83f3bcd3abbcb5b8b72`; fixed local
  settings (`http://127.0.0.1:11434`, temperature 0.0, top_p null, seed 0,
  num_ctx 4096, keep_alive `5m`, JSON format true, request timeout 180 s, connect
  timeout 5 s); 48 target calls, 24 solver invocations, 0 auxiliary calls.
- **Approval and execution (`run_pilot.py`, `pilot_cli.py`):** default mode prints
  the proposed plan with no model call. Live `--run` is blocked unless
  `FAULTLINE_PILOT_APPROVED=true` is set after explicit approval. Model ID/digest
  mismatch stops before any prompt. Settings do not change mid-run.
- **Measurement:** metrics derive from raw evidence records (accuracy, break rate,
  false certainty, malformed responses, latency, token counts, outcome counts).
  `ResourceSampler`/`SystemResourceProbe` sample system CPU/RAM; unavailable
  values stay `null`. `investigate_pilot_failures()` groups model failures;
  `estimate_full_experiment_runtime()` extrapolates from measured pilot latency.
  Results and raw evidence are written as redacted JSON to gitignored
  `pilot-results/`.
- **Proposed thresholds (not frozen):** peak system RAM <= 85%, minimum available
  RAM >= 1024 MiB, average CPU <= 95%, with 500 ms sampling. Proposed runtime
  extrapolation sizes: 96, 240, and 480 cases.

## Environment and dependencies

Requirements target Python 3.11 on Windows x64 CPU. Dependencies are pinned exactly.

Windows PowerShell / Git Bash from the repository root:

```sh
py -3.11 -m venv backend/.venv
backend/.venv/Scripts/python.exe -m pip install -r backend/requirements-dev.txt
```

POSIX:

```sh
python3.11 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements-dev.txt
```

`backend/requirements.txt` lists exact runtime pins. `backend/requirements-dev.txt`
adds exact test pins. Docker is optional and is not required.

## Run the local service

From the repository root on Windows:

```sh
backend/.venv/Scripts/python.exe backend/run_service.py
```

POSIX:

```sh
backend/.venv/bin/python backend/run_service.py
```

Default bind is `127.0.0.1:8000`. No `.env` file is read. Settings come only
from server-side process environment variables:

| Variable | Default | Notes |
| --- | --- | --- |
| `FAULTLINE_HOST` | `127.0.0.1` | Non-loopback hosts require `FAULTLINE_ALLOW_REMOTE_BIND=true` and explicit approval. |
| `FAULTLINE_PORT` | `8000` | 1–65535. |
| `FAULTLINE_CORS_ORIGINS` | local dev/preview origins | Comma-separated http(s) origins; wildcard `*` is rejected. |
| `FAULTLINE_ALLOW_REMOTE_BIND` | `false` | Approval flag for non-loopback binding. |
| `FAULTLINE_INFERENCE_MODE` | `local_sequential` | Only `local_sequential` is accepted in P1. |
| `FAULTLINE_MAX_CONCURRENCY` | `1` | Must be `1`; sequential local execution is enforced. |
| `FAULTLINE_SOLVER_TIMEOUT_MS` | `5000` | Z3 per-query timeout in milliseconds (1–60000). |
| `FAULTLINE_OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Remote hosts require `FAULTLINE_REMOTE_OLLAMA_APPROVED=true` and explicit approval. |
| `FAULTLINE_OLLAMA_MODEL_ID` | unset | Optional exact model identifier for inference settings (for example `llama3.2:3b`; non-exact values like `latest` are rejected). |
| `FAULTLINE_OLLAMA_REQUEST_TIMEOUT_SECONDS` | `120` | Per-request timeout in seconds (1–600). |
| `FAULTLINE_OLLAMA_CONNECT_TIMEOUT_SECONDS` | `5` | Connect timeout in seconds (0.5–60). |
| `FAULTLINE_OLLAMA_TEMPERATURE` | `0` | Sampling temperature (0–2). |
| `FAULTLINE_OLLAMA_SEED` | `0` | Sampling seed (non-negative integer). |
| `FAULTLINE_OLLAMA_NUM_CTX` | unset | Optional context size (128 or greater). |
| `FAULTLINE_OLLAMA_KEEP_ALIVE` | unset | Optional Ollama keep-alive value. |
| `FAULTLINE_REMOTE_OLLAMA_APPROVED` | `false` | Approval flag for remote Ollama endpoints. |
| `FAULTLINE_ENABLE_LIVE_OLLAMA_TESTS` | unset | Opt-in flag (`true`) for live local Ollama pytest tests. |
| `FAULTLINE_PILOT_APPROVED` | unset | Approval gate for P5 live pilot inference (`true` only after the proposed configuration is approved). |
| `FAULTLINE_OPENAI_API_KEY` | unset | Server-side `SecretStr`; never exposed. |
| `FAULTLINE_GEMINI_API_KEY` | unset | Server-side `SecretStr`; never exposed. |
| `FAULTLINE_CUSTOM_PROVIDER_KEY` | unset | Server-side `SecretStr`; never exposed. |
| `FAULTLINE_OLLAMA_API_KEY` | unset | Server-side `SecretStr`; never exposed. |

`public_config()` returns non-sensitive runtime facts, including
`secretsConfigured` provider names, `solverTimeoutMs`, and P4 Ollama settings,
never secret values. The HTTP service does not call any external provider. The
P4 adapter calls only an approved local Ollama endpoint through the Python
library.

## Lockbox and Arena contracts

- `DiscoveryCorpus` accepts only `DataPartition.DISCOVERY` records.
  `HeldOutLockbox` accepts only `DataPartition.HELD_OUT_LOCKBOX` records.
- `project_prompt_case` removes reference expectations and source labels and
  rejects held-out records. `project_guidance_case` and `project_training_case`
  are discovery-only and reject held-out records.
- Missing record IDs raise `RecordNotFoundError`; there is no silent substitution.
- `ArenaPolicySnapshot` fields: `snapshotAtIso`, `snapshotSchemaVersion`
  (`1.0.0-provisional`), `policy`, `policyHash`.
- `ArenaRecord` fields: `arenaSchemaVersion` (`1.0.0-provisional`), `recordId`,
  `recordedAtIso`, `policySnapshot`, `provenance`, `notes`.
- Arena records reject extra fields and forbidden references to LM Arena, LMSYS,
  Chatbot Arena, or scraped data. Exports use envelope type
  `faultline_arena_snapshot` with `credentialsExcluded: true`.

See `docs/ADAPTIVE_MINIMIZER_SCHEMA.md` and `docs/EXPERIMENT_PROTOCOL.md` for
the contract rules.

## Tests

From the repository root:

```sh
backend/.venv/Scripts/python.exe -m pytest backend
```

From `backend/`:

```sh
.venv/Scripts/python.exe -m pytest
```

Current result: 314 collected tests on Python 3.11.9 on Windows x64 CPU (312
passed and 2 opt-in live Ollama tests skipped by default). P4 earlier verified
305 passed, 2 skipped, and 2/2 live with `FAULTLINE_ENABLE_LIVE_OLLAMA_TESTS=true`.
P5 mocked tests cover planning, approval and digest gates, execution, raw evidence,
metrics, CPU/RAM summaries, failure investigation, runtime estimation, and CLI
blocking; no live pilot inference has run.

## Public API

`pytest` adds `src/` to the Python path through `backend/pyproject.toml`. For
direct Python imports from `backend/`, set `PYTHONPATH=src` first.

```python
from faultline_backend import (
    PolicyDocument,
    validate_policy_structure,
    validate_applicant_case,
    canonical_policy_json,
    policy_sha256,
    load_settings,
    create_app,
    DiscoveryCorpus,
    HeldOutLockbox,
    PartitionedSyntheticData,
    ArenaRecord,
    create_arena_record,
    serialize_arena_snapshot_export,
    verify_policy,
    build_scored_prompt,
    AttemptBudget,
    OutcomeEventRecord,
    GenerationConfig,
    MutationCategoryConfig,
    MutationCategory,
    generate_dataset,
    generate_partitioned_datasets,
    canonical_case_key,
    EvidenceStore,
    RawEvidenceRecord,
    ProspectiveChangeLog,
    ExperimentProtocolRecord,
    ProviderDescriptor,
    evaluate_provider_access,
    OllamaProviderAdapter,
    OllamaInferenceSettings,
    OllamaModelInfo,
    parse_model_response,
    CaseEvaluation,
    evaluate_case,
    PopulationScorecard,
    proposed_pilot_config,
    build_pilot_plan,
    run_pilot,
    derive_pilot_metrics,
    estimate_full_experiment_runtime,
)
```

## Canonical serialization and hashing

- `canonical_policy_json(policy)` emits compact, key-sorted JSON for the full
  policy document. It round-trips through `PolicyDocument.model_validate_json`.
- `policy_sha256(policy)` hashes the semantic policy payload: schema version,
  policy ID and version, title, description, domain, fields, and expression.
  Provenance, source label, research notes, template flags, and timestamps are
  excluded so imports do not change policy identity.
- Exact numeric raw strings are preserved and hashed as written. A spelling
  change such as `"8.0"` to `"8.00"` keeps exact numeric equality for validation
  but produces a different policy hash.

## Oracle API behavior

`POST /oracle/verify` accepts `OracleVerifyRequest` (`schemaVersion`, `policy`,
`applicantCase`) and returns `OracleVerifyResponse` (`status`, optional `verdict`,
`solverExpression`, `unsatCore`, `witnesses`, `message`).

- Invalid request schema or structurally invalid policy/case returns `422`.
- Valid verification returns HTTP `200` with `status` equal to `verdict`,
  `timeout`, `unknown`, or `error`. Only `verdict` includes a formal verdict.
- `CONTRADICTORY` returns the proof conflict core with conflicting fact labels
  such as `fact:annual_family_income:<assertion_id>`.
- Response hygiene from P1 redacts configured secrets from error messages and
  all JSON fields.

## Out of scope for P4 and P5 preparation

HTTP model inference endpoints, live experiment execution through the HTTP
service, remaining `API_CONTRACT.md` endpoints, persistent storage, deployment,
paid APIs, remote provider use without recorded approval, protocol freeze, and
P5 live pilot inference ran and its final settings are approved as the P6 baseline.
P6 adaptive comparison is implemented as library code in `adaptive.py`. The
comparison is partial at 219 of 240 attempts. Live comparison execution or
protocol freeze requires explicit authorization.

## P6 remediation

The P5 archive and baseline are unchanged. The final P6 recovery requires approval bound to a canonical manifest SHA-256 and fresh loaded RAM qualification. See the [recovery and reconciliation plan](../docs/P6_RECOVERY_PLAN.md).

## P7 offline failure minimization

`faultline_backend.minimizer.minimize` takes a discovery `Variant`, archived `RawEvidenceRecord`, `MinimizerConfig`, and an explicit `httpx.MockTransport`. The library rebuilds the source prompt and Z3 queries, then emits an illustrative minimizer record and per-candidate evidence. Run `python -m pytest tests/test_p7_minimizer.py` from `backend/`. The [minimizer contract](../docs/ADAPTIVE_MINIMIZER_SCHEMA.md#p7-offline-execution) defines the predicates, strategies and evidence fields.
