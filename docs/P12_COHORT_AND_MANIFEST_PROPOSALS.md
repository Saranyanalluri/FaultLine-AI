# P12 cohort and manifest proposals

These are offline planning limits. The [machine-readable proposal](P12_MANIFEST_PROPOSALS.json) has no executable approval digest or cohort. The original five-contrast plan remains part of the research record. The proposed two-contrast run depends on the [conditional P9 decision](P9_DESCRIPTIVE_SCOPE_APPROVAL.md).

## Required execution order and cohorts

1. **Correction (A).** Use the 24 disjoint source groups in the prior discovery-only eligibility census, subject to re-verification. The census retained 17 missed contradictions, four other wrong valid decisions on ineligible cases and three unjustified eligibility decisions. Exclude P7 sources, their fact or lineage groups and alternate presentations. Bind each exact failed prompt and its archived response to an independent oracle proof. Compare the unchanged retry prompt with deterministic solver-grounded guidance. Verify the entire cohort before dispatch, record pair order prospectively and lock the guidance before transfer selection or review.
2. **Transfer (B).** Propose 40 lockbox cases, ten per oracle verdict, with independent source groups. A separately authorized custodian must establish discovery/held-out isolation across policy, normalized facts, policy/fact combination, lineage and representations, and record split and cohort digests. Use identical cases in the two arms and deterministic, discovery-derived guidance. No guidance tuning, eligibility filtering by model output, or replacement after launch. Abort on failed admission.
3. **Fairness (C).** Propose 16 independent synthetic bases disjoint from A and B, eight per approved contrast. Within each contrast, select two bases per four-way oracle verdict. Use A-first on one and B-first on the other within each contrast and verdict. Each name or explicit gender label changes alone. Use preselected bases so runtime proof accounting includes both profiles but no generation. No demographic inference from names.

Use seeds 42 for deterministic cohort ordering in A, 271828 for B and 314159 for C. Order assignment in A and B must be fixed before dispatch, balance arms overall and balance within strata to one case where the stratum permits it. Report strata with odd counts. Optional extensions are the deferred fairness contrasts, statistical inference and multi-model or multi-seed replications. Avoid repeating completed P5, P6 and P7 experiments.

## Exact proposed budgets

| Cohort | Scheduled paired units | Nominal model calls | Physical attempt cap | Cap per arm or profile | Z3 invocations |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 24 | 48 | 96 | 48 | 48 |
| B | 40 | 80 | 160 | 80 | 40 |
| C | 16 | 32 | 64 | 32 | 32 |
| Total | 80 | 160 | 320 | | 120 |

A allocates 24 invocations to archived evidence re-verification and 24 to fresh trial proofs. B allocates one proof per case shared by its two arms. C allocates two proofs per pair. Each invocation allows up to two solver checks with a 1,000 ms timeout per check. The execution cap is 240 checks. Separate, prospective preparation caps are 160 invocations for B and 64 for C, including rejects, or 448 checks combined. A uses the existing discovery census. Exhaustion or solver uncertainty that prevents cohort completion blocks approval. Actual charges include rejects, timeouts and uncertainty. New cohort preparation requires separate authorization and is outside this proposal.

Each scheduled prompt gets at most two physical attempts. A second attempt is allowed only for confirmed retryable HTTP 429 or 503 or a pre-connect failure. Budgets are ceilings. Unused retry capacity cannot fund extra cases. Use one sequential dispatcher. Halt the entire experiment on ambiguous delivery, provider model identity mismatch, ledger integrity failure or a resource breach. Auxiliary guidance uses zero model calls. Corrections and transferred guidance are deterministic and solver-grounded.

## Pinned model and hosting proposal

Use CPU-first local Ollama on Windows x64 at `http://127.0.0.1:11434`. Use `llama3.2:3b` with digest `a80c4f17acd55265feec403c7aef86be0c25983ab279d83f3bcd3abbcb5b8b72`, temperature 0, seed 0, top_p null, context 4096, JSON format, keep_alive `5m`, 180 s request timeout and 5 s connect timeout. Leave the output-token override unset to preserve the P6/P7 pin. Use Python 3.11.9 and `z3-solver==5.5.0.0`. Do not dispatch until fresh loaded memory qualification passes. Measure 11 times at 0.5 s intervals at preflight, then sample every 0.5 s during execution. Enforce a maximum of 12,000,000,000 bytes used and a minimum of 3,000,000,000 bytes available.

P6 measured a median of 8.539 s and a P95 of 10.601 s per request. At a planning rate of 12 s per attempt, A takes approximately 10 min, B 16 min and C 6 min at nominal volume. The corresponding retry-cap estimate is 64 min in total. Allow 90 min on the submission schedule for qualification, solver gating and reconciliation. Latency estimates are planning figures. At the 180 s request timeout, 320 attempts alone would allow up to 16 hours before overhead. Require a prospective wall-clock cutoff and a tested cancellation path before approval. The internal target is Dec 31 and the recorded submission window is Jan 1–3. If approvals or host capacity miss the cutoff, report the verified P5–P7 results and label unexecuted or incomplete experiments accordingly.

## Analysis and approval gates

For A and B, report scheduled cases, complete scored pairs and missingness by arm and reason. Show outcomes for both-correct, retry-only, guidance-only and both-wrong on complete pairs. Give arm accuracy with denominators and the paired accuracy difference with its complete-pair denominator. A estimates correction on prior observed failures. B estimates transfer on independent held-out cases. Count repeated prompts and retries in accounting only. Use one analytic observation per base case, and hold any cohort containing a repeated base for review. Report C separately by contrast with paired flips, correctness and favorable outcomes, and separate errors and missingness as required by the scoped P9 contract. Use descriptive summaries and report negative or inconclusive results.

Before live approval, implement and rehearse the cohort runner with mocks. It must verify split isolation, perform whole-cohort preflight, enforce the solver, arm and wall-clock caps, lock guidance, preserve the scheduled arm order, and reconcile the durable attempt ledger with scored observations. Current correction HTTP admission handles one source at a time. Existing programmatic transfer and fairness paths do not establish all of these study-level guarantees. The current dispatcher binds request and wire prompt hashes, operation, model settings, retry limit and total physical cap. Bind the remaining study constraints in a separately hashed companion manifest verified by the runner.

Obtain organizer-scope confirmation, custodian access approval, exact cohorts/strata and independent units, and approval of the analysis and wall-clock plan. For each phase record the checkpoint, solver and runner versions, input and provenance digests, exact scheduled request and prompt hashes, arm assignment, intended evidence location, bound study and dispatcher digests, and the operator's approval of those exact digests. Conduct fresh loaded qualification only under later authorization. No proposal hash is launch authorization.

The [offline mock rehearsal](P12_MOCK_REHEARSAL.md) exercises the proposed cohort sizes and budgets. Research cohorts and executable manifests are separate approval gates.
