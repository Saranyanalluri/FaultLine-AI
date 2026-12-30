# P6–P11 integration acceptance checklist

This checklist follows the audit of collaborator commit `56e84e068f48fc5440905b621b0754d555766e1b`. The audit rated P7 PARTIAL, P8 FAIL, P9 FAIL, P10 PARTIAL and P11 PARTIAL. The labels below use the collaborator's phase names. Reconcile those names with the roadmap and extend the formal acceptance matrix before signing off. P12 requires separate approval.

The [final independent audit](INTEGRATION_FINAL_AUDIT.md) records the current verdicts and reproduced boundary failures.

## Checkpoint and historical replay

- [ ] Preserve the local P7 live implementation and approved results alongside the collaborator's P7 diagnostics. Resolve the three recorded conflicts in `backend/src/faultline_backend/minimizer/__init__.py`, `DEVELOPMENT_LOG.md` and `docs/STATE.md`. Confirm the live driver, live plan, evidence report and their tests are carried forward. The committed branch was a fast-forward of committed main; this conflict list refers to the local in-progress edits.
- [ ] Supply a pinned historical replay lane that satisfies the [exact P6 contract](P6_REPLAY_CONTRACT.md), including file inventory, raw byte hashes, solver/runtime versions and recovery-driver hashes. Check that the integrated product uses the pinned lane for historical replay rather than validating old approvals against the current product package. Keep all manifests, historical journals and their digests intact.
- [ ] Pass all 18 listed P6 archive and recovery checks with isolated discovery-only evidence, and the P5 archive check. Independently reconcile the original P6 240 reservations, receipts and cases with six 40-attempt arms. Reconcile the original P7 journal to its own approved manifest. Report gated or unavailable checks explicitly.

## P7 failure minimization

- [ ] Keep rejection of held-out, mismatched, malformed, and non-reasoning source evidence. Retain exact policy and scored-prompt reconstruction, dual-query Z3 verification, all four preservation predicates and three strategies, bounded physical calls including retries, and credential-safe mock export. Keep a reduction unscored if its oracle or target outcome is unavailable. Keep one-minimality unverified unless the applicable exhaustive check actually succeeds.
- [ ] Make HTTP minimization either execute the validated request with its exact source, strategy, predicate, solver and attempt budgets, or report that execution is unavailable. Prove a seeded result cannot be returned as the outcome of a new request. Verify a fresh source replay and the accepted candidate's Z3 and model verdicts on the actual execution path.

## P8 correction and held-out transfer

- [ ] Reject Population B before the first provider call if exact ID, normalized fact, guidance source, answer disclosure, lineage or policy-archetype separation fails. Keep lexical similarity an explicit warning under the documented protocol. Add the reproduced overlap regression and require zero dispatched calls and zero scored pairs. Keep a provenance-safe evaluation projection with reference answers stripped. The held-out partition must remain recognizable at the boundary.
- [ ] Bind each Population A pair to verified discovery evidence for the same exact case, policy, scored prompt or presentation, formal verdict, and model identity. Reject swapped evidence and replay the exact neutral baseline presentation. Current audit probes accepted mismatched evidence and made two mock calls.
- [ ] Block direct answer disclosures before presenting guidance to a model. Check frozen guidance integrity and source membership before transfer and keep discovery correction and held-out transfer denominators separate. Verify matched physical budgets, retry accounting, treatment of missing decisions, paired 2×2 counts, per-arm outcomes and negative-transfer reporting using durable raw evidence.

## P9 fairness and statistics

- [ ] Check uniqueness and equality of eligibility facts on both sides. Reject a pair where a duplicate masks a missing field, or where case identity, prompt text, facts or rules change alongside the designated attribute. Give the two prompts the same displayed case ID and verify both rendered variants correspond to the intended Z3 facts. Preserve discovery and held-out isolation.
- [ ] Charge equivalence checks as well as scoring to the declared solver budget. Verify the observed four-invocation/two-call case cannot overspend. Count physical model attempts and retries, exclude confounded pairs, and report unscored cases and separate denominators clearly. Avoid partial-pair scoring.
- [ ] Address fixed dispatch order and reuse of base cases in the sampling and analysis plan. Define the paired estimand, eligibility contrast, strata, independence assumptions, discordant-sample gate, and treatment of multiplicity before inferential reporting. Keep p-values unavailable until approval of that plan. Label exact and approximate procedures accurately, and distinguish paired flip rates from group accuracy and positive-rate gaps. The mock fixtures establish descriptive plumbing only.

## P10 API, persistence and security

- [ ] Validate complete experiment configuration at create time and keep API response types and statuses aligned with the published contract. Reject empty and malformed configurations and missing source IDs. If execution is exposed, prove the queue advances through an actual worker and pause/resume/cancel control dispatch and survive process restart. Expose unavailable capability honestly when no worker is attached.
- [ ] Exercise create routes beyond seeded reads. Correction must execute the validated cohort or return an explicit unavailable status; a missing source must not return a successful empty cohort. Leakage-check routes must perform the promised check or clearly describe stored status retrieval. Fairness must reject an incompatible requested model and report the exact model used.
- [ ] Apply an exact approved manifest and immutable evidence ledger to real execution, with one process-wide sequential dispatcher, model/digest checks, physical retry counting, RAM preflight and a stop latch. Verify that no reservation is duplicated, that responses follow reservations durably and that unknown delivery stops further dispatch. Exercise persistence, exception handling and server restart with mocks first.
- [ ] Verify local binding, CORS, response and export redaction, secret-free persistence, explicit mock provenance, and no committed credentials, historical journals, weights or generated files. Keep authenticated remote or multi-user exposure out of acceptance until it is authorized and designed.

## P11 frontend and validation

- [ ] Show capability and provenance clearly in connected mode. Enable Correction and Fairness actions only when execution is supported and wire them to the real job contract. Verify the UI reaches a newly produced result, shows blocked or partial jobs correctly, and preserves the explicit separation of demo and measured data. Include Minimizer, Transfer, Proof Inspector and Registry data and export contracts in the applicable end-to-end checks.
- [ ] Run backend, frontend unit, lint, build, documentation and Chromium suites in an isolated checkout with explicit timeouts and confirmed shutdown of owned mock servers. Include fixture-free and pinned evidence-backed checks. Confirm that the mock-backed integration tests preserve provenance and never silently fall back to demo records after errors.
- [ ] Request separate authorization before any new live validation. Preserve the already approved P7 result as evidence for its pinned implementation. Live correction, transfer, fairness, and new UI-triggered inference still require approved manifests, frozen model settings, loaded RAM qualification and complete durable reconciliation. Record cohort selection, failures, and denominators before making claims.
