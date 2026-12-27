import { ButtonHTMLAttributes, forwardRef, ReactNode } from 'react';
import { cn } from '../../utils';

export type IconButtonVariant = 'default' | 'subtle' | 'danger';
export type IconButtonSize = 'sm' | 'md' | 'lg';

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  icon: ReactNode;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
}

const variantStyles: Record<IconButtonVariant, string> = {
  default:
    'bg-transparent text-[#94A3B8] border border-transparent hover:text-[#F1F5F9] hover:bg-[#171C26] hover:border-[#252C38]',
  subtle:
    'bg-[#171C26] text-[#94A3B8] border border-[#252C38] hover:text-[#F1F5F9] hover:border-[#343E4F]',
  danger:
    'bg-transparent text-[#94A3B8] border border-transparent hover:text-[#F87171] hover:bg-[#2A1619]',
};

const sizeStyles: Record<IconButtonSize, string> = {
  sm: 'h-8 w-8',
  md: 'h-9 w-9',
  lg: 'h-10 w-10',
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, variant = 'default', size = 'md', type = 'button', className, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex items-center justify-center rounded-[6px] shrink-0 transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
        variantStyles[variant],
        sizeStyles[size],
        className,
      )}
      {...rest}
    >
      {icon}
    </button>
  );
});
