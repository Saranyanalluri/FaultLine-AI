# P6 interrupted-run audit and continuation proposal

This records the first interruption and the 140-attempt continuation. The continuation later stopped after 119 attempts. The section at the end gives the current 21-attempt recovery proposal.

## Preserved evidence

The authorized run used manifest SHA-256 `54dad2567cd1d764fdb4ea543f8ec2913fdcb2f92f0b5ebe84e5fde9ec584495` with source dataset manifest SHA-256 `0e8739ab61a11be9f83512b4678133d2ed38abbb854d1efb7ec381379551f03b`. It ended partial at 05:09:46 UTC on December 27, 2026. The parent SQLite journal passed its integrity check and all 505 hash-chain entries verified. It has 100 reservations, 100 attempt responses and 100 finished logical cases, with no retries or unmatched reservations. Ollama's local access log contains 100 successful generation responses in the run window. That count corroborates the journal and carries no case IDs.

The original journal remains byte-identical at SHA-256 `9804432ac8193833980dc2e5acf68c9e5419b50ad95abe21fae5c59999404291`. The original result and resource trace hashes also match their pre-audit values. A separate, gitignored `adaptive-results/recovery-audit/<manifest digest>/checkpoint.json` stores the derived scheduler state and metrics. Its SHA-256 is `2f376b922ee76a0b67eb4b6a45674e8f91d263d02d3a4e34f95e1f6f0290d9b1`. The [offline audit tool](../scripts/p6_recovery_audit.py) opens the journal read-only. It cannot dispatch inference.

## Descriptive results

Reasoning break rate is wrong valid reasoning decisions divided by charged attempts with completed case evidence. Every observed attempt here has completed case evidence. There were zero parse failures, transport failures, timeouts, or solver-uncertain outcomes among the completed cases.

| Seed | Arm | Attempts | Correct | Reasoning breaks | Break rate | Distinct signatures |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 11, complete | Adaptive | 40 | 26 | 14 | 35.0% | 3 |
| 11, complete | Random | 40 | 29 | 11 | 27.5% | 3 |
| 12, partial | Adaptive | 10 | 9 | 1 | 10.0% | 1 |
| 12, partial | Random | 10 | 9 | 1 | 10.0% | 1 |

Seed 11's adaptive arm first discovered its three signatures at physical attempts 8, 10, and 16. The random arm discovered its three at attempts 3, 8, and 17. Adaptive and random observed respectively 6 and 4 missed contradictions, 4 and 3 unjustified approvals, and 4 each of another wrong verdict on an ineligible case. Seed 12 had one missed contradiction per arm, first observed at attempt 10 for adaptive and 5 for random. Seed 13 received no requests. The complete seed shows a tie in distinct failure discovery. The interrupted three-seed comparison remains inconclusive.

## Exact replay and undispatched selection

The original execution contract still matches the backend source hashes, Python and Z3. Replay from the embedded manifest reproduced all 101 selections, per-arm category shuffles, candidate pops, adaptive updates, terminal outcomes, and physical counts. Exact random generator states follow from consuming the original selection calls in order. Adaptive exposure counters, first discoveries, and seen signatures follow from each completed raw observation. The scheduler rendered one signature component as the Python enum name, while the metrics reducer uses the wire value. Replay reconstructs the scheduler's exact key and verifies the stored reducer metrics separately. Label counts and novelty totals reconcile.

Events 503 and 504 recorded selection and a Z3 result for seed 12 random, logical slot 11, case `p6-comparison-case-pool-case-000256`. Its prompt SHA-256 is `700e2f5dbbdeb1a5a8451e8053e6d988557c5287f43add860bf1f735b051f735`. It has no reservation or response. The selection already advanced its RNG and removed the candidate from the pool. The solver invocation was recorded. Replay reserves no physical budget for it until a future dispatch is durably reserved. Keep that exact selection pending, then return to seed 12 adaptive.

| Seed | Adaptive remaining | Random remaining |
|---|---:|---:|
| 11 | 0 | 0 |
| 12 | 30 | 30 |
| 13 | 40 | 40 |
| Total | 70 | 70 |

## Continuation proposal for separate approval

1. Keep the parent journal and sidecars read-only. Reverify the original manifest, contract, parent journal digest and final event hash, and offline checkpoint. Obtain explicit authorization for the continuation code and exact recovery inputs. The original live approval and current runner provide no resume entry point.
2. Qualify the host again before any research dispatch. Preserve the exact model digest, CPU execution, frozen request settings, and 12 GB used / 3 GB available limits. Preserve alternating pair order, selector logic, retry eligibility and per-arm caps.
3. Use a separately hashed, reviewed recovery driver and a new incremental child journal that records the parent manifest, journal, terminal event and checkpoint hashes. Continue at logical and physical slot 11 of seed 12 random using its already-verified prompt. Leave the recorded selection and solver charge intact. The first new physical reservation is 11 for that arm. Resume the remaining seed 12 turns and then seed 13. Keep prior attempt identities immutable. Identical prompts across paired arms remain permissible when selected by the approved scheduler.
4. Serialize dispatch ownership, check memory continuously and before each reservation, durably charge every attempt, and preserve the raw response before advancing. Stop on any RAM breach, uncertain delivery, incorrect model identity or provenance mismatch. Unresolved reservations stay charged. Require a new explicit decision after any interruption.
5. Reconcile parent and child by seed, arm, logical slot and physical index. Confirm totals reach 40 charged attempts per arm per seed, including retries. Report the interruption and segment boundary. Ollama's resident cache and OS state cannot be reconstructed from this journal. Scheduler continuation does not establish identical provider outputs or comparable cold/warm latencies across the pause.

