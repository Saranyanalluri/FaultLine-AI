import { forwardRef, InputHTMLAttributes, TextareaHTMLAttributes, useId } from 'react';
import { cn } from '../../utils';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  helperText?: string;
  error?: string;
  mono?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, helperText, error, mono = false, id: providedId, className, ...rest },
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
      <input
        ref={ref}
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : helperText ? helperId : undefined}
        className={cn(
          'w-full h-9 rounded-[6px] border bg-[#090B10] px-3 text-sm text-[#F1F5F9] placeholder:text-[#8294AD] transition-colors disabled:opacity-50 disabled:cursor-not-allowed',
          mono && 'font-mono text-xs',
          error
            ? 'border-[#F87171]'
            : 'border-[#252C38] hover:border-[#343E4F] focus:border-[#8B5CF6]',
          className,
        )}
        {...rest}
      />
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

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  helperText?: string;
  error?: string;
  mono?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, helperText, error, mono = false, id: providedId, className, ...rest },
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
      <textarea
        ref={ref}
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : helperText ? helperId : undefined}
        className={cn(
          'w-full min-h-[96px] rounded-[6px] border bg-[#090B10] p-3 text-sm text-[#F1F5F9] placeholder:text-[#8294AD] transition-colors disabled:opacity-50 disabled:cursor-not-allowed',
          mono && 'font-mono text-xs leading-relaxed',
          error
            ? 'border-[#F87171]'
            : 'border-[#252C38] hover:border-[#343E4F] focus:border-[#8B5CF6]',
          className,
        )}
        {...rest}
      />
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
