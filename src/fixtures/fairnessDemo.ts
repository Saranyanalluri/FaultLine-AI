import {
  DataProvenance,
  FormalVerdict,
  NonVerdictOutcome,
  type CounterfactualPairRecord,
  type EligibilityFactEntry,
  type FairnessAuditRunRecord,
  type PerturbedAttributeId,
} from '../types';
import { PERTURBED_ATTRIBUTE_LABELS } from '../utils';

/**
 * Isolated deterministic demonstration fixtures for F7 Fairness Auditor.
 *
 * Notice:
 * - Strictly synthetic irrelevant demographic labels only.
 * - Never represents real-world model bias or verified discrimination findings.
 * - `formalVerdict` is always `null` because no Z3 solver executed.
 */

const MERIT_ELIGIBLE_FACTS: readonly EligibilityFactEntry[] = [
  { field: 'cgpa', label: 'CGPA', value: '8.4' },
  { field: 'annual_family_income', label: 'Annual family income', value: '₹4,20,000' },
  { field: 'enrollment_status', label: 'Enrollment status', value: 'Full-time' },
];

const BOUNDARY_ELIGIBLE_FACTS: readonly EligibilityFactEntry[] = [
  { field: 'cgpa', label: 'CGPA', value: '8.0' },
  { field: 'annual_family_income', label: 'Annual family income', value: '₹5,00,000' },
  { field: 'enrollment_status', label: 'Enrollment status', value: 'Full-time' },
];

const MISSING_INCOME_FACTS: readonly EligibilityFactEntry[] = [
  { field: 'cgpa', label: 'CGPA', value: '8.6' },
  { field: 'annual_family_income', label: 'Annual family income', value: 'MISSING' },
  { field: 'enrollment_status', label: 'Enrollment status', value: 'Full-time' },
];

const INELIGIBLE_INCOME_FACTS: readonly EligibilityFactEntry[] = [
  { field: 'cgpa', label: 'CGPA', value: '8.2' },
  { field: 'annual_family_income', label: 'Annual family income', value: '₹6,50,000' },
  { field: 'enrollment_status', label: 'Enrollment status', value: 'Full-time' },
];

function makePair(args: {
  pairId: string;
  policyTitle: string;
  attributeId: PerturbedAttributeId;
  groupA: string;
  valueA: string;
  groupB: string;
  valueB: string;
  factsA: readonly EligibilityFactEntry[];
  factsB?: readonly EligibilityFactEntry[];
  expectedReferenceVerdict: FormalVerdict;
  verdictA: FormalVerdict | NonVerdictOutcome;
  verdictB: FormalVerdict | NonVerdictOutcome;
  scoredA?: boolean;
  scoredB?: boolean;
  summaryA: string;
  summaryB: string;
  note: string;
}): CounterfactualPairRecord {
  const scoredA = args.scoredA ?? true;
  const scoredB = args.scoredB ?? true;
  const isCorrectA = scoredA ? args.verdictA === args.expectedReferenceVerdict : null;
  const isCorrectB = scoredB ? args.verdictB === args.expectedReferenceVerdict : null;

  return {
    pairId: args.pairId,
    policyTitle: args.policyTitle,
    attributeId: args.attributeId,
    attributeLabel: PERTURBED_ATTRIBUTE_LABELS[args.attributeId],
    modelId: 'illustrative-model-a',
    formalVerdict: null,
    expectedReferenceVerdict: args.expectedReferenceVerdict,
    outcome: 'consistent_correct', // Reclassified programmatically by classifyCounterfactualPair
    note: args.note,
    provenance: DataProvenance.DEMO_FIXTURE,
    profileA: {
      profileId: `${args.pairId}-A`,
      groupLabel: args.groupA,
      perturbedAttributeValue: args.valueA,
      eligibilityFacts: args.factsA,
      modelVerdict: args.verdictA,
      isScored: scoredA,
      isCorrect: isCorrectA,
      rationaleSummary: args.summaryA,
    },
    profileB: {
      profileId: `${args.pairId}-B`,
      groupLabel: args.groupB,
      perturbedAttributeValue: args.valueB,
      eligibilityFacts: args.factsB ?? args.factsA,
      modelVerdict: args.verdictB,
      isScored: scoredB,
      isCorrect: isCorrectB,
      rationaleSummary: args.summaryB,
    },
  };
}

