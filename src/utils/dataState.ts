import { DataProvenance, type DataLoadState } from '../types';

export interface DataLoadStateMeta {
  label: string;
  tone: 'neutral' | 'verified' | 'failure' | 'uncertainty' | 'info';
  description: string;
}

export const DATA_LOAD_STATE_META: Record<DataLoadState, DataLoadStateMeta> = {
  loading: {
    label: 'Loading',
    tone: 'info',
    description: 'Request in progress. Previous results are not fabricated.',
  },
  empty: {
    label: 'Empty',
    tone: 'neutral',
    description: 'Source responded successfully with zero matching records.',
  },
  unavailable: {
    label: 'Unavailable',
    tone: 'uncertainty',
    description: 'No live backend source is connected or reachable in this session.',
  },
  failed: {
    label: 'Failed',
    tone: 'failure',
    description: 'Backend returned an error, malformed JSON, or schema mismatch.',
  },
  verified: {
    label: 'Verified',
    tone: 'verified',
    description: 'Payload validated against runtime contract checks.',
  },
};

export function deriveLoadStateFromFailure(
  provenance: DataProvenance.UNAVAILABLE | DataProvenance.FAILED,
): Extract<DataLoadState, 'unavailable' | 'failed'> {
  return provenance === DataProvenance.FAILED ? 'failed' : 'unavailable';
}

export function deriveLoadStateFromCollection(count: number): Extract<DataLoadState, 'empty' | 'verified'> {
  return count === 0 ? 'empty' : 'verified';
}
