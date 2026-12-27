# FaultLine AI — Experiment Schema Specification

**Schema Version**: `1.0.0-provisional`<br>
**Status**: Frontend authoring, validation, and monitoring contract for Phase F3 (Stress Test Lab). Proposed contract for future Python / FastAPI / Z3 / Ollama backend integration.

---

## 1. Experiment Configuration (`ExperimentConfig`)

Exported inside `ExperimentExportEnvelope`:

- `envelopeType`: `"faultline_experiment_config"`
- `schemaVersion`: `"1.0.0-provisional"`
- `exportedAtIso`: ISO timestamp
- `credentialsExcluded`: `true`
- `config`: `ExperimentConfig`

Identity fields:
- `localDraftId`: Client-generated browser-local identifier.
- `backendExperimentId`: Always `null` until assigned/confirmed by the backend service.
- `name`, `description`, `researchObjective`, `tags` (max `12`).
- `provenance`: `"local_draft" | "imported_unverified" | "demo_fixture" | "backend_verified"`.

---

## 2. Policy Snapshot Methodology

When a policy template or valid local policy draft is selected, Stress Test Lab stores a deep JSON clone in `policySnapshot`:

- `snapshotAtIso`: Timestamp when snapshot was captured.
- `snapshotSchemaVersion`: Policy schema version at capture time.
- `policy`: Full `PolicyDocument` (fields, AST, metadata).

Subsequent edits in Policy Studio never mutate previously saved experiment configurations. Invalid policy drafts cannot be selected into an experiment configuration.

---

## 3. Model Provider Configuration (`ProviderModelConfig`)

Supported future provider identifiers:
- `ollama` (suggested illustrative examples: `llama3.2:3b`, `qwen2.5:3b`)
- `openai_compatible`
- `gemini_api`
- `custom_adapter`

Fields: `providerId`, `modelId`, `temperature` (`0.0–2.0`), `maxOutputTokens` (`16–32768`), `requestTimeoutSeconds` (`1–600`), `seed` (optional non-negative integer; provider-dependent, never guarantees complete determinism).

No API keys or provider credentials are accepted in configuration state, local storage, or exported JSON envelopes.

---

## 4. Mutation Categories & Sampling Weight Semantics

14 categories defined in `MUTATION_CATEGORY_CATALOG` (`src/utils/experimentCatalog.ts`):
`missing_information`, `contradictory_facts`, `boundary_conditions`, `logical_negation`, `exceptions`, `nested_conditions`, `and_or_confusion`, `irrelevant_information`, `demographic_counterfactuals`, `paraphrasing`, `unit_conversion`, `rule_precedence`, `fact_ordering`, `increasing_complexity`.

- Weights must be non-negative finite numbers.
- At least one enabled category must have a positive weight.
- Enabled categories with weight `0` are explicitly kept at `0.0%` proportion.
- Normalized proportions describe **intended relative sampling weights**, not guaranteed observed frequencies.
- Adaptive strategies may override initial weights in future backend executions.
- Structural compatibility checks inspect the policy snapshot AST (`compatible`, `incompatible`, or `unverified` for backend-dependent transforms).

---

## 5. Seed & Dataset Separation Rules

- `requestedCaseCount`: Target count (`1–10000`).
- `generationSeed`: Non-negative integer base seed.
- `independentSeedCount` / `explicitSeeds`: Unique non-negative integers (max `32`).
- `duplicateHandling`: `"skip_duplicates" | "allow_duplicates" | "record_only"`.
- `verdictTargets`: Requested percentages across `ELIGIBLE`, `NOT_ELIGIBLE`, `UNDETERMINABLE`, `CONTRADICTORY` summing to `100%`. Actual verdict counts are determined exclusively by Z3 verification.
- `heldOutEnabled`: Keeps transfer evaluation datasets on a distinct seed (`heldOutSeed`) that cannot overlap discovery generation seeds.

---

## 6. Budget Accounting & Limits

All calculations are strictly deterministic upper bounds (never latency or monetary cost estimates):

