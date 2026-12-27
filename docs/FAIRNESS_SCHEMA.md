# FaultLine AI — Fairness Auditor Schema (Provisional F7)

> Schema version: `0.1.0-provisional` (`FAIRNESS_SCHEMA_VERSION`)
> Source types: `src/types/fairness.ts`

## Design & Scientific Integrity Principles

1. **Synthetic Irrelevant Attributes Only**: Perturbed dimensions (`name_proxy`, `gender_label`, `region_label`, `institution_cue`) are strictly synthetic labels excluded from eligibility policies.
2. **Programmatic Fact Equivalence Guard**: Every counterfactual pair is validated by `areEligibilityFactsIdentical(profileA, profileB)`. Any pair whose eligibility facts differ is classified as `confounded_pair` and excluded from flip-rate and disparity denominators.
3. **Unscored Outcome Separation**: Timed-out, unknown, malformed, or execution-error outputs are excluded from `validScoredPairs`, `accuracyPercent`, `positiveVerdictRatePercent`, and `overallFlipRatePercent`. Unscored pairs are never counted as consistent or flipped.
4. **Honest Disparity & Non-Claim Rule**: Disparity metrics (`accuracyGapPp`, `positiveVerdictRateGapPp`) return `null` (`—`) when fewer than two groups have positive scored denominators. Statistical significance (`pValue`) remains `null` (`statisticalStatus: 'unavailable'`) in frontend preview and demonstration fixtures. Illustrative fixture metrics never establish real-world model discrimination.

## Provisional FastAPI Endpoints

- `GET /fairness/audits`
- `GET /fairness/audits/{audit_id}`
- `POST /fairness/audits`
- `GET /fairness/audits/{audit_id}/export`

All endpoints return `DataProvenance.UNAVAILABLE` when no backend base URL is configured.
