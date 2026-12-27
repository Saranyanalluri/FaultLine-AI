# FaultLine AI — Adaptive Arena & Failure Minimizer Schema (`1.0.0-provisional`)

> **Status**: Provisional frontend contract (`src/types/adaptive.ts`). Execution algorithms (`ddmin`, adaptive reweighting, Z3 verification, model inference) run in the separate Python / FastAPI backend.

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
