# P6 approved replay contract and integration failures

The 240-attempt P6 study is complete. Historical replay is read-only and uses the exact approved source and runtime contract. The [original live results](P6_RESULTS.md) and [recovery plan](P6_RECOVERY_PLAN.md) describe the three segments. The [execution contract](P6_REPLAY_EXECUTION.json) reproduces the original manifest's complete `execution` and `protocol` objects, including all 30 source hashes. It contains metadata only. The original manifest and journals remain private local artifacts.

## Exact approved inputs

| Artifact | SHA-256 |
| --- | --- |
| Original P6 manifest | `54dad2567cd1d764fdb4ea543f8ec2913fdcb2f92f0b5ebe84e5fde9ec584495` |
| Source dataset manifest | `0e8739ab61a11be9f83512b4678133d2ed38abbb854d1efb7ec381379551f03b` |
| Parent journal, 100 charged attempts | `9804432ac8193833980dc2e5acf68c9e5419b50ad95abe21fae5c59999404291` |
| First recovery manifest, 140 attempts planned | `e0681d21ae254e7b0d4f31dbd00cc9e0842029ef54627ed25156e82b28abd03a` |
| First continuation journal, 119 charged attempts | `3dcf400eff2ac9202c6b809ae2fe561bb920bb6e8e2be25584b8d2a38f3741cf` |
| Final recovery manifest, 21 attempts planned | `eaa30db2a5630f3f2d286960fe83d7e3539c66f08eea8abba6421f6ea36f508a` |
| Final journal, 21 charged attempts | `07a9362cc4f15787e87f5c859469b5594fea6bcb08c773acf10c67efe5562e37` |

- The exact runtime is Python 3.11.9 with Z3 5.5.0 as reported by the binding, using the `z3-solver==5.5.0.0` package. The approved P6 solver timeout is **5,000 ms**. The presentation version is `p6-verified-presentation-v1`.
- The discovery-only protocol uses generation seed 2, a requested pool of 360, run seeds 11, 12 and 13, and adaptive and random arms with 40 charged physical attempts per arm per seed. Each allowed transport retry consumes an arm slot. Retry eligibility is HTTP 429/503 or a connection that was never established. Existing replay rebuilds candidate pools, seeded random draws, alternating arm order, adaptive state, and case/response links from the original data and verified journal rows.
- The frozen local model is `llama3.2:3b` at digest `a80c4f17acd55265feec403c7aef86be0c25983ab279d83f3bcd3abbcb5b8b72`. The baseline uses the exact `backend-scored-v1.0` template, context 4096, temperature 0, seed 0, JSON mode, no explicit top-p, a five-minute keep-alive, a 180-second request timeout, and a five-second connection timeout. The endpoint is `http://127.0.0.1:11434`. The ceilings are 12,000,000,000 bytes used and 3,000,000,000 bytes minimum available. Both continuation manifests bind 11 RAM preflight samples and a 0.5-second sampling interval.
- The first recovery binds the parent terminal event and replay state, and preserves the previously selected seed 12 random request at logical and physical slot 11. The final recovery binds the 219-charge prefix, replay state, and the first new seed 13 random request at slot 30. Its caps are ten adaptive and eleven random attempts. The completed ledger reconciles 100 + 119 + 21 attempts, with zero retries and zero unmatched reservations.

| Byte-bound recovery source | SHA-256 |
| --- | --- |
| `scripts/p6_recovery_audit.py` | `f0768350a9334e487d317d981802c7921801516a2d0a11274b17102cbf6923c9` |
| `scripts/p6_recovery_driver.py` | `054df3cc4b1b2722e95067a25fd1d61679669d85c0ed342c0819312ac9a4abdc` |
| `scripts/p6_final_recovery.py` | `0d4ece6453c069d3807476b81d42e46cdd9b49191e5ec1e7b3ef86f05fbcb85d` |

## Replay procedure

Use the verified P6/P7 checkpoint in a separate checkout with Git line-ending conversion disabled, for example `git -c core.autocrlf=false checkout --detach <checkpoint commit>` in a freshly populated repository. Use the original Python 3.11.9 and pinned dependencies. Git stores LF blobs. In the approved working tree, `__init__.py`, `adaptive.py`, `oracle.py` and `pilot.py` in `backend/src/faultline_backend/` used CRLF. Restore CRLF for only the four paths listed under `historicalCheckout.crlfPaths` in the machine-readable contract, then verify all 30 raw-byte hashes. Keep original files in place and supply explicit paths or local read-only copies. Use only the `reconcile` action for the completed run. It checks the original approvals, journal hash chains, reservation/response matches and all six 40-attempt caps without calling the model.

The original and first-recovery evidence paths are `adaptive-results/<original manifest digest>/evidence.sqlite` and `adaptive-results/continuations/<parent journal digest>/evidence.sqlite`. The current reconciliation driver expects the final journal at `adaptive-results/final-continuations/<first continuation journal digest>/evidence.sqlite`. Paths refer to ignored local assets. P7's approved replay uses its own manifest, its two source-code hashes, and these three verified P6 journals. See the [P7 live plan](P7_LIVE_PLAN.md) and [P7 live results](P7_LIVE_RESULTS.md).

