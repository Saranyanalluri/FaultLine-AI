# FaultLine AI — Experiment Protocol

## Offline failure minimization

P7 replays a verified discovery failure from its exact policy, deterministic prompt and original model response. Each reduced candidate is independently checked with Z3 before any mock model response can satisfy the selected predicate. Clause ablation intentionally changes the tested rule and uses the candidate's own Z3 verdict. The source policy remains the snapshot for the archived failure. Removal of a distractor changes only eligible prompt context and must still retain the predicate. Unscored outcomes provide no evidence of preservation or one-minimality.

Offline traces and reductions are illustrative. Keep them separate from the P6 attempt ledger, correction evidence and held-out data. See the [minimizer contract](ADAPTIVE_MINIMIZER_SCHEMA.md#p7-offline-execution) for strategies, budgets and the export format.

The [P7 live proposal](P7_LIVE_PLAN.md) fixes source selection and exact mismatch preservation before inference, replays the archived failure within the physical budget and binds the candidate Z3 checks in the approval manifest. Its outcomes and denominators are separate from the P6 adaptive-versus-random comparison.

The P5 discovery-only pilot is complete and its archived evidence was reverified offline. The revised P6 protocol remains a proposal. The historical apparent partial launch was invalidated. Prior sections document baseline components and historical P5 criteria. The [P6 remediation record](P6_REMEDIATION.md) governs the revised comparison, including approval, retry safety, matched physical budgets, and RAM limits.

## 1. Data and Labels

- Use synthetic scholarship and policy data only.
- Z3 alone assigns correctness labels.
- Model outputs, frontend previews, and demo fixtures are never correctness labels.
- Keep solver uncertainty, rejected candidates, transport errors, parse errors, and wrong valid decisions as separate event types.
- Keep formal verdicts (`ELIGIBLE`, `NOT_ELIGIBLE`, `UNDETERMINABLE`, `CONTRADICTORY`) separate from execution outcomes (`SOLVER_TIMEOUT`, `SOLVER_UNKNOWN`, `MALFORMED_MODEL_RESPONSE`, `EXECUTION_ERROR`).

## 2. Lockbox and Phase Boundaries

- Preserve phase boundaries between discovery data and held-out evaluation data.
- Keep the held-out lockbox isolated. Prompt construction must not access held-out labels or reference answers.
- Never substitute a missing record silently.
- Keep the Adaptive Arena independent of LM Arena designs and scraped data, and use the Arena snapshot contract defined by the backend protocol.

### 2.1 P1 lockbox contract (implemented)

- `DataPartition` has two values: `discovery` and `held_out_lockbox`.
- `DiscoveryCorpus` accepts only discovery records; `HeldOutLockbox` accepts only held-out records; `PartitionedSyntheticData` builds both separately and rejects duplicate record or case IDs.
- `project_prompt_case` accepts only discovery records and emits case ID, policy ID/version, and facts without reference expectations, formal verdicts, or source labels.
- `project_guidance_case` and `project_training_case` accept only discovery records and reject held-out records.
- `RecordNotFoundError` is raised for a missing explicit record ID. No fallback record is returned.
- Tests in `backend/tests/test_lockbox.py` confirm held-out sentinel values, labels, expectations, and record IDs never appear in discovery, prompt, guidance, or training outputs.

### 2.2 P1 Arena snapshot contract (implemented)

- `ArenaPolicySnapshot`: `snapshotAtIso`, `snapshotSchemaVersion` (`1.0.0-provisional`), `policy`, `policyHash`.
- `ArenaRecord`: `arenaSchemaVersion` (`1.0.0-provisional`), `recordId`, `recordedAtIso`, `policySnapshot`, `provenance`, `notes`.
- Models reject extra fields and forbidden references to LM Arena, LMSYS, Chatbot Arena, or scraped data.
- `verify_integrity()` re-checks policy structure and semantic SHA-256 hash.
- Export envelope type is `faultline_arena_snapshot`, includes `schemaVersion`, `exportedAtIso`, `credentialsExcluded: true`, `isDemoFixture`, and `record`.
- See `ADAPTIVE_MINIMIZER_SCHEMA.md` for the full field list. Tests are in `backend/tests/test_arena.py`.

## 3. Prompts and Determinism

### 3.1 P2 deterministic prompt contract (implemented)

- `backend/src/faultline_backend/prompts.py` defines template version `backend-scored-v1.0`.
- `build_scored_prompt` accepts only `PromptCaseInput`; `build_scored_prompt_for_record` projects a discovery `SyntheticCaseRecord` through `project_prompt_case` and raises `LockboxIsolationError` for held-out lockbox records.
- Prompt output is deterministic for the same policy and prompt-safe case. `prompt_sha256` hashes the template version, system instruction, and user text with no timestamps.
- Reference expectations, source labels, formal verdict selections, and Z3 witnesses never enter target prompts. Tests in `backend/tests/test_prompts.py` confirm that changing only a reference expectation cannot change the prompt.
- Prompts preserve exact numeric raw strings, `MISSING` states, and all `CONFLICTING` assertions without resolving them.

- Use deterministic scored prompt templates.
- Exclude expected formal verdicts, reference expectations, and Z3 witnesses from target-model prompts.
- Honor generation seeds, solver timeouts, and concurrency limits. Default concurrency is `1`.
- Freeze exact models and final benchmark sizes after the pilot. Pilot size and model list are pending decisions.

## 4. Budget and Attempts

### 4.1 P2 attempt accounting contract (implemented)

- `backend/src/faultline_backend/budget.py` provides `AttemptBudget`.
- `charge_target_attempt(case_id)` charges one physical initial attempt. `charge_transport_retry(case_id)` charges the one allowed transport retry per case to the same target-call budget.
- A second transport retry for the same case raises `RetryLimitExceededError` before any physical attempt. An exhausted budget raises `BudgetExhaustedError` before any charge or physical attempt.
- Auxiliary calls, solver invocations, and generated cases use separate counters and limits and never reduce the target-call budget.
- Tests in `backend/tests/test_budget.py` confirm every physical attempt, including the retry, is charged.

- Charge every physical model attempt, including the one allowed transport retry.
- Separate target calls, auxiliary calls, and generated cases in accounting.
- Do not report deltas when matched-budget criteria are not met.

## 5. Prospective Changes and Raw Evidence

- Record prospective changes before affected experiments.
- Preserve raw evidence, including prompts, responses, solver results, and timestamps, and derive metrics from raw evidence.
- Do not fabricate timestamps, hashes, commit identifiers, solver versions, or verdicts.

### 5.1 P3 change log and raw evidence contract (implemented)

- `backend/src/faultline_backend/evidence.py` defines append-only `ProspectiveChangeLog`. Records carry a unique change ID, scope, affected experiment IDs, and an offset-aware timestamp. `validate_before_experiment` rejects missing, unrelated, or late changes with `ProspectiveChangeError`.
- `RawEvidenceRecord` preserves prompt text, raw model response text/outcome, solver query statuses, raw solver result JSON, formal verdict (only when `oracle_status=verdict`), witnesses, unsat core, solver expression, and timestamp. Non-verdict oracle statuses cannot carry a formal verdict.
- `EvidenceStore` is append-only, returns copies, and raises `EvidenceNotFoundError` for missing explicit evidence IDs. `derive_metrics_from_raw_evidence` and `EvidenceStore.recompute_metrics` derive counts only from preserved raw records.
- `backend/src/faultline_backend/protocol.py` keeps exact model IDs, benchmark size, and freeze timestamp null in pending protocol records. Proposed thresholds must use label `proposed`; illustrative data must use label `illustrative`. `freeze_after_pilot` requires `pilot_status=complete`; actual model identifiers, pilot size, benchmark sizes, and freeze date remain pending decisions.

### 5.2 P3 generated dataset contract (implemented)

- `backend/src/faultline_backend/mutations.py` implements seeded synthetic applicant generation using `random.Random(seed)` and all 14 frontend mutation categories. Inapplicable mutations raise `MutationNotApplicableError` and are recorded as rejected candidates; no policy structure is invented.
- Irrelevant attributes (`name_proxy`, `gender_label`, `region_label`, `institution_cue`) and demographic counterfactual variations use synthetic placeholder values outside the policy schema. Counterfactual pairs preserve identical eligibility facts and are linked by pair ID and role; they never enter Z3 eligibility constraints.
- `backend/src/faultline_backend/dataset.py` validates every candidate with `validate_applicant_case`, then verifies valid candidates with the Z3 oracle. Records are separated into `rejected`, `verified`, and `unscored`; only `verified` records carry a formal verdict and a deterministic failure signature. Canonical deduplication ignores fact order and source labels, includes distractors and presentation notes, and supports `skip_duplicates`, `allow_duplicates`, and `record_only`.
- Mutation lineage records the seed, attempt index, category, operator name, target fields, detail, root/parent base case ID, duplicate parent, and counterfactual pair metadata. Failure signatures derive from policy identity/hash, mutation category, verdict, target fields, and non-KNOWN fact states.
- Reproducible `DatasetManifest` records include the policy hash, seed, mutation configuration, summary counts, case entries, and canonical SHA-256. Manifests contain no timestamps; changing a manifest field invalidates the hash.
- Discovery and held-out datasets use explicit `DataPartition` values, distinct seeds and dataset IDs, reject overlapping case IDs, and convert only to their matching `DiscoveryCorpus` or `HeldOutLockbox`. Held-out records cannot enter prompt construction.

## 6. Populations and Analyses

- Keep correction-cohort data and held-out transfer data as separate populations with separate denominators.
- Do not pool populations or clamp negative transfer deltas.
- Report statistical evidence as unavailable until a valid method is chosen. Method choice, confidence intervals, and significance thresholds are pending decisions.
- Counterfactual fairness pairs must be checked for eligibility-fact equivalence. Fact-mismatched pairs are excluded from flip-rate claims.
- Do not make real-world discrimination claims from synthetic fixtures.

## 7. Providers and Environment

- Keep Windows x64 CPU execution viable.
- Run local inference sequentially.
- Keep Docker optional.
- Use approved local Ollama. Remote Ollama endpoints and free API providers require specific approval. Paid services are out of scope.
- Keep credentials server-side. Never store credentials in the browser or export them in evidence.
- The local service reads server-side environment variables only, defaults to `127.0.0.1:8000`, enforces `max_concurrency=1`, and redacts configured secret values from JSON responses and exports. `/health` reports `degraded` with `z3Available: true` and `ollamaAvailable: false` because no HTTP inference endpoint is exposed. The P4 adapter is library-only and was verified by one opt-in local smoke call.

### 7.1 P3 provider access contract (implemented)

- Local Ollama endpoints on `127.0.0.1`, `localhost`, or `::1` are allowed without extra approval.
- Remote Ollama endpoints require a recorded approval matching the provider ID and exact endpoint host. A local-labelled descriptor with a non-loopback host is treated as remote.
- Free API providers require a specific recorded approval for the provider ID and, when recorded, the endpoint host.
- Paid services are always rejected, with or without an approval record.
- `BackendSettings` derives a remote Ollama approval record only from the existing explicit `FAULTLINE_REMOTE_OLLAMA_APPROVED=true` flag and exposes `ollama_access_decision()`. No provider adapter or live model call is added in P3.

### 7.2 P2 Z3 oracle contract (implemented)

- `backend/src/faultline_backend/oracle.py` uses `z3-solver==5.5.0.0`. Z3 alone assigns formal verdicts.
- Exact encoding: Boolean fields use Z3 `Bool`; Integer fields use Z3 `Int`; Decimal fields use per-field scaled Z3 `Int` values derived from exact raw strings; Enum fields use Z3 `Int` indices with membership constraints. No binary floating-point conversion is used.
- Domain constraints and all `KNOWN` and `CONFLICTING` assertions are asserted with labeled clauses. `MISSING` facts add no fact constraint; declared domain constraints still apply.
- Query A is `Facts ∧ Domain ∧ Policy`; Query B is `Facts ∧ Domain ∧ ¬Policy`. Verdicts from the SAT/UNSAT matrix: `ELIGIBLE`, `NOT_ELIGIBLE`, `UNDETERMINABLE`, `CONTRADICTORY`.
- `UNKNOWN`, solver timeout, and execution errors are separate statuses (`unknown`, `timeout`, `error`) and never produce a formal verdict. `FAULTLINE_SOLVER_TIMEOUT_MS` defaults to 5000 ms.
- SAT queries produce solver-generated witnesses with exact raw string values. UNSAT queries produce labeled unsat cores. `solverExpression` records deterministic reproducible SMT-LIB for both queries.
- `events.py` separates `FORMAL_VERDICT` from `SOLVER_UNKNOWN`, `SOLVER_TIMEOUT`, `CANDIDATE_REJECTED`, `TRANSPORT_ERROR`, `PARSE_ERROR`, `WRONG_VALID_DECISION`, and `EXECUTION_ERROR`. Non-verdict events cannot carry a formal verdict.
- `POST /oracle/verify` uses the existing frontend request/response contract and returns `422` for invalid input.

### 7.3 P4 provider adapter and evaluation contract (implemented)

- `ollama_adapter.py` calls only an approved Ollama endpoint under the P3 access rules. Local loopback endpoints are allowed; remote endpoints require a recorded approval; endpoints with embedded credentials are rejected.
- Model discovery validates `GET /api/tags` at runtime and returns exact model identifiers and digests. `resolve_exact_model` matches exact identifiers only and never substitutes a similar model; unavailable optional measurements are `null`.
- `POST /api/generate` uses `stream: false`, the deterministic system instruction and user prompt, optional JSON format, and configurable `temperature`, `seed`, `top_p`, `num_ctx`, `keep_alive`, request timeout, and connect timeout. Calls are sequential.
- Configured secrets are sent only as an Authorization header and are redacted from raw responses, stored provider JSON, and error messages.
- `response_parsing.py` strictly parses one JSON object with `verdict`, `explanation`, optional `missing_facts`, and optional `conflicting_facts`. Malformed output is a parse error and never a formal verdict.
- `evaluation.py` rejects held-out lockbox records before any solver or model call, builds the deterministic prompt, and obtains the correctness label only from Z3. Solver `timeout`, `unknown`, and `error` are unscored solver uncertainty with no model call and `null` model measurements.
- Every physical target attempt is charged to `AttemptBudget`, including the one allowed transport retry. Only transport errors and model timeouts retry. Budget exhaustion prevents a physical attempt. Parse errors do not retry.
- Outcomes stay distinct: `correct`, `wrong_valid_decision`, `false_certainty` (a definite verdict when Z3 returns `UNDETERMINABLE`), `malformed_response`, `transport_error`, `model_timeout`, `solver_timeout`, `solver_unknown`, and `solver_error`. Formal Z3 verdicts stay separate from model verdicts and execution outcomes.
- Raw evidence preserves prompts, exact model identity, every attempt, latency, raw responses, solver results, parse status, outcome classification, and timestamps; metrics derive only from raw evidence.
- Correction-cohort and held-out-transfer evaluations use separate `PopulationScorecard` instances with separate denominators; rates are `null` when the denominator is zero. Populations are never pooled.
- Live tests are opt-in with `FAULTLINE_ENABLE_LIVE_OLLAMA_TESTS=true` and use only existing local models. The protocol is not frozen and model or benchmark sizes remain pending decisions.

### 7.4 P5 discovery-only pilot (historical configuration)

- `pilot.py` defines a frozen proposed `PilotConfig`. The proposed pilot uses policy `scholarship-basic-v1`, discovery partition only, generation seed 2, source pool 96, 24 selected Z3-verified cases (6 per Z3 verdict), and 10 mutation categories: `missing_information`, `contradictory_facts`, `boundary_conditions`, `and_or_confusion`, `irrelevant_information`, `demographic_counterfactuals`, `paraphrasing`, `unit_conversion`, `fact_ordering`, and `increasing_complexity`.
- Selection is deterministic: first one case per enabled category, then round-robin category fill to six cases per verdict. The plan records dataset ID, source manifest SHA-256, selection SHA-256, verdict counts, and category counts. Held-out lockbox records are rejected before model calls.
- The exact local model is pinned to `llama3.2:3b` with digest `a80c4f17acd55265feec403c7aef86be0c25983ab279d83f3bcd3abbcb5b8b72`. Inference settings are fixed across all cases: local `http://127.0.0.1:11434`, temperature 0.0, top_p null, seed 0, num_ctx 4096, keep_alive `5m`, JSON format true, request timeout 180 s, connect timeout 5 s. Settings never change mid-run. Model identity mismatch stops the run before any prompt is sent.
- Budget: 48 target model calls (24 initial attempts plus up to 24 transport retries), 24 solver invocations, and 0 auxiliary calls. Every physical attempt is charged through `AttemptBudget`. Parse errors do not retry.
- Proposed observation thresholds (label `proposed`, not frozen): peak system RAM <= 85%, minimum available RAM >= 1024 MiB, average CPU <= 95%. Resource sampling interval is 500 ms. Thresholds are reported as checks, not used to change settings mid-run.
- Proposed runtime extrapolation sizes are 96, 240, and 480 cases. The estimator uses measured pilot mean total model latency per evaluated case under sequential inference and excludes solver/bookkeeping overhead.
- Metrics are derived from raw evidence: decision accuracy (correct / parseable decisions), break rate (non-correct model-attempted outcomes / model-attempted cases), false certainty rate, malformed response rate, outcome counts, latency, token counts, and CPU/RAM summaries. Unmeasured values stay `null`. Failure investigation lists non-correct model failures grouped by outcome, category, verdict, and reasoning class; solver uncertainty is counted separately.
- Approval gate: live pilot inference is blocked unless `FAULTLINE_PILOT_APPROVED=true` is set or `run_pilot(approved=True)` is called after approval. The pilot writes complete raw evidence, exact model identity, settings, seeds, budget counters, and metrics to gitignored `pilot-results/`. The pilot does not freeze the protocol. Final model settings, benchmark sizes, resource thresholds, and protocol freeze require the measured pilot report and separate approval.

## 8. Pending Decisions

The following are unresolved and must stay marked pending:
- Approval of a revised P6 manifest after RAM readiness. Later benchmark sizes, model settings beyond the P5 baseline, and the program-wide freeze date remain pending.
- Final thresholds for any diagnostic, resource, or acceptance rule (pilot thresholds are proposed only).
- Statistical tests, confidence intervals, and p-value policy.
- Backend persistence technology and deployment model.

## P6 revised comparison proposal

Use the exact P5 baseline for both arms and an explicit allowlisted presentation layer for P6 cases. Propose 40 physical calls per arm per seed for seeds 11, 12 and 13. A logically completed case can consume two calls when a safe transport retry is possible. Pair by seed and use identical starting candidate pools, deterministic within-category order, and independently consumed arm pools. Use the physical attempt count for the discovery curve, and report terminal reasoning, parse and infrastructure outcomes and physical response statuses separately. A partial run provides descriptive evidence only.

The manifest binds discovery candidates, oracle labels and prompt hashes, the code and solver version, resource limits and scheduler settings. Rebuild it offline to check provenance. Approval must identify the exact canonical manifest SHA-256. The runner journals each reservation before dispatch and persists the outcome before another request. P6 uses the 12 GB used ceiling and 3 GB available floor. The recorded P5 resource thresholds remain historical. See [P6 remediation](P6_REMEDIATION.md).
