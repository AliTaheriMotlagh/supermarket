// A drop-down that looks the same on every system, with type-to-find in long lists. It keeps the
// native <select>'s interface: `<option>` children, `value`, and `onChange(e)` reading `e.target.value`,
// so every screen got it without changes.
import { Check, ChevronDown, Search } from 'lucide-react';
import {
  type ChangeEvent,
  Children,
  type CSSProperties,
  isValidElement,
  type KeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { searchKey } from '#iran/text.ts';
import { cx } from './core.tsx';

type Option = { value: string; label: string; disabled: boolean };

const textOf = (node: ReactNode): string => {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return '';
};

/** The `<option>`s among the children (also inside fragments and arrays). */
export function optionsOf(children: ReactNode): Option[] {
  const out: Option[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement<{ value?: unknown; disabled?: boolean; children?: ReactNode }>(child)) return;
    if (child.type === 'option') {
      const label = textOf(child.props.children);
      out.push({
        value: child.props.value === undefined ? label : String(child.props.value),
        label,
        disabled: Boolean(child.props.disabled),
      });
    } else out.push(...optionsOf(child.props.children));
  });
  return out;
}

/** Lists longer than this get a search box. */
const SEARCH_FROM = 8;

type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'defaultValue'> & {
  value?: string | number | readonly string[] | null;
  invalid?: boolean;
};

export function Select({
  value,
  onChange,
  invalid,
  disabled,
  className,
  children,
  id,
  autoFocus,
  title,
  name,
  ...rest
}: SelectProps) {
  const options = useMemo(() => optionsOf(children), [children]);
  const current = value === null || value === undefined ? '' : String(value);
  const selected = options.find((o) => o.value === current);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<CSSProperties>({});
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const listId = useId();
  const searchable = options.length > SEARCH_FROM;
  const key = searchKey(q);
  const shown = key ? options.filter((o) => searchKey(o.label).includes(key)) : options;

  const close = (refocus = true) => {
    setOpen(false);
    setQ('');
    if (refocus) trigger.current?.focus();
  };
  const choose = (o: Option | undefined) => {
    if (!o || o.disabled) return;
    close();
    if (o.value !== current)
      onChange?.({
        target: { value: o.value, name },
        currentTarget: { value: o.value, name },
      } as unknown as ChangeEvent<HTMLSelectElement>);
  };
  const placeUnder = () => {
    const r = trigger.current!.getBoundingClientRect();
    const below = innerHeight - r.bottom - 8;
    const above = r.top - 8;
    const up = below < 240 && above > below;
    setPlace({
      position: 'fixed',
      right: innerWidth - r.right,
      minWidth: r.width,
      maxWidth: Math.max(r.width, Math.min(360, innerWidth - 16)),
      ...(up ? { bottom: innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
      maxHeight: Math.min(320, up ? above : below),
    });
  };
  const show = () => {
    if (disabled) return;
    placeUnder();
    setActive(Math.max(0, options.indexOf(selected!)));
    setOpen(true);
  };

  // Close on a click elsewhere. When the page under it scrolls or resizes, the list moves with its
  // field, and closes only once the field is out of sight.
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !trigger.current?.contains(t)) close(false);
    };
    const moved = (e: Event) => {
      if ((e.target instanceof Node && panel.current?.contains(e.target)) || !trigger.current) return;
      const r = trigger.current.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight || r.width === 0) close(false);
      else placeUnder();
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('touchstart', outside);
    addEventListener('scroll', moved, true);
    addEventListener('resize', moved);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('touchstart', outside);
      removeEventListener('scroll', moved, true);
      removeEventListener('resize', moved);
    };
  });
  // Keep the highlighted option in view by scrolling the list alone: scrolling the page would close it.
  useEffect(() => {
    if (!open) return;
    const option = panel.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    const list = option?.parentElement;
    if (!option || !list) return;
    const top = option.offsetTop - list.offsetTop;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (top + option.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = top + option.offsetHeight - list.clientHeight;
  }, [open, active]);

  const onKeys = (e: KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    const step = (d: number) => {
      e.preventDefault();
      let i = active;
      for (let n = 0; n < shown.length; n++) {
        i = (i + d + shown.length) % shown.length;
        if (!shown[i]!.disabled) break;
      }
      setActive(i);
    };
    if (e.key === 'ArrowDown') step(1);
    else if (e.key === 'ArrowUp') step(-1);
    else if (e.key === 'Home') setActive(0);
    else if (e.key === 'End') setActive(shown.length - 1);
    else if (e.key === 'Enter') {
      e.preventDefault();
      choose(shown[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation(); // a select inside a dialog closes, not the dialog
      close();
    } else if (e.key === 'Tab') close(false);
    else if (!searchable && e.key.length === 1) {
      // Short lists: a letter jumps to the next option starting with it.
      const k = searchKey(e.key);
      const from = shown.findIndex((o, i) => i > active && searchKey(o.label).startsWith(k));
      const at = from >= 0 ? from : shown.findIndex((o) => searchKey(o.label).startsWith(k));
      if (at >= 0) setActive(at);
    }
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        id={id}
        name={name}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-invalid={invalid || undefined}
        // Without a label (a filter in a toolbar) it is named by its «all» choice: «همه انبارها».
        aria-label={
          rest['aria-label'] ?? (id ? undefined : (options.find((o) => o.value === '') ?? options[0])?.label)
        }
        title={title}
        disabled={disabled}
        autoFocus={autoFocus}
        onClick={() => (open ? close() : show())}
        onKeyDown={onKeys}
        className={cx('input flex items-center justify-between gap-2 text-start', className)}
      >
        <span className={cx('truncate', !selected?.label && 'text-ink-3')}>{selected?.label || '—'}</span>
        <ChevronDown
          className={cx('size-4 shrink-0 text-ink-3 transition-transform', open && 'rotate-180')}
          aria-hidden
        />
      </button>
      {open && (
        <div
          ref={panel}
          style={place}
          className="z-[60] flex animate-pop-in flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-pop"
        >
          {searchable && (
            <div className="relative border-b border-line p-1.5">
              <Search className="pointer-events-none absolute inset-y-0 right-4 my-auto size-4 text-ink-3" />
              <input
                ref={(el) => {
                  if (el && document.activeElement !== el) el.focus({ preventScroll: true });
                }}
                className="input h-9 pr-8"
                placeholder="جستجو…"
                aria-label="جستجو در فهرست"
                aria-controls={listId}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setActive(0);
                }}
                onKeyDown={onKeys}
              />
            </div>
          )}
          <div
            id={listId}
            role="listbox"
            tabIndex={-1}
            ref={(el) => {
              if (el && !searchable && document.activeElement !== el) el.focus({ preventScroll: true });
            }}
            onKeyDown={onKeys}
            className="overflow-y-auto overscroll-contain p-1 outline-none"
          >
            {shown.length === 0 && <div className="px-3 py-2 text-sm text-ink-3">موردی یافت نشد</div>}
            {shown.map((o, i) => (
              <div
                key={`${o.value}-${i}`}
                role="option"
                tabIndex={-1}
                data-index={i}
                aria-selected={o.value === current}
                aria-disabled={o.disabled || undefined}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(o)}
                onMouseEnter={() => setActive(i)}
                className={cx(
                  'flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm pointer-coarse:py-3',
                  i === active && 'bg-surface-2',
                  o.value === current && 'font-semibold text-primary',
                  o.disabled && 'cursor-not-allowed opacity-50',
                )}
              >
                <span className="truncate">{o.label || '—'}</span>
                {o.value === current && <Check className="size-4 shrink-0" aria-hidden />}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
