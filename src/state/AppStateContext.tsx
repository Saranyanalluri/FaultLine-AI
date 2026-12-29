import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useLocalStorage } from '../hooks';
import {
  buildSystemCapabilities,
  buildUnavailableCommandCenterSummary,
  createApiClient,
  getDemoExperiments,
  loadCommandCenterData,
} from '../services';
import {
  BackendConnectionStatus,
  BackendHealthResponse,
  CommandCenterLoadState,
  CommandCenterSummary,
  ExperimentMetadata,
  SystemCapabilityItem,
  UserPreferences,
  WorkspaceMode,
} from '../types';

const PREFERENCES_STORAGE_KEY = 'faultline.preferences.v1';

const DEFAULT_PREFERENCES: UserPreferences = {
  sidebarCollapsed: false,
  reducedMotionOverride: false,
  apiBaseUrlDraft: '',
};

interface AppStateContextValue {
  preferences: UserPreferences;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;
  setReducedMotionOverride: (enabled: boolean) => void;
  setApiBaseUrlDraft: (url: string) => void;
  resetPreferences: () => void;
  backendStatus: BackendConnectionStatus;
  workspaceMode: WorkspaceMode;
  lastConnectionMessage: string;
  checkBackendConnection: (apiBaseUrlOverride?: string) => Promise<boolean>;
  enterDemoMode: () => void;
  exitDemoMode: () => void;
  enterLiveBackendMode: () => boolean;
  exitLiveBackendMode: () => void;
  experiments: readonly ExperimentMetadata[];
  selectedExperimentId: string | null;
  selectExperiment: (experimentId: string | null) => void;
  commandCenterSummary: CommandCenterSummary;
  commandCenterLoadState: CommandCenterLoadState;
  commandCenterError: string | null;
  refreshCommandCenter: () => Promise<'preview_unavailable' | 'demo_reloaded' | 'backend_loaded' | 'backend_error'>;
  systemCapabilities: readonly SystemCapabilityItem[];
  selectedFailureFixtureId: string | null;
  setSelectedFailureFixtureId: (caseId: string | null) => void;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useLocalStorage<UserPreferences>(
    PREFERENCES_STORAGE_KEY,
    DEFAULT_PREFERENCES,
  );
  const [backendStatus, setBackendStatus] = useState<BackendConnectionStatus>(
    BackendConnectionStatus.NOT_CONNECTED,
  );
  const [lastHealth, setLastHealth] = useState<BackendHealthResponse | null>(null);
  const [lastConnectionMessage, setLastConnectionMessage] = useState<string>(
    'No FastAPI backend endpoint is connected. Operating in frontend preview mode.',
  );

