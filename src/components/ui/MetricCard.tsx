import { DataProvenance } from '../../types';
import { cn, PROVENANCE_META } from '../../utils';
import { StatusBadge } from './StatusBadge';

export interface MetricCardProps {
  label: string;
  value: string | null;
  unit?: string;
  note?: string;
  provenance: DataProvenance;
  className?: string;
}

/**
 * Displays a quantitative metric together with its explicit provenance state.
 * When `value` is null, renders an explicit unavailable placeholder instead of
 * fabricating a number.
 */
export function MetricCard({
  label,
  value,
  unit,
  note,
  provenance,
  className,
}: MetricCardProps) {
  const provenanceMeta = PROVENANCE_META[provenance];

  return (
    <div
      className={cn(
        'flex flex-col justify-between gap-3 rounded-[8px] border border-[#252C38] bg-[#11151D] p-5',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-[#94A3B8]">{label}</p>
        <StatusBadge tone={provenanceMeta.tone} label={provenanceMeta.label} />
      </div>
      <div className="flex items-baseline gap-1.5">
        <span
          className={cn(
            'font-mono text-2xl font-semibold tabular-nums tracking-tight',
            value === null ? 'text-[#8294AD]' : 'text-[#F1F5F9]',
          )}
        >
          {value ?? '—'}
        </span>
        {unit && value !== null && (
          <span className="font-mono text-xs text-[#94A3B8]">{unit}</span>
        )}
      </div>
      {note && <p className="text-xs text-[#94A3B8] leading-relaxed">{note}</p>}
    </div>
  );
}
