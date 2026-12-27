import { forwardRef, SelectHTMLAttributes, useId } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../utils';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  options: readonly SelectOption[];
  helperText?: string;
  error?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, options, helperText, error, id: providedId, className, ...rest },
  ref,
) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const helperId = `${id}-helper`;
  const errorId = `${id}-error`;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-[#F1F5F9]">
        {label}
      </label>
      <div className="relative">
        <select
          ref={ref}
          id={id}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : helperText ? helperId : undefined}
          className={cn(
            'w-full appearance-none rounded-[6px] border bg-[#090B10] px-3 pr-9 h-9 text-sm text-[#F1F5F9] transition-colors disabled:opacity-50 disabled:cursor-not-allowed',
            error
              ? 'border-[#F87171]'
              : 'border-[#252C38] hover:border-[#343E4F] focus:border-[#8B5CF6]',
            className,
          )}
          {...rest}
        >
          {options.map((option) => (
            <option
              key={option.value}
              value={option.value}
              disabled={option.disabled}
              className="bg-[#11151D] text-[#F1F5F9]"
            >
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#94A3B8]"
          aria-hidden="true"
        />
      </div>
      {error ? (
        <p id={errorId} className="text-xs text-[#F87171]">
          {error}
        </p>
      ) : helperText ? (
        <p id={helperId} className="text-xs text-[#94A3B8]">
          {helperText}
        </p>
      ) : null}
    </div>
  );
});
