# Final independent integration audit

Audited `integration/p7-protected-fb626ce` at base `992fe9cca69dd7a20d08154de78f85bd81550ccd`, including the current dispatch and fairness working changes. The disposable checkouts used local Git objects and mock inference. The historical lane used protected checkpoint `4e378220ffc9adce5362c271bfc6e64cdf605118`. No new checkpoint was created because acceptance did not pass.

## Phase and criteria results

| Phase | Verdict | Criteria and evidence |
| --- | --- | --- |
| P7 | PASS for the approved batch and offline reducer | P7.1 through P7.3 passed. The reducer checks archive identity and Z3 proofs, rejects held-out input, covers the three strategies and four predicates, and preserves budgets, traces and mock export provenance. The approved journal reconciled 21 attempts. All nine sources reproduced and three retained the exact mismatch with fewer facts. HTTP live capability is covered under P10 and P11. |
| P8 | PARTIAL | P8.1 passes established per-case identity, prompt, model and oracle checks. Cohort preflight failed on a later invalid proof. P8.2 passes existing hard-negative overlap and leakage probes, frozen guidance verification and safe prompt projection. A differently identified policy with identical normalized facts passed the transfer gate in a new probe. Negative transfer and run-wide halt after uncertain delivery passed with mocks. |
| P9 | PARTIAL | P9.1 passes for supported contrasts. Both pair proofs precede model dispatch, bases are disjoint and orders are counterbalanced. The API rejects the former 49-invocation request at a cap of 24, and counts generation and pair proofs together when admitted. The required writing-style, grammar and information-order contrasts are absent. P9.2 remains pending. Descriptive groups, Wilson utilities and null denominators passed. Inferential tests remain unavailable pending approval. |
| P10 | FAIL | P10.1 passed the P6 source inventory, configuration validation, model-ID checks, missing-source and provenance checks. P10.2 passed approved request and prompt admission, committed reservations, one-shot approval, physical caps, sequential mocked dispatch, retry and cancellation probes, and stored leakage provenance. A reply reporting another model was accepted as OK, a committed receipt could be updated without detection in a disposable ledger, and the real HTTP minimizer was unavailable despite the advertised connected provider. |
| P11 | PARTIAL | P11.1 passed explicit activation, preview on reload, no automatic demo fallback, route loading and fresh mock jobs. The browser enables minimization on provider connectivity even though the non-demo route returns 503. Correction and fairness require an approved manifest on the backend, and their browser clients do not select or send the manifest digest. |

## Reproduced blockers

1. **Cross-policy held-out leakage.** The independent fixture changed case ID, policy ID, lineage and archetype while retaining the same normalized facts. Transfer reported normalized-fact overlap as clear and made two mock model calls. The normalized overlap key includes the policy ID. The held-out release gate requires fact overlap checks across the declared discovery populations.
2. **Correction cohort preflight.** The second archived formal verdict failed fresh Z3 verification. The first case sent both arms before the run rejected the second case. Full-cohort proof validation must precede dispatch.
3. **Provider response identity.** The mock endpoint advertised the approved digest in model discovery and reported a different model in its generation response. The dispatcher returned OK and recorded the approved identity. Pre-dispatch model checks passed, while reply identity validation failed.
4. **Receipt integrity.** Reservations and responses commit durably, and unsettled reservations block subsequent dispatch. The disposable SQLite ledger allowed a committed receipt to be replaced and read back without an integrity failure. Immutability and verification across reopen remain unproven.
5. **Real-provider capabilities.** The probe received a connected provider descriptor and a 503 from HTTP minimization. The UI treats provider connectivity as workflow availability. The real correction and fairness requests require a digest header absent from the browser client.
6. **Fairness analysis readiness.** Four label or proxy types exist today. The required writing-style, grammar and information-order contrasts are missing. P9.2 nominates per-attribute multiplicity handling, while the experiment protocol withholds significance, interval methods and thresholds pending an approved design. The inferential gate remains open.

## Tests and source hygiene

- All 51 established independent checks passed. Five additional boundary probes failed. The backend suite passed 427 and skipped 32. The skipped checks consist of two opt-in Ollama tests, one private P5 archive check, 18 tests requiring private P6 evidence and 11 P7 tests requiring completed P6 journals. The archive checks ran separately with verified disposable copies.
- All 18 P6 checks, the P5 archive check, 48 protected checkpoint checks and 34 integration P7 mock checks passed. Protected reconstruction reconciled all 240 P6 charges and all 21 P7 charges. All nine original evidence hashes matched after verification.
- Offline lockfile install, frontend lint, production build, 128 frontend unit tests, seven Chromium checks and documentation validation passed. Both owned mock servers exited and their loopback ports closed.
- The candidate-source scan found no tracked or nonignored journals, weights, caches, build output or live credentials. Eight credential-pattern matches were inspected as test fixtures. The ignore checks covered environment credentials, local dependency trees, generated browser artifacts, SQLite sidecars and private research paths.

## P12 readiness

