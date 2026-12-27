import { DEMO_FAIRNESS_AUDITS } from '../fixtures';
import {
  DataLoadState,
  DataProvenance,
  WorkspaceMode,
  type FairnessAuditRunRecord,
} from '../types';
import { createApiClient } from './apiClient';

export interface LoadFairnessAuditsResult {
  status: 'ready' | 'unavailable';
  loadState: DataLoadState;
  audits: readonly FairnessAuditRunRecord[];
  provenance: DataProvenance;
  message?: string;
}

/**
 * Centralized repository separating live backend loading from explicit
 * Demonstration Mode fixtures. Never fires requests in FRONTEND_PREVIEW and
 * never falls back silently to demo data on failure.
 */
export async function loadFairnessAudits(params: {
  workspaceMode: WorkspaceMode;
  apiBaseUrl: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<LoadFairnessAuditsResult> {
  if (params.workspaceMode === WorkspaceMode.DEMO_FIXTURES) {
    return {
      status: 'ready',
      loadState: DEMO_FAIRNESS_AUDITS.length === 0 ? 'empty' : 'verified',
      audits: DEMO_FAIRNESS_AUDITS,
      provenance: DataProvenance.DEMO_FIXTURE,
    };
  }

  if (params.workspaceMode === WorkspaceMode.FRONTEND_PREVIEW) {
    return {
      status: 'unavailable',
      loadState: 'unavailable',
      audits: [],
      provenance: DataProvenance.UNAVAILABLE,
      message:
        'No FastAPI backend is connected. Counterfactual fairness audits remain unavailable in frontend preview mode.',
    };
  }

  const client = createApiClient(params.apiBaseUrl, { fetchImpl: params.fetchImpl });
  if (!client.isConfigured()) {
    return {
      status: 'unavailable',
      loadState: 'unavailable',
      audits: [],
      provenance: DataProvenance.UNAVAILABLE,
      message:
        'No FastAPI backend is configured. Counterfactual fairness audits remain unavailable.',
    };
  }

  const response = await client.listFairnessAudits({ signal: params.signal });
  if (!response.ok) {
    return {
      status: 'unavailable',
      loadState: response.provenance === DataProvenance.FAILED ? 'failed' : 'unavailable',
      audits: [],
      provenance: response.provenance,
      message: response.error.message,
    };
  }

  return {
    status: 'ready',
    loadState: response.data.length === 0 ? 'empty' : 'verified',
    audits: response.data,
    provenance: response.provenance,
  };
}
