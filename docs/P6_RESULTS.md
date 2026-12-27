# P6 partial comparison results

The authorized P6 comparison stopped after 219 of 240 physical attempts on December 27, 2026. Seed 11 completed in the original segment. The recovery segment completed seed 12 and part of seed 13. The continuation stopped at 15:20:05 UTC. The approved comparison remains incomplete.

## Observations by seed

The reasoning break rate is the number of wrong valid decisions divided by physical attempts with completed evidence. Each recorded attempt had completed case evidence. Every recorded outcome was either a correct decision or a wrong valid decision.

| Seed | Arm | Attempts | Correct | Reasoning breaks | Break rate | Unique signatures |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 11 | Adaptive | 40 | 26 | 14 | 35.0% | 3 |
| 11 | Random | 40 | 29 | 11 | 27.5% | 3 |
| 12 | Adaptive | 40 | 32 | 8 | 20.0% | 2 |
| 12 | Random | 40 | 30 | 10 | 25.0% | 3 |
| 13, partial | Adaptive | 30 | 23 | 7 | 23.3% | 3 |
| 13, partial | Random | 29 | 20 | 9 | 31.0% | 3 |

Across observed attempts, adaptive recorded 29 breaks in 110 (26.4%) and random recorded 30 in 109 (27.5%). Each arm found three distinct signatures across all observed seeds. The complete pairs tied in unique signatures on seed 11 and favored random by one on seed 12. In the matched first 29 attempts of seed 13, both arms found three signatures. Adaptive recorded seven breaks, and random recorded nine. These observations describe the completed prefix. The full three-seed comparison is inconclusive.

The signatures covered missed contradictions, unjustified eligibility, and other wrong verdicts on ineligible cases. Counts for adaptive were 17, 7, and 5 respectively. Counts for random were 18, 6, and 6 respectively. No retries, malformed responses, transport failures, or solver failures were charged as completed outcomes.

## Evidence reconciliation and resource stop

- Parent and continuation SQLite integrity and hash-chain checks passed for all 505 and 597 events respectively. The combined replay verified 219 reservations, 219 responses and 219 logical cases, with zero duplicate physical attempt IDs or unmatched reservations.
- The continuation's 119 charged attempts were corroborated by 119 HTTP 200 entries in the local Ollama access log. The earlier invalidated operational launch and the separate qualification request are excluded.
- Loaded qualification peaked at 10.319 GB used with 6.539 GB available. During the continuation, RAM peaked at 12.038 GB used, above the unchanged 12 GB ceiling. Minimum available RAM was 4.820 GB, above the 3 GB floor. Four samples exceeded the used ceiling. The in-flight seed 13 adaptive attempt 30 completed and was recorded before dispatch stopped.
- Seed 13 has 21 attempts remaining, 10 adaptive and 11 random. The one-shot final recovery is prepared offline. Its exact manifest requires separate approval and fresh loaded-model RAM qualification. See the [final recovery proposal](P6_RECOVERY_PLAN.md#final-21-attempt-recovery-awaiting-approval).

The combined summary, full discovery curves and summarizer are in the gitignored local directory `adaptive-results/continuation-reports/e0681d21ae254e7b0d4f31dbd00cc9e0842029ef54627ed25156e82b28abd03a/`. The original journal SHA-256 is `9804432ac8193833980dc2e5acf68c9e5419b50ad95abe21fae5c59999404291`. The continuation journal SHA-256 is `3dcf400eff2ac9202c6b809ae2fe561bb920bb6e8e2be25584b8d2a38f3741cf`.
