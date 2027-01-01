# 4:30 demonstration script

**Opening caption:** FaultLine AI · GHCI 27 PS3<br>
**On-screen provenance:** `MOCK DEMO · REAL Z3 ORACLE` on dashboard shots and `VERIFIED LIVE RESEARCH · ARCHIVED P5–P7` on result cards. Rubric labels are production cues. Read the narration only. The last frame is at 4:30.

## 0:00–0:32 · Problem understanding

**Problem understanding:** Clarity in identifying and addressing the challenge.

**Show:** Title card, then a simple contradiction card and Command Center. Keep the mock label on interface shots.

**Say:** “Two synthetic transcripts disagree about the same applicant’s GPA. A model gives us a polished answer anyway. Which part can we trust? FaultLine AI gives a reviewer a concrete way to check. We stress-test scholarship decisions where conflicting facts, missing evidence, and exact thresholds matter. The research results are archived. This interface uses controlled model replies so reviewers can reproduce the walkthrough.”

## 0:32–1:17 · Innovation

**Innovation:** Originality and uniqueness of the proposed approach.

**Show:** Open Failure Explorer, select a contradiction fixture, then **Open in Proof Inspector**. Highlight the competing facts and the Z3 verdict.

**Say:** “Most of the value is in what happens after a wrong answer. This case contains incompatible assertions. The proof inspector points to the conflict, and the failure record shows exactly how the model replied. We then try deleting facts and keep a smaller case only when the same mismatch remains. That turns a vague failure report into a specific example another person can reproduce.”

## 1:17–2:02 · Effective use of GenAI

**Effective use of GenAI:** Relevance and effectiveness of GenAI integration.

**Show:** Show the two-lane architecture diagram, briefly open Adaptive Arena, then cut to the **verified P6** card labeled “one model, two search strategies.”

**Say:** “In the live experiment, Ollama’s Llama three point two produced the scholarship decision and explanation. Z3 independently scored the verdict. We compared adaptive case selection with a random baseline under equal model-call budgets. Adaptive found thirty-one reasoning breaks in a hundred and twenty attempts. Random found thirty. Both found three distinct signatures. Across three seed pairs, we saw no consistent adaptive advantage.”

## 2:02–2:47 · Technical feasibility

**Technical feasibility:** Practicality, functionality, and ease of implementation.

**Show:** Show Failure Minimizer and the archived before/after card. Keep the live control unavailable. Highlight the removed income fact and the retained contradictory GPA assertions.

**Say:** “The verified research ran on a Windows CPU. We replayed nine archived failures and saw all nine reproduce. Three still failed when we removed the income fact. Z3 still said contradictory, and the model still said undetermined. We reduced two concrete facts to one while preserving the exact mismatch. We did not establish one-minimality. Reviewers can reproduce the demo locally using the pinned source and production build.”

## 2:47–3:54 · Human-centered design

**Human-centered design:** Accessibility, inclusivity, fairness, and user experience.

**Show:** Show text verdicts, then Correction Lab, Transfer Analysis with **Stored Dataset Separation & Leakage Checks**, and Fairness Auditor. Preserve the mock overlay.

**Say:** “Reviewers can follow a failure to its proof, with text and tables alongside visual summaries. Correction Lab shows a simple retry beside solver-grounded guidance. Transfer Analysis displays stored separation checks. The fairness screen shows two synthetic profiles where one cue changes and the eligibility facts stay fixed. We do not infer demographics from names. Correction, transfer and fairness are mock-validated workflows. Other contrasts and inferential fairness analysis remain deferred. P12 was not run, so none of these screens claims measured improvement or fairness.”

## 3:54–4:30 · Impact and scalability

**Impact and scalability:** Potential to deliver meaningful real-world outcomes at scale.

**Show:** Close on the archived card showing P5 **17/24**, P6 **31/120 vs 30/120**, and P7 **9/9 reproduced · 3/9 reduced**. Finish on the release commit and setup reference.

**Say:** “FaultLine can help reviewers find fragile reasoning before they rely on model outputs. The pilot got seventeen of twenty-four synthetic decisions right. The discovery and minimization studies show which errors survived replay and which could be simplified. The same design can be extended to new formal policies, but each needs its own validation. Today’s evidence covers synthetic cases and one CPU-hosted model. That’s FaultLine AI.”

Record with readable captions. The project target is MP4 at or below 100 MB. Verify the final upload limit in the participant portal. [Exact startup](STARTUP.md) · [Evidence notes](RESEARCH_RESULTS.md) · [Verified result table](RESEARCH_RESULTS.md#research-results-and-limitations)
