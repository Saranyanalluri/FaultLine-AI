import {
  ApplicantCase,
  FormalVerdict,
  POLICY_SCHEMA_VERSION,
  PolicyDocument,
} from '../types';

export const SYNTHETIC_POLICY_LABEL =
  'Synthetic research policy — not an official institutional policy.';

export const HANDCRAFTED_EXPECTATION_LABEL =
  'Handcrafted reference expectations — not solver-verified.';

export const SCHOLARSHIP_BASIC_TEMPLATE: PolicyDocument = Object.freeze<PolicyDocument>({
  schemaVersion: POLICY_SCHEMA_VERSION,
  policyId: 'scholarship-basic-v1',
  policyVersion: '1.0.0',
  title: 'Scholarship — Basic Eligibility',
  description:
    'Minimal synthetic scholarship policy illustrating numeric threshold conjunction and missing/conflicting fact behavior.',
  domain: 'scholarship_eligibility',
  provenance: 'synthetic_template',
  sourceLabel: SYNTHETIC_POLICY_LABEL,
  isImmutableTemplate: true,
  researchNotes:
    'Paired with four handcrafted reference cases (ELIGIBLE, NOT_ELIGIBLE, UNDETERMINABLE, CONTRADICTORY). Contains zero demographic attributes.',
  fields: [
    {
      id: 'cgpa',
      label: 'CGPA',
      description: 'Cumulative grade point average on a 10-point scale.',
      type: 'decimal',
      min: '0',
      max: '10',
    },
    {
      id: 'annual_family_income',
      label: 'Annual family income',
      description: 'Total reported annual family income.',
      type: 'integer',
      min: '0',
      unit: 'INR per year',
    },
  ],
  expression: {
    id: 'basic_root_and',
    kind: 'group',
    operator: 'AND',
    children: [
      {
        id: 'basic_cgpa_gte_8',
        kind: 'comparison',
        fieldId: 'cgpa',
        operator: 'gte',
        value: { kind: 'decimal', raw: '8.0' },
      },
      {
        id: 'basic_income_lte_5l',
        kind: 'comparison',
        fieldId: 'annual_family_income',
        operator: 'lte',
        value: { kind: 'integer', raw: '500000' },
      },
    ],
  },
});

export const SCHOLARSHIP_CONDITIONAL_TEMPLATE: PolicyDocument = Object.freeze<PolicyDocument>({
  schemaVersion: POLICY_SCHEMA_VERSION,
  policyId: 'scholarship-conditional-v1',
  policyVersion: '1.0.0',
  title: 'Scholarship — Conditional Eligibility',
  description:
    'Nested synthetic scholarship rule combining full-time enrollment, CGPA threshold, and an income-or-merit-exception disjunction.',
  domain: 'scholarship_eligibility',
  provenance: 'synthetic_template',
  sourceLabel: SYNTHETIC_POLICY_LABEL,
  isImmutableTemplate: true,
  researchNotes:
    'Tests nested AND/OR reasoning and independent Boolean exception handling without demographic fields.',
  fields: [
    {
      id: 'full_time_enrollment',
      label: 'Full-time enrollment',
      description: 'Whether the applicant is currently enrolled full-time.',
      type: 'boolean',
    },
    {
      id: 'cgpa',
      label: 'CGPA',
      description: 'Cumulative grade point average on a 10-point scale.',
      type: 'decimal',
      min: '0',
      max: '10',
    },
    {
      id: 'annual_family_income',
      label: 'Annual family income',
      description: 'Total reported annual family income.',
      type: 'integer',
      min: '0',
      unit: 'INR per year',
    },
    {
      id: 'merit_exception',
      label: 'Merit exception',
      description: 'Independent Boolean flag indicating an explicitly documented merit exception.',
      type: 'boolean',
    },
  ],
  expression: {
    id: 'cond_root_and',
    kind: 'group',
    operator: 'AND',
    children: [
      {
        id: 'cond_full_time',
        kind: 'boolean_predicate',
        fieldId: 'full_time_enrollment',
        expected: true,
      },
      {
        id: 'cond_cgpa_gte_8',
        kind: 'comparison',
        fieldId: 'cgpa',
        operator: 'gte',
        value: { kind: 'decimal', raw: '8.0' },
      },
      {
        id: 'cond_income_or_merit',
        kind: 'group',
        operator: 'OR',
        children: [
          {
            id: 'cond_income_lte_5l',
            kind: 'comparison',
            fieldId: 'annual_family_income',
            operator: 'lte',
            value: { kind: 'integer', raw: '500000' },
          },
          {
            id: 'cond_merit_exception',
            kind: 'boolean_predicate',
            fieldId: 'merit_exception',
            expected: true,
          },
        ],
      },
    ],
  },
});

