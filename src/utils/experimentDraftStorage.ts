import { ExperimentConfig } from '../types';
import { StorageLike } from './policyDraftStorage';

export const EXPERIMENT_DRAFTS_STORAGE_KEY = 'faultline.experimentDrafts.v1';

export interface ExperimentDraftLoadResult {
  drafts: ExperimentConfig[];
  warning?: string;
}

function getBrowserStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadLocalExperimentDrafts(
  storage: StorageLike | null = getBrowserStorage(),
): ExperimentDraftLoadResult {
  if (!storage) {
    return {
      drafts: [],
      warning:
        'Browser local storage is unavailable. Experiment configurations will remain in memory for this session only.',
    };
  }

  try {
    const raw = storage.getItem(EXPERIMENT_DRAFTS_STORAGE_KEY);
    if (!raw) {
      return { drafts: [] };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return {
        drafts: [],
        warning: 'Corrupted local experiment draft storage was detected and ignored.',
      };
    }
    const drafts = parsed.filter(
      (item): item is ExperimentConfig =>
        item !== null &&
        typeof item === 'object' &&
        typeof (item as ExperimentConfig).localDraftId === 'string' &&
        typeof (item as ExperimentConfig).name === 'string' &&
        (item as ExperimentConfig).provenance !== 'demo_fixture' &&
        (item as ExperimentConfig).provenance !== 'backend_verified',
    );
    return { drafts };
  } catch {
    return {
      drafts: [],
      warning: 'Unable to parse saved experiment drafts. Starting with an empty draft list.',
    };
  }
}

export function saveLocalExperimentDrafts(
  drafts: readonly ExperimentConfig[],
  storage: StorageLike | null = getBrowserStorage(),
): { ok: boolean; error?: string } {
  if (!storage) {
    return {
      ok: false,
      error: 'Browser local storage is unavailable in this environment.',
    };
  }

  try {
    // Never persist demonstration fixtures or backend-verified records as local drafts.
    const sanitized = drafts
      .filter((draft) => draft.provenance !== 'demo_fixture' && draft.provenance !== 'backend_verified')
      .map((draft) => ({
        ...draft,
        backendExperimentId: null,
      }));
    storage.setItem(EXPERIMENT_DRAFTS_STORAGE_KEY, JSON.stringify(sanitized));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Unable to save experiment drafts to browser local storage.',
    };
  }
}

export function upsertExperimentDraft(
  drafts: readonly ExperimentConfig[],
  config: ExperimentConfig,
): ExperimentConfig[] {
  const sanitized: ExperimentConfig = {
    ...config,
    backendExperimentId: null,
    provenance: config.provenance === 'imported_unverified' ? 'imported_unverified' : 'local_draft',
    updatedAtIso: new Date().toISOString(),
  };

  const exists = drafts.some((item) => item.localDraftId === sanitized.localDraftId);
  if (exists) {
    return drafts.map((item) =>
      item.localDraftId === sanitized.localDraftId ? sanitized : item,
    );
  }
  return [...drafts, sanitized];
}

export function renameExperimentDraft(
  drafts: readonly ExperimentConfig[],
  localDraftId: string,
  newName: string,
): ExperimentConfig[] {
  const trimmed = newName.trim();
  if (!trimmed) {
    return [...drafts];
  }
  return drafts.map((item) =>
    item.localDraftId === localDraftId
      ? { ...item, name: trimmed, updatedAtIso: new Date().toISOString() }
      : item,
  );
}

export function deleteExperimentDraft(
  drafts: readonly ExperimentConfig[],
  localDraftId: string,
): ExperimentConfig[] {
  return drafts.filter((item) => item.localDraftId !== localDraftId);
}
