# P6 remediation and verification

## Invalidated operational event

On December 26, 2026, local Ollama access logs recorded 41 HTTP 200 responses to `POST /api/generate` between 00:08:18 and 00:14:27 Asia/Kolkata. A temporary P6 launcher existed before the burst and targeted `adaptive-results/`. The logs carry no experiment, arm, case or attempt IDs. This is a likely partial launch with unverified attribution and no completed comparison evidence. Classify the event as **invalidated for research**. Exclude it from all P6 counts, metrics, and claims. Keep the historical launcher disabled.

The local archive is `adaptive-results/invalidated-2026-12-26-ollama/`. It contains the Ollama logs, their SHA-256 inventory and the original scratch launchers as inert text. The relevant rotated `server-4.log` matches its source and has SHA-256 `d5b28d081414afafb52a0b274260e6e3afc06a8b2fb1dd8ef2008d1becf04436`. Keep the archive private and outside source control.

## Audit disposition

| Finding | Remediation and check |
| --- | --- |
| Solver tracking symbols collided with allowed Boolean field names. Long Decimal arithmetic rounded exact values. | Use a disjoint tracking namespace and integer significand scaling. Regression tests cover both the old collision and two adjacent high-precision literals. |
| Paraphrasing, fact ordering and units changed only metadata or case IDs. | Use an explicit deterministic presentation layer above the unchanged baseline. Verify formal facts for presentation-only edits, render fact permutations and exact unit quotients, and give paired name or other context variants the same visible case ID. |
| Held-out isolation compared IDs and inferred partition from experiment names. | Check canonical concrete facts across partitions, ignoring IDs, order, source and equivalent numeric spellings. Reject shared declared lineage or archetype, and require explicit discovery provenance on P6 raw evidence. P6 regenerates its approved inputs from the discovery-only generator. |
| Sequential arms consumed a shared candidate pool. Parse and infrastructure failures contributed to reasoning novelty. | Use disjoint seeded pools with formal siblings together. Give both arms in each seed their own copies of the same category buckets and within-category order. Interleave arms, alternate which starts per seed, and count only valid wrong decisions toward reasoning novelty. |
| The default runner approved itself and could use the wrong model digest. Documentation mixed case counts, budgets and seed labels. | The protocol builder proposes only. Any later execution requires a separate approval reference and SHA-256 for exact canonical manifest bytes. The runner regenerates the pool, checks code and solver identity, and verifies the pinned model and digest. The proposal still uses 40 physical attempts per arm **per seed**, seeds 11, 12 and 13, and 240 physical attempts across both arms at full completion. These are code defaults pending approval. |
| Retries were charged globally while result counts used decision rows. A short run could claim completion. | Give each seed and arm an independent physical cap. A transport retry uses capacity from that cap. Record logical outcomes and physical attempt outcomes separately, and allow a matched comparison only after each arm reaches its cap. Transport retry is limited to confirmed connection setup failures and explicit HTTP 429 or 503; ambiguous delivery stops further dispatch. |
| P6 raw evidence was lost on interruption and omitted from the export. | Use a local SQLite event journal with full synchronous commits and a hash chain. Write the proposal and approval, model identity, selection, prompt and solver evidence, reservation, response, and completed case incrementally. An unmatched reservation is retained as uncertain delivery. The same output path cannot overwrite a prior run. Interrupted results remain auditable; automatic live resume remains disabled. |
| Two tests depended on launching from the repository root. Node on Windows could not initialize tsx. | Use pytest temporary-directory fixtures. A test-only Node preload handles the reproduced `uv_os_get_passwd` ENOMEM for Windows by supplying the process username used for tsx cache and IPC paths. Other errors propagate. Runtime application code and package pins are unchanged. |

The basic policy does not support negation, exceptions, nested conditions or precedence as distinct scored mutations. The proposed comparison uses its ten applicable categories and rejects any seed pool missing an enabled category. No inference or evaluation change was made to the saved P5 pilot.

## P5 archive and RAM decision

The original P5 result remains byte-identical with SHA-256 `279afa72d2ff85e3db156ec838d5f3419acf64fdd76924565a67f7cc1fb873b8`. Offline replay checks all 24 labels against a separate evaluation of the basic rule, the recorded SMT queries, the current oracle, the original prompt hashes and stored model responses. The original metrics and sample summaries reproduce. P5 remains 17/24 correct, with 24 physical requests and no retries.

P5's observed 13,677,248,512 bytes used and 3,180,568,576 bytes available met its 85% and 1,024 MiB observation thresholds, respectively. Those are historical pilot criteria. P6 retains the earlier **12 GB used ceiling and 3 GB available floor** as decimal-byte safety limits. Check before model dispatch and stop on measured breaches or missing pre-dispatch measurements. The P5 peak exceeds the P6 used-RAM ceiling, so P5 does not qualify the current host for a future live comparison.

## Remaining gates

The revised P6 manifest and any future live run require explicit approval after resource readiness and review of the recorded comparison methodology. The revised protocol is pending and no production approval manifest has been created. The runner aborts safely after an ambiguous request and preserves evidence for manual review. P7, live HTTP experiments, held-out transfer and fairness runs, and a multi-model Arena remain outside this remediation.

## Offline acceptance evidence

- Python 3.11.9 from `backend/`: 342 passed, 2 opt-in live tests skipped. Targeted P5/P6 regression from the repository root: 19 passed.
- Clean lockfile installation in a temporary directory, frontend lint and production build, 126 frontend unit tests, 15 Chromium browser tests, and `python scripts/check_docs.py` passed. The existing bundle-size warning remains.
- SHA-256 verified against all 13 preserved Ollama log sources. The P5 artifact and `prompts.py` hashes match the pre-remediation files.
