# FaultLine AI — Responsible AI

## Purpose and Limits

FaultLine AI is a research interface for finding, proving, and correcting reasoning failures in language models with formal SMT verification. The current repository contains only the frontend. It does not run models, does not run Z3, and produces no experimental findings.

## Synthetic Data Only

- All policies, cases, proofs, fairness pairs, and metrics in the frontend are synthetic demonstration fixtures.
- No real applicant, student, or personal data is included.
- No demographic attributes are used in policy templates.
- Fairness fixtures test synthetic irrelevant attributes only. They do not support claims about real people or real systems.

## Honest Evidence

- Implemented frontend rules force unavailable values to show as `—` (`null`), not `0`.
- Demonstration data carries `DEMO_FIXTURE` provenance and a visible banner. It never appears in default preview mode.
- Failed live-backend requests never fall back to demo data.
- Formal verdicts are separated from execution outcomes.
- Correction-cohort and held-out transfer results are kept separate.
- Statistical evidence is shown as unavailable when not computed. No p-values or confidence intervals are invented.
- Solver uncertainty, rejected candidates, transport errors, parse errors, and wrong valid decisions remain distinct events.

## Research Claims

The following claims are **not verified** in this repository:
- That any model makes the failures shown in the demo fixtures.
- Correction transfer effects, including positive or negative deltas.
- Fairness, discrimination, or bias findings of any kind.
- Minimizer minimality claims beyond what a backend records.
- Any comparison between adaptive and random testing.

The following are **pending decisions**:
- Fairness metrics and thresholds.
- Statistical significance method.
- Benchmark size and model selection.
- Human review process for published results.

## Human Oversight

- The frontend keeps execution disabled until a verified backend and explicit configuration exist.
- Users must explicitly enter demo mode to see synthetic data.
- Raw evidence must be preserved and metrics derived from it.
- Material design changes must be recorded in `DECISIONS.md` before affected experiments.

## Scope Boundaries

- No paid services.
- Remote Ollama endpoints and free API providers require specific approval.
- Use synthetic scholarship data and keep Arena independent of LM Arena designs and scraped data.
- Do not deploy or publish without explicit authorization.
