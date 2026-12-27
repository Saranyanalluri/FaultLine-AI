import { createContext, ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { cn, SemanticTone } from '../../utils';
import { IconButton } from './IconButton';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone?: SemanticTone;
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const toastToneClass: Record<SemanticTone, string> = {
  neutral: 'border-[#343E4F] bg-[#171C26]',
  verified: 'border-[#1F4A3D] bg-[#0D1E19]',
  failure: 'border-[#4E2328] bg-[#1E1214]',
  uncertainty: 'border-[#4D3B18] bg-[#1D180F]',
  info: 'border-[#1E3A5F] bg-[#101A27]',
  accent: 'border-[#43306E] bg-[#181428]',
};

function ToastIcon({ tone }: { tone: SemanticTone }) {
  switch (tone) {
    case 'verified':
      return <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34D399]" aria-hidden="true" />;
    case 'failure':
      return <XCircle className="h-4 w-4 shrink-0 text-[#F87171]" aria-hidden="true" />;
    case 'uncertainty':
      return <AlertTriangle className="h-4 w-4 shrink-0 text-[#FBBF24]" aria-hidden="true" />;
    default:
      return <Info className="h-4 w-4 shrink-0 text-[#60A5FA]" aria-hidden="true" />;
  }
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastMessage, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      window.setTimeout(() => {
        dismissToast(id);
      }, 4500);
    },
    [dismissToast],
  );

  const value = useMemo(() => ({ pushToast, dismissToast }), [dismissToast, pushToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-relevant="additions"
        className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2"
      >
        {toasts.map((toast) => {
          const tone = toast.tone ?? 'info';
          return (
            <div
              key={toast.id}
              role="status"
              className={cn(
                'pointer-events-auto flex items-start gap-3 rounded-[8px] border p-3.5 text-[#F1F5F9]',
                toastToneClass[tone],
              )}
            >
              <ToastIcon tone={tone} />
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-sm font-medium text-[#F1F5F9]">{toast.title}</p>
                {toast.description && (
                  <p className="text-xs text-[#94A3B8] leading-relaxed">{toast.description}</p>
                )}
              </div>
              <IconButton
                label="Dismiss notification"
                size="sm"
                className="h-6 w-6"
                icon={<X className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => dismissToast(toast.id)}
              />
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider.');
  }
  return ctx;
}
