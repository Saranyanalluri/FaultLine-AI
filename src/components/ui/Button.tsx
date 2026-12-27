import { ButtonHTMLAttributes, forwardRef, ReactNode } from 'react';
import { cn } from '../../utils';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
}

const variantStyles: Record<ButtonVariant, string> = {
  primary:
    'bg-[#7C3AED] text-[#F8FAFC] border border-[#7C3AED] hover:bg-[#6D28D9] hover:border-[#6D28D9] active:bg-[#5B21B6]',
  secondary:
    'bg-[#171C26] text-[#F1F5F9] border border-[#252C38] hover:bg-[#1E2532] hover:border-[#343E4F]',
  ghost:
    'bg-transparent text-[#94A3B8] border border-transparent hover:text-[#F1F5F9] hover:bg-[#171C26]',
  danger:
    'bg-[#2A1619] text-[#F87171] border border-[#5B272E] hover:bg-[#3A1C20] hover:border-[#7A323B]',
};

const sizeStyles: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-9 px-4 text-sm gap-2',
  lg: 'h-10 px-5 text-sm gap-2',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    type = 'button',
    leadingIcon,
    trailingIcon,
    className,
    disabled,
    children,
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled}
      className={cn(
        'inline-flex items-center justify-center rounded-[6px] font-medium whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
        variantStyles[variant],
        sizeStyles[size],
        className,
      )}
      {...rest}
    >
      {leadingIcon && <span className="shrink-0 flex items-center">{leadingIcon}</span>}
      <span>{children}</span>
      {trailingIcon && <span className="shrink-0 flex items-center">{trailingIcon}</span>}
    </button>
  );
});
