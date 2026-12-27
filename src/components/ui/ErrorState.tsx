import { ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';
import { cn } from '../../utils';

export interface ErrorStateProps {
  title: string;
  description: string;
  code?: string;
  action?: ReactNode;
  className?: string;
}

export function ErrorState({
  title,
  description,
  code,
  action,
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col gap-3 rounded-[8px] border border-[#4E2328] bg-[#1E1214] p-5 text-[#F1F5F9]',
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F87171]" aria-hidden="true" />
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-sm font-semibold text-[#F1F5F9]">{title}</h2>
            {code && (
              <span className="font-mono text-xs text-[#F87171]">{code}</span>
            )}
          </div>
          <p className="text-sm text-[#FCA5A5]/90 leading-relaxed">{description}</p>
        </div>
      </div>
      {action && <div className="pl-7">{action}</div>}
    </div>
  );
}
