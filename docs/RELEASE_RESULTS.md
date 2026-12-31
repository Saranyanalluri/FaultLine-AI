# Verified experiment results

All three studies used one pinned CPU-hosted Ollama model, `llama3.2:3b`, on synthetic scholarship decisions. Z3 assigned correctness labels independently. Qualification calls, operational launches invalidated for research and mock calls are excluded.

| Study | Measured result | Denominator |
| --- | --- | --- |
| P5 · Pilot | 17 correct decisions (70.8%) and seven valid wrong decisions | 24 decisive discovery cases and 24 physical attempts |
| P6 · Adaptive vs random | Adaptive produced 31 reasoning breaks (25.8%). Random produced 30 (25.0%). Each found three distinct signatures across seeds. | 120 settled physical attempts per arm, across three seeds |
| P7 · Failure minimization | All nine selected failures reproduced. Three reductions preserved the same exact Z3/model mismatch. Each reduced two concrete fact entries to one. | Nine selected sources, 12 candidate calls and 21 total physical attempts |

The P6 comparison used seeds 11, 12 and 13 and 40 physical attempts per arm per seed. Adaptive and random had 14 and 11 breaks at seed 11, 8 and 10 at seed 12, and 9 and 9 at seed 13. Three seed pairs do not show a consistent advantage for adaptive search.

All three accepted P7 reductions retained contradictory CGPA assertions. Z3 returned `CONTRADICTORY` and the model returned `UNDETERMINABLE`. The rendered prompts became slightly longer because the template still displayed the now-missing income field. One-minimality was unverified.

The baseline includes 285 settled research attempts. Report these studies separately. The matched fairness demonstration uses synthetic names and explicit gender labels. Writing style, grammar, information order and inferential fairness analysis remain deferred. There are no measured correction, transfer or fairness outcomes to report from P12.
