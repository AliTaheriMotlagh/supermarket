// Dialogs (native <dialog>: focus trap, Esc and inert background for free), confirmations and toasts.
// On phones a dialog is a sheet rising from the bottom edge, its footer always in reach of the thumb.
import { AlertTriangle, CheckCircle2, CircleAlert, Info, X } from 'lucide-react';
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
  description,
  children,
  footer,
  size = 'md',
  busy = false,
  flush = false,
}: {
  open: boolean;
  /** A request to close (Esc, the close button, the backdrop): the owner decides. */
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** Work is in flight (a sale being saved, a card being charged): no closing until it ends. */
  busy?: boolean;
  /** The body has no padding of its own (a table edge to edge). */
  flush?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const busyRef = useRef(busy);
  busyRef.current = busy;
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
  const request = () => {
    if (!busyRef.current) onClose();
  };
  const width = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-3xl', xl: 'sm:max-w-5xl' }[size];
  return (
    <dialog
      ref={ref}
      onClose={request}
      onCancel={(e) => {
        e.preventDefault();
        request();
      }}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      aria-busy={busy || undefined}
      className={cx(
        'sheet m-auto w-[calc(100%-2rem)] overflow-hidden rounded-2xl border border-line bg-surface p-0 text-ink shadow-pop',
        'max-sm:mx-0 max-sm:mt-auto max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0',
        width,
      )}
    >
      {open && (
        <div className="flex max-h-[88dvh] flex-col max-sm:max-h-[94dvh]">
          {/* The sheet's grab handle: a cue that it belongs to the bottom edge. */}
          <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden />
          <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-3.5">
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-bold">
                {title}
              </h2>
              {description && (
                <p id={descId} className="mt-0.5 text-sm text-ink-2">
                  {description}
                </p>
              )}
            </div>
            <IconButton label="بستن" onClick={request} disabled={busy} className="-me-2 -mt-1">
              <X className="size-4.5" />
            </IconButton>
          </header>
          <div className={cx('min-h-0 grow overflow-y-auto overscroll-contain', !flush && 'px-5 py-4')}>
            {children}
          </div>
          {footer && (
            <footer className="pb-safe flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line bg-surface-2/60 px-5 pt-3 sm:pb-3">
              {footer}
            </footer>
          )}
        </div>
      )}
    </dialog>
  );
}

type ConfirmRequest = { title: string; message?: ReactNode; confirmLabel?: string; danger?: boolean };
type ToastTone = 'success' | 'error' | 'info' | 'warn';
type ToastAction = { label: string; onClick: () => void };
type Toast = { id: number; tone: ToastTone; message: string; action?: ToastAction };

const FeedbackContext = createContext<{
  confirm: (r: ConfirmRequest) => Promise<boolean>;
  toast: (message: string, tone?: ToastTone, opts?: { action?: ToastAction }) => void;
} | null>(null);

const TOAST_STYLE: Record<ToastTone, string> = {
  success: 'border-good/30 bg-surface text-ink [&>svg]:text-good',
  error: 'border-bad/40 bg-bad-soft text-bad-ink',
  info: 'border-line bg-surface text-ink [&>svg]:text-info',
  warn: 'border-warn/40 bg-warn-soft text-warn-ink',
};
const TOAST_ICON = { success: CheckCircle2, error: CircleAlert, info: Info, warn: AlertTriangle };

/** Hosts toasts and the confirmation dialog; wrap the app once. */
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pending, setPending] = useState<(ConfirmRequest & { resolve: (ok: boolean) => void }) | null>(null);
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = useCallback(
    (message: string, tone: ToastTone = 'success', opts: { action?: ToastAction } = {}) => {
      const id = ++seq.current;
      setToasts((t) => [...t.slice(-3), { id, tone, message, action: opts.action }]);
      setTimeout(() => dismiss(id), tone === 'error' || opts.action ? 7000 : 3500);
    },
    [dismiss],
  );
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
        title={
          <span className="flex items-center gap-2">
            {pending?.danger && <AlertTriangle className="size-5 text-bad" aria-hidden />}
            {pending?.title ?? ''}
          </span>
        }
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
        className="no-print pointer-events-none fixed bottom-4 left-4 z-[100] flex w-[min(24rem,calc(100%-2rem))] flex-col gap-2 max-sm:bottom-[max(1rem,env(safe-area-inset-bottom))]"
      >
        {toasts.map((t) => {
          const Icon = TOAST_ICON[t.tone];
          return (
            <div
              key={t.id}
              role={t.tone === 'error' ? 'alert' : 'status'}
              className={cx(
                'pointer-events-auto flex animate-rise-in items-start gap-2.5 rounded-xl border px-4 py-3 text-sm shadow-pop',
                TOAST_STYLE[t.tone],
              )}
            >
              <Icon className="mt-0.5 size-4.5 shrink-0" />
              <span className="grow leading-6">{t.message}</span>
              {t.action && (
                <button
                  type="button"
                  className="shrink-0 rounded-md px-1.5 py-0.5 text-sm font-semibold text-primary hover:bg-surface-2"
                  onClick={() => {
                    t.action!.onClick();
                    dismiss(t.id);
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </FeedbackContext.Provider>
  );
}

export function useFeedback() {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('useFeedback needs <FeedbackProvider>');
  return ctx;
}