The collaborator branch added eight top-level Python modules to the P6 runtime package and changed existing entry points. `adaptive_run._execution_contract()` hashes the exact set of top-level Python files, and `p6_recovery_audit.restore()` compares the entire object before replay. A line-ending fix alone cannot remove the extra modules from that set. Keep the historical replay environment pinned alongside the integrated product. Do not regenerate approved manifests or disable the equality gate to make the historical tests pass.

For exact P7 manifest reconstruction, use protected checkpoint `4e378220ffc9adce5362c271bfc6e64cdf605118`. The integration branch adds budget diagnostics to the reducer, so its reducer bytes differ from the historical approval. The preserved driver still verifies the exact source and manifest hashes. Use the pinned checkout to verify the approved archive and mocked tests to validate the integrated implementation.

## All 18 audit failures at collaborator commit

The audit ran the private archive suite against isolated copies on commit `56e84e068f48fc5440905b621b0754d555766e1b`. P5 archive replay passed. All 18 P6 checks hit the common gate `ValueError: Original sources or runtime differ.` The eight setup errors occurred before their assertions ran. The failure list does not establish 18 independent implementation defects.

| # | Test file and test | Observed result | Behavior to re-verify in the pinned lane |
| ---: | --- | --- | --- |
| 1 | `test_p6_recovery_audit.py::test_replay_preserves_pending_turn_and_exact_budgets` | Failed | Pending turn and exact arm budgets |
| 2 | `test_p6_recovery_audit.py::test_replay_rejects_a_divergent_selection` | Failed | Reject a divergent selection |
| 3 | `test_p6_recovery_audit.py::test_replay_refuses_a_pending_case_with_a_reservation` | Failed | Reject an already-reserved pending request |
| 4 | `test_p6_recovery_driver.py::test_recovery_preserves_pending_reservation_and_exact_combined_caps` | Failed | Pending selection, retry accounting and combined caps |
| 5 | `test_p6_recovery_driver.py::test_interruption_preserves_charge_and_prevents_second_dispatch` | Failed | Interruption charge and no automatic second dispatch |
| 6 | `test_p6_recovery_driver.py::test_memory_breach_after_dispatch_preserves_response_and_stops` | Failed | Preserve the response and stop after a RAM breach |
| 7 | `test_p6_recovery_driver.py::test_preflight_and_digest_fail_closed[<lambda>-a80c4f17acd55265feec403c7aef86be0c25983ab279d83f3bcd3abbcb5b8b72_0]` | Failed | Reject used RAM above the ceiling |
| 8 | `test_p6_recovery_driver.py::test_preflight_and_digest_fail_closed[<lambda>-a80c4f17acd55265feec403c7aef86be0c25983ab279d83f3bcd3abbcb5b8b72_1]` | Failed | Reject available RAM below the floor |
| 9 | `test_p6_recovery_driver.py::test_preflight_and_digest_fail_closed[good_ram-0000000000000000000000000000000000000000000000000000000000000000]` | Failed | Reject a mismatched model digest |
| 10 | `test_p6_recovery_driver.py::test_manifest_hash_must_be_separately_approved` | Failed | Reject unapproved or changed manifests |
| 11 | `test_p6_final_recovery.py::test_final_replay_dispatch_and_reconciliation` | Setup error | Replay all three segments and enforce exact caps |
| 12 | `test_p6_final_recovery.py::test_final_recovery_stops_and_preserves_delivery_state[unknown_delivery]` | Setup error | Stop on ambiguous delivery |
| 13 | `test_p6_final_recovery.py::test_final_recovery_stops_and_preserves_delivery_state[interrupt]` | Setup error | Preserve an interrupted reservation |
| 14 | `test_p6_final_recovery.py::test_final_recovery_stops_and_preserves_delivery_state[ram]` | Setup error | Preserve the charge and stop on RAM breach |
| 15 | `test_p6_final_recovery.py::test_final_recovery_stops_and_preserves_delivery_state[wrong_digest]` | Setup error | Block dispatch on digest mismatch |
| 16 | `test_p6_final_recovery.py::test_approval_and_existing_journal_tamper_fail_closed` | Setup error | Reject missing approval and journal tampering |
| 17 | `test_p6_final_recovery.py::test_minimizer_reuses_a_verified_archived_p6_failure[missed_contradiction-contradictory_facts]` | Setup error | Minimize a verified missed contradiction with mock HTTP |
| 18 | `test_p6_final_recovery.py::test_minimizer_reuses_a_verified_archived_p6_failure[unjustified_eligibility-boundary_conditions]` | Setup error | Minimize a verified unjustified eligibility failure with mock HTTP |

See the [integration checklist](INTEGRATION_ACCEPTANCE.md) for the product fixes and acceptance evidence.