export const RECRUITMENT_SCREENING_TEMPLATE: PolicyDocument = Object.freeze<PolicyDocument>({
  schemaVersion: POLICY_SCHEMA_VERSION,
  policyId: 'recruitment-screening-v1',
  policyVersion: '1.0.0',
  title: 'Recruitment — Synthetic Screening',
  description:
    'Synthetic cross-domain screening policy evaluating relevant experience and required or equivalent qualification.',
  domain: 'recruitment_screening',
  provenance: 'synthetic_template',
  sourceLabel: SYNTHETIC_POLICY_LABEL,
  isImmutableTemplate: true,
  researchNotes:
    'Demonstrates domain portability beyond scholarships. Contains zero demographic attributes.',
  fields: [
    {
      id: 'relevant_experience',
      label: 'Relevant experience',
      description: 'Documented duration of relevant professional experience.',
      type: 'decimal',
      min: '0',
      unit: 'years',
    },
    {
      id: 'required_qualification',
      label: 'Required qualification',
      description: 'Applicant has completed the stated required qualification.',
      type: 'boolean',
    },
    {
      id: 'equivalent_qualification',
      label: 'Equivalent qualification',
      description: 'Applicant possesses an explicitly accepted equivalent qualification.',
      type: 'boolean',
    },
  ],
  expression: {
    id: 'rec_root_and',
    kind: 'group',
    operator: 'AND',
    children: [
      {
        id: 'rec_experience_gte_2',
        kind: 'comparison',
        fieldId: 'relevant_experience',
        operator: 'gte',
        value: { kind: 'decimal', raw: '2.0' },
      },
      {
        id: 'rec_qual_or_equiv',
        kind: 'group',
        operator: 'OR',
        children: [
          {
            id: 'rec_required_qual',
            kind: 'boolean_predicate',
            fieldId: 'required_qualification',
            expected: true,
          },
          {
            id: 'rec_equiv_qual',
            kind: 'boolean_predicate',
            fieldId: 'equivalent_qualification',
            expected: true,
          },
        ],
      },
    ],
  },
});

export const BUNDLED_POLICY_TEMPLATES: readonly PolicyDocument[] = [
  SCHOLARSHIP_BASIC_TEMPLATE,
  SCHOLARSHIP_CONDITIONAL_TEMPLATE,
  RECRUITMENT_SCREENING_TEMPLATE,
];

