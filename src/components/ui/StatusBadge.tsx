import { ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CircleSlash,
  Info,
  Minus,
  Scale,
  XCircle,
} from 'lucide-react';
import { cn, SemanticTone } from '../../utils';

export interface StatusBadgeProps {
  tone?: SemanticTone;
  label: string;
  icon?: ReactNode;
  mono?: boolean;
  className?: string;
}

const toneStyles: Record<SemanticTone, string> = {
  neutral: 'text-[#94A3B8] border-[#252C38] bg-[#11151D]',
  verified: 'text-[#34D399] border-[#1F4A3D] bg-[#0D1E19]',
  failure: 'text-[#F87171] border-[#4E2328] bg-[#1E1214]',
  uncertainty: 'text-[#FBBF24] border-[#4D3B18] bg-[#1D180F]',
  info: 'text-[#60A5FA] border-[#1E3A5F] bg-[#101A27]',
  accent: 'text-[#C4B5FD] border-[#43306E] bg-[#181428]',
};

function getDefaultIcon(tone: SemanticTone): ReactNode {
  switch (tone) {
    case 'verified':
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'failure':
      return <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'uncertainty':
      return <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'info':
      return <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'accent':
      return <Scale className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'neutral':
      return <CircleSlash className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    default:
      return <Minus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

/**
 * Semantic status indicator. Always renders an explicit icon AND text label
 * so state is never communicated by color alone.
 */
export function StatusBadge({
  tone = 'neutral',
  label,
  icon,
  mono = false,
  className,
}: StatusBadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 text-xs font-medium whitespace-nowrap shrink-0',
        mono && 'font-mono tracking-tight',
        toneStyles[tone],
        className,
      )}
    >
      {icon ?? getDefaultIcon(tone)}
      <span>{label}</span>
    </span>
  );
}
