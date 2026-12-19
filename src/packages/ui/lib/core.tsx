// Building blocks every screen uses: buttons, cards, headers, badges, form fields and choices, tabs,
// alerts, loading placeholders and step indicators.
import { AlertTriangle, Check, CheckCircle2, Info, XCircle } from 'lucide-react';
import {
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type TextareaHTMLAttributes,
  useId,
  useRef,
} from 'react';

export const cx = (...classes: (string | false | null | undefined | 0)[]) =>
  classes.filter(Boolean).join(' ');

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  loading?: boolean;
  icon?: ReactNode;
  /** A keyboard shortcut shown inside the button (hidden on phones and tablets). */
  kbd?: string;
};

const VARIANTS = {
  primary:
    'bg-primary text-primary-ink shadow-card hover:bg-primary-hover active:bg-primary-active [&_.kbd]:border-white/25 [&_.kbd]:bg-white/15 [&_.kbd]:text-current',
  secondary:
    'bg-surface text-ink border border-line-strong shadow-xs hover:bg-surface-2 hover:border-ink-3/40',
  ghost: 'text-ink-2 hover:bg-surface-2 hover:text-ink',
  danger:
    'bg-bad text-white shadow-card hover:brightness-95 active:brightness-90 [&_.kbd]:border-white/25 [&_.kbd]:bg-white/15 [&_.kbd]:text-current',
  soft: 'bg-primary-soft text-primary-soft-ink hover:ring-1 hover:ring-primary/30 hover:ring-inset',
};
const SIZES = {
  sm: 'h-8 px-3 text-sm gap-1.5 pointer-coarse:h-10 [&_svg]:size-4',
  md: 'h-10 px-4 text-[0.9375rem] gap-2 pointer-coarse:h-11 [&_svg]:size-[1.125rem]',
  lg: 'h-12 px-6 text-base gap-2 [&_svg]:size-5',
  xl: 'h-14 px-7 text-lg gap-2.5 font-semibold [&_svg]:size-6',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading,
  icon,
  kbd,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-variant={variant}
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-lg font-medium whitespace-nowrap transition-[background-color,border-color,color,box-shadow,filter,transform] duration-150 select-none active:translate-y-px disabled:pointer-events-none disabled:opacity-50',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner className="size-4" /> : icon}
      {children}
      {kbd && <Kbd>{kbd}</Kbd>}
    </button>
  );
}

export function IconButton({
  label,
  className,
  children,
  variant = 'ghost',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; variant?: 'ghost' | 'outline' | 'soft' }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        'inline-grid size-9 shrink-0 place-items-center rounded-lg transition-colors disabled:pointer-events-none disabled:opacity-40 pointer-coarse:size-11',
        variant === 'ghost' && 'text-ink-2 hover:bg-surface-2 hover:text-ink',
        variant === 'outline' &&
          'border border-line-strong bg-surface text-ink-2 shadow-xs hover:bg-surface-2 hover:text-ink',
        variant === 'soft' && 'bg-surface-2 text-ink-2 hover:bg-surface-3 hover:text-ink',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg
      className={cx('animate-spin', className ?? 'size-5')}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Card({
  title,
  subtitle,
  icon,
  actions,
  footer,
  children,
  className,
  padded = true,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <section className={cx('rounded-2xl border border-line bg-surface shadow-card', className)}>
      {(title || actions) && (
        <header className="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-line px-4 py-2.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && (
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary-soft-ink [&_svg]:size-4.5">
                {icon}
              </span>
            )}
            <div className="min-w-0">
              <h2 className="truncate text-[0.9375rem] font-bold">{title}</h2>
              {subtitle && <p className="truncate text-xs text-ink-3">{subtitle}</p>}
            </div>
          </div>
          {actions && (
            <div data-page-actions className="flex flex-wrap items-center gap-2">
              {actions}
            </div>
          )}
        </header>
      )}
      <div className={padded ? 'p-4 sm:p-5' : undefined}>{children}</div>
      {footer && (
        <footer className="flex flex-wrap items-center justify-end gap-2 rounded-b-2xl border-t border-line bg-surface-2/60 px-4 py-3 sm:px-5">
          {footer}
        </footer>
      )}
    </section>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
  back,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        {back}
        <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-ink-2">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export type Tone = 'neutral' | 'primary' | 'good' | 'warn' | 'bad' | 'info';
const TONES: Record<Tone, string> = {
  neutral: 'bg-surface-3/70 text-ink-2',
  primary: 'bg-primary-soft text-primary-soft-ink',
  good: 'bg-good-soft text-good-ink',
  warn: 'bg-warn-soft text-warn-ink',
  bad: 'bg-bad-soft text-bad-ink',
  info: 'bg-info-soft text-info-ink',
};
const DOTS: Record<Tone, string> = {
  neutral: 'bg-ink-3',
  primary: 'bg-primary',
  good: 'bg-good',
  warn: 'bg-warn',
  bad: 'bg-bad',
  info: 'bg-info',
};

export function Badge({
  tone = 'neutral',
  icon,
  dot,
  children,
  className,
}: {
  tone?: Tone;
  icon?: ReactNode;
  /** A status dot before the text (for states: active, closed, overdue…). */
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        TONES[tone],
        className,
      )}
    >
      {dot && <span className={cx('size-1.5 rounded-full', DOTS[tone])} aria-hidden />}
      {icon}
      {children}
    </span>
  );
}

