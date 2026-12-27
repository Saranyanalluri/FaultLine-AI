# FaultLine AI — Evidence & Proof Schema (`1.0.0-provisional`)

> **Status**: Provisional frontend contract (`src/types/evidence.ts`). Will be finalized against the Python / FastAPI / Z3 backend during integration.

## Core Integrity Rules

1. **Recorded vs. Expected Verdicts**:
   - `formalVerdict` and `verificationEvidence.recordedFormalVerdict` hold **only** verdicts produced by an executed formal verification backend (`null` otherwise).
   - `expectedVerdict` and `verificationEvidence.illustrativeExpectation` hold handcrafted or educational reference expectations, always displayed separately.
2. **Reasoning Failures vs. Execution Outcomes**:
   - `reasoningFailureClasses` (11 classes) represent verified reasoning disagreements on scored cases.
   - `executionOutcomeClasses` (8 classes: `malformed_model_response`, `model_request_timeout`, `provider_execution_error`, `solver_timeout`, `solver_unknown`, `solver_execution_error`, `invalid_test_case`, `unverified_nl_correspondence`) are kept strictly separate and never counted as reasoning failures.
3. **Mutation Category vs. Classification vs. Signature**:
   - `mutationCategory` records the case-generation strategy.
   - `reasoningFailureClasses` / `executionOutcomeClasses` record observed outcome labels.
   - `failureSignature` is strictly backend-supplied (`null` when unavailable; never heuristically fabricated in the frontend).
4. **Witness Provenance**:
   - Every `WitnessRecord` explicitly declares `origin: 'handcrafted_illustrative' | 'solver_generated'` and preserves exact raw string values (`exactValue`) without floating-point rounding.
5. **Unsatisfiable Core Honesty**:
   - `unsatCore` is strictly `null` unless supplied by the backend. When absent, the UI displays: `"Unsatisfiable core unavailable — formal verification has not been performed."`
   - Observed conflicting input assertions are displayed in a separate section from solver-provided unsatisfiable cores.

## Dual-Query Satisfiability Matrix

| Query A (`Facts ∧ Domain ∧ Policy`) | Query B (`Facts ∧ Domain ∧ ¬Policy`) | Entailed Verdict |
| --- | --- | --- |
| `SAT` | `UNSAT` | `ELIGIBLE` |
| `UNSAT` | `SAT` | `NOT_ELIGIBLE` |
| `SAT` | `SAT` | `UNDETERMINABLE` |
| `UNSAT` | `UNSAT` | `CONTRADICTORY` |

Any combination containing `UNKNOWN`, `TIMEOUT`, `ERROR`, or `NOT_EXECUTED` returns `{ verdict: null, resolved: false }`.

## Evidence Timeline & Reproducibility Manifest

- The timeline records 9 stages (`case_generation` through `evidence_persistence`). Missing timestamps are strictly `null` (rendered as `—`).
- The reproducibility manifest tracks 19 fields. `getReproducibilityCompleteness()` marks `fullyReproducible: false` whenever any field is `null`, `undefined`, or empty.

## Safe JSON Export Envelope

- Produced by `serializeEvidenceExport()` in `src/utils/evidenceExport.ts`.
- Recursively strips keys matching credential patterns (`apikey`, `api_key`, `secret`, `token`, `password`, `authorization`, `bearer`, `credential`, `private_key`, `privatekey`).
- Preserves `null` values and `DEMO_FIXTURE` provenance (`isDemoFixture: true`, `demo-<caseId>.evidence.json` filename prefix).

## Provisional FastAPI Contracts

| Method | Path | Response |
| --- | --- | --- |
| `GET` | `/failures` | `FailureEvidenceRecord[]` |
| `GET` | `/failures/{case_id}` | `FailureEvidenceRecord` |
| `GET` | `/cases/{case_id}` | `FailureEvidenceRecord` |
| `GET` | `/cases/{case_id}/evidence` | `FailureEvidenceRecord` |
| `GET` | `/cases/{case_id}/verification` | `FormalVerificationEvidence` |
| `GET` | `/cases/{case_id}/export` | `EvidenceExportEnvelope` |
