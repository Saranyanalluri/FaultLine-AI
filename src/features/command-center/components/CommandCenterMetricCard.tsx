import { HelpCircle } from 'lucide-react';
import { StatusBadge, Tooltip } from '../../../components/ui';
import { CommandCenterLoadState, MetricDatum } from '../../../types';
import {
  cn,
  formatMetricValue,
  formatRatio,
  PROVENANCE_META,
} from '../../../utils';

export interface CommandCenterMetricCardProps {
  metric: MetricDatum;
  loadState: CommandCenterLoadState;
  errorMessage?: string | null;
}

export function CommandCenterMetricCard({
  metric,
  loadState,
  errorMessage,
}: CommandCenterMetricCardProps) {
  const provenanceMeta = PROVENANCE_META[metric.provenance];
  const isUnavailable = metric.value === null;
  const displayValue = formatMetricValue(metric.value, metric.decimals, metric.signed);
  const ratioText =
    metric.numerator !== null && metric.denominator !== null
      ? formatRatio(metric.numerator, metric.denominator)
      : null;

  return (
    <article
      className="flex flex-col justify-between gap-2.5 rounded-[8px] border border-[#252C38] bg-[#11151D] p-4"
      aria-label={metric.label}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <h3 className="text-xs font-medium text-[#CBD5E1] leading-snug">{metric.label}</h3>
          <Tooltip content={metric.definition} side="top">
            <button
              type="button"
              aria-label={`Definition of ${metric.label}: ${metric.definition}`}
              className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[#8294AD] hover:text-[#F1F5F9] cursor-pointer"
            >
              <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </Tooltip>
        </div>
        <StatusBadge
          tone={loadState === 'error' ? 'failure' : provenanceMeta.tone}
          label={loadState === 'error' ? 'Error' : provenanceMeta.label}
          className="text-[10px] px-1.5 py-0"
        />
      </div>

      {loadState === 'loading' ? (
        <div className="py-1.5 space-y-2" role="status" aria-live="polite">
          <div className="h-7 w-20 rounded-[4px] bg-[#171C26]" />
          <span className="sr-only">Loading {metric.label}</span>
        </div>
      ) : loadState === 'error' ? (
        <div className="space-y-1">
          <p className="font-mono text-2xl font-semibold text-[#F87171]">—</p>
          <p className="text-[11px] text-[#F87171] leading-snug">
            {errorMessage ?? 'Unable to retrieve metric.'}
          </p>
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="flex items-baseline gap-1.5">
            <span
              className={cn(
                'font-mono text-2xl font-semibold tabular-nums tracking-tight',
                isUnavailable ? 'text-[#8294AD]' : 'text-[#F1F5F9]',
              )}
            >
              {displayValue}
            </span>
            {!isUnavailable && (
              <span className="font-mono text-xs text-[#94A3B8]">{metric.unit}</span>
            )}
          </div>

          <div className="min-h-[18px] text-[11px] text-[#94A3B8] font-mono tabular-nums leading-snug">
            {isUnavailable ? (
              <span className="font-sans text-[#8294AD]">Unavailable — no data loaded</span>
            ) : ratioText ? (
              <span>
                {ratioText}
                {metric.denominatorLabel ? ` ${metric.denominatorLabel}` : ''}
              </span>
            ) : metric.secondaryLabel && metric.secondaryValue !== undefined ? (
              <span>
                {metric.secondaryLabel}: {formatMetricValue(metric.secondaryValue, 0)}
              </span>
            ) : metric.denominator !== null && metric.denominatorLabel ? (
              <span>n = {metric.denominator} {metric.denominatorLabel}</span>
            ) : (
              <span className="font-sans text-[#94A3B8]">
                {metric.experimentId ? `Fixture: ${metric.experimentId}` : 'No denominator'}
              </span>
            )}
          </div>
        </div>
      )}

      {metric.experimentId && loadState === 'ready' && (
        <p className="border-t border-[#252C38] pt-2 font-mono text-[10px] text-[#8294AD] truncate">
          {metric.experimentId}
        </p>
      )}
    </article>
  );
}
