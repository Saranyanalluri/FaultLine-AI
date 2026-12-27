import { Loader2 } from 'lucide-react';
import { cn } from '../../utils';

export interface LoadingStateProps {
  label?: string;
  description?: string;
  className?: string;
}

export function LoadingState({
  label = 'Loading data',
  description,
  className,
}: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex items-center gap-3 rounded-[8px] border border-[#252C38] bg-[#11151D] px-4 py-4 text-sm text-[#94A3B8]',
        className,
      )}
    >
      <Loader2
        className="h-4 w-4 shrink-0 animate-spin text-[#8B5CF6] motion-reduce:animate-none"
        aria-hidden="true"
      />
      <div className="space-y-0.5">
        <p className="font-medium text-[#F1F5F9]">{label}</p>
        {description && <p className="text-xs text-[#94A3B8]">{description}</p>}
      </div>
    </div>
  );
}
