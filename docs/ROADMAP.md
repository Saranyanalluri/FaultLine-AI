# FaultLine AI — Development Roadmap

This roadmap tracks frontend phases F0–F12 and backend phases P0–P14. The P5 pilot and the 240-attempt P6 comparison are complete. The approved P7 minimization batch is complete. P8?P11 are mock-validated within the documented scope. Full P9 acceptance remains open.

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
| P6 | Adaptive Mutation Selection and Random-Search Baseline | Complete | All 240 attempts reconciled across three preserved journals. [Results](P6_RESULTS.md) |
| P7 | Failure Minimization | Pass for approved batch and offline reducer | All nine archived sources reproduced, and three reduced with the exact mismatch preserved. Historical replay verified 21 attempts. Integrated tests cover budgets and provenance. [P7 results](P7_LIVE_RESULTS.md) |
| P8 | Correction and Transfer Analysis | Partial | Full-cohort correction preflight, cross-policy fact-overlap rejection and uncertain-delivery halt pass offline. Prospective cohort and live validation remain gated. |
| P9 | Fairness Auditing and Statistical Analysis | Partial | Pair gating, combined solver accounting, descriptive statistics and disjoint scheduling pass. Required writing-style, grammar and information-order contrasts and approved inference remain open. |
| P10 | Backend API and Experiment Management | Partial | Offline manifest, identity, receipt verification and capability controls pass. The ledger detects edits on verification, and live HTTP minimization remains unavailable. |
| P11 | Full-Stack Integration | Offline integration verified | Operation-level capabilities gate browser actions. Approved correction and fairness were verified against FastAPI with mocked inference. Live HTTP minimization remains unavailable and is disabled. |
| P12 | Protocol and Benchmark Freeze | Unrun | Exact research manifests are staged privately. Separate approvals, independent custody and loaded resource qualification still gate dispatch. [P12 rehearsal](P12_MOCK_REHEARSAL.md) |
| P13 | Security and Operations Hardening | Complete for the local release | Loopback and exact CORS checks, locked Windows build and allowlisted packaging. [Release handover](RELEASE_HANDOVER.md) |
| P14 | Final Verification and Release Handover | Complete for the local release | Production build, focused browser smoke, verified P5?P7 results and a recorded demo workflow. Publication remains owner-controlled. [Demo](SUBMISSION_DEMO.md) |

## Implementation Rules

- Requirements and acceptance traceability through P11 are in `REQUIREMENTS.md` and `ACCEPTANCE_CRITERIA.md`.
- The experiment rules are in `EXPERIMENT_PROTOCOL.md`.
- The HTTP contract is in `API_CONTRACT.md`.
- P1 through P6 and the approved P7 live batch are complete. P8 through P11 have open integration gates. Additional live work requires separate authorization.
- Pending decisions are listed in `DECISIONS.md` and must not be invented.
