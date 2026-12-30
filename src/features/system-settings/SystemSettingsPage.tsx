import { FormEvent, useEffect, useState } from 'react';
import { FlaskConical, RotateCcw, Unplug } from 'lucide-react';
import {
  BackendConnectionIndicator,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Input,
  PageHeader,
  Select,
  StatusBadge,
  useToast,
} from '../../components/ui';
import { isValidBackendUrlDraft } from '../../services';
import { useAppState } from '../../state';
import { BackendConnectionStatus, WorkspaceMode } from '../../types';
import { WORKSPACE_MODE_LABEL } from '../../utils';
import { ExecutionDefaultsCard } from './components/ExecutionDefaultsCard';
import { LocalDataManagementCard } from './components/LocalDataManagementCard';
import { SystemDiagnosticsPanel } from './components/SystemDiagnosticsPanel';

export function SystemSettingsPage() {
  const {
    preferences,
    setSidebarCollapsed,
    setReducedMotionOverride,
    setApiBaseUrlDraft,
    resetPreferences,
    backendStatus,
    workspaceMode,
    enterDemoMode,
    exitDemoMode,
    enterLiveBackendMode,
    exitLiveBackendMode,
    lastConnectionMessage,
    checkBackendConnection,
    systemCapabilities,
  } = useAppState();
  const { pushToast } = useToast();

  const [urlDraft, setUrlDraft] = useState(preferences.apiBaseUrlDraft);
  const [urlError, setUrlError] = useState<string | undefined>(undefined);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [checkingBackend, setCheckingBackend] = useState(false);
  const [defaultsRefreshSignal, setDefaultsRefreshSignal] = useState(0);

  useEffect(() => {
    setUrlDraft(preferences.apiBaseUrlDraft);
  }, [preferences.apiBaseUrlDraft]);

  const handleSaveEndpoint = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isValidBackendUrlDraft(urlDraft)) {
      setUrlError('Enter a valid http:// or https:// URL, or leave blank for frontend preview.');
      return;
    }

    setUrlError(undefined);
    setApiBaseUrlDraft(urlDraft.trim());
    pushToast({
      title: urlDraft.trim() ? 'Backend URL saved locally' : 'Backend URL cleared',
      description: urlDraft.trim()
        ? 'No connection has been verified until you run a health check.'
        : 'Workspace remains in frontend preview mode.',
      tone: 'info',
    });
  };

  const handleProbeBackend = async () => {
    if (!isValidBackendUrlDraft(urlDraft)) {
      setUrlError('Enter a valid http:// or https:// URL before checking connectivity.');
      return;
    }
    setUrlError(undefined);
    if (urlDraft.trim() !== preferences.apiBaseUrlDraft) {
      setApiBaseUrlDraft(urlDraft.trim());
    }
    setCheckingBackend(true);
    try {
      const connected = await checkBackendConnection(urlDraft.trim());
      pushToast({
        title: connected ? 'Backend responded' : 'Backend not connected',
        description: connected
          ? 'Health endpoint returned a valid JSON object. Click "Use live backend" to load data from FastAPI.'
          : 'Unable to verify a live FastAPI backend. Remaining in frontend preview.',
        tone: connected ? 'verified' : 'uncertainty',
      });
    } finally {
      setCheckingBackend(false);
    }
  };

  const handleResetConfirm = () => {
    resetPreferences();
    setUrlDraft('');
    setUrlError(undefined);
    pushToast({
      title: 'Preferences reset',
      description: 'Sidebar, motion, and endpoint draft restored to defaults.',
      tone: 'neutral',
    });
  };

  const apiBaseUrlConfigured = Boolean(preferences.apiBaseUrlDraft.trim());

  return (
    <div className="space-y-6">
      <PageHeader
        sectionLabel="SYSTEM"
        metadata={
          <>
            <span>F8 Settings</span>
            <span aria-hidden="true">·</span>
            <span>No credentials stored in browser</span>
          </>
        }
        title="System Settings"
        description="Configure backend connectivity, non-secret model execution defaults, workspace mode, accessibility preferences, local storage data, and honest system diagnostics."
        actions={<BackendConnectionIndicator status={backendStatus} />}
      />

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-[#F1F5F9]">Session Workspace Mode</span>
              <StatusBadge
                tone={
                  workspaceMode === WorkspaceMode.DEMO_FIXTURES
                    ? 'uncertainty'
                    : workspaceMode === WorkspaceMode.LIVE_BACKEND
                      ? 'verified'
                      : 'neutral'
                }
                label={WORKSPACE_MODE_LABEL[workspaceMode]}
              />
            </div>
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              Session-only setting (never persisted to local storage). New sessions always start in
              honest Frontend Preview so synthetic fixtures are never mistaken for live results.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {workspaceMode === WorkspaceMode.LIVE_BACKEND ? (
              <Button variant="secondary" size="sm" onClick={exitLiveBackendMode}>
                Exit live backend
              </Button>
            ) : (
              backendStatus === BackendConnectionStatus.CONNECTED && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    if (enterLiveBackendMode()) {
                      pushToast({
                        title: 'Live backend mode active',
                        description:
                          'Modules now query the connected FastAPI service without automatic demo fallback.',
                        tone: 'verified',
                      });
                    }
                  }}
                >
                  Use live backend
                </Button>
              )
            )}
            {workspaceMode === WorkspaceMode.DEMO_FIXTURES ? (
              <Button variant="secondary" size="sm" onClick={exitDemoMode}>
                Exit demonstration mode
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={<FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={enterDemoMode}
              >
                Enter demonstration mode
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 items-stretch">
        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle>Interface &amp; Accessibility Preferences</CardTitle>
            <CardDescription>
              Changes persist in browser local storage across reloads.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex-1 space-y-5">
            <Select
              label="Sidebar layout"
              value={preferences.sidebarCollapsed ? 'collapsed' : 'expanded'}
              onChange={(event) => {
                const nextCollapsed = event.target.value === 'collapsed';
                setSidebarCollapsed(nextCollapsed);
                pushToast({
                  title: nextCollapsed ? 'Sidebar collapsed' : 'Sidebar expanded',
                  tone: 'neutral',
                });
              }}
              helperText="Controls the persistent desktop sidebar width."
              options={[
                { value: 'expanded', label: 'Expanded (256 px with labels)' },
                { value: 'collapsed', label: 'Collapsed (68 px icon rail with tooltips)' },
              ]}
            />

            <div className="flex items-start justify-between gap-4 rounded-[6px] border border-[#252C38] bg-[#090B10] p-4">
              <div className="space-y-1">
                <label
                  htmlFor="reduced-motion-toggle"
                  className="text-sm font-medium text-[#F1F5F9] cursor-pointer"
                >
                  Force reduced motion
                </label>
                <p className="text-xs text-[#94A3B8] leading-relaxed">
                  Disables transitions and spinner animation even if your operating system does not
                  request reduced motion.
                </p>
              </div>
              <input
                id="reduced-motion-toggle"
                type="checkbox"
                checked={preferences.reducedMotionOverride}
                onChange={(event) => {
                  setReducedMotionOverride(event.target.checked);
                  pushToast({
                    title: event.target.checked
                      ? 'Reduced motion enabled'
                      : 'Reduced motion override cleared',
                    tone: 'neutral',
                  });
                }}
                className="mt-1 h-4 w-4 shrink-0 accent-[#8B5CF6] cursor-pointer"
              />
            </div>
          </CardContent>
          <CardFooter>
            <span className="text-xs text-[#94A3B8]">
              Workspace mode: {WORKSPACE_MODE_LABEL[workspaceMode]}
            </span>
            <Button
              variant="danger"
              size="sm"
              leadingIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => setConfirmResetOpen(true)}
            >
              Reset preferences
            </Button>
          </CardFooter>
        </Card>

        <Card className="flex flex-col">
          <form onSubmit={handleSaveEndpoint} className="flex h-full flex-col">
            <CardHeader>
              <CardTitle>Future FastAPI Backend Endpoint</CardTitle>
              <CardDescription>
                Leave blank while working in frontend preview. When the Python, Z3, and Ollama
                service is ready, specify its local URL here.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex-1 space-y-4">
              <Input
                label="API base URL draft"
                mono
                value={urlDraft}
                onChange={(event) => {
                  setUrlDraft(event.target.value);
                  if (urlError) {
                    setUrlError(undefined);
                  }
                }}
                placeholder="http://127.0.0.1:8000"
                helperText="Only http:// or https:// base URLs are accepted. Saved only in your browser."
                error={urlError}
              />

              <div className="space-y-2 rounded-[6px] border border-[#252C38] bg-[#090B10] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#CBD5E1]">Current status</span>
                  <StatusBadge
                    tone={
                      backendStatus === BackendConnectionStatus.CONNECTED
                        ? 'verified'
                        : backendStatus === BackendConnectionStatus.ERROR
                          ? 'uncertainty'
                          : 'neutral'
                    }
                    label={
                      backendStatus === BackendConnectionStatus.CONNECTED
                        ? 'Connected'
                        : backendStatus === BackendConnectionStatus.ERROR
                          ? 'Unreachable'
                          : 'Not connected'
                    }
                  />
                </div>
                <p className="text-xs text-[#94A3B8] leading-relaxed">{lastConnectionMessage}</p>
              </div>
            </CardContent>
            <CardFooter>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={checkingBackend}
                leadingIcon={<Unplug className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => void handleProbeBackend()}
              >
                {checkingBackend ? 'Checking…' : 'Check connection'}
              </Button>
              <Button type="submit" variant="primary" size="sm">
                Save endpoint URL
              </Button>
            </CardFooter>
          </form>
        </Card>
      </div>

      <ExecutionDefaultsCard
        refreshSignal={defaultsRefreshSignal}
        onSaved={() =>
          pushToast({
            title: 'Execution defaults saved',
            description: 'Non-secret defaults saved locally for future backend runs.',
            tone: 'verified',
          })
        }
        onError={(message) =>
          pushToast({
            title: 'Unable to save defaults',
            description: message,
            tone: 'failure',
          })
        }
      />

      <SystemDiagnosticsPanel
        capabilities={systemCapabilities}
        onRecheckBackend={handleProbeBackend}
        checkingBackend={checkingBackend}
      />

      <LocalDataManagementCard
        sidebarCollapsed={preferences.sidebarCollapsed}
        reducedMotionOverride={preferences.reducedMotionOverride}
        apiBaseUrlConfigured={apiBaseUrlConfigured}
        onResetPreferences={handleResetConfirm}
        onClearedKey={(_key, label) => {
          setDefaultsRefreshSignal((count) => count + 1);
          pushToast({
            title: 'Local entry cleared',
            description: `${label} removed from browser storage.`,
            tone: 'neutral',
          });
        }}
        onExported={(filename) =>
          pushToast({
            title: 'Settings exported',
            description: `Saved credential-free settings metadata to ${filename}.`,
            tone: 'verified',
          })
        }
      />

      <ConfirmDialog
        open={confirmResetOpen}
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={handleResetConfirm}
        title="Reset local preferences?"
        description="This will restore the sidebar to expanded, clear the reduced motion override, and remove any saved backend endpoint URL draft from browser storage."
        confirmLabel="Reset preferences"
        destructive
      />
    </div>
  );
}
