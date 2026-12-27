import { DEMO_CORRECTION_RUNS, DEMO_TRANSFER_RUNS } from '../fixtures';
import {
  CorrectionRunRecord,
  DataLoadState,
  DataProvenance,
  TransferRunRecord,
  WorkspaceMode,
} from '../types';
import { createApiClient } from './apiClient';

export interface LoadCorrectionRunsResult {
  status: 'ready' | 'unavailable';
  loadState: DataLoadState;
  runs: readonly CorrectionRunRecord[];
  provenance: DataProvenance;
  message?: string;
}

export interface LoadTransferRunsResult {
  status: 'ready' | 'unavailable';
  loadState: DataLoadState;
  runs: readonly TransferRunRecord[];
  provenance: DataProvenance;
  message?: string;
}

/**
 * Centralized repository separating live backend loading from explicit
 * Demonstration Mode fixtures. Never fires requests in FRONTEND_PREVIEW and
 * never falls back silently to demo data on failure.
 */
export async function loadCorrectionRuns(params: {
  workspaceMode: WorkspaceMode;
  apiBaseUrl: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<LoadCorrectionRunsResult> {
  if (params.workspaceMode === WorkspaceMode.DEMO_FIXTURES) {
    return {
      status: 'ready',
      loadState: DEMO_CORRECTION_RUNS.length === 0 ? 'empty' : 'verified',
      runs: DEMO_CORRECTION_RUNS,
      provenance: DataProvenance.DEMO_FIXTURE,
    };
  }

  if (params.workspaceMode === WorkspaceMode.FRONTEND_PREVIEW) {
    return {
      status: 'unavailable',
      loadState: 'unavailable',
      runs: [],
      provenance: DataProvenance.UNAVAILABLE,
      message:
        'No FastAPI backend is connected. Correction evaluation runs remain unavailable in frontend preview mode.',
    };
  }

  const client = createApiClient(params.apiBaseUrl, { fetchImpl: params.fetchImpl });
  if (!client.isConfigured()) {
    return {
      status: 'unavailable',
      loadState: 'unavailable',
      runs: [],
      provenance: DataProvenance.UNAVAILABLE,
      message:
        'No FastAPI backend is configured. Correction evaluation runs remain unavailable.',
    };
  }

  const response = await client.listCorrectionRuns({ signal: params.signal });
  if (!response.ok) {
    return {
      status: 'unavailable',
      loadState: response.provenance === DataProvenance.FAILED ? 'failed' : 'unavailable',
      runs: [],
      provenance: response.provenance,
      message: response.error.message,
    };
  }

  return {
    status: 'ready',
    loadState: response.data.length === 0 ? 'empty' : 'verified',
    runs: response.data,
    provenance: response.provenance,
  };
}

export async function loadTransferRuns(params: {
  workspaceMode: WorkspaceMode;
  apiBaseUrl: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<LoadTransferRunsResult> {
  if (params.workspaceMode === WorkspaceMode.DEMO_FIXTURES) {
    return {
      status: 'ready',
      loadState: DEMO_TRANSFER_RUNS.length === 0 ? 'empty' : 'verified',
      runs: DEMO_TRANSFER_RUNS,
      provenance: DataProvenance.DEMO_FIXTURE,
    };
  }

  if (params.workspaceMode === WorkspaceMode.FRONTEND_PREVIEW) {
    return {
      status: 'unavailable',
      loadState: 'unavailable',
      runs: [],
      provenance: DataProvenance.UNAVAILABLE,
      message:
        'No FastAPI backend is connected. Held-out transfer evaluations remain unavailable in frontend preview mode.',
    };
  }

  const client = createApiClient(params.apiBaseUrl, { fetchImpl: params.fetchImpl });
  if (!client.isConfigured()) {
    return {
      status: 'unavailable',
      loadState: 'unavailable',
      runs: [],
      provenance: DataProvenance.UNAVAILABLE,
      message:
        'No FastAPI backend is configured. Held-out transfer evaluations remain unavailable.',
    };
  }

  const response = await client.listTransferRuns({ signal: params.signal });
  if (!response.ok) {
    return {
      status: 'unavailable',
      loadState: response.provenance === DataProvenance.FAILED ? 'failed' : 'unavailable',
      runs: [],
      provenance: response.provenance,
      message: response.error.message,
    };
  }

  return {
    status: 'ready',
    loadState: response.data.length === 0 ? 'empty' : 'verified',
    runs: response.data,
    provenance: response.provenance,
  };
}
