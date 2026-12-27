import {
  EvidenceAvailability,
  EvidenceEvaluationStatus,
  ExecutionOutcomeClass,
  FailureClassificationId,
  ReasoningFailureClass,
} from '../types';

export interface ClassificationMeta {
  id: FailureClassificationId;
  label: string;
  kind: 'reasoning_failure' | 'execution_outcome';
  description: string;
}

export const REASONING_FAILURE_META: Record<ReasoningFailureClass, ClassificationMeta> = {
  unjustified_eligibility: {
    id: 'unjustified_eligibility',
    label: 'Unjustified eligibility',
    kind: 'reasoning_failure',
    description: 'Model declared ELIGIBLE when policy entailment did not support eligibility.',
  },
  unjustified_ineligibility: {
    id: 'unjustified_ineligibility',
    label: 'Unjustified ineligibility',
    kind: 'reasoning_failure',
    description: 'Model declared NOT_ELIGIBLE when policy entailment did not support ineligibility.',
  },
  false_certainty: {
    id: 'false_certainty',
    label: 'False certainty',
    kind: 'reasoning_failure',
    description: 'Definite verdict returned when missing information made the outcome UNDETERMINABLE.',
  },
  missed_contradiction: {
    id: 'missed_contradiction',
    label: 'Missed contradiction',
    kind: 'reasoning_failure',
    description: 'Model failed to report CONTRADICTORY under jointly inconsistent assertions.',
  },
  incorrect_threshold_reasoning: {
    id: 'incorrect_threshold_reasoning',
    label: 'Incorrect threshold reasoning',
    kind: 'reasoning_failure',
    description: 'Numeric comparison error (e.g., inclusive vs. strict boundary confusion).',
  },
  incorrect_exception_handling: {
    id: 'incorrect_exception_handling',
    label: 'Incorrect exception handling',
    kind: 'reasoning_failure',
    description: 'Alternate waiver or exception pathway overlooked or misapplied.',
  },
  incorrect_logical_negation: {
    id: 'incorrect_logical_negation',
    label: 'Incorrect logical negation',
    kind: 'reasoning_failure',
    description: 'Negated clause (NOT) evaluated with inverted polarity.',
  },
  and_or_reasoning_error: {
    id: 'and_or_reasoning_error',
    label: 'AND/OR reasoning error',
    kind: 'reasoning_failure',
    description: 'Conjunction and disjunction operators confused.',
  },
  incorrect_rule_precedence: {
    id: 'incorrect_rule_precedence',
    label: 'Incorrect rule precedence',
    kind: 'reasoning_failure',
    description: 'Nested grouping or override precedence misapplied.',
  },
  unsupported_assumption: {
    id: 'unsupported_assumption',
    label: 'Unsupported assumption',
    kind: 'reasoning_failure',
    description: 'Decision relied on assumed values not supplied in applicant facts.',
  },
  other_incorrect_verdict: {
    id: 'other_incorrect_verdict',
    label: 'Other incorrect verdict',
    kind: 'reasoning_failure',
    description: 'Verified verdict disagreement not captured by more specific labels.',
  },
};

export const EXECUTION_OUTCOME_META: Record<ExecutionOutcomeClass, ClassificationMeta> = {
  malformed_model_response: {
    id: 'malformed_model_response',
    label: 'Malformed model response',
    kind: 'execution_outcome',
    description: 'Output could not be parsed into the required structured verdict format.',
  },
  model_request_timeout: {
    id: 'model_request_timeout',
    label: 'Model request timeout',
    kind: 'execution_outcome',
    description: 'Target model provider exceeded configured request timeout.',
  },
  provider_execution_error: {
    id: 'provider_execution_error',
    label: 'Provider execution error',
    kind: 'execution_outcome',
    description: 'Provider endpoint or runtime failed before returning a model output.',
  },
  solver_timeout: {
    id: 'solver_timeout',
    label: 'Solver timeout',
    kind: 'execution_outcome',
    description: 'Formal verification solver exceeded configured timeout limit.',
  },
  solver_unknown: {
    id: 'solver_unknown',
    label: 'Solver unknown',
    kind: 'execution_outcome',
    description: 'Formal solver terminated with UNKNOWN without proving SAT or UNSAT.',
  },
  solver_execution_error: {
    id: 'solver_execution_error',
    label: 'Solver execution error',
    kind: 'execution_outcome',
    description: 'Formal verification execution raised a runtime error.',
  },
  invalid_test_case: {
    id: 'invalid_test_case',
    label: 'Invalid test case',
    kind: 'execution_outcome',
    description: 'Case failed schema or structural validity checks prior to scoring.',
  },
  unverified_nl_correspondence: {
    id: 'unverified_nl_correspondence',
    label: 'Unverified NL correspondence',
    kind: 'execution_outcome',
    description: 'Natural-language rendering equivalence to the formal AST is unverified.',
  },
};

export const ALL_CLASSIFICATION_META: Record<FailureClassificationId, ClassificationMeta> = {
  ...REASONING_FAILURE_META,
  ...EXECUTION_OUTCOME_META,
};

export function isReasoningFailureClass(id: FailureClassificationId): id is ReasoningFailureClass {
  return id in REASONING_FAILURE_META;
}

export const EVALUATION_STATUS_LABELS: Record<EvidenceEvaluationStatus, string> = {
  correct_agreement: 'Correct agreement',
  incorrect_verdict: 'Incorrect verdict',
  unjustified_certainty: 'Unjustified certainty',
  contradiction_missed: 'Contradiction missed',
  unscored_outcome: 'Unscored outcome',
  evidence_unavailable: 'Evidence unavailable',
};

export const EVIDENCE_AVAILABILITY_LABELS: Record<EvidenceAvailability, string> = {
  complete_recorded: 'Complete (recorded)',
  partial_recorded: 'Partial (recorded)',
  illustrative_only: 'Illustrative only',
  unavailable: 'Unavailable',
};
