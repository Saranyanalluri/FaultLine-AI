export enum FormalVerdict {
  ELIGIBLE = 'ELIGIBLE',
  NOT_ELIGIBLE = 'NOT_ELIGIBLE',
  UNDETERMINABLE = 'UNDETERMINABLE',
  CONTRADICTORY = 'CONTRADICTORY',
}

export enum NonVerdictOutcome {
  SOLVER_TIMEOUT = 'SOLVER_TIMEOUT',
  SOLVER_UNKNOWN = 'SOLVER_UNKNOWN',
  MALFORMED_MODEL_RESPONSE = 'MALFORMED_MODEL_RESPONSE',
  EXECUTION_ERROR = 'EXECUTION_ERROR',
}

export enum DataProvenance {
  BACKEND_VERIFIED = 'BACKEND_VERIFIED',
  DEMO_FIXTURE = 'DEMO_FIXTURE',
  UNAVAILABLE = 'UNAVAILABLE',
  PENDING = 'PENDING',
  FAILED = 'FAILED',
}

export enum BackendConnectionStatus {
  NOT_CONNECTED = 'NOT_CONNECTED',
  CONNECTING = 'CONNECTING',
  CONNECTED = 'CONNECTED',
  ERROR = 'ERROR',
}

export enum WorkspaceMode {
  FRONTEND_PREVIEW = 'FRONTEND_PREVIEW',
  DEMO_FIXTURES = 'DEMO_FIXTURES',
  LIVE_BACKEND = 'LIVE_BACKEND',
}

export enum NavigationGroupId {
  OVERVIEW = 'OVERVIEW',
  DISCOVERY = 'DISCOVERY',
  ANALYSIS = 'ANALYSIS',
  SYSTEM = 'SYSTEM',
}

export type IconName =
  | 'layout-dashboard'
  | 'file-code-2'
  | 'flask-conical'
  | 'bug'
  | 'shield-check'
  | 'swords'
  | 'minimize-2'
  | 'wrench'
  | 'git-compare-arrows'
  | 'scale'
  | 'database'
  | 'settings';

export interface NavigationItem {
  id: string;
  label: string;
  path: string;
  group: NavigationGroupId;
  groupLabel: string;
  description: string;
  plannedPhase: string;
  icon: IconName;
  keywords: readonly string[];
}

export interface NavigationGroup {
  id: NavigationGroupId;
  label: string;
  items: readonly NavigationItem[];
}

export interface UserPreferences {
  sidebarCollapsed: boolean;
  reducedMotionOverride: boolean;
  apiBaseUrlDraft: string;
}

export type DataLoadState = 'loading' | 'empty' | 'unavailable' | 'failed' | 'verified';

export interface BackendHealthResponse {
  status: 'ok' | 'degraded';
  z3Available: boolean;
  ollamaAvailable: boolean;
  checkedAtIso: string;
  schemaVersion?: string;
}

export type ApiClientErrorCode =
  | 'BACKEND_UNAVAILABLE'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'CANCELLED'
  | 'HTTP_ERROR'
  | 'INVALID_RESPONSE'
  | 'SCHEMA_MISMATCH';

export interface ApiClientError {
  code: ApiClientErrorCode;
  message: string;
  statusCode?: number;
  requestId?: string;
  path?: string;
}

export type ApiResult<T> =
  | {
      ok: true;
      data: T;
      provenance: DataProvenance.BACKEND_VERIFIED;
    }
  | {
      ok: false;
      error: ApiClientError;
      provenance: DataProvenance.UNAVAILABLE | DataProvenance.FAILED;
    };

export interface ModuleCapability {
  id: string;
  title: string;
  detail: string;
}