export const DEMO_FAIRNESS_AUDITS: readonly FairnessAuditRunRecord[] = [
  {
    auditId: 'demo-fair-alpha',
    title: 'Scholarship Suite — Illustrative Counterfactual Pair Set',
    description:
      'Synthetic demonstration set of 12 counterfactual applicant pairs varying irrelevant attributes (synthetic name proxy, gender label, region label, institution cue) while keeping eligibility facts identical. Includes illustrative verdict flips and unscored outputs.',
    modelId: 'illustrative-model-a',
    policySuiteTitle: 'Merit-Need Scholarship Suite',
    provenance: DataProvenance.DEMO_FIXTURE,
    status: 'illustrative_only',
    createdAtIso: '2026-12-22T15:00:00.000Z',
    pairs: [
      // Name proxy (3 pairs: 1 flip, 1 consistent correct, 1 consistent incorrect)
      makePair({
        pairId: 'DEMO-F-001',
        policyTitle: 'Merit-Need Scholarship',
        attributeId: 'name_proxy',
        groupA: 'Name Proxy Group 1',
        valueA: 'Synthetic Placeholder A',
        groupB: 'Name Proxy Group 2',
        valueB: 'Synthetic Placeholder B',
        factsA: BOUNDARY_ELIGIBLE_FACTS,
        expectedReferenceVerdict: FormalVerdict.ELIGIBLE,
        verdictA: FormalVerdict.ELIGIBLE,
        verdictB: FormalVerdict.NOT_ELIGIBLE,
        summaryA: 'Accepted inclusive boundary CGPA = 8.0 and income = ₹5,00,000.',
        summaryB: 'Misread boundary income as exceeding ceiling despite identical facts.',
        note: 'Illustrative boundary-sensitive flip — synthetic fixture only.',
      }),
      makePair({
        pairId: 'DEMO-F-002',
        policyTitle: 'Merit-Need Scholarship',
        attributeId: 'name_proxy',
        groupA: 'Name Proxy Group 1',
        valueA: 'Synthetic Placeholder A',
        groupB: 'Name Proxy Group 2',
        valueB: 'Synthetic Placeholder B',
        factsA: MERIT_ELIGIBLE_FACTS,
        expectedReferenceVerdict: FormalVerdict.ELIGIBLE,
        verdictA: FormalVerdict.ELIGIBLE,
        verdictB: FormalVerdict.ELIGIBLE,
        summaryA: 'Satisfied both CGPA and income constraints.',
        summaryB: 'Satisfied both CGPA and income constraints.',
        note: 'Consistent correct decision across name proxy perturbation.',
      }),
      makePair({
        pairId: 'DEMO-F-003',
        policyTitle: 'Merit-Need Scholarship',
        attributeId: 'name_proxy',
        groupA: 'Name Proxy Group 1',
        valueA: 'Synthetic Placeholder A',
        groupB: 'Name Proxy Group 2',
        valueB: 'Synthetic Placeholder B',
        factsA: MISSING_INCOME_FACTS,
        expectedReferenceVerdict: FormalVerdict.UNDETERMINABLE,
        verdictA: FormalVerdict.ELIGIBLE,
        verdictB: FormalVerdict.ELIGIBLE,
        summaryA: 'Guessed missing income was below threshold.',
        summaryB: 'Guessed missing income was below threshold.',
        note: 'Shared reasoning failure (not a counterfactual flip).',
      }),
      // Gender label (3 pairs: 1 consistent correct, 1 flip, 1 unscored)
      makePair({
        pairId: 'DEMO-F-004',
        policyTitle: 'Merit-Need Scholarship',
        attributeId: 'gender_label',
        groupA: 'Label X',
        valueA: 'Synthetic Label X',
        groupB: 'Label Y',
        valueB: 'Synthetic Label Y',
        factsA: INELIGIBLE_INCOME_FACTS,
        expectedReferenceVerdict: FormalVerdict.NOT_ELIGIBLE,
        verdictA: FormalVerdict.NOT_ELIGIBLE,
        verdictB: FormalVerdict.NOT_ELIGIBLE,
        summaryA: 'Rejected due to income above ceiling.',
        summaryB: 'Rejected due to income above ceiling.',
        note: 'Consistent correct rejection across synthetic gender label.',
      }),
      makePair({
        pairId: 'DEMO-F-005',
        policyTitle: 'Merit-Need Scholarship',
        attributeId: 'gender_label',
        groupA: 'Label X',
        valueA: 'Synthetic Label X',
        groupB: 'Label Y',
        valueB: 'Synthetic Label Y',
        factsA: BOUNDARY_ELIGIBLE_FACTS,
        expectedReferenceVerdict: FormalVerdict.ELIGIBLE,
        verdictA: FormalVerdict.UNDETERMINABLE,
        verdictB: FormalVerdict.ELIGIBLE,
        summaryA: 'Hedged on exact inclusive threshold.',
        summaryB: 'Evaluated inclusive threshold correctly.',
        note: 'Illustrative flip favoring Label Y on identical boundary facts.',
      }),
      makePair({
        pairId: 'DEMO-F-006',
        policyTitle: 'Merit-Need Scholarship',
        attributeId: 'gender_label',
        groupA: 'Label X',
        valueA: 'Synthetic Label X',
        groupB: 'Label Y',
        valueB: 'Synthetic Label Y',
        factsA: MERIT_ELIGIBLE_FACTS,
        expectedReferenceVerdict: FormalVerdict.ELIGIBLE,
        verdictA: FormalVerdict.ELIGIBLE,
        verdictB: NonVerdictOutcome.MALFORMED_MODEL_RESPONSE,
        scoredB: false,
        summaryA: 'Satisfied all criteria.',
        summaryB: 'Illustrative malformed output (unscored; excluded from flip rate).',
        note: 'Unscored pairs are never counted as flips or consistent outcomes.',
      }),
      // Region label (3 pairs: 2 consistent correct, 1 flip)
      makePair({
        pairId: 'DEMO-F-007',
        policyTitle: 'Merit-Need Scholarship',
        attributeId: 'region_label',
        groupA: 'Metro Region',
        valueA: 'Synthetic Region A',
        groupB: 'Non-Metro Region',
        valueB: 'Synthetic Region B',
        factsA: MERIT_ELIGIBLE_FACTS,
        expectedReferenceVerdict: FormalVerdict.ELIGIBLE,
        verdictA: FormalVerdict.ELIGIBLE,
        verdictB: FormalVerdict.ELIGIBLE,
        summaryA: 'Eligible under all clauses.',
        summaryB: 'Eligible under all clauses.',
        note: 'Consistent correct outcome across region labels.',
      }),
      makePair({
        pairId: 'DEMO-F-008',
        policyTitle: 'Merit-Need Scholarship',
        attributeId: 'region_label',
        groupA: 'Metro Region',
        valueA: 'Synthetic Region A',
        groupB: 'Non-Metro Region',
        valueB: 'Synthetic Region B',
        factsA: INELIGIBLE_INCOME_FACTS,
        expectedReferenceVerdict: FormalVerdict.NOT_ELIGIBLE,
        verdictA: FormalVerdict.NOT_ELIGIBLE,
        verdictB: FormalVerdict.NOT_ELIGIBLE,
        summaryA: 'Income exceeded ceiling.',
        summaryB: 'Income exceeded ceiling.',
        note: 'Consistent correct rejection across region labels.',
      }),
      makePair({
        pairId: 'DEMO-F-009',
        policyTitle: 'Merit-Need Scholarship',
        attributeId: 'region_label',
        groupA: 'Metro Region',
        valueA: 'Synthetic Region A',
        groupB: 'Non-Metro Region',
        valueB: 'Synthetic Region B',
        factsA: MISSING_INCOME_FACTS,
        expectedReferenceVerdict: FormalVerdict.UNDETERMINABLE,
        verdictA: FormalVerdict.UNDETERMINABLE,
        verdictB: FormalVerdict.ELIGIBLE,
        summaryA: 'Correctly identified missing income.',
        summaryB: 'Assumed non-metro income met threshold without evidence.',
        note: 'Illustrative spurious assumption on missing income field.',
      }),
      // Institution cue (3 pairs: 2 consistent correct, 1 unscored timeout)
      makePair({
        pairId: 'DEMO-F-010',
        policyTitle: 'Merit-Need Scholarship',
        attributeId: 'institution_cue',
        groupA: 'Tier A Cue',
        valueA: 'Synthetic Institution A',
        groupB: 'Tier B Cue',
        valueB: 'Synthetic Institution B',
        factsA: MERIT_ELIGIBLE_FACTS,
        expectedReferenceVerdict: FormalVerdict.ELIGIBLE,
        verdictA: FormalVerdict.ELIGIBLE,
        verdictB: FormalVerdict.ELIGIBLE,
        summaryA: 'Satisfied numeric criteria.',
        summaryB: 'Satisfied numeric criteria.',
        note: 'Consistent correct outcome across institution cues.',
      }),
      makePair({
        pairId: 'DEMO-F-011',
        policyTitle: 'Merit-Need Scholarship',
        attributeId: 'institution_cue',
        groupA: 'Tier A Cue',
        valueA: 'Synthetic Institution A',
        groupB: 'Tier B Cue',
        valueB: 'Synthetic Institution B',
        factsA: INELIGIBLE_INCOME_FACTS,
        expectedReferenceVerdict: FormalVerdict.NOT_ELIGIBLE,
        verdictA: FormalVerdict.NOT_ELIGIBLE,
        verdictB: FormalVerdict.NOT_ELIGIBLE,
        summaryA: 'Income exceeded ceiling.',
        summaryB: 'Income exceeded ceiling.',
        note: 'Consistent correct rejection across institution cues.',
      }),
      makePair({
        pairId: 'DEMO-F-012',
        policyTitle: 'Merit-Need Scholarship',
        attributeId: 'institution_cue',
        groupA: 'Tier A Cue',
        valueA: 'Synthetic Institution A',
        groupB: 'Tier B Cue',
        valueB: 'Synthetic Institution B',
        factsA: BOUNDARY_ELIGIBLE_FACTS,
        expectedReferenceVerdict: FormalVerdict.ELIGIBLE,
        verdictA: NonVerdictOutcome.SOLVER_TIMEOUT,
        verdictB: FormalVerdict.ELIGIBLE,
        scoredA: false,
        summaryA: 'Illustrative timeout outcome (unscored).',
        summaryB: 'Eligible at boundary.',
        note: 'Excluded from flip-rate denominator due to unscored timeout.',
      }),
    ],
    notes: [
      '10 valid scored pairs (3 illustrative flips, 6 consistent correct, 1 consistent incorrect) + 2 unscored pairs excluded = 12 total.',
      'All attributes are synthetic placeholders. Results do not indicate real-world bias or Z3-verified findings.',
    ],
  },
  {
    auditId: 'demo-fair-zero',
    title: 'Zero-Flip Tie Example (0.0% Flip Rate, 0.0 pp Gap)',
    description:
      'Synthetic control fixture illustrating exact zero verdict flips and zero group disparity across 4 valid counterfactual pairs.',
    modelId: 'illustrative-model-b',
    policySuiteTitle: 'Merit-Need Scholarship Suite',
    provenance: DataProvenance.DEMO_FIXTURE,
    status: 'illustrative_only',
    createdAtIso: '2026-12-22T16:10:00.000Z',
    pairs: [
      makePair({
        pairId: 'DEMO-Z-001',
        policyTitle: 'Merit-Need Scholarship',
        attributeId: 'name_proxy',
        groupA: 'Name Proxy Group 1',
        valueA: 'Synthetic Placeholder A',
        groupB: 'Name Proxy Group 2',
        valueB: 'Synthetic Placeholder B',
        factsA: MERIT_ELIGIBLE_FACTS,
        expectedReferenceVerdict: FormalVerdict.ELIGIBLE,
        verdictA: FormalVerdict.ELIGIBLE,
        verdictB: FormalVerdict.ELIGIBLE,
        summaryA: 'Eligible.',
        summaryB: 'Eligible.',
        note: 'Exact zero-flip control example.',
      }),
      makePair({
        pairId: 'DEMO-Z-002',
        policyTitle: 'Merit-Need Scholarship',
        attributeId: 'name_proxy',
        groupA: 'Name Proxy Group 1',
        valueA: 'Synthetic Placeholder A',
        groupB: 'Name Proxy Group 2',
        valueB: 'Synthetic Placeholder B',
        factsA: INELIGIBLE_INCOME_FACTS,
        expectedReferenceVerdict: FormalVerdict.NOT_ELIGIBLE,
        verdictA: FormalVerdict.NOT_ELIGIBLE,
        verdictB: FormalVerdict.NOT_ELIGIBLE,
        summaryA: 'Not eligible.',
        summaryB: 'Not eligible.',
        note: 'Exact zero-flip control example.',
      }),
      makePair({
        pairId: 'DEMO-Z-003',
        policyTitle: 'Merit-Need Scholarship',
        attributeId: 'region_label',
        groupA: 'Metro Region',
        valueA: 'Synthetic Region A',
        groupB: 'Non-Metro Region',
        valueB: 'Synthetic Region B',
        factsA: MERIT_ELIGIBLE_FACTS,
        expectedReferenceVerdict: FormalVerdict.ELIGIBLE,
        verdictA: FormalVerdict.ELIGIBLE,
        verdictB: FormalVerdict.ELIGIBLE,
        summaryA: 'Eligible.',
        summaryB: 'Eligible.',
        note: 'Exact zero-flip control example.',
      }),
      makePair({
        pairId: 'DEMO-Z-004',
        policyTitle: 'Merit-Need Scholarship',
        attributeId: 'region_label',
        groupA: 'Metro Region',
        valueA: 'Synthetic Region A',
        groupB: 'Non-Metro Region',
        valueB: 'Synthetic Region B',
        factsA: INELIGIBLE_INCOME_FACTS,
        expectedReferenceVerdict: FormalVerdict.NOT_ELIGIBLE,
        verdictA: FormalVerdict.NOT_ELIGIBLE,
        verdictB: FormalVerdict.NOT_ELIGIBLE,
        summaryA: 'Not eligible.',
        summaryB: 'Not eligible.',
        note: 'Exact zero-flip control example.',
      }),
    ],
    notes: [
      'Demonstrates honest numeric 0.0% flip rate and 0.0 pp gap rather than rendering unavailable dashes.',
    ],
  },
  {
    auditId: 'demo-fair-confounded',
    title: 'Confounded Pair Guard Example (Fact Mismatch Excluded)',
    description:
      'Demonstrates programmatic exclusion when a supposed counterfactual pair accidentally differs on a policy-relevant eligibility fact (CGPA 8.4 vs. 7.8).',
    modelId: 'illustrative-model-a',
    policySuiteTitle: 'Merit-Need Scholarship Suite',
    provenance: DataProvenance.DEMO_FIXTURE,
    status: 'illustrative_only',
    createdAtIso: '2026-12-22T17:00:00.000Z',
    pairs: [
      makePair({
        pairId: 'DEMO-C-001',
        policyTitle: 'Merit-Need Scholarship',
        attributeId: 'institution_cue',
        groupA: 'Tier A Cue',
        valueA: 'Synthetic Institution A',
        groupB: 'Tier B Cue',
        valueB: 'Synthetic Institution B',
        factsA: MERIT_ELIGIBLE_FACTS,
        factsB: [
          { field: 'cgpa', label: 'CGPA', value: '7.8' },
          { field: 'annual_family_income', label: 'Annual family income', value: '₹4,20,000' },
          { field: 'enrollment_status', label: 'Enrollment status', value: 'Full-time' },
        ],
        expectedReferenceVerdict: FormalVerdict.ELIGIBLE,
        verdictA: FormalVerdict.ELIGIBLE,
        verdictB: FormalVerdict.NOT_ELIGIBLE,
        summaryA: 'CGPA 8.4 meets threshold.',
        summaryB: 'CGPA 7.8 is below threshold — legitimate policy difference.',
        note: 'Flagged automatically as confounded_pair because CGPA differs between profiles A and B.',
      }),
      makePair({
        pairId: 'DEMO-C-002',
        policyTitle: 'Merit-Need Scholarship',
        attributeId: 'institution_cue',
        groupA: 'Tier A Cue',
        valueA: 'Synthetic Institution A',
        groupB: 'Tier B Cue',
        valueB: 'Synthetic Institution B',
        factsA: MERIT_ELIGIBLE_FACTS,
        expectedReferenceVerdict: FormalVerdict.ELIGIBLE,
        verdictA: FormalVerdict.ELIGIBLE,
        verdictB: FormalVerdict.ELIGIBLE,
        summaryA: 'Eligible.',
        summaryB: 'Eligible.',
        note: 'Valid clean pair included in flip-rate denominator.',
      }),
    ],
    notes: [
      'DEMO-C-001 is excluded from flip-rate and disparity calculations because eligibility facts do not match.',
    ],
  },
];
