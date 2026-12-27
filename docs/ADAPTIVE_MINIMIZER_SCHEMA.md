# FaultLine AI — Adaptive Arena & Failure Minimizer Schema (`1.0.0-provisional`)

> **Status**: Provisional frontend contract (`src/types/adaptive.ts`). The Python backend implements offline failure minimization with mocked model responses.

## P1 Implemented Arena Snapshot Contract (Local, Independent)

Implemented in `backend/src/faultline_backend/arena.py`. This contract is local to FaultLine AI and has no dependency on LM Arena designs or scraped data.

### `ArenaPolicySnapshot`

| Field | Type | Rule |
| --- | --- | --- |
| `snapshotAtIso` | string | Non-empty ISO 8601 timestamp with UTC offset or `Z`. |
| `snapshotSchemaVersion` | string | Must be `1.0.0-provisional`. |
| `policy` | `PolicyDocument` | Must pass structural validation. |
| `policyHash` | string | Lowercase 64-character SHA-256 semantic policy hash; must match `policySha256(policy)`. |

### `ArenaRecord`

| Field | Type | Rule |
| --- | --- | --- |
| `arenaSchemaVersion` | string | Must be `1.0.0-provisional`. |
| `recordId` | string | Non-empty unique identifier. |
| `recordedAtIso` | string | ISO 8601 timestamp with UTC offset or `Z`. |
| `policySnapshot` | `ArenaPolicySnapshot` | Required snapshot. |
| `provenance` | enum | `BACKEND_VERIFIED`, `DEMO_FIXTURE`, `UNAVAILABLE`, `PENDING`, or `FAILED`; default `PENDING`. |
| `notes` | array of strings | Optional notes; default empty. |

### Integrity and Independence Rules

- `ArenaPolicySnapshot` and `ArenaRecord` are frozen top-level models with `extra="forbid"`.
- Snapshot validation and `verify_integrity()` re-check policy structure and semantic policy hash.
- Records and snapshots reject text or field values containing LM Arena, LMSYS, Chatbot Arena, or scraped-data references.
- Export envelope: `envelopeType: "faultline_arena_snapshot"`, `schemaVersion: "1.0.0-provisional"`, `exportedAtIso`, `credentialsExcluded: true`, `isDemoFixture`, and `record`. Exports use recursive credential redaction.
- Covered by `backend/tests/test_arena.py`.

## Part A — Adaptive Arena

- **Matched-Budget Validation (8 criteria)**: `model_id`, `policy_snapshot`, `target_call_budget`, `mutation_catalog`, `signature_definition`, `retry_policy`, `seed_pairing`, `solver_config`.
- **Delta Suppression**: `computeAdaptiveArenaMetrics()` returns `null` for `signature_delta` whenever any criterion is mismatched or unavailable.
- **Zero-Delta Honesty**: Ties (`0` signature delta) are rendered and exported accurately without implying superiority.
- **Decision History**: Each `AdaptiveDecisionEvent` logs `stepIndex`, `modelCallsAtDecision`, `selectedCategory`, `priorWeight`, `updatedWeight`, `observedFailureRate`, `explorationBonus`, `rationale`, and optional `triggeredByCaseId` deep link to `/failures?case=<id>`.

## Part B — Failure Minimizer

- **Failure Predicates**: `exact_verdict_mismatch`, `same_reasoning_failure_class`, `false_certainty_preserved`, `contradiction_missed_preserved`.
- **Strategies**: `delta_debugging`, `greedy_fact_drop`, `clause_ablation`.
- **1-Minimality Honesty**: `isMinimalProven` is `null` or `false` unless exhaustively proven by the backend; never inferred in the frontend.
- **Diff Statuses**: Facts are tagged `retained`, `removed`, `relaxed`, or `unchanged` while preserving exact raw strings.
- **Reduction Trace**: Every candidate step records `accepted`, `reverted`, or `not_executed` together with target/solver call counts.

### P7 offline execution

The Python library at [minimizer](../backend/src/faultline_backend/minimizer/__init__.py) takes a discovery case, its original policy and presentation, and its raw evidence. It checks the pinned model identity, rebuilds the original scored prompt and re-verifies both Z3 queries and the recorded response classification. It rejects a held-out case, non-reasoning event, incompatible predicate or mismatched evidence. Candidate decisions use an injected HTTP mock. The resulting rows and exports carry `DEMO_FIXTURE` and `illustrative_only`.

- Exact mismatch retains the ordered pair of formal and model verdicts. Same failure class retains the evaluator's class. The other predicates retain false certainty or a missed contradiction respectively. A correct decision reverts the edit. An unavailable decision, including solver uncertainty, parse or transport failure, makes that trial inconclusive.
- Delta debugging tries deterministic chunks of fact and distractor deletions, then single deletions. Greedy reduction tries single deletions. Both can protect full conflicting entries. Clause ablation removes a child of a logical group and collapses single-child groups. It holds applicant facts and domains fixed. Every changed case or rule gets its own Z3 verdict and scored prompt. An edit whose original presentation cannot be rendered is unscored.
- Each trial records its delta in physical model attempts and solver invocations. The run total also counts the fresh source solver invocation. The physical budget is at most 10, including the permitted transport retry. Cached candidate results reuse identical prompts and policies with zero added attempts.
- When each allowed single edit of the final variant has a decisive mock result, the library can report that invariant in offline diagnostics. `isMinimalProven` remains null in the exported record. The candidate evidence is kept separately from the archived source. The exported compound record includes exact-raw fact summaries, clause diffs, actual prompt character counts and credential redaction.

## Safe JSON Exports

- `serializeAdaptiveExport()` -> `demo-<id>.adaptive.json` when `DEMO_FIXTURE`.
- `serializeMinimizerExport()` -> `demo-<id>.minimization.json` when `DEMO_FIXTURE`.
- Both recursively strip credential-like keys and preserve `null` values and provenance flags.

## Provisional FastAPI Contracts

| Method | Path | Response |
| --- | --- | --- |
| `GET` | `/adaptive/comparisons` | `AdaptiveComparisonRecord[]` |
| `GET` | `/adaptive/comparisons/{comparison_id}` | `AdaptiveComparisonRecord` |
| `GET` | `/adaptive/comparisons/{comparison_id}/decisions` | `AdaptiveDecisionEvent[]` |
| `GET` | `/adaptive/comparisons/{comparison_id}/export` | `AdaptiveArenaExportEnvelope` |
| `GET` | `/minimizer/runs` | `FailureMinimizationRecord[]` |
| `GET` | `/minimizer/runs/{case_id}` | `FailureMinimizationRecord` |
| `POST` | `/minimizer/runs` | `FailureMinimizationRecord` |
| `GET` | `/minimizer/runs/{case_id}/export` | `MinimizerExportEnvelope` |
