import { ExperimentLifecycleState } from '../types';
import { SemanticTone } from './verdicts';

export interface LifecycleStateMeta {
  state: ExperimentLifecycleState;
  label: string;
  tone: SemanticTone;
  description: string;
  terminal: boolean;
}

export const LIFECYCLE_STATE_META: Record<ExperimentLifecycleState, LifecycleStateMeta> = {
  [ExperimentLifecycleState.DRAFT]: {
    state: ExperimentLifecycleState.DRAFT,
    label: 'DRAFT',
    tone: 'neutral',
    description: 'Editable local experiment configuration; not submitted to a backend.',
    terminal: false,
  },
  [ExperimentLifecycleState.QUEUED]: {
    state: ExperimentLifecycleState.QUEUED,
    label: 'QUEUED',
    tone: 'info',
    description: 'Accepted by the backend and awaiting execution capacity.',
    terminal: false,
  },
  [ExperimentLifecycleState.RUNNING]: {
    state: ExperimentLifecycleState.RUNNING,
    label: 'RUNNING',
    tone: 'accent',
    description: 'Actively generating cases, calling the target model, or verifying via Z3.',
    terminal: false,
  },
  [ExperimentLifecycleState.PAUSE_REQUESTED]: {
    state: ExperimentLifecycleState.PAUSE_REQUESTED,
    label: 'PAUSE_REQUESTED',
    tone: 'uncertainty',
    description: 'Pause signal issued; awaiting backend confirmation where supported.',
    terminal: false,
  },
  [ExperimentLifecycleState.PAUSED]: {
    state: ExperimentLifecycleState.PAUSED,
    label: 'PAUSED',
    tone: 'uncertainty',
    description: 'Execution suspended by the backend until explicitly resumed or cancelled.',
    terminal: false,
  },
  [ExperimentLifecycleState.CANCEL_REQUESTED]: {
    state: ExperimentLifecycleState.CANCEL_REQUESTED,
    label: 'CANCEL_REQUESTED',
    tone: 'uncertainty',
    description: 'Cancellation requested; distinct from confirmed cancellation.',
    terminal: false,
  },
  [ExperimentLifecycleState.CANCELLED]: {
    state: ExperimentLifecycleState.CANCELLED,
    label: 'CANCELLED',
    tone: 'neutral',
    description: 'Backend confirmed execution stopped before completion.',
    terminal: true,
  },
  [ExperimentLifecycleState.COMPLETED]: {
    state: ExperimentLifecycleState.COMPLETED,
    label: 'COMPLETED',
    tone: 'verified',
    description: 'Backend confirmed experiment completion and final artifact persistence.',
    terminal: true,
  },
  [ExperimentLifecycleState.FAILED]: {
    state: ExperimentLifecycleState.FAILED,
    label: 'FAILED',
    tone: 'failure',
    description: 'Backend terminated the experiment due to an unrecoverable execution error.',
    terminal: true,
  },
};

export const ALLOWED_LIFECYCLE_TRANSITIONS: Record<
  ExperimentLifecycleState,
  readonly ExperimentLifecycleState[]
> = {
  [ExperimentLifecycleState.DRAFT]: [ExperimentLifecycleState.QUEUED],
  [ExperimentLifecycleState.QUEUED]: [
    ExperimentLifecycleState.RUNNING,
    ExperimentLifecycleState.CANCEL_REQUESTED,
    ExperimentLifecycleState.FAILED,
  ],
  [ExperimentLifecycleState.RUNNING]: [
    ExperimentLifecycleState.PAUSE_REQUESTED,
    ExperimentLifecycleState.CANCEL_REQUESTED,
    ExperimentLifecycleState.COMPLETED,
    ExperimentLifecycleState.FAILED,
  ],
  [ExperimentLifecycleState.PAUSE_REQUESTED]: [
    ExperimentLifecycleState.PAUSED,
    ExperimentLifecycleState.CANCEL_REQUESTED,
    ExperimentLifecycleState.COMPLETED,
    ExperimentLifecycleState.FAILED,
  ],
  [ExperimentLifecycleState.PAUSED]: [
    ExperimentLifecycleState.RUNNING,
    ExperimentLifecycleState.CANCEL_REQUESTED,
    ExperimentLifecycleState.FAILED,
  ],
  [ExperimentLifecycleState.CANCEL_REQUESTED]: [
    ExperimentLifecycleState.CANCELLED,
    ExperimentLifecycleState.COMPLETED,
    ExperimentLifecycleState.FAILED,
  ],
  [ExperimentLifecycleState.CANCELLED]: [],
  [ExperimentLifecycleState.COMPLETED]: [],
  [ExperimentLifecycleState.FAILED]: [],
};

export function getAllowedNextStates(
  current: ExperimentLifecycleState,
): readonly ExperimentLifecycleState[] {
  return ALLOWED_LIFECYCLE_TRANSITIONS[current];
}

export function canTransitionLifecycleState(
  from: ExperimentLifecycleState,
  to: ExperimentLifecycleState,
  options?: { supportsPauseResume?: boolean },
): boolean {
  if (
    (to === ExperimentLifecycleState.PAUSE_REQUESTED || to === ExperimentLifecycleState.PAUSED) &&
    options?.supportsPauseResume === false
  ) {
    return false;
  }
  return ALLOWED_LIFECYCLE_TRANSITIONS[from].includes(to);
}

export function transitionLifecycleState(
  from: ExperimentLifecycleState,
  to: ExperimentLifecycleState,
  options?: { supportsPauseResume?: boolean },
): { ok: true; next: ExperimentLifecycleState } | { ok: false; reason: string } {
  if (
    (to === ExperimentLifecycleState.PAUSE_REQUESTED || to === ExperimentLifecycleState.PAUSED) &&
    options?.supportsPauseResume === false
  ) {
    return {
      ok: false,
      reason: 'Selected provider or strategy does not support pausing execution.',
    };
  }
  if (!ALLOWED_LIFECYCLE_TRANSITIONS[from].includes(to)) {
    return {
      ok: false,
      reason: `Transition from ${from} to ${to} is not permitted by the lifecycle state machine.`,
    };
  }
  return { ok: true, next: to };
}
