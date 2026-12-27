import { PolicyDocument } from '../types';

export const POLICY_DRAFTS_STORAGE_KEY = 'faultline.policyDrafts.v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface DraftLoadResult {
  drafts: PolicyDocument[];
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

export function loadLocalPolicyDrafts(
  storage: StorageLike | null = getBrowserStorage(),
): DraftLoadResult {
  if (!storage) {
    return {
      drafts: [],
      warning: 'Browser local storage is unavailable. Drafts will remain in memory for this session only.',
    };
  }

  try {
    const raw = storage.getItem(POLICY_DRAFTS_STORAGE_KEY);
    if (!raw) {
      return { drafts: [] };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return {
        drafts: [],
        warning: 'Corrupted local draft storage was detected and ignored.',
      };
    }
    const drafts = parsed.filter(
      (item): item is PolicyDocument =>
        item !== null &&
        typeof item === 'object' &&
        typeof (item as PolicyDocument).policyId === 'string' &&
        typeof (item as PolicyDocument).title === 'string' &&
        !(item as PolicyDocument).isImmutableTemplate,
    );
    return { drafts };
  } catch {
    return {
      drafts: [],
      warning: 'Unable to parse saved local drafts. Starting with an empty draft list.',
    };
  }
}

export function saveLocalPolicyDrafts(
  drafts: readonly PolicyDocument[],
  storage: StorageLike | null = getBrowserStorage(),
): { ok: boolean; error?: string } {
  if (!storage) {
    return {
      ok: false,
      error: 'Browser local storage is unavailable in this environment.',
    };
  }

  try {
    // Never persist bundled immutable templates as drafts.
    const clean = drafts.filter((draft) => !draft.isImmutableTemplate);
    storage.setItem(POLICY_DRAFTS_STORAGE_KEY, JSON.stringify(clean));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Unable to save drafts to browser local storage (storage may be full or restricted).',
    };
  }
}

export function upsertLocalDraft(
  drafts: readonly PolicyDocument[],
  policy: PolicyDocument,
): PolicyDocument[] {
  const sanitized: PolicyDocument = {
    ...policy,
    isImmutableTemplate: false,
    provenance: policy.provenance === 'imported_unverified' ? 'imported_unverified' : 'local_draft',
    updatedAtIso: new Date().toISOString(),
  };

  const exists = drafts.some((item) => item.policyId === sanitized.policyId);
  if (exists) {
    return drafts.map((item) => (item.policyId === sanitized.policyId ? sanitized : item));
  }
  return [...drafts, sanitized];
}

export function deleteLocalDraft(
  drafts: readonly PolicyDocument[],
  policyId: string,
): PolicyDocument[] {
  return drafts.filter((item) => item.policyId !== policyId);
}
