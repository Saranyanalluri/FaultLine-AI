import { ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../utils';

export interface TooltipProps {
  content: string;
  children: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  disabled?: boolean;
  className?: string;
}

interface Coordinates {
  top: number;
  left: number;
  transform: string;
}

function computeCoordinates(rect: DOMRect, side: 'top' | 'right' | 'bottom' | 'left'): Coordinates {
  const offset = 8;
  switch (side) {
    case 'right':
      return {
        top: rect.top + rect.height / 2,
        left: rect.right + offset,
        transform: 'translateY(-50%)',
      };
    case 'left':
      return {
        top: rect.top + rect.height / 2,
        left: rect.left - offset,
        transform: 'translate(-100%, -50%)',
      };
    case 'bottom':
      return {
        top: rect.bottom + offset,
        left: rect.left + rect.width / 2,
        transform: 'translateX(-50%)',
      };
    case 'top':
      return {
        top: rect.top - offset,
        left: rect.left + rect.width / 2,
        transform: 'translate(-50%, -100%)',
      };
  }
}

export function Tooltip({
  content,
  children,
  side = 'right',
  disabled = false,
  className,
}: TooltipProps) {
  const id = useId();
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<Coordinates | null>(null);

  const updatePosition = useCallback(() => {
    const node = triggerRef.current;
    if (!node) {
      return;
    }
    setCoords(computeCoordinates(node.getBoundingClientRect(), side));
  }, [side]);

  const show = () => {
    updatePosition();
    setOpen(true);
  };

  const hide = () => {
    setOpen(false);
  };

  useEffect(() => {
    if (!open) {
      return;
    }
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open, updatePosition]);

  if (disabled) {
    return <>{children}</>;
  }

  return (
    <span
      ref={triggerRef}
      className={cn('inline-flex', className)}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      aria-describedby={open ? id : undefined}
    >
      {children}
      {open &&
        coords &&
        createPortal(
          <span
            id={id}
            role="tooltip"
            style={{
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              transform: coords.transform,
            }}
            className="pointer-events-none fixed z-50 whitespace-nowrap rounded-[6px] border border-[#343E4F] bg-[#171C26] px-2.5 py-1.5 text-xs font-medium text-[#F1F5F9]"
          >
            {content}
          </span>,
          document.body,
        )}
    </span>
  );
}
