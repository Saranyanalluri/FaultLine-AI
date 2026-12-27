import { useState } from 'react';
import { Download, RefreshCw, Trash2 } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  CodeBlock,
  ConfirmDialog,
  Dialog,
  StatusBadge,
} from '../../../components/ui';
import {
  EXECUTION_DEFAULTS_STORAGE_KEY,
  type LocalStorageInventoryItem,
} from '../../../types';
import {
  EXPERIMENT_DRAFTS_STORAGE_KEY,
  inspectLocalStorageInventory,
  loadExecutionDefaults,
  POLICY_DRAFTS_STORAGE_KEY,
  PREFERENCES_STORAGE_KEY_CONST,
  serializeSettingsExport,
} from '../../../utils';

export interface LocalDataManagementCardProps {
  sidebarCollapsed: boolean;
  reducedMotionOverride: boolean;
  apiBaseUrlConfigured: boolean;
  onResetPreferences: () => void;
  onClearedKey: (key: string, label: string) => void;
  onExported?: (filename: string) => void;
}

function formatBytes(bytes: number | null): string {
  if (bytes === null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function LocalDataManagementCard({
  sidebarCollapsed,
  reducedMotionOverride,
  apiBaseUrlConfigured,
  onResetPreferences,
  onClearedKey,
  onExported,
}: LocalDataManagementCardProps) {
  const [inventory, setInventory] = useState<LocalStorageInventoryItem[]>(() =>
    inspectLocalStorageInventory(),
  );
  const [pendingClear, setPendingClear] = useState<LocalStorageInventoryItem | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  const refreshInventory = () => {
    setInventory(inspectLocalStorageInventory());
  };

  const handleConfirmClear = () => {
    if (!pendingClear) return;
    const target = pendingClear;
    setPendingClear(null);

    if (target.key === PREFERENCES_STORAGE_KEY_CONST) {
      onResetPreferences();
    } else {
      try {
        window.localStorage.removeItem(target.key);
      } catch {
        // Ignore storage errors; refresh will reflect honest state.
      }
      onClearedKey(target.key, target.label);
    }
    refreshInventory();
  };

  const exportPayload = exportOpen
    ? serializeSettingsExport({
        executionDefaults: loadExecutionDefaults(),
        sidebarCollapsed,
        reducedMotionOverride,
        apiBaseUrlConfigured,
      })
    : '';

  const exportFilename = 'faultline-settings-metadata.json';

  const handleDownloadExport = () => {
    const blob = new Blob([exportPayload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = exportFilename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    onExported?.(exportFilename);
  };

  const isKnownClearable = (key: string) =>
    key === PREFERENCES_STORAGE_KEY_CONST ||
    key === EXECUTION_DEFAULTS_STORAGE_KEY ||
    key === POLICY_DRAFTS_STORAGE_KEY ||
    key === EXPERIMENT_DRAFTS_STORAGE_KEY;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle>Local Data Management</CardTitle>
            <CardDescription>
              Inspect browser-local storage entries managed by FaultLine AI. Each entry stores only
              non-secret UI preferences, execution defaults, or draft specifications.
            </CardDescription>
          </div>
          <Button
            variant="secondary"
            size="sm"
            leadingIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={refreshInventory}
          >
            Refresh
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {inventory.map((item) => (
          <div
            key={item.key}
            className="flex flex-col gap-3 rounded-[6px] border border-[#252C38] bg-[#090B10] p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-[#F1F5F9]">{item.label}</span>
                <StatusBadge
                  tone={item.present ? 'info' : 'neutral'}
                  label={item.present ? 'Stored' : 'Empty'}
                />
                <StatusBadge tone="verified" label="No credentials" />
              </div>
              <p className="text-xs text-[#94A3B8] leading-relaxed">{item.description}</p>
              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#CBD5E1]">
                <span>{item.key}</span>
                <span>Size: {formatBytes(item.bytes)}</span>
                {item.recordCount !== null && <span>Records: {item.recordCount}</span>}
              </div>
            </div>

            {isKnownClearable(item.key) && (
              <Button
                variant="danger"
                size="sm"
                disabled={!item.present}
                leadingIcon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => setPendingClear(item)}
              >
                Clear
              </Button>
            )}
          </div>
        ))}
      </CardContent>

      <CardFooter>
        <span className="text-xs text-[#94A3B8]">
          Settings export omits raw backend URLs and all credential fields.
        </span>
        <Button
          variant="secondary"
          size="sm"
          leadingIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={() => setExportOpen(true)}
        >
          Export settings JSON
        </Button>
      </CardFooter>

      <ConfirmDialog
        open={Boolean(pendingClear)}
        onCancel={() => setPendingClear(null)}
        onConfirm={handleConfirmClear}
        title={`Clear ${pendingClear?.label ?? 'local data'}?`}
        description={`This removes "${pendingClear?.key ?? ''}" from browser local storage. Other stored items and demonstration fixtures will remain unaffected.`}
        confirmLabel="Clear entry"
        destructive
      />

      <Dialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title="Export Settings Metadata (JSON)"
        description="Credential-free JSON snapshot of execution defaults and non-secret interface preferences. Only whether a backend URL is configured is included."
        size="lg"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setExportOpen(false)}>
              Close
            </Button>
            <Button
              variant="primary"
              size="sm"
              leadingIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={handleDownloadExport}
            >
              Download JSON
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="verified" label="Credentials excluded" />
            <span className="font-mono text-xs text-[#94A3B8]">{exportFilename}</span>
          </div>
          <CodeBlock title="Settings export preview" code={exportPayload} />
        </div>
      </Dialog>
    </Card>
  );
}
