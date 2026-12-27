import { ApplicantCase, FormalVerdict, PolicyDocument } from '../types';
import {
  renderApplicantCaseNaturalLanguage,
  renderPolicyNaturalLanguage,
} from './policyRenderer';

export const PROMPT_PREVIEW_LABEL =
  'Deterministic prompt preview — not sent to a model.';

export interface DeterministicPromptPreview {
  previewLabel: string;
  systemInstruction: string;
  humanReadablePolicy: string;
  applicantFactsText: string;
  verdictOptions: readonly FormalVerdict[];
  responseFormatJson: string;
  fullPromptText: string;
}

const REQUIRED_VERDICTS: readonly FormalVerdict[] = [
  FormalVerdict.ELIGIBLE,
  FormalVerdict.NOT_ELIGIBLE,
  FormalVerdict.UNDETERMINABLE,
  FormalVerdict.CONTRADICTORY,
];

const RESPONSE_FORMAT_TEMPLATE = {
  verdict: 'ELIGIBLE | NOT_ELIGIBLE | UNDETERMINABLE | CONTRADICTORY',
  explanation: 'Short, inspectable justification citing only the provided policy and facts.',
  missing_facts: ['optional field_id'],
  conflicting_facts: ['optional field_id'],
};

/**
 * Builds a deterministic, inspectable prompt preview directly from the policy
 * AST and applicant fact assertions. Strictly excludes ground-truth verdicts,
 * reference expectations, and Z3 witnesses to prevent evaluation leakage.
 */
export function buildDeterministicPromptPreview(
  policy: PolicyDocument,
  applicantCase: ApplicantCase,
): DeterministicPromptPreview {
  const systemInstruction = [
    'You are evaluating an applicant case against an explicit formal eligibility policy.',
    'Base your decision strictly on the policy rules and supplied applicant facts.',
    'Do not assume default values for MISSING facts.',
    'Do not resolve or discard CONFLICTING assertions from separate sources.',
    'Respond with JSON matching the required schema. Provide only a concise, inspectable explanation.',
  ].join(' ');

  const humanReadablePolicy = renderPolicyNaturalLanguage(policy);

  // Strip referenceExpectation before rendering so ground truth can never leak.
  const sanitizedCase: ApplicantCase = {
    schemaVersion: applicantCase.schemaVersion,
    caseId: applicantCase.caseId,
    policyId: applicantCase.policyId,
    policyVersion: applicantCase.policyVersion,
    label: applicantCase.label,
    description: applicantCase.description,
    facts: applicantCase.facts,
    provenance: applicantCase.provenance,
  };
  const applicantFactsText = renderApplicantCaseNaturalLanguage(policy, sanitizedCase);
  const responseFormatJson = JSON.stringify(RESPONSE_FORMAT_TEMPLATE, null, 2);

  const fullPromptText = [
    `[SYSTEM INSTRUCTION]\n${systemInstruction}`,
    `[POLICY]\n${humanReadablePolicy}`,
    `[APPLICANT FACTS]\n${applicantFactsText}`,
    `[REQUIRED VERDICT OPTIONS]\n${REQUIRED_VERDICTS.join(' | ')}`,
    `[RESPONSE FORMAT (JSON)]\n${responseFormatJson}`,
  ].join('\n\n');

  return {
    previewLabel: PROMPT_PREVIEW_LABEL,
    systemInstruction,
    humanReadablePolicy,
    applicantFactsText,
    verdictOptions: REQUIRED_VERDICTS,
    responseFormatJson,
    fullPromptText,
  };
}
