# P7 live failure minimization results

The approved P7 batch completed all nine jobs on December 27, 2026 at 16:44:36 UTC. Its manifest SHA-256 is `cc0a2de03630d801841be34b4c172b9199d345093dd92dac470c34c58b16e4fa`. The [live plan](P7_LIVE_PLAN.md) describes the source selection, fixed predicate and budget.

## Reproduction and reduction

All nine archived failures reproduced with decisive live responses and the same formal/model verdict pair. Three of nine scheduled sources yielded a smaller fact set that retained the exact mismatch. All nine sources reproduced, so the reduction rate among reproduced sources was also 3/9.

| P6 failure signature | Source failures reproduced | Successful reductions |
| --- | ---: | ---: |
| Missed contradiction | 3/3 | 3/3 |
| Other wrong verdict on an ineligible case | 3/3 | 0/3 |
| Unjustified eligibility | 3/3 | 0/3 |
| Total | 9/9 | 3/9 |

Twelve candidates received a Z3 verdict and a decisive model response. Three met the ordered exact mismatch predicate, six elicited a correct decision, and three produced a different wrong decision. The last nine edits reverted. There were no parse failures, transport failures, model timeouts, or solver uncertainties. These selected discovery cases support a descriptive result for this model, policy and reduction strategy.

| Seed | Reduced source | Concrete fact entries | Scored prompt characters |
| --- | --- | ---: | ---: |
| 11 | `ev-11-random-8` | 2 → 1 | 1,451 → 1,476 |
| 12 | `ev-12-random-5` | 2 → 1 | 1,451 → 1,476 |
| 13 | `ev-13-adaptive-3` | 2 → 1 | 1,449 → 1,474 |

Each accepted edit removed the known income entry and kept the conflicting CGPA assertions. Z3 continued to return `CONTRADICTORY`, while the model returned `UNDETERMINABLE`. The policy's clauses stayed fixed. Across the three reductions, concrete fact entries fell from six to three. Prompt length increased from 4,351 to 4,426 characters because the deterministic template still renders the income field as explicitly missing. One-minimality remains unverified for every job under the approved plan.

## Budget, resources and evidence

- Research used 21 of 45 physical attempts, with nine source replays, 12 candidate calls and zero retries. The maximum used by an individual job was three of five attempts. The run used 30 of 45 solver invocations, including the nine archived-source verifications.
- Fresh CPU-loaded qualification peaked at 11.424 GB used with 5.433 GB minimum available. Its single archived P5 request is recorded separately. During the 3-minute-12-second live research window, RAM peaked at 11.565 GB used with 5.293 GB minimum available. Mean and maximum sampled CPU were 58.1% and 87.1%. All research RAM samples stayed within the 12 GB ceiling and 3 GB floor.
- SQLite integrity and event hash-chain checks passed. All 21 physical reservations matched 21 durable responses and 21 scored records. The approved prompt and Z3 query hashes matched live evidence. Ollama's access log independently recorded 21 HTTP 200 responses in the research window. The three source P6 journals retained their original SHA-256 hashes.

The journal SHA-256 is `a79731d28eba189fc1e160eb1c94d2b0e44cf0a4505d1291e128cc539f1b81d4`. The private journal, RAM trace and per-job `summary.json` are under `minimizer-results/runs/<manifest digest>/`.
