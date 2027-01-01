# Presentation content · FaultLine AI

Slides 2–7 follow the six official GHCI 27 participant-portal criteria in order. Keep live research and mock demonstration labels visible.

---

## 1 · FaultLine AI

**Slide text**

**Can a convincing scholarship decision survive a proof check?**<br>
GHCI ’27 · Problem Statement 3 · Break the Machine<br>
Generate → Verify → Adapt → Isolate → Correct → Transfer

**Visual:** Two conflicting synthetic GPA assertions beside a plausible applicant verdict.<br>
**Speaker note:** Point out that a human needs to see the broken reasoning and the evidence behind it.

---

---

## 2 · Problem understanding

**Problem understanding:** Clarity in identifying and addressing the challenge.

**Slide text**

- One incorrect eligibility decision can be hidden behind a convincing explanation.
- Scholarship policies combine numeric thresholds, missing information, and contradictory evidence.
- FaultLine gives a reviewer the case, the reference verdict, and the evidence behind the mismatch.

**Visual:** Two conflicting synthetic GPA assertions, one model verdict, and the Z3 result.<br>
**Speaker note:** Frame the reviewer’s task as deciding whether the reply follows the stated policy. The prototype uses synthetic cases and was never used to make awards.

---

## 3 · Innovation

**Innovation:** Originality and uniqueness of the proposed approach.

**Slide text**

- Generate adversarial cases with a known formal reference.
- Compare adaptive discovery with an equal-budget random baseline.
- Reduce a case and retain it only if the exact Z3/model mismatch survives.

**Visual:** Generated case → Z3 and model verdict pair → accepted smaller case.<br>
**Speaker note:** The combination yields a reproducible, inspectable counterexample. The three seed pairs did not establish a consistent adaptive advantage.

---

## 4 · Effective use of GenAI

**Effective use of GenAI:** Relevance and effectiveness of GenAI integration.

**Slide text**

- Real GenAI target: pinned local Ollama `llama3.2:3b` in verified CPU runs.
- The model reads scholarship rules and assertions and produces a verdict and explanation.
- Z3 independently computes the reference. Strict parsing separates model errors from invalid replies.

**Visual:** Two lanes from the same case, one labeled **GenAI under test** and the other **Independent Z3**.<br>
**Speaker note:** Selecting an output schema does not guarantee correct reasoning. The GenAI output is the object of evaluation. The replayable browser demo uses a real API and real Z3 with a controlled mock provider.

---

## 5 · Technical feasibility

**Technical feasibility:** Practicality, functionality, and ease of implementation.

**Slide text**

| Live-verified study | Result |
| --- | --- |
| Pilot | **17/24 correct** |
| Matched search comparison | **31/120 adaptive · 30/120 random** reasoning breaks |
| Selected-source minimization | **9/9 reproduced · 3/9 reduced** |

- Windows CPU execution. Pinned Python and npm dependencies. Loopback reviewer startup.

**Visual:** Three archived result cards, labeled **Verified live research · archived**.<br>
**Speaker note:** Both search arms found three distinct signatures. P7 preserved the exact mismatch while reducing concrete facts. One-minimality was unverified. The browser walkthrough follows the packaged production build.

---

## 6 · Human-centered design

**Human-centered design:** Accessibility, inclusivity, fairness, and user experience.

**Slide text**

- Trace a failure from the dashboard to its proof. Use explicit labels and table alternatives to interpret results.
- Inspect matched synthetic profiles while holding eligibility facts fixed.
- Distinguish verified, mock, unavailable, and stored evidence in the interface.

**Visual:** Failure Explorer → Proof Inspector alongside one mock fairness pair.<br>
**Speaker note:** Synthetic names carry no inferred demographic identity. The demo covers synthetic names and explicit gender labels. Writing style, grammar, information order and inferential analysis remain deferred. Full P9 acceptance remains open. The matched profiles do not establish real-world fairness.

---

## 7 · Impact and scalability

**Impact and scalability:** Potential to deliver meaningful real-world outcomes at scale.

**Slide text**

- Potential outcome: help policy reviewers turn opaque GenAI errors into reviewable cases before real deployment.
- Reuse the interface, adapters and evidence contracts as new formal policies and model comparisons are added.
- Current evidence: one pinned CPU-hosted model and one synthetic scholarship domain. P12 deferred and unrun.

**Visual:** Show the verified scholarship pilot in a solid box and candidate applications such as other rule-based screening in a clearly marked future box.<br>
**Speaker note:** Additional policies require their own formal specifications and validation. Do not claim deployment scale, transfer gains, or measured effects on actual applicants.

---

## 8 · Closing evidence card

**Slide text**

**Find the flaw. Show the proof. Keep the evidence.**

Pilot **17/24 correct**<br>
Search **31/120 vs 30/120**<br>
Minimization **9/9 reproduced · 3/9 reduced**

Release `d4e48e0` · P8–P11 mock-validated · P12 deferred

**Speaker note:** Close on the one fact that changed in the P7 example and the mismatch that stayed. Give reviewers the release and startup instructions.

[Architecture diagram](ARCHITECTURE.md) · [Evidence denominators](RESEARCH_RESULTS.md) · [Demo narration](DEMO_SCRIPT.md)
