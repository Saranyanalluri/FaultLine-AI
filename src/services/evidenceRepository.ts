import { DEMO_EVIDENCE_RECORDS } from '../fixtures';
import {
  DataLoadState,
  DataProvenance,
  FailureEvidenceRecord,
  WorkspaceMode,
} from '../types';
import { createApiClient } from './apiClient';

export interface LoadFailureListParams {
  workspaceMode: WorkspaceMode;
  apiBaseUrl: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export interface LoadFailureListResult {
  status: 'found' | 'unavailable';
  loadState: DataLoadState;
  provenance: DataProvenance;
  records: readonly FailureEvidenceRecord[];
  message?: string;
}

export interface ResolveEvidenceParams {
  workspaceMode: WorkspaceMode;
  caseId: string | null;
  apiBaseUrl: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export interface ResolveEvidenceResult {
  status: 'found' | 'not_found' | 'unavailable';
  loadState: DataLoadState;
  provenance: DataProvenance;
  record: FailureEvidenceRecord | null;
  records: readonly FailureEvidenceRecord[];
  message?: string;
}

/**
 * Centralized evidence repository for Failure Explorer and Proof Inspector.
 *
 * Strictly separates Frontend Preview, Demonstration Fixtures, and Live Backend.
 * Never silently substitutes another case when an explicit caseId is not found,
 * and never falls back to DEMO_FIXTURE records on backend failure.
 */
export async function loadFailureEvidenceList(
  params: LoadFailureListParams,
): Promise<LoadFailureListResult> {
  if (params.workspaceMode === WorkspaceMode.DEMO_FIXTURES) {
    return {
      status: 'found',
      loadState: DEMO_EVIDENCE_RECORDS.length === 0 ? 'empty' : 'verified',
      provenance: DataProvenance.DEMO_FIXTURE,
      records: DEMO_EVIDENCE_RECORDS,
    };
  }

  if (params.workspaceMode === WorkspaceMode.FRONTEND_PREVIEW) {
    return {
      status: 'unavailable',
      loadState: 'unavailable',
      provenance: DataProvenance.UNAVAILABLE,
      records: [],
      message:
        'No backend experiment is connected. Evidence records remain unavailable until a FastAPI backend responds or Demonstration Mode is explicitly enabled.',
    };
  }

  const client = createApiClient(params.apiBaseUrl, { fetchImpl: params.fetchImpl });
  const res = await client.listFailures({ signal: params.signal });
  if (!res.ok) {
    return {
      status: 'unavailable',
      loadState: res.provenance === DataProvenance.FAILED ? 'failed' : 'unavailable',
      provenance: res.provenance,
      records: [],
      message: res.error.message,
    };
  }

  return {
    status: 'found',
    loadState: res.data.length === 0 ? 'empty' : 'verified',
    provenance: res.provenance,
    records: res.data,
  };
}

export async function resolveEvidenceByCaseId(
  params: ResolveEvidenceParams,
): Promise<ResolveEvidenceResult> {
  const listResult = await loadFailureEvidenceList({
    workspaceMode: params.workspaceMode,
    apiBaseUrl: params.apiBaseUrl,
    signal: params.signal,
    fetchImpl: params.fetchImpl,
  });

  if (listResult.status === 'unavailable') {
    return {
      status: 'unavailable',
      loadState: listResult.loadState,
      provenance: listResult.provenance,
      record: null,
      records: [],
      message: listResult.message,
    };
  }

  const trimmedId = params.caseId?.trim() ?? '';
  if (!trimmedId) {
    return {
      status: listResult.records.length > 0 ? 'found' : 'not_found',
      loadState: listResult.records.length > 0 ? 'verified' : 'empty',
      provenance: listResult.provenance,
      record: listResult.records[0] ?? null,
      records: listResult.records,
      message: listResult.records.length === 0 ? 'No evidence records are available.' : undefined,
    };
  }

  const match = listResult.records.find((item) => item.caseId === trimmedId) ?? null;
  if (match) {
    return {
      status: 'found',
      loadState: 'verified',
      provenance: listResult.provenance,
      record: match,
      records: listResult.records,
    };
  }

  // If connected to live backend, also probe canonical single-case lookup endpoint.
  if (params.workspaceMode === WorkspaceMode.LIVE_BACKEND) {
    const client = createApiClient(params.apiBaseUrl, { fetchImpl: params.fetchImpl });
    const direct = await client.getFailure(trimmedId, { signal: params.signal });
    if (direct.ok) {
      return {
        status: 'found',
        loadState: 'verified',
        provenance: direct.provenance,
        record: direct.data,
        records: listResult.records,
      };
    }
    if (direct.provenance === DataProvenance.FAILED && direct.error.statusCode !== 404) {
      return {
        status: 'unavailable',
        loadState: 'failed',
        provenance: direct.provenance,
        record: null,
        records: listResult.records,
        message: direct.error.message,
      };
    }
  }

  return {
    status: 'not_found',
    loadState: 'empty',
    provenance: listResult.provenance,
    record: null,
    records: listResult.records,
    message: `Case "${trimmedId}" was not found in the active ${
      params.workspaceMode === WorkspaceMode.DEMO_FIXTURES
        ? 'demonstration fixture set'
        : 'backend dataset'
    }.`,
  };
}
