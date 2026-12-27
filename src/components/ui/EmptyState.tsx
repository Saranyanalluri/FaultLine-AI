import { ReactNode } from 'react';
import { cn } from '../../utils';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  meta?: string;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  meta,
  action,
  children,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-start gap-4 rounded-[8px] border border-dashed border-[#343E4F] bg-[#11151D] p-6 sm:p-8',
        className,
      )}
    >
      {icon && (
        <div className="flex h-10 w-10 items-center justify-center rounded-[6px] border border-[#252C38] bg-[#171C26] text-[#94A3B8]">
          {icon}
        </div>
      )}
      <div className="max-w-2xl space-y-2">
        {meta && <p className="font-mono text-xs text-[#94A3B8]">{meta}</p>}
        <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">{title}</h2>
        <p className="text-sm text-[#94A3B8] leading-relaxed">{description}</p>
      </div>
      {children}
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}
