import { ReactNode } from 'react';
import { cn } from '../../utils';

export interface PageHeaderProps {
  title: string;
  description: string;
  sectionLabel?: string;
  metadata?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  description,
  sectionLabel,
  metadata,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        'flex flex-col gap-4 pb-6 border-b border-[#252C38] lg:flex-row lg:items-end lg:justify-between',
        className,
      )}
    >
      <div className="min-w-0 max-w-3xl space-y-2">
        {(sectionLabel || metadata) && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A3B8]">
            {sectionLabel && <span className="font-mono text-[#94A3B8]">{sectionLabel}</span>}
            {sectionLabel && metadata && <span aria-hidden="true">·</span>}
            {metadata}
          </div>
        )}
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#F1F5F9]">
          {title}
        </h1>
        <p className="text-sm sm:text-[15px] text-[#94A3B8] leading-relaxed">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </header>
  );
}
