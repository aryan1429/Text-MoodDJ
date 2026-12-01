import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ToastContext, type ToastInput } from '../hooks/useToast';
import { CheckIcon, CloseIcon } from './Icons';

type Toast = ToastInput & { id: number };

function ToastItem({ toast, onClose: closeById }: { toast: Toast; onClose: (id: number) => void }) {
  const [paused, setPaused] = useState(false);
  const onClose = useCallback(() => closeById(toast.id), [closeById, toast.id]);
  const duration = toast.duration ?? (toast.tone === 'error' ? 8_000 : 4_500);
  useEffect(() => {
    if (paused) return;
    const t = window.setTimeout(onClose, duration);
    return () => window.clearTimeout(t);
  }, [paused, duration, onClose]);

  return (
    <div
      className="toast"
      data-tone={toast.tone ?? 'info'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      {toast.tone === 'success' && <CheckIcon size={18} className="mt-0.5 shrink-0 text-accent" />}
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-fg">{toast.title}</p>
        {toast.body && <p className="mt-0.5 text-sm text-muted wrap-anywhere">{toast.body}</p>}
        {toast.action && (
          <a href={toast.action.href} className="mt-1 inline-flex min-h-[44px] items-center text-sm font-medium text-accent-fg underline underline-offset-4 coarse:min-h-[44px]">
            {toast.action.label}
          </a>
        )}
      </div>
      <button type="button" className="btn btn-text -my-1 h-9 min-h-0 w-9 px-0 text-muted coarse:h-11 coarse:w-11" onClick={onClose} aria-label="Dismiss notification">
        <CloseIcon size={16} />
      </button>
    </div>
  );
}

/**
 * Toast host. One polite live region (always in the DOM, so additions are
 * announced); toasts pause while hovered or focused and never steal focus.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(0);
  const show = useCallback((t: ToastInput) => {
    const id = ++next.current;
    // Newest last, at most three on screen.
    setToasts((list) => [...list, { ...t, id }].slice(-3));
  }, []);
  const close = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const value = useMemo(() => show, [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-region" role="status" aria-live="polite" aria-relevant="additions text">
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onClose={close} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}
