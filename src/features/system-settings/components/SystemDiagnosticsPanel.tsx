import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  StatusBadge,
} from '../../../components/ui';
import type { SystemCapabilityItem, SystemCapabilityStatus } from '../../../types';
import { probeLocalStorageAvailability } from '../../../utils';

export interface SystemDiagnosticsPanelProps {
  capabilities: readonly SystemCapabilityItem[];
  onRecheckBackend: () => Promise<void>;
  checkingBackend: boolean;
}

const STATUS_META: Record<
  SystemCapabilityStatus,
  { label: string; tone: 'verified' | 'failure' | 'uncertainty' | 'neutral' }
> = {
  available: { label: 'Available', tone: 'verified' },
  disconnected: { label: 'Disconnected', tone: 'neutral' },
  unavailable: { label: 'Unavailable', tone: 'failure' },
  unverified: { label: 'Unverified', tone: 'uncertainty' },
};

export function SystemDiagnosticsPanel({
  capabilities,
  onRecheckBackend,
  checkingBackend,
}: SystemDiagnosticsPanelProps) {
  const [storageProbe, setStorageProbe] = useState(() => probeLocalStorageAvailability());

  const handleRefresh = () => {
    setStorageProbe(probeLocalStorageAvailability());
    void onRecheckBackend();
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle>System Diagnostics</CardTitle>
            <CardDescription>
              Honest availability across frontend runtime, FastAPI backend, Z3 solver, model
              provider, experiment storage, browser localStorage, and local hardware inspection.
            </CardDescription>
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={checkingBackend}
            leadingIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={handleRefresh}
          >
            {checkingBackend ? 'Checking…' : 'Re-run checks'}
          </Button>
        </div>
      </CardHeader>

      <CardContent>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {capabilities.map((cap) => {
            const meta = STATUS_META[cap.status];
            return (
              <div
                key={cap.id}
                className="space-y-2 rounded-[6px] border border-[#252C38] bg-[#090B10] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium text-[#F1F5F9]">{cap.label}</span>
                  <StatusBadge tone={meta.tone} label={meta.label} />
                </div>
                <p className="text-xs text-[#94A3B8] leading-relaxed">{cap.detail}</p>
              </div>
            );
          })}

          <div className="space-y-2 rounded-[6px] border border-[#252C38] bg-[#090B10] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-[#F1F5F9]">Browser Local Storage</span>
              <StatusBadge
                tone={storageProbe.available ? 'verified' : 'failure'}
                label={storageProbe.available ? 'Available' : 'Unavailable'}
              />
            </div>
            <p className="text-xs text-[#94A3B8] leading-relaxed">{storageProbe.detail}</p>
          </div>

          <div className="space-y-2 rounded-[6px] border border-[#252C38] bg-[#090B10] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-[#F1F5F9]">
                Hardware / Local Binary Detection
              </span>
              <StatusBadge tone="failure" label="Unavailable" />
            </div>
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              Web browsers cannot reliably detect host CPU/GPU memory, VRAM, or locally installed
              Z3/Ollama binaries. Hardware capacity is reported only by the future FastAPI backend.
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
