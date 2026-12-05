import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

type ToastTone = 'success' | 'error' | 'info';

interface ToastOptions {
  actionLabel?: string;
  onClick?: () => void;
}

interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
  actionLabel?: string;
  onClick?: () => void;
}

interface ToastContextValue {
  showToast: (message: string, tone?: ToastTone, options?: ToastOptions) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, tone: ToastTone = 'info', options?: ToastOptions) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [
        ...prev,
        {
          id,
          message,
          tone,
          actionLabel: options?.actionLabel,
          onClick: options?.onClick,
        },
      ]);
      window.setTimeout(() => {
        dismiss(id);
      }, 5000);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        className="pointer-events-none fixed right-4 bottom-20 z-50 flex max-w-sm flex-col gap-2 lg:bottom-4"
        aria-live="polite"
      >
        {toasts.map((t) => {
          const Icon =
            t.tone === 'success'
              ? CheckCircle2
              : t.tone === 'error'
                ? AlertCircle
                : Info;
          const styleClass =
            t.tone === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : t.tone === 'error'
                ? 'border-red-200 bg-red-50 text-red-900'
                : 'border-slate-200 bg-white text-slate-900';

          return (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg ${styleClass} ${
                t.onClick ? 'cursor-pointer hover:ring-2 hover:ring-[#C81E1E]/30' : ''
              }`}
              onClick={
                t.onClick
                  ? () => {
                      dismiss(t.id);
                      t.onClick?.();
                    }
                  : undefined
              }
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <span>{t.message}</span>
                {t.actionLabel ? (
                  <span className="mt-1 block text-xs font-extrabold text-[#C81E1E] underline">
                    {t.actionLabel}
                  </span>
                ) : null}
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  dismiss(t.id);
                }}
                className="rounded p-0.5 opacity-70 hover:opacity-100"
                aria-label="Dispensar notificação"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast deve ser usado dentro de ToastProvider.');
  return ctx;
}
