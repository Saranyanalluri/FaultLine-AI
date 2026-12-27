import { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../utils';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  elevated?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const paddingStyles = {
  none: '',
  sm: 'p-4',
  md: 'p-5',
  lg: 'p-6',
};

export function Card({
  elevated = false,
  padding = 'md',
  className,
  ...rest
}: CardProps) {
  return (
    <div
      className={cn(
        'rounded-[8px] border border-[#252C38]',
        elevated ? 'bg-[#171C26]' : 'bg-[#11151D]',
        paddingStyles[padding],
        className,
      )}
      {...rest}
    />
  );
}

export function Panel({
  elevated = false,
  padding = 'md',
  className,
  ...rest
}: CardProps) {
  return (
    <section
      className={cn(
        'rounded-[8px] border border-[#252C38]',
        elevated ? 'bg-[#171C26]' : 'bg-[#11151D]',
        paddingStyles[padding],
        className,
      )}
      {...rest}
    />
  );
}

export function CardHeader({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <div className={cn('flex flex-col gap-1 pb-4 border-b border-[#252C38]', className)}>{children}</div>;
}

export function CardTitle({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <h2 className={cn('font-display text-base font-semibold text-[#F1F5F9] tracking-tight', className)}>
      {children}
    </h2>
  );
}

export function CardDescription({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <p className={cn('text-sm text-[#94A3B8] leading-relaxed', className)}>{children}</p>;
}

export function CardContent({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <div className={cn('pt-4', className)}>{children}</div>;
}

export function CardFooter({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'mt-4 pt-4 border-t border-[#252C38] flex flex-wrap items-center justify-between gap-3',
        className,
      )}
    >
      {children}
    </div>
  );
}
