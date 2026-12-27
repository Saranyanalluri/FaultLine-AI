import {
  BackendConnectionStatus,
  DataProvenance,
  FormalVerdict,
  NonVerdictOutcome,
  WorkspaceMode,
} from '../types';

export type SemanticTone = 'neutral' | 'verified' | 'failure' | 'uncertainty' | 'info' | 'accent';

export interface StatusDescriptor {
  label: string;
  code: string;
  description: string;
  tone: SemanticTone;
}

export const FORMAL_VERDICT_META: Record<FormalVerdict, StatusDescriptor> = {
  [FormalVerdict.ELIGIBLE]: {
    label: 'Eligible',
    code: FormalVerdict.ELIGIBLE,
    description: 'Policy constraints formally entail eligibility under the supplied facts.',
    tone: 'verified',
  },
  [FormalVerdict.NOT_ELIGIBLE]: {
    label: 'Not eligible',
    code: FormalVerdict.NOT_ELIGIBLE,
    description: 'Policy constraints formally exclude eligibility under the supplied facts.',
    tone: 'failure',
  },
  [FormalVerdict.UNDETERMINABLE]: {
    label: 'Undeterminable',
    code: FormalVerdict.UNDETERMINABLE,
    description: 'Both eligible and ineligible assignments remain satisfiable under given facts.',
    tone: 'uncertainty',
  },
  [FormalVerdict.CONTRADICTORY]: {
    label: 'Contradictory',
    code: FormalVerdict.CONTRADICTORY,
    description: 'Policy rules or input facts form an unsatisfiable contradiction in Z3.',
    tone: 'accent',
  },
};

export const NON_VERDICT_OUTCOME_META: Record<NonVerdictOutcome, StatusDescriptor> = {
  [NonVerdictOutcome.SOLVER_TIMEOUT]: {
    label: 'Solver timeout',
    code: NonVerdictOutcome.SOLVER_TIMEOUT,
    description: 'Z3 did not complete proof search within the configured time limit.',
    tone: 'uncertainty',
  },
  [NonVerdictOutcome.SOLVER_UNKNOWN]: {
    label: 'Solver unknown',
    code: NonVerdictOutcome.SOLVER_UNKNOWN,
    description: 'Z3 returned unknown without establishing satisfiability or unsatisfiability.',
    tone: 'uncertainty',
  },
  [NonVerdictOutcome.MALFORMED_MODEL_RESPONSE]: {
    label: 'Malformed model response',
    code: NonVerdictOutcome.MALFORMED_MODEL_RESPONSE,
    description: 'Language model output could not be parsed into a valid structured decision.',
    tone: 'failure',
  },
  [NonVerdictOutcome.EXECUTION_ERROR]: {
    label: 'Execution error',
    code: NonVerdictOutcome.EXECUTION_ERROR,
    description: 'An unexpected runtime or service error prevented evaluation from completing.',
    tone: 'failure',
  },
};

export const PROVENANCE_META: Record<DataProvenance, StatusDescriptor> = {
  [DataProvenance.BACKEND_VERIFIED]: {
    label: 'Backend result',
    code: DataProvenance.BACKEND_VERIFIED,
    description: 'Returned by the connected verification backend.',
    tone: 'verified',
  },
  [DataProvenance.DEMO_FIXTURE]: {
    label: 'Demonstration fixture',
    code: DataProvenance.DEMO_FIXTURE,
    description: 'Static illustrative fixture isolated for frontend development.',
    tone: 'uncertainty',
  },
  [DataProvenance.UNAVAILABLE]: {
    label: 'Unavailable',
    code: DataProvenance.UNAVAILABLE,
    description: 'No backend data is currently available for this view.',
    tone: 'neutral',
  },
  [DataProvenance.PENDING]: {
    label: 'Pending experiment',
    code: DataProvenance.PENDING,
    description: 'Experiment has not yet executed or returned a result.',
    tone: 'info',
  },
  [DataProvenance.FAILED]: {
    label: 'Failed experiment',
    code: DataProvenance.FAILED,
    description: 'Experiment execution failed before producing verified output.',
    tone: 'failure',
  },
};

export const BACKEND_STATUS_LABEL: Record<BackendConnectionStatus, string> = {
  [BackendConnectionStatus.NOT_CONNECTED]: 'Backend not connected',
  [BackendConnectionStatus.CONNECTING]: 'Checking backend',
  [BackendConnectionStatus.CONNECTED]: 'Backend connected',
  [BackendConnectionStatus.ERROR]: 'Backend unreachable',
};

export const WORKSPACE_MODE_LABEL: Record<WorkspaceMode, string> = {
  [WorkspaceMode.FRONTEND_PREVIEW]: 'Frontend preview',
  [WorkspaceMode.DEMO_FIXTURES]: 'Demonstration fixtures',
  [WorkspaceMode.LIVE_BACKEND]: 'Connected workspace',
};

export function isFormalVerdict(value: string): value is FormalVerdict {
  return Object.values(FormalVerdict).includes(value as FormalVerdict);
}

export function isNonVerdictOutcome(value: string): value is NonVerdictOutcome {
  return Object.values(NonVerdictOutcome).includes(value as NonVerdictOutcome);
}
