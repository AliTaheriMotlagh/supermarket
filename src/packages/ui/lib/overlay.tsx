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
      onKeyDown={(e) => {
        // Ctrl+Enter or Ctrl+S anywhere in the window saves it: its form, else its main footer button.
        if (!(e.ctrlKey || e.metaKey) || e.altKey || !(e.key === 'Enter' || e.code === 'KeyS')) return;
        e.preventDefault();
        if (busyRef.current) return;
        const el = ref.current;
        const form = el?.querySelector('form');
        if (form) form.requestSubmit();
        else
          [...(el?.querySelectorAll<HTMLButtonElement>('footer button[data-variant="primary"]') ?? [])]
            .filter((b) => !b.disabled)
            .at(-1)
            ?.click();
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
export type ToastTone = 'success' | 'error' | 'info' | 'warn';
export type ToastAction = { label: string; onClick: () => void };
export type ToastOptions = {
  /** One button beside the message (kept for older callers). */
  action?: ToastAction;
  /** Buttons beside the message, the first one the main one. */
  actions?: ToastAction[];
  /** A bold line above the message. */
  title?: string;
  /** How long it stays, in milliseconds (paused while the pointer or the focus is on it). */
  duration?: number;
};
type Toast = {
  id: number;
  tone: ToastTone;
  message: string;
  title?: string;
  actions: ToastAction[];
  duration: number;
  leaving: boolean;
};

const FeedbackContext = createContext<{
  confirm: (r: ConfirmRequest) => Promise<boolean>;
  toast: (message: string, tone?: ToastTone, opts?: ToastOptions) => void;
} | null>(null);

const TOAST_STYLE: Record<ToastTone, string> = {
  success: 'border-good/30 bg-surface text-ink',
  error: 'border-bad/40 bg-surface text-ink',
  info: 'border-line bg-surface text-ink',
  warn: 'border-warn/40 bg-surface text-ink',
};
const TOAST_BADGE: Record<ToastTone, string> = {
  success: 'bg-good-soft text-good-ink',
  error: 'bg-bad-soft text-bad-ink',
  info: 'bg-info-soft text-info-ink',
  warn: 'bg-warn-soft text-warn-ink',
};
const TOAST_BAR: Record<ToastTone, string> = {
  success: 'bg-good',
  error: 'bg-bad',
  info: 'bg-info',
  warn: 'bg-warn',
};
const TOAST_ICON = { success: CheckCircle2, error: CircleAlert, info: Info, warn: AlertTriangle };
/** Time to read: errors and toasts with a button stay longer. */
const toastDuration = (tone: ToastTone, opts: ToastOptions) =>
  opts.duration ?? (tone === 'error' || opts.action || opts.actions?.length ? 7000 : 4000);
/** The exit animation's length; the toast leaves the page when it ends. */
const LEAVE_MS = 220;

/** Hosts toasts and the confirmation dialog; wrap the app once. */
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pending, setPending] = useState<(ConfirmRequest & { resolve: (ok: boolean) => void }) | null>(null);
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((t) => t.map((x) => (x.id === id ? { ...x, leaving: true } : x)));
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), LEAVE_MS);
  }, []);
  const toast = useCallback((message: string, tone: ToastTone = 'success', opts: ToastOptions = {}) => {
    const id = ++seq.current;
    const actions = [...(opts.action ? [opts.action] : []), ...(opts.actions ?? [])];
    setToasts((t) => {
      // The same message twice in a row (a button pressed twice) shows once, its time started again.
      const same = t.find((x) => !x.leaving && x.message === message && x.tone === tone);
      const rest = same ? t.filter((x) => x !== same) : t;
      return [
        ...rest.slice(-3),
        {
          id,
          tone,
          message,
          title: opts.title,
          actions,
          duration: toastDuration(tone, opts),
          leaving: false,
        },
      ];
    });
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
      <section
        aria-label="پیام‌ها"
        aria-live="polite"
        className="no-print pointer-events-none fixed bottom-4 left-4 z-[100] flex w-[min(25rem,calc(100%-2rem))] flex-col gap-2 max-sm:bottom-[max(1rem,env(safe-area-inset-bottom))]"
      >
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onDismiss={() => dismiss(t.id)} />
        ))}
      </section>
    </FeedbackContext.Provider>
  );
}

/** One message: slides in, counts down (paused under the pointer or the focus), slides out. */
function ToastItem({ toast: t, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const Icon = TOAST_ICON[t.tone];
  const [paused, setPaused] = useState(false);
  const left = useRef(t.duration);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  useEffect(() => {
    if (paused || t.leaving) return;
    const started = Date.now();
    const timer = setTimeout(() => dismissRef.current(), left.current);
    return () => {
      clearTimeout(timer);
      left.current = Math.max(0, left.current - (Date.now() - started));
    };
  }, [paused, t.leaving]);
  return (
    <div
      role={t.tone === 'error' ? 'alert' : 'status'}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={cx(
        'group pointer-events-auto relative flex items-start gap-3 overflow-hidden rounded-2xl border py-3 ps-3 pe-2 text-sm shadow-pop backdrop-blur-sm',
        t.leaving ? 'animate-toast-out' : 'animate-toast-in',
        TOAST_STYLE[t.tone],
      )}
    >
      <span className={cx('grid size-8 shrink-0 place-items-center rounded-full', TOAST_BADGE[t.tone])}>
        <Icon className="size-4.5" aria-hidden />
      </span>
      <div className="min-w-0 grow pt-1">
        {t.title && <p className="font-semibold leading-6">{t.title}</p>}
        <p className={cx('leading-6 break-words', t.title && 'text-ink-2')}>{t.message}</p>
        {t.actions.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {t.actions.map((a, i) => (
              <button
                key={a.label}
                type="button"
                className={cx(
                  'rounded-lg px-2.5 py-1 text-sm font-semibold transition-colors pointer-coarse:py-2',
                  i === 0
                    ? 'bg-primary text-primary-ink hover:bg-primary-hover'
                    : 'bg-surface-2 text-ink hover:bg-surface-3',
                )}
                onClick={() => {
                  a.onClick();
                  onDismiss();
                }}
              >
                {a.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <IconButton label="بستن پیام" onClick={onDismiss} className="-mt-1 size-8 shrink-0 text-ink-3">
        <X className="size-4" />
      </IconButton>
      {/* Time left before it goes; still while the pointer or the focus rests on the message. */}
      <span
        aria-hidden
        className={cx(
          'absolute inset-x-0 bottom-0 h-0.5 origin-left animate-toast-timer opacity-60 motion-reduce:hidden',
          TOAST_BAR[t.tone],
        )}
        style={{ animationDuration: `${t.duration}ms`, animationPlayState: paused ? 'paused' : 'running' }}
      />
    </div>
  );
}

export function useFeedback() {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('useFeedback needs <FeedbackProvider>');
  return ctx;
}
