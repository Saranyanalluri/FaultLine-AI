# FaultLine AI — Development Roadmap

This roadmap tracks frontend phases F0–F12 and backend phases P0–P14. The P5 pilot is complete. P6 has reconciled 219 of 240 attempts, and the final segment requires separate approval. P7 failure minimization is implemented offline.

## Frontend Phases (F0–F12)

| Phase | Title | Status | Scope |
| --- | --- | --- | --- |
| F0 | Project Foundation, Application Shell and Design System | Complete | Vite + React + TypeScript strict setup, design tokens, shell, 12 routes, base tests |
| F1 | Command Center | Complete | Pipeline view, metrics, charts, recent failures, readiness panel |
| F2 | Policy Studio | Complete | Synthetic policy templates, AST builder, structural validation, prose preview |
| F3 | Stress Test Lab | Complete | Experiment config, lifecycle, budgets, prompt preview, demo runs |
| F4 | Failure Explorer and Proof Inspector | Complete | Evidence taxonomy, witness and proof inspection, shared evidence components |
| F5 | Adaptive Arena and Failure Minimizer | Complete | Matched-budget comparison, decision history, reduction trace |
| F6 | Correction Lab and Transfer Analysis | Complete | Separate correction and held-out transfer populations |
| F7 | Fairness Auditor | Complete | Counterfactual pairs, fact-equivalence checks, flip rates |
| F8 | Experiment Registry and System Settings | Complete | Registry records, execution defaults, diagnostics, local data controls |
| F9 | API Consolidation and Integration Readiness | Complete | Provisional FastAPI contract, runtime validators, provenance guards |
| F10 | Comprehensive Frontend Quality Audit | Complete | Contrast, focus trap, overflow, demo isolation, QA regression tests |
| F11 | Independent Windows Execution Stabilization | Complete | npm lock file, dependency cleanup, Node requirements, lazy routes, build warning fix, secrets audit |
| F12 | Frontend Handover and Backend Preparation | Complete | P0 documents, requirement traceability, handover, backend roadmap, documentation check pass |

## Backend Phases (P0–P14)

| Phase | Title | Status | Scope |
| --- | --- | --- | --- |
| P0 | Specifications and Validation Harness | Complete (F12) | P0 documents, requirement traceability, protocol and phase gates. No backend code. |
| P1 | Backend Foundation and Provenance | Complete | Python 3.11 Pydantic policy DSL, fact states, structural validation, canonical serialization, deterministic hashing, synthetic templates, minimal local FastAPI service and `/health`, CORS, Windows x64 CPU startup, optional Docker, server-side env-only secrets and redaction, lockbox isolation, and Arena snapshot contract. 166 pytest tests pass. |
| P2 | Policy, Prompts, and Z3 Oracle | Complete | Pinned Z3 5.5.0.0, exact DSL/domain/fact translation, dual-query `/oracle/verify`, separate UNKNOWN/timeout/execution-error handling, witnesses and unsat cores, deterministic lockbox-safe prompts, distinct outcome event types, and physical attempt accounting. 201 pytest tests pass. No LLM inference. |
| P3 | Experiment Runner and Evidence Preservation | Complete | Seeded synthetic applicant generation, all 14 mutation categories, policy-engine and Z3 validation, canonical deduplication, mutation lineage, failure signatures, deterministic manifests, generated/rejected/verified/unscored separation, discovery/held-out isolation, prospective change log, raw-evidence store and metrics recomputation, pilot-gated protocol freeze, and provider access approvals. 255 pytest tests passed at phase close. |
| P4 | Local Ollama Provider Adapter, Strict Evaluation, and Gate Review | Complete | Library-only local Ollama adapter with model discovery, exact model identity, configurable settings and timeouts, strict response parsing, Z3 evaluation with distinct incorrect/false-certainty/malformed/transport/solver-uncertainty outcomes, attempt-budget and one-retry enforcement, extended raw evidence with latency and redaction, null semantics, and separate correction-cohort/held-out-transfer scorecards. Mocked tests and opt-in live local `llama3.2:3b` tests pass; 307 backend tests collected (305 pass, 2 opt-in live skip by default). |
| P5 | Discovery-Only Pilot Preparation and Measurement | Complete | Archived 24-case pilot, raw evidence and measurements verified offline. The approved model and prompt remain the P6 baseline. |
| P6 | Adaptive Mutation Selection and Random-Search Baseline | Partial, 219 of 240 attempts | Preserve both segments. The final 21-attempt recovery awaits approval and loaded RAM qualification. [Recovery plan](P6_RECOVERY_PLAN.md) |
| P7 | Failure Minimization | Offline implementation complete | Revalidate discovery failures with Z3, execute three reduction strategies using mock responses, enforce physical budgets and export traceable illustrative evidence. [Acceptance](ACCEPTANCE_CRITERIA.md#p7-offline-acceptance) |
| P8 | Fairness Auditor | Proposed | Counterfactual pairs, fact-equivalence checks, synthetic attribute perturbations |
| P9 | Experiment Registry and Persistence | Proposed | Persisted registry records, configuration snapshots, exports |
| P10 | Local Ollama Provider Adapter | Complete (delivered in P4) | Approved local Ollama adapter, sequential inference, model discovery and exact identity; remote or free providers still need approval |
| P11 | Reporting and Evidence Export | Proposed | Credential-free exports, raw evidence retention, reproducible reports |
| P12 | Protocol and Benchmark Freeze | Proposed | Freeze exact models, final benchmark sizes, and protocol after the approved pilot, measured report, and approval. Decisions are pending. |
| P13 | Security and Operations Hardening | Proposed | Local binding checks, CORS hardening, packaging, Windows verification |
| P14 | Final Verification and Release Handover | Proposed | End-to-end verification, evidence review, release handover |

## Implementation Rules

- Requirement traceability for P0–P4 is in `REQUIREMENTS.md` and `ACCEPTANCE_CRITERIA.md`.
- The experiment rules are in `EXPERIMENT_PROTOCOL.md`.
- The HTTP contract is in `API_CONTRACT.md`.
- P1–P5 are complete. The final P6 recovery requires exact manifest approval. P7 authorization covers offline failure minimization. P8, correction and transfer, live HTTP inference, remaining HTTP contract endpoints and protocol freeze require explicit authorization.
- Pending decisions are listed in `DECISIONS.md` and must not be invented.
