import { cn } from '../../utils';

export interface BrandMarkProps {
  className?: string;
  size?: number;
  title?: string;
}

/**
 * Geometric brand mark combining a fracture/fault line, logical decision branch,
 * and enclosed verification frame. Legible from 16px to large displays.
 */
export function BrandMark({ className, size = 28, title = 'FaultLine AI' }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('shrink-0', className)}
      role="img"
      aria-label={title}
    >
      <rect
        x="2"
        y="2"
        width="28"
        height="28"
        rx="6"
        fill="#11151D"
        stroke="#252C38"
        strokeWidth="1.5"
      />
      {/* Fault fracture line splitting logic space */}
      <path
        d="M17.5 4.5L13 14.5L19 17.5L14.5 27.5"
        stroke="#8B5CF6"
        strokeWidth="2.25"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
      {/* Left logical branch node */}
      <path
        d="M7 11.5H11.5"
        stroke="#F1F5F9"
        strokeWidth="1.75"
        strokeLinecap="square"
      />
      <circle cx="7" cy="11.5" r="2" fill="#F1F5F9" />
      {/* Right verified entailment branch */}
      <path
        d="M20.5 20.5H25"
        stroke="#34D399"
        strokeWidth="1.75"
        strokeLinecap="square"
      />
      <circle cx="25" cy="20.5" r="2" fill="#34D399" />
    </svg>
  );
}
