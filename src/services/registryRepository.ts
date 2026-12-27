import { DEMO_REGISTRY_RECORDS } from '../fixtures';
import {
  DataLoadState,
  DataProvenance,
  WorkspaceMode,
  type RegistryExperimentRecord,
} from '../types';
import { createApiClient } from './apiClient';

export interface LoadRegistryRecordsResult {
  status: 'ready' | 'unavailable';
  loadState: DataLoadState;
  records: readonly RegistryExperimentRecord[];
  provenance: DataProvenance;
  message?: string;
}

/**
 * Centralized repository for remote/demo Experiment Registry records.
 * Browser-local drafts are merged separately inside the UI with explicit
 * `local_draft` source badges so they never masquerade as backend runs.
 * Never fires requests in FRONTEND_PREVIEW and never falls back to demo data.
 */
export async function loadRegistryRecords(params: {
  workspaceMode: WorkspaceMode;
  apiBaseUrl: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<LoadRegistryRecordsResult> {
  if (params.workspaceMode === WorkspaceMode.DEMO_FIXTURES) {
    return {
      status: 'ready',
      loadState: DEMO_REGISTRY_RECORDS.length === 0 ? 'empty' : 'verified',
      records: DEMO_REGISTRY_RECORDS,
      provenance: DataProvenance.DEMO_FIXTURE,
    };
  }

  if (params.workspaceMode === WorkspaceMode.FRONTEND_PREVIEW) {
    return {
      status: 'unavailable',
      loadState: 'unavailable',
      records: [],
      provenance: DataProvenance.UNAVAILABLE,
      message:
        'No FastAPI backend is connected. Showing browser-local drafts only (if any).',
    };
  }

  const client = createApiClient(params.apiBaseUrl, { fetchImpl: params.fetchImpl });
  if (!client.isConfigured()) {
    return {
      status: 'unavailable',
      loadState: 'unavailable',
      records: [],
      provenance: DataProvenance.UNAVAILABLE,
      message:
        'No FastAPI backend is configured. Showing browser-local drafts only (if any).',
    };
  }

  const response = await client.listRegistryExperiments({ signal: params.signal });
  if (!response.ok) {
    return {
      status: 'unavailable',
      loadState: response.provenance === DataProvenance.FAILED ? 'failed' : 'unavailable',
      records: [],
      provenance: response.provenance,
      message: response.error.message,
    };
  }

  return {
    status: 'ready',
    loadState: response.data.length === 0 ? 'empty' : 'verified',
    records: response.data,
    provenance: response.provenance,
  };
}