/** A key on the keyboard. Hidden on phones and tablets (theme.css), which have no such keys. */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cx(
        'kbd inline-flex min-w-5 items-center justify-center rounded-md border border-line-strong bg-surface-2 px-1.5 py-px font-sans text-[0.7rem] leading-4 font-medium text-ink-2 shadow-[inset_0_-1px_0_var(--line-strong)]',
        className,
      )}
      dir="ltr"
    >
      {children}
    </kbd>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      {icon && (
        <div className="mb-2 grid size-14 place-items-center rounded-2xl bg-surface-2 text-ink-3 ring-1 ring-line [&_svg]:size-7">
          {icon}
        </div>
      )}
      <p className="font-semibold">{title}</p>
      {children && <div className="max-w-sm text-sm leading-6 text-ink-2">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

const ALERT_ICON = { info: Info, good: CheckCircle2, warn: AlertTriangle, bad: XCircle } as const;

/** A message in the flow of a form or page: what went wrong, what to watch, or what happened. */
export function Alert({
  tone = 'info',
  title,
  children,
  action,
  className,
}: {
  tone?: 'info' | 'good' | 'warn' | 'bad';
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const Icon = ALERT_ICON[tone];
  return (
    <div
      role={tone === 'bad' ? 'alert' : 'status'}
      className={cx(
        'flex items-start gap-2.5 rounded-xl px-3.5 py-3 text-sm',
        TONES[tone],
        'ring-1 ring-current/10 ring-inset',
        className,
      )}
    >
      <Icon className="mt-0.5 size-4.5 shrink-0" aria-hidden />
      <div className="min-w-0 grow leading-6">
        {title && <p className="font-semibold">{title}</p>}
        {children}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** A label, the control, and its hint or error underneath. */
export function Field({
  label,
  error,
  hint,
  children,
  className,
  required,
  aside,
}: {
  label: ReactNode;
  error?: string;
  hint?: ReactNode;
  children: (id: string) => ReactNode;
  className?: string;
  required?: boolean;
  /** Something small at the end of the label row (a link, a counter, a quick action). */
  aside?: ReactNode;
}) {
  const id = useId();
  return (
    <div className={cx('flex min-w-0 flex-col gap-1.5', className)}>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-ink-2">
          {label}
          {required && (
            <span className="text-bad" aria-hidden>
              {' '}
              *
            </span>
          )}
        </label>
        {aside}
      </div>
      {children(id)}
      {error ? (
        <p role="alert" className="flex items-center gap-1 text-xs text-bad-ink">
          <XCircle className="size-3.5 shrink-0" aria-hidden />
          {error}
        </p>
      ) : (
        hint && <p className="text-xs leading-5 text-ink-3">{hint}</p>
      )}
    </div>
  );
}

type TextInputProps = InputHTMLAttributes<HTMLInputElement> & {
  invalid?: boolean;
  /** Shown inside the field at its start (an icon) or end (a unit). */
  start?: ReactNode;
  end?: ReactNode;
};

export function TextInput({ invalid, className, start, end, ...rest }: TextInputProps) {
  const input = (
    <input
      className={cx('input', start ? 'ps-9' : undefined, end ? 'pe-12' : undefined, className)}
      aria-invalid={invalid || undefined}
      {...rest}
    />
  );
  if (!start && !end) return input;
  return (
    <div className="relative w-full">
      {input}
      {start && (
        <span className="pointer-events-none absolute inset-y-0 start-3 grid place-items-center text-ink-3 [&_svg]:size-4">
          {start}
        </span>
      )}
      {end && (
        <span className="pointer-events-none absolute inset-y-0 end-3 grid place-items-center text-xs text-ink-3">
          {end}
        </span>
      )}
    </div>
  );
}

export function TextArea({
  invalid,
  className,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  return (
    <textarea
      className={cx('input h-auto min-h-20 py-2 leading-7', className)}
      aria-invalid={invalid || undefined}
      {...rest}
    />
  );
}

export function Checkbox({
  label,
  checked,
  onChange,
  disabled,
  hint,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  hint?: ReactNode;
}) {
  const id = useId();
  return (
    <label
      className={cx(
        'flex cursor-pointer items-start gap-2.5 select-none',
        disabled && 'cursor-not-allowed opacity-60',
      )}
    >
      <input
        type="checkbox"
        className="mt-0.5 size-4.5 shrink-0 accent-[var(--primary)] pointer-coarse:size-5"
        checked={checked}
        disabled={disabled}
        // Named by the label alone; the hint is its description, not part of its name.
        aria-labelledby={`${id}-label`}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="text-sm">
        <span id={`${id}-label`}>{label}</span>
        {hint && (
          <span id={`${id}-hint`} className="block text-xs leading-5 text-ink-3">
            {hint}
          </span>
        )}
      </span>
    </label>
  );
}

/** An on/off setting: the label (and hint) on one side, the switch on the other. */
export function Switch({
  label,
  checked,
  onChange,
  disabled,
  hint,
  className,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  hint?: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cx('flex items-center justify-between gap-4', disabled && 'opacity-60', className)}>
      <label htmlFor={id} className="min-w-0 cursor-pointer select-none">
        <span id={`${id}-label`} className="block text-sm font-medium">
          {label}
        </span>
        {hint && (
          <span id={`${id}-hint`} className="block text-xs leading-5 text-ink-3">
            {hint}
          </span>
        )}
      </label>
      {/* On a touch screen the button is a finger-sized target around the track. */}
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={hint ? `${id}-hint` : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className="group grid shrink-0 place-items-center rounded-full disabled:cursor-not-allowed pointer-coarse:min-h-11 pointer-coarse:min-w-14"
      >
        <span
          className={cx(
            'relative inline-flex h-6 w-11 items-center rounded-full transition-colors',
            checked ? 'bg-primary' : 'bg-surface-3 ring-1 ring-line-strong ring-inset',
          )}
        >
          <span
            className={cx(
              'inline-block size-5 rounded-full bg-white shadow-md transition-transform',
              checked ? '-translate-x-5.5' : '-translate-x-0.5',
            )}
          />
        </span>
      </button>
    </div>
  );
}

export type ChoiceOption<T extends string> = {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  /** A key shown beside the label (hidden on phones). */
  kbd?: string;
  disabled?: boolean;
  /** Read by screen readers when the label is only an icon or a number. */
  ariaLabel?: string;
};

/** Arrow keys move the choice in a radio group (in reading order: left is next in RTL). */
function useRovingRadio<T extends string>(
  options: { value: T; disabled?: boolean }[],
  value: T | null,
  onChange: (v: T) => void,
) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);
  const current = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const onKeyDown = (e: KeyboardEvent) => {
    const step =
      e.key === 'ArrowLeft' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowRight' || e.key === 'ArrowUp'
          ? -1
          : 0;
    if (!step || !enabled.length) return;
    e.preventDefault();
    const at = enabled.indexOf(current);
    const next = enabled[(at + step + enabled.length) % enabled.length]!;
    onChange(options[next]!.value);
    refs.current[next]?.focus();
  };
  return { refs, onKeyDown, focusable: (i: number) => (i === current ? 0 : -1) };
}

/** Two to five mutually exclusive choices in one bar (period, kind, method). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
  fill,
  label,
  className,
}: {
  options: ChoiceOption<T>[];
  value: T;
  onChange: (v: T) => void;
  size?: 'sm' | 'md' | 'lg';
  /** Stretch to the full width, each choice an equal share. */
  fill?: boolean;
  /** The group's name for screen readers. */
  label?: string;
  className?: string;
}) {
  const r = useRovingRadio(options, value, onChange);
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={r.onKeyDown}
      className={cx(
        // Never wider than its container: long labels shrink and end in «…» rather than push the page sideways.
        'inline-flex max-w-full gap-1 rounded-xl bg-surface-3/70 p-1 ring-1 ring-line ring-inset',
        fill && 'flex w-full',
        className,
      )}
    >
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          // biome-ignore lint/a11y/useSemanticElements: a styled radio; arrow keys move the choice (useRovingRadio)
          <button
            key={o.value}
            ref={(el) => {
              r.refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o.ariaLabel}
            tabIndex={r.focusable(i)}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            className={cx(
              'inline-flex min-w-0 items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition-all disabled:cursor-not-allowed disabled:opacity-40 [&_svg]:size-4 [&_svg]:shrink-0',
              fill && 'flex-1',
              size === 'sm' && 'h-7 px-2.5 text-xs pointer-coarse:h-9',
              size === 'md' && 'h-8 px-3 text-sm pointer-coarse:h-10',
              size === 'lg' && 'h-11 px-4 text-[0.9375rem]',
              on ? 'bg-surface text-ink shadow-card' : 'text-ink-2 hover:text-ink',
            )}
          >
            {o.icon}
            <span className="truncate">{o.label}</span>
            {o.kbd && <Kbd>{o.kbd}</Kbd>}
          </button>
        );
      })}
    </div>
  );
}