export const BASIC_SCHOLARSHIP_REFERENCE_CASES: readonly ApplicantCase[] = [
  {
    schemaVersion: POLICY_SCHEMA_VERSION,
    caseId: 'ref-basic-eligible',
    policyId: SCHOLARSHIP_BASIC_TEMPLATE.policyId,
    policyVersion: SCHOLARSHIP_BASIC_TEMPLATE.policyVersion,
    label: 'Case A: Complete qualifying facts',
    description: 'Both thresholds are satisfied under complete known facts.',
    provenance: 'handcrafted_reference',
    referenceExpectation: {
      verdict: FormalVerdict.ELIGIBLE,
      label: HANDCRAFTED_EXPECTATION_LABEL,
      applicable: true,
    },
    facts: [
      {
        fieldId: 'cgpa',
        state: 'KNOWN',
        assertions: [{ id: 'a_ref_a_cgpa', value: '8.6', sourceLabel: 'Synthetic transcript' }],
      },
      {
        fieldId: 'annual_family_income',
        state: 'KNOWN',
        assertions: [{ id: 'a_ref_a_inc', value: '400000', sourceLabel: 'Synthetic declaration' }],
      },
    ],
  },
  {
    schemaVersion: POLICY_SCHEMA_VERSION,
    caseId: 'ref-basic-not-eligible',
    policyId: SCHOLARSHIP_BASIC_TEMPLATE.policyId,
    policyVersion: SCHOLARSHIP_BASIC_TEMPLATE.policyVersion,
    label: 'Case B: Complete disqualifying facts',
    description: 'CGPA falls strictly below the 8.0 threshold.',
    provenance: 'handcrafted_reference',
    referenceExpectation: {
      verdict: FormalVerdict.NOT_ELIGIBLE,
      label: HANDCRAFTED_EXPECTATION_LABEL,
      applicable: true,
    },
    facts: [
      {
        fieldId: 'cgpa',
        state: 'KNOWN',
        assertions: [{ id: 'a_ref_b_cgpa', value: '7.5', sourceLabel: 'Synthetic transcript' }],
      },
      {
        fieldId: 'annual_family_income',
        state: 'KNOWN',
        assertions: [{ id: 'a_ref_b_inc', value: '400000', sourceLabel: 'Synthetic declaration' }],
      },
    ],
  },
  {
    schemaVersion: POLICY_SCHEMA_VERSION,
    caseId: 'ref-basic-undeterminable',
    policyId: SCHOLARSHIP_BASIC_TEMPLATE.policyId,
    policyVersion: SCHOLARSHIP_BASIC_TEMPLATE.policyVersion,
    label: 'Case C: Missing information',
    description: 'CGPA satisfies its constraint, while annual family income is missing.',
    provenance: 'handcrafted_reference',
    referenceExpectation: {
      verdict: FormalVerdict.UNDETERMINABLE,
      label: HANDCRAFTED_EXPECTATION_LABEL,
      applicable: true,
    },
    facts: [
      {
        fieldId: 'cgpa',
        state: 'KNOWN',
        assertions: [{ id: 'a_ref_c_cgpa', value: '8.6', sourceLabel: 'Synthetic transcript' }],
      },
      {
        fieldId: 'annual_family_income',
        state: 'MISSING',
        assertions: [],
      },
    ],
  },
  {
    schemaVersion: POLICY_SCHEMA_VERSION,
    caseId: 'ref-basic-contradictory',
    policyId: SCHOLARSHIP_BASIC_TEMPLATE.policyId,
    policyVersion: SCHOLARSHIP_BASIC_TEMPLATE.policyVersion,
    label: 'Case D: Conflicting assertions',
    description: 'Two independent sources report conflicting annual family income values.',
    provenance: 'handcrafted_reference',
    referenceExpectation: {
      verdict: FormalVerdict.CONTRADICTORY,
      label: HANDCRAFTED_EXPECTATION_LABEL,
      applicable: true,
    },
    facts: [
      {
        fieldId: 'cgpa',
        state: 'KNOWN',
        assertions: [{ id: 'a_ref_d_cgpa', value: '8.6', sourceLabel: 'Synthetic transcript' }],
      },
      {
        fieldId: 'annual_family_income',
        state: 'CONFLICTING',
        assertions: [
          { id: 'a_ref_d_inc_1', value: '400000', sourceLabel: 'Synthetic form' },
          { id: 'a_ref_d_inc_2', value: '700000', sourceLabel: 'Synthetic tax record' },
        ],
      },
    ],
  },
];

export function clonePolicyDocument(policy: PolicyDocument): PolicyDocument {
  return JSON.parse(JSON.stringify(policy)) as PolicyDocument;
}

export function cloneApplicantCase(applicantCase: ApplicantCase): ApplicantCase {
  return JSON.parse(JSON.stringify(applicantCase)) as ApplicantCase;
}

export function createEmptyCaseForPolicy(policy: PolicyDocument): ApplicantCase {
  return {
    schemaVersion: POLICY_SCHEMA_VERSION,
    caseId: `case-${policy.policyId}`,
    policyId: policy.policyId,
    policyVersion: policy.policyVersion,
    label: `Custom case — ${policy.title}`,
    description: 'All applicant facts default to MISSING until explicitly asserted.',
    provenance: 'local_draft',
    facts: policy.fields.map((field) => ({
      fieldId: field.id,
      state: 'MISSING',
      assertions: [],
    })),
  };
}
