# Architecture and GenAI integration

```mermaid
flowchart LR
    CASE["Synthetic policy + applicant assertions"] --> PROMPT["Deterministic scored prompt"]
    CASE --> Z3["Independent Z3 dual-query oracle"]
    PROMPT --> GENAI["Ollama: llama3.2:3b in verified research"]
    GENAI --> PARSE["Strict verdict parsing"]
    PARSE --> CHECK["Outcome classification"]
    Z3 --> CHECK
    CHECK --> EVIDENCE["Attempt evidence, replay and metrics"]
    EVIDENCE --> ADAPT["Adaptive or random selection"]
    EVIDENCE --> REDUCE["Solver-verified failure reduction"]
    DEMO["React + local FastAPI mock demo"] --> Z3
    DEMO --> MOCK["Controlled provider replies"]
```

| Layer | Role |
| --- | --- |
| Synthetic policy DSL and Z3 | Formal rules and assertions encode known, missing and conflicting information. The oracle checks whether the rule and its negation hold in compatible worlds. Inconsistent facts, undetermined cases, and solver failures stay distinct. |
| Real GenAI adapter | The approved local CPU Ollama model consumes exact deterministic prompt text and produces the target verdict and explanation. It is the system under test. Z3 independently supplies the reference verdict. |
| Discovery, reduction and scoring | Matched physical budgets support the search comparison. Reduction proposes deletions and keeps an accepted reduction only after solver verification and preservation of the exact tested mismatch. The evaluator separates valid wrong decisions from parse, transport and solver failures. |
| Prototype | React, TypeScript and Vite serve the dashboard. Loopback FastAPI runs the real oracle and uses in-memory synthetic fixtures and a deterministic mock transport in the reviewer demo. SQLite evidence and approval-bound dispatch are separate research components. |
| Correction, transfer and fairness | The demo shows neutral retry vs solver-grounded guidance, held-out checks, and matched A/B profiles. These workflows are mock-validated. |

The independent oracle can only validate the rules it receives. This prototype tests logical reasoning under those explicit rules. It does not infer protected characteristics or evaluate actual applicants.

For subsystem details, see the [release architecture](../ARCHITECTURE.md) and [API contract](../API_CONTRACT.md).