## RAM findings and safe changes

The first breach occurred at 05:09:40.565 UTC. Peak used RAM reached 12,159,844,352 bytes and minimum available was 4,697,972,736 bytes. Thirteen samples exceeded the used ceiling. A request already in flight settled and its response was preserved. No physical reservation followed it. The original telemetry tracks host totals, so it cannot attribute the breach to a specific process.

The current model-unloaded spot checks ranged from about 10.65 to 11.62 GB used. Edge and Chrome were the largest user-controlled process groups in the observed snapshot at about 2.08 GB and 1.70 GB in summed working sets. ChatGPT Classic and Edge WebView2 were each around 1.25 GB. Shared pages make those working sets unsuitable for predicting exact savings. The previous model runner worked at about 2.63 GB resident in its qualification snapshot. Current readings do not establish sufficient loaded headroom.

Before a new qualification, let servicing or backups finish, save work, and ask the operator to close unused browser windows, duplicate browser sessions, or unused desktop apps. Keep builds, test suites, and other model runners outside the research window. A planned reboot is another operator option. Leave Windows services, security tools, and the pagefile alone. Measure the resulting steady idle and loaded footprint using the matched setting profile. No application was stopped or reconfigured during this audit.

## Implemented driver and pending approval

The [recovery driver](../scripts/p6_recovery_driver.py) restores the scheduler by replaying the parent journal against the exact original manifest and backend contract. It preserves the pending seed 12 random selection at logical and physical slot 11. Before dispatch it checks the regenerated prompt and Z3 queries against the parent and records the re-verification in the child. This adds a solver check with zero physical model calls.

The proposed recovery manifest SHA-256 is `e0681d21ae254e7b0d4f31dbd00cc9e0842029ef54627ed25156e82b28abd03a`. It binds the parent manifest, journal and terminal event, reconstructed scheduler state, recovery scripts, frozen settings, RAM limits, and the 140 remaining physical attempts. It is stored under `adaptive-results/recovery-proposals/<parent manifest digest>/p6-recovery-manifest.json`.

A separately authorized launch created a SQLite journal under `adaptive-results/continuations/<parent journal digest>/`. An existing child prevents another launch. The driver commits each reservation before sending the request and preserves unresolved reservations on interruption. The observed results of the authorized launch are in [P6 partial results](P6_RESULTS.md).

## Final 21-attempt recovery awaiting approval

The manifest in this proposal was subsequently approved and executed. See the [final P6 results](P6_RESULTS.md#final-results).

The [final recovery driver](../scripts/p6_final_recovery.py) replays the original journal and the first continuation against the original manifest and pinned execution contract. It verifies both journal digests and event chains, then reconstructs candidate pools, selected-case history, both selectors' RNG state, adaptive rewards and novelty, and the remaining physical budgets. There are 219 settled charges and no pending selection or unmatched reservation. Replay selects seed 13 random logical and physical slot 30, case `p6-comparison-case-pool-case-000039`, as the first new request. The final caps are 10 adaptive and 11 random, all for seed 13. Retries count within these caps.

| Approval input | SHA-256 |
| --- | --- |
| Final manifest | `eaa30db2a5630f3f2d286960fe83d7e3539c66f08eea8abba6421f6ea36f508a` |
| Original journal | `9804432ac8193833980dc2e5acf68c9e5419b50ad95abe21fae5c59999404291` |
| First continuation journal | `3dcf400eff2ac9202c6b809ae2fe561bb920bb6e8e2be25584b8d2a38f3741cf` |

The canonical manifest is `adaptive-results/recovery-proposals/final-21/p6-final-recovery-manifest-v1.json`. It also binds the prior approvals, replayed state, first new selection and prompt, frozen baseline and recovery source hashes. Before live dispatch, obtain separate approval of these exact bytes and fresh loaded-model RAM qualification. The operator must confirm the pinned model is resident and that the loaded profile leaves headroom below the 12 GB used ceiling. Dispatch independently checks exact model identity, samples RAM before each reservation and throughout the run, and stops on a missing measurement, use above 12 GB or availability below 3 GB. Keep other benchmarks and builds outside the research window.

The one-shot output path is `adaptive-results/final-continuations/<first continuation journal digest>/evidence.sqlite`. A new final journal links both prior journals. The driver uses read-only input connections and commits each reservation before dispatch. It records attempt responses, Z3 and raw case evidence incrementally, preserves interrupted charges, and has no automatic resume. Offline reconciliation requires all six 40-attempt caps, settled reservations, and a successful final model check to report completion. The Windows test uses temporary journals and a mock transport, including a retry inside the 21-charge cap. The actual experiment remains at 219 charges.