  // Workspace mode is intentionally NOT persisted so new sessions always start
  // in honest Frontend Preview rather than silently showing demonstration data.
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(
    WorkspaceMode.FRONTEND_PREVIEW,
  );
  const [experiments, setExperiments] = useState<readonly ExperimentMetadata[]>([]);
  const [selectedExperimentId, setSelectedExperimentId] = useState<string | null>(null);
  const [commandCenterSummary, setCommandCenterSummary] = useState<CommandCenterSummary>(() =>
    buildUnavailableCommandCenterSummary(),
  );
  const [commandCenterLoadState, setCommandCenterLoadState] =
    useState<CommandCenterLoadState>('ready');
  const [commandCenterError, setCommandCenterError] = useState<string | null>(null);
  const [selectedFailureFixtureId, setSelectedFailureFixtureId] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.dataset.reducedMotion = preferences.reducedMotionOverride
      ? 'true'
      : 'false';
  }, [preferences.reducedMotionOverride]);

  // Synchronize Command Center data whenever workspace mode or experiment selection changes.
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    setCommandCenterLoadState('loading');
    setCommandCenterError(null);

    void loadCommandCenterData({
      workspaceMode,
      experimentId: selectedExperimentId,
      apiBaseUrl: preferences.apiBaseUrlDraft,
      signal: controller.signal,
    }).then((response) => {
      if (cancelled || controller.signal.aborted) {
        return;
      }
      setExperiments(response.experiments);
      setCommandCenterSummary(response.summary);
      if (response.errorMessage) {
        setCommandCenterError(response.errorMessage);
        setCommandCenterLoadState('error');
      } else {
        setCommandCenterLoadState('ready');
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [workspaceMode, selectedExperimentId, preferences.apiBaseUrlDraft]);

  const setSidebarCollapsed = useCallback(
    (collapsed: boolean) => {
      setPreferences((prev) => ({ ...prev, sidebarCollapsed: collapsed }));
    },
    [setPreferences],
  );

  const toggleSidebar = useCallback(() => {
    setPreferences((prev) => ({ ...prev, sidebarCollapsed: !prev.sidebarCollapsed }));
  }, [setPreferences]);

  const setReducedMotionOverride = useCallback(
    (enabled: boolean) => {
      setPreferences((prev) => ({ ...prev, reducedMotionOverride: enabled }));
    },
    [setPreferences],
  );

  const setApiBaseUrlDraft = useCallback(
    (url: string) => {
      setPreferences((prev) => ({ ...prev, apiBaseUrlDraft: url }));
      setBackendStatus(BackendConnectionStatus.NOT_CONNECTED);
      setLastHealth(null);
      setWorkspaceMode((current) =>
        current === WorkspaceMode.LIVE_BACKEND ? WorkspaceMode.FRONTEND_PREVIEW : current,
      );
      setLastConnectionMessage(
        url.trim()
          ? 'Endpoint URL saved locally. Backend connection has not been verified.'
          : 'No FastAPI backend endpoint is connected. Operating in frontend preview mode.',
      );
    },
    [setPreferences],
  );

  const resetPreferences = useCallback(() => {
    setPreferences(DEFAULT_PREFERENCES);
    setBackendStatus(BackendConnectionStatus.NOT_CONNECTED);
    setLastHealth(null);
    setWorkspaceMode(WorkspaceMode.FRONTEND_PREVIEW);
    setSelectedExperimentId(null);
    setSelectedFailureFixtureId(null);
    setLastConnectionMessage(
      'Preferences reset. Operating in frontend preview mode with no backend connected.',
    );
  }, [setPreferences]);

  const checkBackendConnection = useCallback(async (apiBaseUrlOverride?: string): Promise<boolean> => {
    const client = createApiClient(apiBaseUrlOverride ?? preferences.apiBaseUrlDraft);
    if (!client.isConfigured()) {
      setBackendStatus(BackendConnectionStatus.NOT_CONNECTED);
      setLastHealth(null);
      setLastConnectionMessage(
        'No backend URL configured. Add a FastAPI endpoint URL in System Settings when the backend is ready.',
      );
      return false;
    }

    setBackendStatus(BackendConnectionStatus.CONNECTING);
    const result = await client.checkHealth();
    if (result.ok) {
      setBackendStatus(BackendConnectionStatus.CONNECTED);
      setLastHealth(result.data);
      setLastConnectionMessage('Backend health endpoint responded successfully.');
      return true;
    }

    setBackendStatus(BackendConnectionStatus.ERROR);
    setLastHealth(null);
    setWorkspaceMode((current) =>
      current === WorkspaceMode.LIVE_BACKEND ? WorkspaceMode.FRONTEND_PREVIEW : current,
    );
    setLastConnectionMessage(result.error.message);
    return false;
  }, [preferences.apiBaseUrlDraft]);

  const enterDemoMode = useCallback(() => {
    const demoExperiments = getDemoExperiments();
    setWorkspaceMode(WorkspaceMode.DEMO_FIXTURES);
    setSelectedExperimentId(demoExperiments[0]?.id ?? null);
    setSelectedFailureFixtureId(null);
    setCommandCenterError(null);
  }, []);

  const exitDemoMode = useCallback(() => {
    setWorkspaceMode(
      backendStatus === BackendConnectionStatus.CONNECTED
        ? WorkspaceMode.LIVE_BACKEND
        : WorkspaceMode.FRONTEND_PREVIEW,
    );
    setSelectedExperimentId(null);
    setSelectedFailureFixtureId(null);
    setCommandCenterError(null);
  }, [backendStatus]);

  const enterLiveBackendMode = useCallback(() => {
    if (backendStatus !== BackendConnectionStatus.CONNECTED) {
      return false;
    }
    setWorkspaceMode(WorkspaceMode.LIVE_BACKEND);
    setSelectedExperimentId(null);
    setSelectedFailureFixtureId(null);
    setCommandCenterError(null);
    return true;
  }, [backendStatus]);

  const exitLiveBackendMode = useCallback(() => {
    setWorkspaceMode(WorkspaceMode.FRONTEND_PREVIEW);
    setSelectedExperimentId(null);
    setSelectedFailureFixtureId(null);
    setCommandCenterError(null);
  }, []);

  const selectExperiment = useCallback((experimentId: string | null) => {
    setSelectedExperimentId(experimentId);
    setSelectedFailureFixtureId(null);
  }, []);

  const refreshCommandCenter = useCallback(async () => {
    if (workspaceMode === WorkspaceMode.FRONTEND_PREVIEW) {
      setCommandCenterSummary(buildUnavailableCommandCenterSummary());
      setExperiments([]);
      setCommandCenterLoadState('ready');
      setCommandCenterError(null);
      return 'preview_unavailable' as const;
    }

    setCommandCenterLoadState('loading');
    const response = await loadCommandCenterData({
      workspaceMode,
      experimentId: selectedExperimentId,
      apiBaseUrl: preferences.apiBaseUrlDraft,
    });
    setExperiments(response.experiments);
    setCommandCenterSummary(response.summary);
    if (response.errorMessage) {
      setCommandCenterError(response.errorMessage);
      setCommandCenterLoadState('error');
      return 'backend_error' as const;
    }

    setCommandCenterError(null);
    setCommandCenterLoadState('ready');
    return workspaceMode === WorkspaceMode.DEMO_FIXTURES
      ? ('demo_reloaded' as const)
      : ('backend_loaded' as const);
  }, [preferences.apiBaseUrlDraft, selectedExperimentId, workspaceMode]);

  const systemCapabilities = useMemo(
    () =>
      buildSystemCapabilities({
        backendStatus,
        z3Available: lastHealth?.z3Available,
        ollamaAvailable: lastHealth?.ollamaAvailable,
      }),
    [backendStatus, lastHealth],
  );

  const value = useMemo<AppStateContextValue>(
    () => ({
      preferences,
      setSidebarCollapsed,
      toggleSidebar,
      setReducedMotionOverride,
      setApiBaseUrlDraft,
      resetPreferences,
      backendStatus,
      workspaceMode,
      lastConnectionMessage,
      checkBackendConnection,
      enterDemoMode,
      exitDemoMode,
      enterLiveBackendMode,
      exitLiveBackendMode,
      experiments,
      selectedExperimentId,
      selectExperiment,
      commandCenterSummary,
      commandCenterLoadState,
      commandCenterError,
      refreshCommandCenter,
      systemCapabilities,
      selectedFailureFixtureId,
      setSelectedFailureFixtureId,
    }),
    [
      backendStatus,
      checkBackendConnection,
      commandCenterError,
      commandCenterLoadState,
      commandCenterSummary,
      enterDemoMode,
      enterLiveBackendMode,
      exitDemoMode,
      exitLiveBackendMode,
      experiments,
      lastConnectionMessage,
      preferences,
      refreshCommandCenter,
      resetPreferences,
      selectExperiment,
      selectedExperimentId,
      selectedFailureFixtureId,
      setApiBaseUrlDraft,
      setReducedMotionOverride,
      setSidebarCollapsed,
      systemCapabilities,
      toggleSidebar,
      workspaceMode,
    ],
  );

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error('useAppState must be used within an AppStateProvider.');
  }
  return ctx;
}
