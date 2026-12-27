import { Loader2, PlugZap, Unplug, AlertTriangle } from 'lucide-react';
import { BackendConnectionStatus } from '../../types';
import { BACKEND_STATUS_LABEL, cn } from '../../utils';

export interface BackendConnectionIndicatorProps {
  status: BackendConnectionStatus;
  compact?: boolean;
  className?: string;
}

const statusStyles: Record<BackendConnectionStatus, string> = {
  [BackendConnectionStatus.NOT_CONNECTED]:
    'border-[#252C38] bg-[#171C26] text-[#94A3B8]',
  [BackendConnectionStatus.CONNECTING]:
    'border-[#1E3A5F] bg-[#101A27] text-[#60A5FA]',
  [BackendConnectionStatus.CONNECTED]:
    'border-[#1F4A3D] bg-[#0D1E19] text-[#34D399]',
  [BackendConnectionStatus.ERROR]:
    'border-[#4D3B18] bg-[#1D180F] text-[#FBBF24]',
};

function StatusIcon({ status }: { status: BackendConnectionStatus }) {
  switch (status) {
    case BackendConnectionStatus.CONNECTED:
      return <PlugZap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case BackendConnectionStatus.CONNECTING:
      return (
        <Loader2
          className="h-3.5 w-3.5 shrink-0 animate-spin motion-reduce:animate-none"
          aria-hidden="true"
        />
      );
    case BackendConnectionStatus.ERROR:
      return <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case BackendConnectionStatus.NOT_CONNECTED:
      return <Unplug className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

export function BackendConnectionIndicator({
  status,
  compact = false,
  className,
}: BackendConnectionIndicatorProps) {
  const label = BACKEND_STATUS_LABEL[status];

  return (
    <span
      role="status"
      aria-live="polite"
      title={label}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-[6px] border px-2.5 h-8 text-xs font-medium whitespace-nowrap shrink-0',
        statusStyles[status],
        className,
      )}
    >
      <StatusIcon status={status} />
      <span className={cn(compact && 'hidden sm:inline')}>{label}</span>
    </span>
  );
}
