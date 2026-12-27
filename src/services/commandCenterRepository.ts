import {
  DEMO_COMMAND_CENTER_SUMMARIES,
  DEMO_EXPERIMENTS,
  HANDCRAFTED_REASONING_SPOTLIGHT,
} from '../fixtures';
import {
  ApiResult,
  BackendConnectionStatus,
  CommandCenterSummary,
  DataLoadState,
  DataProvenance,
  ExperimentMetadata,
  MetricDatum,
  ReasoningSpotlightExample,
  SystemCapabilityItem,
  WorkspaceMode,
} from '../types';
import { createApiClient } from './apiClient';

const DEFAULT_SIGNATURE_DEFINITION =
  'Distinct tuple of (policy clause ID, primary failure category, formal verdict, model verdict).';

export function buildUnavailableMetrics(): readonly MetricDatum[] {
  return [
    {
      id: 'cases_evaluated',
      label: 'Cases Evaluated',
      value: null,
      unit: 'cases',
      decimals: 0,
      numerator: null,
      denominator: null,
      secondaryLabel: 'Successfully scored',
      secondaryValue: null,
      definition:
        'Number of cases with recorded evaluation attempts. Successfully scored cases are shown separately when available.',
      provenance: DataProvenance.UNAVAILABLE,
      experimentId: null,
    },
    {
      id: 'reasoning_break_rate',
      label: 'Reasoning Break Rate',
      value: null,
      unit: '%',
      decimals: 1,
      numerator: null,
      denominator: null,
      denominatorLabel: 'scored cases',
      definition: 'Incorrect verdicts divided by successfully scored cases.',
      provenance: DataProvenance.UNAVAILABLE,
      experimentId: null,
    },
    {
      id: 'false_certainty_rate',
      label: 'False Certainty Rate',
      value: null,
      unit: '%',
      decimals: 1,
      numerator: null,
      denominator: null,
      denominatorLabel: 'scored undeterminable cases',
      definition:
        'Definite eligibility or ineligibility answers on formally undeterminable cases, divided by scored undeterminable cases.',
      provenance: DataProvenance.UNAVAILABLE,
      experimentId: null,
    },
    {
      id: 'unique_failure_signatures',
      label: 'Unique Failure Signatures',
      value: null,
      unit: 'signatures',
      decimals: 0,
      numerator: null,
      denominator: null,
      definition: `Number of distinct failure signatures under the documented rule: ${DEFAULT_SIGNATURE_DEFINITION}`,
      provenance: DataProvenance.UNAVAILABLE,
      experimentId: null,
    },
    {
      id: 'correction_success_rate',
      label: 'Correction Success Rate',
      value: null,
      unit: '%',
      decimals: 1,
      numerator: null,
      denominator: null,
      denominatorLabel: 'correction attempts',
      definition: 'Successfully corrected failures divided by correction attempts.',
      provenance: DataProvenance.UNAVAILABLE,
      experimentId: null,
    },
    {
      id: 'transfer_improvement',
      label: 'Transfer Improvement',
      value: null,
      unit: 'pp',
      decimals: 1,
      numerator: null,
      denominator: null,
      denominatorLabel: 'held-out cases',
      definition:
        'Held-out accuracy after general corrective guidance minus held-out baseline accuracy, expressed in percentage points (pp).',
      provenance: DataProvenance.UNAVAILABLE,
      experimentId: null,
      signed: true,
    },
  ];
}

export function buildUnavailableCommandCenterSummary(
  notice = 'No backend experiment is connected. Metrics and charts remain unavailable until a FastAPI backend responds or Demonstration Mode is explicitly enabled.',
): CommandCenterSummary {
  return {
    experiment: null,
    provenance: DataProvenance.UNAVAILABLE,
    dataOriginNotice: notice,
    signatureDefinition: DEFAULT_SIGNATURE_DEFINITION,
    metrics: buildUnavailableMetrics(),
    failureDistribution: null,
    verdictPerformance: null,
    discoveryComparison: null,
    correctionTransfer: null,
    recentFailures: [],
  };
}

