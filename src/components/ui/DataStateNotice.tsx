import type { ReactNode } from 'react';
import { DataProvenance, type DataLoadState } from '../../types';
import { cn, DATA_LOAD_STATE_META, PROVENANCE_META } from '../../utils';
import { StatusBadge } from './StatusBadge';

export interface DataStateNoticeProps {
  loadState: DataLoadState;
  provenance?: DataProvenance;
  title?: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

/**
 * Standardized inline state banner for loading, empty, unavailable, failed,
 * and verified data states across FaultLine AI modules.
 */
export function DataStateNotice({
  loadState,
  provenance,
  title,
  description,
  action,
  className,
}: DataStateNoticeProps) {
  const meta = DATA_LOAD_STATE_META[loadState];
  const provMeta = provenance ? PROVENANCE_META[provenance] : null;
  const role = loadState === 'failed' ? 'alert' : 'status';

  return (
    <div
      role={role}
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 rounded-[8px] border px-4 py-3 text-xs',
        loadState === 'failed'
          ? 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FECACA]'
          : loadState === 'unavailable'
            ? 'border-[#F59E0B]/40 bg-[#F59E0B]/5 text-[#FDE68A]'
            : loadState === 'verified'
              ? 'border-[#22C55E]/30 bg-[#22C55E]/5 text-[#DCFCE7]'
              : 'border-[#252C38] bg-[#11151D] text-[#CBD5E1]',
        className,
      )}
    >
      <div className="space-y-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={meta.tone} label={title ?? meta.label} />
          {provMeta && <StatusBadge tone={provMeta.tone} label={provMeta.label} />}
        </div>
        <p className="leading-relaxed">{description}</p>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
