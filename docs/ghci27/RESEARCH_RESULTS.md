# Research results and limitations

These experiments used the pinned local Ollama model `llama3.2:3b` on CPU with synthetic scholarship cases. Z3 alone assigned correctness labels. The totals exclude mock demonstrations, operational qualification calls and an invalidated launch. The published release contains the documented outcomes. The private raw research journals are retained for authorized verification.

| Phase | Population and control | Live-verified result |
| --- | --- | --- |
| P5 · Discovery pilot | 24 Z3-verified synthetic cases and 24 physical attempts | 17 correct (70.8%). Seven wrong valid decisions, including six missed contradictions. |
| P6 · Adaptive versus random | Three paired seeds (11–13), 40 physical attempts per arm per seed | Adaptive 31/120 (25.8%). Random 30/120 (25.0%). Three distinct failure signatures per arm across the seeds. |
| P7 · Failure minimization | Nine selected P6 sources, 12 candidate calls, 21 total physical attempts | 9/9 original mismatches reproduced. 3/9 reduced and retained the exact Z3/model mismatch. |

### What the data supports

- P6 adaptive/random reasoning-break counts were **14/11**, **8/10** and **9/9** in seed order. Three seed pairs provide no consistent evidence of adaptive superiority. P6 used a single model to compare search strategies. The Arena interface separately supports a matched-case model comparison workflow.
- All three successful P7 reductions removed a concrete income fact and kept conflicting CGPA assertions. Z3 still returned `CONTRADICTORY` while the model returned `UNDETERMINABLE`. Concrete fact entries fell from two to one. Prompt character counts rose slightly because the template explicitly rendered the missing field. One-minimality was unverified.
- The combined **285** physical research attempts cover three different studies. Keep the study denominators separate. Their outcomes do not estimate field performance, model-wide fairness, real-world discrimination or deployment readiness.

### Demonstrated scope

P8–P11 are **mock-validated**. They demonstrate paired correction controls, held-out transfer isolation, matched counterfactual comparisons, and manifest and evidence boundaries. On-screen stored leakage statuses are archived illustrative records. The name and explicit-gender examples are synthetic. Names carry no inferred demographics. Writing style, grammar, information order and inferential analysis remain deferred. Full P9 acceptance remains pending.

**P12 is deferred and unrun.** The separate implementation, manifests and evidence are preserved. The submission contains no measured P12 correction, transfer or fairness result.

For the longer archived report, see [P6 comparison](https://github.com/Saranyanalluri/FaultLine-AI/blob/d4e48e083da4c6a3ccea600ead27d3c0a0b2728a/docs/P6_RESULTS.md) and [P7 minimization](https://github.com/Saranyanalluri/FaultLine-AI/blob/d4e48e083da4c6a3ccea600ead27d3c0a0b2728a/docs/P7_LIVE_RESULTS.md).