- `callsPerCaseWorstCase = 1 + maxRetries`
- `worstCaseCallsForRequestedCases = requestedCaseCount * callsPerCaseWorstCase`
- `effectiveTargetCallCeiling = min(maxTargetModelCalls, worstCaseCallsForRequestedCases)`
- Default `maxConcurrency` is `1` (conservative for local CPU inference).
- Tracked separately: target model calls, auxiliary GenAI calls, solver invocations, generated cases, retry calls, and successfully scored cases.
- Matched-budget comparisons (`adaptive_testing` vs. `random_testing`) allocate `maxTargetModelCalls` per arm (`2 × maxTargetModelCalls` combined ceiling).

---

## 7. Experiment Lifecycle State Machine

Typed states: `DRAFT`, `QUEUED`, `RUNNING`, `PAUSE_REQUESTED`, `PAUSED`, `CANCEL_REQUESTED`, `CANCELLED`, `COMPLETED`, `FAILED`.

- `CANCEL_REQUESTED` is strictly separated from confirmed `CANCELLED`.
- `PAUSE_REQUESTED` / `PAUSED` transitions are blocked when `supportsPauseResume === false`.
- `CANCELLED`, `COMPLETED`, and `FAILED` are terminal states.

---

## 8. Case Queue & Event Log Representations

- `ExperimentCaseRecord`: Tracks `caseId`, `mutationCategory`, `status`, `modelVerdict`, `formalVerdict`, `evaluationStatus`, `targetModelCalls`, `retryCount`, `provenance`, `applicantFactsSummary`, `policySnapshotTitle`, `promptPreview`, `modelResponseText`, `executionMetadata`, and optional `linkedFailureCaseId`.
- `ExperimentEventRecord`: Tracks `eventId`, `timestampIso`, `severity`, `eventType`, plain-text `message`, `caseId`, and `provenance`. All event messages are rendered strictly as untrusted text.
- Unavailable monitor counts are `null` and displayed as `—` (never coerced to `0`).

---

## 9. Demonstration Fixture Boundaries

Three isolated deterministic fixtures (`DEMO_EXPERIMENT_RUNS` in `src/fixtures/experimentDemo.ts`) are visible only when the centralized `DEMO_FIXTURES` mode is explicitly active:
- `demo-run-completed`: Completed illustrative snapshot.
- `demo-run-running`: Static running snapshot with optional manual playback labelled `"Interface playback — no model or solver execution."`.
- `demo-run-failed`: Failed illustrative snapshot showing budget exhaustion.

Demonstration records are never persisted to `faultline.experimentDrafts.v1`.

---

## 10. Provisional Backend API Contracts (`src/services/apiClient.ts`)

| Method | Path | Purpose | Status |
| --- | --- | --- | --- |
| `GET` | `/providers` | Discover provider adapters & capabilities | Provisional |
| `GET` | `/providers/{provider_id}/models` | List confirmed installed/loaded models | Provisional |
| `POST` | `/experiments/validate` | Server-side config + policy validation | Provisional |
| `POST` | `/experiments` | Create and queue backend experiment | Provisional |
| `GET` | `/experiments/{experiment_id}` | Retrieve execution monitor snapshot | Provisional |
| `GET` | `/experiments/{experiment_id}/events` | Retrieve experiment event log | Provisional |
| `GET` | `/experiments/{experiment_id}/cases` | Retrieve experiment case records | Provisional |
| `POST` | `/experiments/{experiment_id}/cancel` | Request cancellation | Provisional |
| `POST` | `/experiments/{experiment_id}/pause` | Request pause (where supported) | Provisional |
| `POST` | `/experiments/{experiment_id}/resume` | Request resume (where supported) | Provisional |

---

## 11. Known Limitations

- No live model inference or adaptive search executes in the frontend. Z3 verification exists on the backend through P2 `POST /oracle/verify`; experiment execution endpoints are not implemented.
- Backend P2 adds deterministic scored prompt template `backend-scored-v1.0`, distinct outcome event types, and physical attempt accounting; the experiment runner that will use them is P3 work.
- `Run Experiment` remains disabled until the backend experiment runner and provider readiness are confirmed.
- Saved experiment drafts exist solely in browser `localStorage` (`faultline.experimentDrafts.v1`).
- Prompt preview uses deterministic frontend templates and excludes ground-truth verdicts and witnesses; final backend prompts may differ.
