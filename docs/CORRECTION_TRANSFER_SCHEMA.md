# FaultLine AI — Correction & Transfer Schema (Provisional F6)

> Schema versions: `0.1.0-provisional` (`CORRECTION_SCHEMA_VERSION`, `TRANSFER_SCHEMA_VERSION`)
> Source types: `src/types/correctionTransfer.ts`

## Population Separation Rule

FaultLine AI strictly enforces separation between two non-interchangeable evaluation populations:

- **Population A (`correction_cohort`)** — Previously failing cases evaluated in **Correction Lab** (`/correction`) across `original_response`, `simple_retry`, and `evidence_guided` arms.
- **Population B (`held_out_transfer`)** — Unseen held-out cases evaluated in **Transfer Analysis** (`/transfer`) comparing baseline vs. guided accuracy.

Correction-cohort repair rates must never be pooled with or presented as held-out transfer generalization gains.

## Guidance Disclosure Classification

Every guidance artifact and draft is classified into one of four states:

- `principle_only` — General logical rule or constraint-checking procedure with no case-specific verdict or identifiers.
- `boundary_hint` — General inclusive vs. strict numeric inequality reminder.
- `direct_answer_leak` — Contains explicit verdict-prescribing language or case IDs; excluded from valid correction denominators (`excludedDisclosureCases`).
- `unreviewed` — Empty or unaudited guidance text.

## Paired Outcome Matrix & Statistical Availability

Each held-out transfer run records a 2×2 contingency table:

- `bothCorrect` + `fixedByGuidance` + `regressedByGuidance` + `bothIncorrect` = `pairedScoredCases`
- `pairedScoredCases` + `unscoredOrExcluded` = `totalHeldOutCases`

Positive (`> 0 pp`), zero (`0.0 pp`), and negative (`< 0 pp`) transfer deltas are reported verbatim without clamping. Statistical tests (`pValue`, `ciLowerPp`, `ciUpperPp`, `effectSizeLabel`) remain `null` and `status: 'unavailable'` in frontend preview and demonstration fixtures until computed by the backend statistical worker.

## Provisional FastAPI Endpoints

- `GET /correction/runs`
- `GET /correction/runs/{run_id}`
- `POST /correction/runs`
- `GET /correction/runs/{run_id}/export`
- `GET /transfer/runs`
- `GET /transfer/runs/{run_id}`
- `GET /transfer/runs/{run_id}/export`
- `POST /transfer/runs/{run_id}/leakage-check`

All endpoints return `DataProvenance.UNAVAILABLE` when no backend base URL is configured.
