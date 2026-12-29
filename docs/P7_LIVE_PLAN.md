# P7 live failure minimization proposal

The manifest at `minimizer-results/proposals/p7-live-minimization-v1.json`, SHA-256 `cc0a2de03630d801841be34b4c172b9199d345093dd92dac470c34c58b16e4fa`, was approved and executed. See the [P7 live results](P7_LIVE_RESULTS.md). This is a descriptive discovery study on the completed P6 corpus.

## Source selection

Replay all 240 physical attempts in the three preserved P6 journals. Verify their hashes, SQLite integrity and event chains against the approved P6 manifests. Consider archived discovery cases with a valid model response and a recorded reasoning-failure signature. Exclude alternate presentations and display identifiers so each edit can regenerate the baseline prompt directly. Require at least one allowed deletion with conflict protection enabled.

For each seed and observed signature, take the earliest eligible completed case in the original execution order across both P6 arms. An exact case ID enters at most once. Execute jobs by ascending source seed and wire signature. This yields one case per signature per seed. Arm labels describe where the failures were found. The nine jobs form a selected discovery cohort and support neither an adaptive-versus-random comparison nor population-level estimates.

| Seed | Missed contradiction | Other wrong verdict on an ineligible case | Unjustified eligibility |
| --- | --- | --- | --- |
| 11 | `ev-11-random-8` | `ev-11-random-3` | `ev-11-adaptive-8` |
| 12 | `ev-12-random-5` | `ev-12-random-35` | `ev-12-random-15` |
| 13 | `ev-13-adaptive-3` | `ev-13-adaptive-11` | `ev-13-adaptive-9` |

## Reduction and budgets

- Use deterministic delta debugging with the exact ordered formal/model verdict mismatch as the predicate. Only whole fact entries and permitted distractors can be removed. Keep the policy and protected conflicting facts fixed.
- Independently verify the archived source and enumerate all allowed deletion subsets before approval. The manifest binds 24 distinct source and candidate prompt hashes, policies, Z3 verdicts and exact solver expression hashes. During execution Z3 rechecks a trial before any physical request. Solver uncertainty is unscored, and any mismatch to an approved definitive query stops the run.
- Replay the original prompt with the same pinned model before trying reductions. If the archived failure does not recur with the same pair of verdicts and failure class, record the source outcome and skip its reductions.
- Cap each job at five physical calls and five Z3 invocations, with two queries per invocation and 1000 ms per query. The archived-source reverification counts toward the job's solver cap. The live replay and at most one qualifying transport retry share the physical cap. The run caps are 45 physical calls and 45 solver invocations. Budgets are ceilings. Jobs stop early when the algorithm has no further useful trials. No auxiliary calls occur.
- Score a retained reduction only when a changed candidate has a definitive oracle result and exactly preserves the live source's mismatch. Report source replay over all scheduled jobs and over sources with decisive replay outcomes, and report successful reductions over all jobs and separately over reproduced sources eligible for reduction. Distinguish correct responses, changed mismatch, solver uncertainty, malformed responses, and infrastructure outcomes. Report fact or distractor deletions and prompt size from accepted steps. Keep live one-minimality unverified in this proposal.

## Execution and evidence

Use the approved local Ollama baseline from P6, including `llama3.2:3b` at its exact pinned digest, 4096 context, temperature 0, seed 0, JSON format, 5-minute keep-alive, and 180-second request timeout. Run sequentially. Before research dispatch, confirm the pinned model is already resident on CPU, verify its digest and context, and qualify loaded RAM with 11 samples at 500 ms. The harness stops when used RAM exceeds 12 GB, available RAM falls below 3 GB, or a measurement is missing. Any separate model load for operational qualification must remain outside the P7 ledger. An in-flight request may settle after a stop condition. A new approval decision is required before any further run after a stop.

An approval of the exact manifest bytes and a reference are required for live execution. The harness rebuilds the proposal from the original records, rejects drift and writes a one-shot SQLite journal under `minimizer-results/runs/<manifest SHA-256>/`. It commits the Z3 record and reservation before dispatch, then records responses, raw evidence and reduction decisions. A second launch against the same journal fails. If delivery is uncertain, retain the charge and stop further dispatch. Mock runs use temporary outputs labeled illustrative. Keep the operational journal and manifest local.

The [harness](../scripts/p7_live_minimization.py) supports `prepare --manifest <new file>`, `run --manifest <file> --approve-sha256 <digest> --approval-reference <reference>`, and read-only `reconcile --journal <SQLite file>`. The last action checks the hash chain and accounting and does not call a model.

## Runtime estimate

The 240 measured P6 request latencies had median 8.539 s and P95 10.601 s. At the median, 24 distinct source and candidate prompts would take about 3 minutes 25 seconds with no retries. At the P95, the full 45-attempt cap would take about 7 minutes 57 seconds in model time. Allow about 4–9 minutes plus model loading, and budget additional time for infrastructure delays and timeouts. The estimate is prospective and shorter reductions may require fewer calls.