/** Choices that need a sentence each: a grid of cards, one picked. */
/**
 * Small picture tiles to choose one of (a chart type, a size): the picture above a short name, in a
 * grid; arrow keys move the choice. For choices that are easier to recognise than to read.
 */
export function TileChoices<T extends string>({
  options,
  value,
  onChange,
  label,
  columns = 3,
}: {
  options: (ChoiceOption<T> & { icon: ReactNode })[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  columns?: 2 | 3 | 4;
}) {
  const r = useRovingRadio(options, value, onChange);
  const cols = { 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-4' }[columns];
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={r.onKeyDown} className={cx('grid gap-2', cols)}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          // biome-ignore lint/a11y/useSemanticElements: a styled radio; arrow keys move the choice (useRovingRadio)
          <button
            key={o.value}
            ref={(el) => {
              r.refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o.ariaLabel}
            tabIndex={r.focusable(i)}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            className={cx(
              'flex min-h-18 flex-col items-center justify-center gap-1.5 rounded-xl border p-2 text-xs transition-all disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-6',
              on
                ? 'border-primary bg-primary-soft font-semibold text-primary-soft-ink shadow-[0_0_0_3px_color-mix(in_srgb,var(--primary)_16%,transparent)]'
                : 'border-line text-ink-2 hover:border-ink-3/50 hover:bg-surface-2/60',
            )}
          >
            {o.icon}
            <span className="max-w-full truncate">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function ChoiceCards<T extends string>({
  options,
  value,
  onChange,
  columns = 2,
  label,
}: {
  options: (ChoiceOption<T> & { description?: ReactNode })[];
  value: T | null;
  onChange: (v: T) => void;
  columns?: 1 | 2 | 3 | 4;
  label?: string;
}) {
  const r = useRovingRadio(options, value, onChange);
  const cols = { 1: '', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'grid-cols-2 lg:grid-cols-4' }[columns];
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={r.onKeyDown} className={cx('grid gap-3', cols)}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          // biome-ignore lint/a11y/useSemanticElements: a styled radio; arrow keys move the choice (useRovingRadio)
          <button
            key={o.value}
            ref={(el) => {
              r.refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={r.focusable(i)}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            className={cx(
              'relative flex items-start gap-3 rounded-xl border bg-surface p-4 text-start transition-all disabled:cursor-not-allowed disabled:opacity-50',
              on
                ? 'border-primary shadow-[0_0_0_3px_color-mix(in_srgb,var(--primary)_16%,transparent)]'
                : 'border-line-strong hover:border-ink-3/50 hover:bg-surface-2/50',
            )}
          >
            {o.icon && (
              <span
                className={cx(
                  'grid size-10 shrink-0 place-items-center rounded-xl [&_svg]:size-5',
                  on ? 'bg-primary text-primary-ink' : 'bg-surface-2 text-ink-2',
                )}
              >
                {o.icon}
              </span>
            )}
            <span className="min-w-0 grow">
              <span className="flex items-center gap-2 font-semibold">
                {o.label}
                {o.kbd && <Kbd>{o.kbd}</Kbd>}
              </span>
              {o.description && (
                <span className="mt-1 block text-sm leading-6 text-ink-2">{o.description}</span>
              )}
            </span>
            <span
              className={cx(
                'grid size-5 shrink-0 place-items-center rounded-full border-2 transition-colors',
                on ? 'border-primary bg-primary text-primary-ink' : 'border-line-strong',
              )}
              aria-hidden
            >
              {on && <Check className="size-3" strokeWidth={3} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  items,
  variant = 'line',
}: {
  value: T;
  onChange: (v: T) => void;
  items: { value: T; label: ReactNode; count?: number }[];
  variant?: 'line' | 'pill';
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const at = Math.max(
    0,
    items.findIndex((t) => t.value === value),
  );
  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (at + step + items.length) % items.length;
    onChange(items[next]!.value);
    refs.current[next]?.focus();
  };
  return (
    <div
      role="tablist"
      onKeyDown={onKeyDown}
      className={cx(
        'mb-4 flex gap-1 overflow-x-auto',
        variant === 'line' ? 'border-b border-line' : 'w-fit max-w-full rounded-xl bg-surface-3/70 p-1',
      )}
    >
      {items.map((t, i) => {
        const on = t.value === value;
        return (
          <button
            key={t.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(t.value)}
            className={cx(
              'flex shrink-0 items-center gap-2 text-sm font-medium whitespace-nowrap transition-colors',
              variant === 'line' &&
                cx(
                  '-mb-px border-b-2 px-3.5 py-2.5',
                  on ? 'border-primary text-ink' : 'border-transparent text-ink-2 hover:text-ink',
                ),
              variant === 'pill' &&
                cx(
                  'rounded-lg px-3 py-1.5',
                  on ? 'bg-surface text-ink shadow-card' : 'text-ink-2 hover:text-ink',
                ),
            )}
          >
            {t.label}
            {t.count !== undefined && (
              <span
                className={cx(
                  'num rounded-full px-1.5 text-xs',
                  on ? 'bg-primary-soft text-primary-soft-ink' : 'bg-surface-3 text-ink-2',
                )}
              >
                {t.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Label/value pairs for detail views. */
export function DescriptionList({
  items,
  columns = 3,
}: {
  items: { label: ReactNode; value: ReactNode }[];
  columns?: 2 | 3 | 4;
}) {
  const cols = { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-2 lg:grid-cols-4' }[columns];
  return (
    <dl className={cx('grid grid-cols-1 gap-x-6 gap-y-4', cols)}>
      {items.map((it, i) => (
        <div key={i} className="min-w-0">
          <dt className="text-xs text-ink-3">{it.label}</dt>
          <dd className="mt-1 truncate text-sm font-medium">{it.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A grey placeholder in the shape of what is loading. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx('skeleton rounded-lg', className ?? 'h-4 w-full')} />;
}

/** A page-sized loading placeholder: a header, a few tiles and a table's rows. */
export function PageSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div role="status" aria-label="در حال بارگذاری" className="flex flex-col gap-4">
      <Skeleton className="h-8 w-56" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24 rounded-2xl" />
        ))}
      </div>
      <div className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4">
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} className="h-9" />
        ))}
      </div>
    </div>
  );
}

/** Where the user is in a sequence of steps (the setup wizard). */
export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex items-center gap-1.5 sm:gap-2" aria-label="مراحل">
      {steps.map((s, i) => {
        const done = i < current;
        const here = i === current;
        return (
          <li
            key={s}
            className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2"
            aria-current={here ? 'step' : undefined}
          >
            <span
              className={cx(
                'grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold transition-colors',
                done && 'bg-primary text-primary-ink',
                here && 'bg-primary-soft text-primary-soft-ink ring-2 ring-primary',
                !done && !here && 'bg-surface-3 text-ink-3',
              )}
            >
              {done ? (
                <Check className="size-4" strokeWidth={3} aria-label="انجام شد" />
              ) : (
                (i + 1).toLocaleString('fa-IR')
              )}
            </span>
            <span
              className={cx(
                'hidden truncate text-xs lg:block',
                here ? 'font-semibold text-ink' : 'text-ink-3',
              )}
            >
              {s}
            </span>
            {i < steps.length - 1 && (
              <span className={cx('h-0.5 min-w-3 grow rounded-full', done ? 'bg-primary' : 'bg-surface-3')} />
            )}
          </li>
        );
      })}
    </ol>
  );
}
