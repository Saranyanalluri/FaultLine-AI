# FaultLine AI · GHCI ’27 PS3

**Break the Machine** · Prototype submission for synthetic scholarship reasoning

A model can write a convincing scholarship recommendation while missing a contradiction in the application. FaultLine AI makes that failure inspectable. It generates synthetic cases, asks a real GenAI model for a verdict in the research lane, and compares the reply with an independent Z3 oracle. A reviewer can inspect the conflicting facts, classify the failure and see whether removing facts preserves the same error.

**Release:** `d4e48e083da4c6a3ccea600ead27d3c0a0b2728a`. The submission documents describe the published prototype and its verified research. Reviewer access may require a repository invitation. [Release commit](https://github.com/Saranyanalluri/FaultLine-AI/commit/d4e48e083da4c6a3ccea600ead27d3c0a0b2728a)

## What was measured

| Experiment | Live-verified result |
| --- | --- |
| P5 · Pilot | 17/24 correct on synthetic scholarship decisions with local `llama3.2:3b`. |
| P6 · Search comparison | Adaptive 31/120 and random 30/120 reasoning breaks. Both found three signatures. No consistent adaptive advantage across seeds. |
| P7 · Minimization | 9/9 selected failures reproduced. 3/9 reduced from two concrete fact entries to one with the same exact Z3/model mismatch. |

**Prototype demonstration.** A real local FastAPI service and real Z3 power the demo. P8–P11 workflow tests and on-screen model replies use controlled mocks. Correction, transfer and fairness visuals are illustrative. P12 is deferred and unrun. Full P9 acceptance remains pending. [Research results and limits](docs/ghci27/RESEARCH_RESULTS.md)

## Review the prototype

1. Follow the [Windows setup and reproducibility guide](docs/ghci27/STARTUP.md) to run the pinned prototype.
2. Follow the [4m30s demo script](docs/ghci27/DEMO_SCRIPT.md) for the failure, reduction and correction story.
3. Review the [architecture and GenAI integration](docs/ghci27/ARCHITECTURE.md), [presentation content](docs/ghci27/SLIDE_CONTENT.md), and the [submission checks](docs/ghci27/STARTUP.md#submission-checks).

FaultLine AI is a local research prototype. It uses synthetic applicant data and is unsuitable for making real scholarship award decisions.
