import {
  DEMO_ADAPTIVE_COMPARISONS,
  DEMO_MINIMIZATION_RECORDS,
} from '../fixtures';
import {
  AdaptiveComparisonRecord,
  DataLoadState,
  DataProvenance,
  FailureMinimizationRecord,
  WorkspaceMode,
} from '../types';
import { createApiClient } from './apiClient';

export interface LoadAdaptiveResult {
  status: 'found' | 'unavailable';
  loadState: DataLoadState;
  provenance: DataProvenance;
  records: readonly AdaptiveComparisonRecord[];
  message?: string;
}

export async function loadAdaptiveComparisons(args: {
  workspaceMode: WorkspaceMode;
  apiBaseUrl: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<LoadAdaptiveResult> {
  if (args.workspaceMode === WorkspaceMode.DEMO_FIXTURES) {
    return {
      status: 'found',
      loadState: DEMO_ADAPTIVE_COMPARISONS.length === 0 ? 'empty' : 'verified',
      provenance: DataProvenance.DEMO_FIXTURE,
      records: DEMO_ADAPTIVE_COMPARISONS,
    };
  }

  if (args.workspaceMode === WorkspaceMode.FRONTEND_PREVIEW) {
    return {
      status: 'unavailable',
      loadState: 'unavailable',
      provenance: DataProvenance.UNAVAILABLE,
      records: [],
      message:
        'No backend adaptive search engine is connected. Comparisons remain unavailable until a FastAPI backend responds or Demonstration Mode is explicitly enabled.',
    };
  }

  const client = createApiClient(args.apiBaseUrl, { fetchImpl: args.fetchImpl });
  const res = await client.listAdaptiveComparisons({ signal: args.signal });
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

export interface ResolveMinimizationResult {
  status: 'found' | 'not_found' | 'unavailable';
  loadState: DataLoadState;
  provenance: DataProvenance;
  record: FailureMinimizationRecord | null;
  records: readonly FailureMinimizationRecord[];
  message?: string;
}

export async function resolveMinimizationByCaseId(args: {
  workspaceMode: WorkspaceMode;
  caseId: string | null;
  apiBaseUrl: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<ResolveMinimizationResult> {
  if (args.workspaceMode === WorkspaceMode.FRONTEND_PREVIEW) {
    return {
      status: 'unavailable',
      loadState: 'unavailable',
      provenance: DataProvenance.UNAVAILABLE,
      record: null,
      records: [],
      message:
        'No delta-debugging minimization backend is connected. Runs remain unavailable until a FastAPI backend responds or Demonstration Mode is explicitly enabled.',
    };
  }

  let records: readonly FailureMinimizationRecord[] = [];
  let provenance: DataProvenance = DataProvenance.DEMO_FIXTURE;

  if (args.workspaceMode === WorkspaceMode.DEMO_FIXTURES) {
    records = DEMO_MINIMIZATION_RECORDS;
    provenance = DataProvenance.DEMO_FIXTURE;
  } else {
    const client = createApiClient(args.apiBaseUrl, { fetchImpl: args.fetchImpl });
    const res = await client.listMinimizationRuns({ signal: args.signal });
    if (!res.ok) {
      return {
        status: 'unavailable',
        loadState: res.provenance === DataProvenance.FAILED ? 'failed' : 'unavailable',
        provenance: res.provenance,
        record: null,
        records: [],
        message: res.error.message,
      };
    }
    records = res.data;
    provenance = res.provenance;
  }

  const trimmed = args.caseId?.trim() ?? '';
  if (!trimmed) {
    return {
      status: records.length > 0 ? 'found' : 'not_found',
      loadState: records.length > 0 ? 'verified' : 'empty',
      provenance,
      record: records[0] ?? null,
      records,
      message: records.length === 0 ? 'No minimization runs recorded yet.' : undefined,
    };
  }

  const match =
    records.find((r) => r.sourceCaseId === trimmed || r.minimizationId === trimmed) ?? null;
  if (match) {
    return {
      status: 'found',
      loadState: 'verified',
      provenance,
      record: match,
      records,
    };
  }

  if (args.workspaceMode === WorkspaceMode.LIVE_BACKEND) {
    const client = createApiClient(args.apiBaseUrl, { fetchImpl: args.fetchImpl });
    const direct = await client.getMinimizationRun(trimmed, { signal: args.signal });
    if (direct.ok) {
      return {
        status: 'found',
        loadState: 'verified',
        provenance: direct.provenance,
        record: direct.data,
        records,
      };
    }
    if (direct.provenance === DataProvenance.FAILED && direct.error.statusCode !== 404) {
      return {
        status: 'unavailable',
        loadState: 'failed',
        provenance: direct.provenance,
        record: null,
        records,
        message: direct.error.message,
      };
    }
  }

  return {
    status: 'not_found',
    loadState: 'empty',
    provenance,
    record: null,
    records,
    message: `No minimization run found for case "${trimmed}". No substitute case was silently loaded.`,
  };
}
