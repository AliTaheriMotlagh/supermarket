// Dialogs (native <dialog>: focus trap, Esc and inert background for free), confirmations and toasts.
import { CheckCircle2, CircleAlert, Info, X } from 'lucide-react';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { Button, cx, IconButton } from './core.tsx';

export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      // showModal focuses the first focusable element, which is the close button; a dialog with a
      // form should start in its first field (or the one marked data-autofocus), so Enter submits it.
      const field =
        el.querySelector<HTMLElement>('[data-autofocus]') ??
        el.querySelector<HTMLElement>(
          'input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])',
        );
      field?.focus();
      if (field instanceof HTMLInputElement) field.select();
    }
    if (!open && el.open) el.close();
  }, [open]);
  const width = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-3xl', xl: 'max-w-5xl' }[size];
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      aria-labelledby={titleId}
      className={cx(
        'm-auto w-[calc(100%-2rem)] rounded-2xl border border-line bg-surface p-0 text-ink shadow-pop',
        width,
      )}
    >
      {open && (
        <div className="flex max-h-[85dvh] flex-col">
          <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
            <h2 id={titleId} className="text-base font-semibold">
              {title}
            </h2>
            <IconButton label="بستن" onClick={onClose}>
              <X className="size-4.5" />
            </IconButton>
          </header>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer && (
            <footer className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
              {footer}
            </footer>
          )}
        </div>
      )}
    </dialog>
  );
}

type ConfirmRequest = { title: string; message?: ReactNode; confirmLabel?: string; danger?: boolean };
type ToastTone = 'success' | 'error' | 'info';
type Toast = { id: number; tone: ToastTone; message: string };

const FeedbackContext = createContext<{
  confirm: (r: ConfirmRequest) => Promise<boolean>;
  toast: (message: string, tone?: ToastTone) => void;
} | null>(null);

/** Hosts toasts and the confirmation dialog; wrap the app once. */
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pending, setPending] = useState<(ConfirmRequest & { resolve: (ok: boolean) => void }) | null>(null);
  const seq = useRef(0);

  const toast = useCallback((message: string, tone: ToastTone = 'success') => {
    const id = ++seq.current;
    setToasts((t) => [...t.slice(-3), { id, tone, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 7000 : 3500);
  }, []);
  const confirm = useCallback(
    (r: ConfirmRequest) => new Promise<boolean>((resolve) => setPending({ ...r, resolve })),
    [],
  );
  const settle = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };

  return (
    <FeedbackContext.Provider value={{ toast, confirm }}>
      {children}
      <Dialog
        open={pending !== null}
        onClose={() => settle(false)}
        size="sm"
        title={pending?.title ?? ''}
        footer={
          <>
            <Button variant="secondary" onClick={() => settle(false)}>
              انصراف
            </Button>
            <Button variant={pending?.danger ? 'danger' : 'primary'} onClick={() => settle(true)} autoFocus>
              {pending?.confirmLabel ?? 'تأیید'}
            </Button>
          </>
        }
      >
        <div className="text-sm leading-7 text-ink-2">{pending?.message}</div>
      </Dialog>
      <div
        aria-live="polite"
        className="no-print pointer-events-none fixed bottom-4 left-4 z-[100] flex w-[min(24rem,calc(100%-2rem))] flex-col gap-2"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.tone === 'error' ? 'alert' : 'status'}
            className={cx(
              'pointer-events-auto flex animate-rise-in items-start gap-2.5 rounded-xl border px-4 py-3 text-sm shadow-pop',
              t.tone === 'error'
                ? 'border-bad/40 bg-bad-soft text-bad-ink'
                : t.tone === 'info'
                  ? 'border-line bg-surface'
                  : 'border-good/40 bg-good-soft text-good-ink',
            )}
          >
            {t.tone === 'error' ? (
              <CircleAlert className="mt-0.5 size-4.5 shrink-0" />
            ) : t.tone === 'info' ? (
              <Info className="mt-0.5 size-4.5 shrink-0" />
            ) : (
              <CheckCircle2 className="mt-0.5 size-4.5 shrink-0" />
            )}
            <span className="leading-6">{t.message}</span>
          </div>
        ))}
      </div>
    </FeedbackContext.Provider>
  );
}

export function useFeedback() {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('useFeedback needs <FeedbackProvider>');
  return ctx;
}
