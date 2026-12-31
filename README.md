# FaultLine AI

FaultLine AI stress-tests GenAI reasoning on synthetic scholarship eligibility decisions for GHCI 2027 Problem Statement 3, Break the Machine. Z3 independently labels each case eligible, ineligible, undetermined or inconsistent. Stress Lab finds and investigates individual failures. Arena compares models on identical solver-verified cases. The discovery research below compares **search strategies** on one model.

| Verified research | Result |
| --- | --- |
| P5 · Discovery pilot | 17/24 correct decisions, seven valid wrong decisions |
| P6 · Adaptive vs random | 31/120 vs 30/120 reasoning breaks. Both strategies found three distinct signatures. No consistent adaptive advantage was observed across the three seeds. |
| P7 · Failure minimization | 9/9 archived failures reproduced. Three shrank from two concrete facts to one with the same Z3/model mismatch. One-minimality remains unverified. |

These are descriptive results for the pinned local `llama3.2:3b`, one synthetic scholarship policy suite and CPU-first Windows execution. For denominators and scope, see [research results](docs/RELEASE_RESULTS.md).

**P8–P11** correction, transfer, fairness and integration functionality was validated offline with controlled mock inference. Those demonstrations are illustrative. Live HTTP minimization is unavailable. **P12 research is unrun.** The frozen operational artifacts and approvals for a separate P12 lane remain local. Full P9 acceptance and detailed organizer compliance remain pending.

## Run the local demo

Use Python 3.11, npm 10+ and Node.js `^20.19.0 || >=22.12.0`. Docker and Ollama are optional for the mock demo. Use [Windows setup and production build instructions](docs/RELEASE_SETUP.md). The demo binds the browser and API to loopback, uses in-memory synthetic data and does not call a model server.

- [Architecture and data boundaries](docs/ARCHITECTURE.md)
- [Demo workflow and narration](docs/SUBMISSION_DEMO.md)
- [Security, reproducibility and handover](docs/RELEASE_HANDOVER.md)