export function buildSystemCapabilities(args: {
  backendStatus: BackendConnectionStatus;
  z3Available?: boolean;
  ollamaAvailable?: boolean;
}): readonly SystemCapabilityItem[] {
  const connected = args.backendStatus === BackendConnectionStatus.CONNECTED;
  return [
    {
      id: 'frontend_runtime',
      label: 'Frontend runtime',
      status: 'available',
      detail: 'React + TypeScript laboratory shell is running locally in the browser.',
    },
    {
      id: 'fastapi_backend',
      label: 'FastAPI backend',
      status:
        args.backendStatus === BackendConnectionStatus.CONNECTED
          ? 'available'
          : args.backendStatus === BackendConnectionStatus.ERROR
            ? 'unavailable'
            : 'disconnected',
      detail: connected
        ? 'Health endpoint responded.'
        : 'Not connected. Configure an endpoint URL in System Settings when the Python service is available.',
    },
    {
      id: 'z3_engine',
      label: 'Z3 verification engine',
      status: connected && args.z3Available ? 'available' : connected ? 'unavailable' : 'unverified',
      detail: connected
        ? args.z3Available
          ? 'Reported available by backend health check.'
          : 'Backend reported Z3 is unavailable.'
        : 'Unverified until reported by a connected FastAPI backend.',
    },
    {
      id: 'model_provider',
      label: 'Model provider',
      status: connected && args.ollamaAvailable ? 'available' : connected ? 'unavailable' : 'unverified',
      detail: connected
        ? args.ollamaAvailable
          ? 'Reported available by backend health check.'
          : 'Backend reported Ollama provider is unavailable.'
        : 'Unverified until reported by a connected FastAPI backend.',
    },
    {
      id: 'experiment_storage',
      label: 'Experiment storage',
      status: connected ? 'unverified' : 'unavailable',
      detail: connected
        ? 'Backend storage probe not yet implemented.'
        : 'No experiment database or registry backend is connected.',
    },
    {
      id: 'dataset_availability',
      label: 'Dataset availability',
      status: 'unavailable',
      detail: 'No live scholarship policy or evaluation dataset has been loaded from a backend.',
    },
  ];
}

export function getReasoningSpotlightExample(): ReasoningSpotlightExample {
  return HANDCRAFTED_REASONING_SPOTLIGHT;
}

export function getDemoExperiments(): readonly ExperimentMetadata[] {
  return DEMO_EXPERIMENTS;
}

export function getDemoSummaryByExperimentId(experimentId: string): CommandCenterSummary | null {
  return DEMO_COMMAND_CENTER_SUMMARIES[experimentId] ?? null;
}

export interface LoadCommandCenterParams {
  workspaceMode: WorkspaceMode;
  experimentId: string | null;
  apiBaseUrl: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export interface LoadCommandCenterResponse {
  experiments: readonly ExperimentMetadata[];
  summary: CommandCenterSummary;
  loadState: DataLoadState;
  errorMessage?: string;
}

/**
 * Centralized data repository for the Command Center.
 * Strictly separates Frontend Preview, Demonstration Fixtures, and Live Backend.
 * Never mixes demonstration fixtures with backend records and never auto-switches
 * to demonstration mode when the backend is unavailable or fails.
 */
export async function loadCommandCenterData(
  params: LoadCommandCenterParams,
): Promise<LoadCommandCenterResponse> {
  if (params.workspaceMode === WorkspaceMode.DEMO_FIXTURES) {
    const experiments = getDemoExperiments();
    const targetId = params.experimentId ?? experiments[0]?.id ?? '';
    const summary = getDemoSummaryByExperimentId(targetId) ?? buildUnavailableCommandCenterSummary();
    return {
      experiments,
      summary,
      loadState: experiments.length === 0 ? 'empty' : 'verified',
    };
  }

  if (params.workspaceMode === WorkspaceMode.FRONTEND_PREVIEW) {
    return {
      experiments: [],
      summary: buildUnavailableCommandCenterSummary(),
      loadState: 'unavailable',
    };
  }

  const client = createApiClient(params.apiBaseUrl, { fetchImpl: params.fetchImpl });
  const experimentsResult: ApiResult<ExperimentMetadata[]> = await client.listExperiments({
    signal: params.signal,
  });
  if (!experimentsResult.ok) {
    return {
      experiments: [],
      summary: buildUnavailableCommandCenterSummary(experimentsResult.error.message),
      loadState: experimentsResult.provenance === DataProvenance.FAILED ? 'failed' : 'unavailable',
      errorMessage: experimentsResult.error.message,
    };
  }

  const experiments = experimentsResult.data;
  const selected = params.experimentId ?? experiments[0]?.id ?? null;
  if (!selected) {
    return {
      experiments,
      summary: buildUnavailableCommandCenterSummary('Connected backend returned no experiments.'),
      loadState: 'empty',
    };
  }

  const summaryResult = await client.getCommandCenterSummary(selected, {
    signal: params.signal,
  });
  if (!summaryResult.ok) {
    return {
      experiments,
      summary: buildUnavailableCommandCenterSummary(summaryResult.error.message),
      loadState: summaryResult.provenance === DataProvenance.FAILED ? 'failed' : 'unavailable',
      errorMessage: summaryResult.error.message,
    };
  }

  return {
    experiments,
    summary: summaryResult.data,
    loadState: 'verified',
  };
}
