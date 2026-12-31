# Submission narrative and demo sequence

## Portal description

FaultLine AI stress-tests GenAI on synthetic scholarship decisions. It verifies each case with Z3, separates reasoning failures from response and transport errors, and shrinks selected failures while checking that the same error persists. In a CPU-only study, adaptive generation and random sampling found the same three failure signatures, with no consistent adaptive advantage. All nine selected failures reproduced and three became simpler while retaining the exact mismatch. The prototype includes a correction workflow, held-out transfer workflow and matched synthetic fairness checks. These are demonstrated with mock inference. Live results are reported separately for the completed pilot, failure discovery and minimization studies.

## Recording plan

| Time | Show | Say |
| --- | --- | --- |
| 0:00–0:35 | Home and workflow | Scholarship cases are synthetic. Show what an incorrect scholarship decision looks like and why independent verification matters. |
| 0:35–1:25 | Stress Lab and a contradiction fixture | Walk through the facts and the Z3 verdict. Point out how a valid wrong verdict differs from a malformed reply or provider failure. |
| 1:25–2:10 | Arena and verified P6 result card | Explain identical cases as the Arena evaluation contract. Report the separate adaptive-vs-random trial with equal attempts and no consistent advantage. Label interface fixtures visibly. |
| 2:10–3:00 | Failure Minimizer and verified P7 result card | Show the recorded before/after complexity and preserved verdict mismatch. Label the archived result, and keep the live minimization control unavailable in the demo. |
| 3:00–4:05 | Correction, transfer and fairness demo | Keep mock provenance visible. Explain the neutral retry control, held-out isolation and matched names/gender labels. State that P12 is unexecuted and the three other contrasts and inference are deferred. |
| 4:05–4:30 | Results and reproducibility | Show the three verified denominators, pinned model and source commit. End with the observed limitations. |

The project delivery target is a 4m30s MP4 at or below 100 MB. Verify the participant portal's current Round 2 format, maximum duration, file size, source/link requirements, submission window and any Problem Statement 3 evaluation requirements before submission. Include readable captions, show only the localhost demo, and keep credentials, private evidence and terminal history out of the capture.

Use browser zoom and captions that preserve readable text. In the connected mock HTTP workspace, the application may display a live backend connection label. The backend provider is controlled mock inference. Keep the provider's mock status on screen or add a persistent subtitle when showing its outputs. Use the archived [research cards](RELEASE_RESULTS.md) when citing measurements.
