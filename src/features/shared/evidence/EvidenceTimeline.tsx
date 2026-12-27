import { CheckCircle2, CircleSlash, Clock, XCircle } from 'lucide-react';
import { Card, StatusBadge } from '../../../components/ui';
import { TimelineStageRecord } from '../../../types';
import { SemanticTone } from '../../../utils';

export interface EvidenceTimelineProps {
  stages: readonly TimelineStageRecord[];
}

function getStageMeta(status: TimelineStageRecord['status']): {
  tone: SemanticTone;
  label: string;
  icon: typeof CheckCircle2;
} {
  switch (status) {
    case 'completed':
      return { tone: 'verified', label: 'Completed', icon: CheckCircle2 };
    case 'failed':
      return { tone: 'failure', label: 'Failed', icon: XCircle };
    case 'pending':
      return { tone: 'info', label: 'Pending', icon: Clock };
    default:
      return { tone: 'neutral', label: 'Unavailable', icon: CircleSlash };
  }
}

export function EvidenceTimeline({ stages }: EvidenceTimelineProps) {
  return (
    <Card padding="md" className="space-y-4">
      <div className="space-y-1">
        <h3 className="font-display text-base font-semibold text-[#F1F5F9]">
          Execution & Evidence Timeline
        </h3>
        <p className="text-xs text-[#94A3B8]">
          Displays only recorded stage timestamps. Missing timestamps are preserved as — and never
          estimated or fabricated.
        </p>
      </div>

      <ol className="space-y-2.5">
        {stages.map((stage, index) => {
          const meta = getStageMeta(stage.status);
          const Icon = meta.icon;
          return (
            <li
              key={stage.stageId}
              className="flex flex-col gap-2 rounded-[6px] border border-[#252C38] bg-[#090B10] px-3.5 py-3 sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="flex items-start gap-3 min-w-0">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[#252C38] bg-[#11151D] font-mono text-[10px] text-[#94A3B8] tabular-nums">
                  {index + 1}
                </span>
                <div className="min-w-0 space-y-1">
                  <div className="text-sm font-medium text-[#F1F5F9]">{stage.label}</div>
                  <p className="text-xs text-[#94A3B8] leading-relaxed">{stage.detail}</p>
                </div>
              </div>
              <div className="flex flex-col items-start gap-1.5 sm:items-end shrink-0">
                <StatusBadge
                  tone={meta.tone}
                  label={meta.label}
                  icon={<Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                />
                <span className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                  {stage.timestampIso ?? '—'}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
