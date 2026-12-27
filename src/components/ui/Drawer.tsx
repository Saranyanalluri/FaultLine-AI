import { ReactNode, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useEscapeKey, useFocusTrap } from '../../hooks';
import { cn } from '../../utils';
import { IconButton } from './IconButton';

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  side?: 'left' | 'right';
  children: ReactNode;
  className?: string;
}

export function Drawer({
  open,
  onClose,
  title,
  side = 'left',
  children,
  className,
}: DrawerProps) {
  const titleId = useId();
  const drawerRef = useRef<HTMLDivElement | null>(null);

  useEscapeKey(open, onClose);
  useFocusTrap(open, drawerRef);

  useEffect(() => {
    if (!open) {
      return;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  if (!open) {
    return null;
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex">
      <div
        className="fixed inset-0 bg-[#05070B]/80"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          'relative z-10 flex h-full w-full max-w-[300px] flex-col bg-[#11151D] text-[#F1F5F9]',
          side === 'left'
            ? 'mr-auto border-r border-[#252C38]'
            : 'ml-auto border-l border-[#252C38]',
          className,
        )}
      >
        <div className="flex h-14 items-center justify-between gap-2 border-b border-[#252C38] px-4 shrink-0">
          <h2 id={titleId} className="font-display text-sm font-semibold text-[#F1F5F9]">
            {title}
          </h2>
          <IconButton
            label="Close navigation drawer"
            size="sm"
            icon={<X className="h-4 w-4" aria-hidden="true" />}
            onClick={onClose}
          />
        </div>
        <div className="flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