P12 is blocked. Close the correction and transfer isolation gaps, verify provider response identity and ledger integrity, reconcile the real-provider browser contract, and complete the required fairness contrasts and analysis design. Cohort selection, statistical approval, exact manifest approval and loaded-resource qualification remain separate gates. No new phase or live inference began during this audit.

## Targeted remediation

The first four findings above were independently reproduced and repaired on the integration branch. Cross-policy exact fact overlap stops transfer before Z3 or inference. Correction replays the entire cohort's formal proofs before either arm can send a model request. The dispatcher rejects missing or mismatched generation reply identity and preserves the provider response as an unscored receipt. A keyed receipt chain authenticates payloads, dispatch flags and reservation bindings and blocks modified or unsealed ledgers on reopen. The original audit findings above describe the earlier snapshot.

The live capability and fairness analysis findings remain open. This remediation did not authorize a new experiment or change the P6 or P7 replay contracts.

## P11 capability and manifest remediation

The browser now reads operation-level FastAPI capabilities. A non-demo provider advertises HTTP minimization as unavailable, and the browser leaves its submit control disabled. Correction and fairness require a matching operator-approved digest. The input stays in the page session, and backend rejections are shown with their reasons. A separate FastAPI browser fixture uses mocked inference to verify both approved non-demo submission paths, unavailable minimization, rejected and reused digests, and workspace isolation. The original audit findings above describe the earlier snapshot.

## Final follow-up audit

The working tree at `992fe9cca69dd7a20d08154de78f85bd81550ccd` was tested from disposable Git checkouts. The 51 established acceptance checks passed. The five boundary probes from the preceding audit were rerun verbatim and returned three passes and two failures. Two probes were then aligned with the current documented contracts, leaving the other three unchanged. All five passed in the contract-aligned run.

| Boundary | Original probe | Verified current behavior |
| --- | --- | --- |
| Cross-policy fact overlap | Pass | Equal normalized facts across policy IDs blocked held-out evaluation before inference. The tracked regression also verified zero solver calls. |
| Complete correction preflight | Pass | A bad later archived verdict invalidated the cohort before either correction arm sent a request. |
| Provider reply identity | Pass | A reply naming another model was rejected and left unscored. The shared dispatcher regression also covers halted execution and its durable receipt. |
| Receipt integrity | Original assertion failed | A direct SQLite writer could edit a receipt. The contract-aligned probe modified the payload in a disposable ledger and verified that the next reservation, offline verification and reopen all rejected it. The run halted with no second model call. |
| Minimizer availability and browser manifests | Original assertion failed | A configured provider still reports connected. Its per-operation capabilities mark live HTTP minimization as unavailable and the route returns 503 with the same reason. The browser keeps the control disabled, accepts only an approved digest for non-demo correction and fairness, and displays the backend rejection reason without falling back. |

The raw probe failures remain visible. Tamper evidence protects the dispatcher from using changed receipts. The chain does not detect replacement by a complete older authenticated snapshot without an external checkpoint. Provider connectivity and per-operation availability are distinct API fields.

### P9 scope and checkpoint

A separate descriptive P9 probe verified four synthetic base pairs across name and gender, counterbalancing within each contrast, eight solver proofs, eight mocked model requests, and unavailable statistical significance. These are dry-run counts rather than approved study sizes.

The project owner subsequently approved the [two-contrast P9 scope](P9_DESCRIPTIVE_SCOPE_APPROVAL.md) conditional on mandatory hackathon compliance. R19, P9.1 and P9.2 still apply. The detailed organizer brief remains unverified. No checkpoint was created. The [P12 study proposals](P12_COHORT_AND_MANIFEST_PROPOSALS.md) require separate cohort, analysis, manifest and resource qualification approvals.

The follow-up backend suite passed 441 tests and skipped 32 opt-in or private-fixture tests. All 18 P6 replay checks, 48 protected checks, 34 integrated P7 mock checks, 128 frontend unit tests and eight browser tests passed. All nine historical evidence hashes matched.

The source scan found no unexpected artifacts or live credentials. Its eight pattern hits were the same synthetic test fixtures reviewed in the prior audit. No push, main merge or live inference occurred.

## Conditional scope verification

The isolated offline rerun passed 51 independent checks, five current-contract boundary probes, all 18 protected P6 replay checks and the extra replay check, 48 protected regressions, and 34 integrated P7 mock checks. The backend passed 441 tests. Its 32 skips cover two opt-in live Ollama tests, one P5 test requiring private pilot artifacts, 18 P6 tests requiring private input journals, and 11 integrated P7 tests requiring private P6 inputs. Private evidence verification ran in the separate protected lanes. All nine original evidence hashes matched. The frontend passed 128 unit tests and eight mock browser checks. Documentation and P12 budget consistency checks passed. The source scan found eight synthetic credential fixtures and no candidate experiment or build artifacts.

The scoped P9 fixture completed four synthetic pairs with eight Z3 invocations and eight mock requests. It counterbalanced order within both contrasts and suppressed inferential output. The organizer condition remains open. The integration work remains uncommitted pending that gate.

The subsequent development checkpoint is authorized to preserve the verified work with full P9 acceptance and organizer compliance still pending. It does not close either gate.
