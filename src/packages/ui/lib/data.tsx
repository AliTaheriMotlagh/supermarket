// Tables, pagination and the search-as-you-type picker used for products, parties and accounts.
import { ChevronLeft, ChevronRight, Search, SearchX, X } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { cx, EmptyState, Kbd, Skeleton, Spinner } from './core.tsx';
import { fa } from './iran.tsx';

export type Column<T> = {
  key: string;
  header: ReactNode;
  cell: (row: T, index: number) => ReactNode;
  /** 'end' for amounts and quantities (ones digits line up). */
  align?: 'start' | 'end' | 'center';
  className?: string;
  footer?: ReactNode;
  /** On phones rows become cards of «label: value»; `hide` leaves this column out there. */
  mobile?: 'hide';
};

/** The column's name beside its value in a phone card (a header that is not text names nothing). */
const labelOf = (header: ReactNode) => (typeof header === 'string' ? header : undefined);

/** ↑↓ step through a table's openable rows, Home and End go to the first and the last. */
function moveRow(e: KeyboardEvent<HTMLTableSectionElement>) {
  const row = (e.target as HTMLElement).closest('tr');
  if (!row || row !== e.target) return;
  const rows = [...e.currentTarget.querySelectorAll<HTMLTableRowElement>('tr[tabindex]')];
  const i = rows.indexOf(row);
  const next =
    e.key === 'ArrowDown'
      ? rows[i + 1]
      : e.key === 'ArrowUp'
        ? rows[i - 1]
        : e.key === 'Home'
          ? rows[0]
          : e.key === 'End'
            ? rows.at(-1)
            : undefined;
  if (!next) return;
  e.preventDefault();
  next.focus();
  next.scrollIntoView?.({ block: 'nearest' });
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  empty = 'موردی یافت نشد',
  onRowClick,
  dense,
  className,
  rowClassName,
}: {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T, index: number) => string | number;
  loading?: boolean;
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
  dense?: boolean;
  className?: string;
  /** Extra classes for a row (a selected or overdue row). */
  rowClassName?: (row: T, index: number) => string | undefined;
}) {
  const align = (a?: Column<T>['align']) =>
    a === 'end' ? 'text-end' : a === 'center' ? 'text-center' : 'text-start';
  const hasFooter = columns.some((c) => c.footer !== undefined);
  const pad = dense ? 'px-3 py-1.5' : 'px-4 py-2.5';
  return (
    <div className={cx('relative overflow-x-auto', className)}>
      {/* table-stack: on phones each row is a card (theme.css), so nothing scrolls sideways. */}
      <table className="table-stack w-full border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-surface-2/95 backdrop-blur-sm">
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={cx(
                  'border-b border-line text-xs font-semibold whitespace-nowrap text-ink-2',
                  pad,
                  align(c.align),
                  c.className,
                )}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={cx(loading && rows && 'opacity-50 transition-opacity')} onKeyDown={moveRow}>
          {rows?.map((row, i) => (
            <tr
              key={rowKey(row, i)}
              tabIndex={onRowClick ? 0 : undefined}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onKeyDown={
                onRowClick
                  ? (e) => {
                      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                      e.preventDefault();
                      onRowClick(row);
                    }
                  : undefined
              }
              className={cx(
                'border-b border-line transition-colors last:border-b-0',
                onRowClick &&
                  'cursor-pointer hover:bg-surface-2/70 focus-visible:bg-primary-soft/50 focus-visible:outline-none',
                rowClassName?.(row, i),
              )}
            >
              {columns.map((c) => (
                <td
                  key={c.key}
                  data-label={labelOf(c.header)}
                  data-mobile={c.mobile}
                  className={cx(pad, align(c.align), c.align === 'end' && 'num', c.className)}
                >
                  {c.cell(row, i)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {hasFooter && rows && rows.length > 0 && (
          <tfoot className="bg-surface-2 font-semibold">
            <tr>
              {columns.map((c) => (
                <td
                  key={c.key}
                  data-label={c.footer === undefined || c.footer === null ? undefined : labelOf(c.header)}
                  className={cx('border-t border-line', pad, align(c.align), c.align === 'end' && 'num')}
                >
                  {c.footer}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
      {!rows && loading && (
        <div role="status" aria-label="در حال بارگذاری" className="flex flex-col gap-2 p-4">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-8" />
          ))}
        </div>
      )}
      {rows && rows.length === 0 && <EmptyState icon={<SearchX />} title={empty} />}
    </div>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize)
    return total > 0 ? (
      <p className="border-t border-line px-4 py-3 text-xs text-ink-3">{fa(total)} مورد</p>
    ) : null;
  // The first, the last, and two on each side of the current page.
  const shown = [...new Set([1, page - 2, page - 1, page, page + 1, page + 2, pages])]
    .filter((p) => p >= 1 && p <= pages)
    .sort((a, b) => a - b);
  const btn = 'grid size-8 place-items-center rounded-lg text-sm transition-colors pointer-coarse:size-10';
  return (
    <nav
      aria-label="صفحه‌ها"
      className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2.5 text-sm"
    >
      <span className="text-xs text-ink-3">
        {fa((page - 1) * pageSize + 1)}–{fa(Math.min(page * pageSize, total))} از {fa(total)} مورد
      </span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label="صفحه قبل"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          className={cx(btn, 'hover:bg-surface-2 disabled:opacity-40')}
        >
          <ChevronRight className="size-4" />
        </button>
        {shown.map((p, i) => (
          <span key={p} className="flex items-center gap-1">
            {i > 0 && p - shown[i - 1]! > 1 && <span className="px-0.5 text-ink-3">…</span>}
            <button
              type="button"
              aria-label={`صفحه ${fa(p)}`}
              aria-current={p === page ? 'page' : undefined}
              onClick={() => onPage(p)}
              className={cx(
                btn,
                'num',
                p === page ? 'bg-primary font-semibold text-primary-ink' : 'text-ink-2 hover:bg-surface-2',
              )}
            >
              {fa(p)}
            </button>
          </span>
        ))}
        <button
          type="button"
          aria-label="صفحه بعد"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
          className={cx(btn, 'hover:bg-surface-2 disabled:opacity-40')}
        >
          <ChevronLeft className="size-4" />
        </button>
      </div>
    </nav>
  );
}

/** The page's search field: «/» jumps to it from anywhere on the page (the app shell listens). */
export function SearchBox({
  value,
  onChange,
  placeholder = 'جستجو…',
  autoFocus,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <div className={cx('relative', className)}>
      <Search className="pointer-events-none absolute inset-y-0 right-3 my-auto size-4 text-ink-3" />
      <input
        type="search"
        data-page-search
        className="input pr-9 pl-9"
        placeholder={placeholder}
        aria-label={placeholder.replace(/…$/, '')}
        value={value}
        autoFocus={autoFocus}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value) {
            e.stopPropagation();
            onChange('');
          }
        }}
        onChange={(e) => onChange(e.target.value)}
      />
      {value ? (
        <button
          type="button"
          aria-label="پاک کردن جستجو"
          className="absolute inset-y-0 left-1.5 my-auto grid size-7 place-items-center rounded-md text-ink-3 hover:bg-surface-2 hover:text-ink"
          onClick={() => onChange('')}
        >
          <X className="size-4" />
        </button>
      ) : (
        !focused && <Kbd className="pointer-events-none absolute inset-y-0 left-2.5 my-auto h-5">/</Kbd>
      )}
    </div>
  );
}

export type PickerOption = { id: number; label: string; hint?: string };

/**
 * Type to search, arrows to move, Enter to pick. `search` runs (debounced) on every change; `selected`
 * is what the field shows when it is not being edited.
 */
export function Picker({
  selected,
  onPick,
  search,
  placeholder = 'جستجو…',
  invalid,
  id,
  autoFocus,
  clearable,
  inputClassName,
}: {
  selected: PickerOption | null;
  onPick: (option: PickerOption | null) => void;
  search: (q: string) => Promise<PickerOption[]>;
  placeholder?: string;
  invalid?: boolean;
  id?: string;
  autoFocus?: boolean;
  clearable?: boolean;
  inputClassName?: string;
}) {
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(false);
  const [options, setOptions] = useState<PickerOption[]>([]);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const listId = useId();
  const searchRef = useRef(search);
  searchRef.current = search;
  /** The query `options` answer; a scanner's Enter comes before the search for its code returns. */
  const optionsFor = useRef<string | null>(null);
  /** Enter was pressed before the options for the query arrived: pick the first when they do. */
  const enterWaiting = useRef(false);
  const pickRef = useRef<(o: PickerOption | null) => void>(() => {});
  /** Closing after a blur waits for a click on an option; coming back or typing cancels it. */
  const blurTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(blurTimer.current), []);

  useEffect(() => {
    if (!editing) return;
    let live = true;
    setBusy(true);
    const t = setTimeout(async () => {
      try {
        const found = await searchRef.current(q);
        if (live) {
          setOptions(found);
          setFailed(false);
          setActive(0);
          optionsFor.current = q;
          if (enterWaiting.current) {
            enterWaiting.current = false;
            if (found[0]) pickRef.current(found[0]);
          }
        }
      } catch {
        // Offline or the server refused: say so in the list rather than «nothing found».
        if (live) {
          setOptions([]);
          setFailed(true);
          optionsFor.current = null;
          enterWaiting.current = false;
        }
      } finally {
        if (live) setBusy(false);
      }
    }, 180);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, editing]);

  const pick = (o: PickerOption | null) => {
    onPick(o);
    setEditing(false);
    setQ('');
  };
  pickRef.current = pick;
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const last = Math.max(options.length - 1, 0);
    if (e.key === 'ArrowDown' && !editing) {
      e.preventDefault();
      setEditing(true);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      // Past either end the highlight goes round to the other.
      setActive((a) => (e.key === 'ArrowDown' ? (a >= last ? 0 : a + 1) : a <= 0 ? last : a - 1));
    } else if (e.key === 'PageDown' && editing) {
      e.preventDefault();
      setActive((a) => Math.min(a + 6, last));
    } else if (e.key === 'PageUp' && editing) {
      e.preventDefault();
      setActive((a) => Math.max(a - 6, 0));
    } else if (e.key === 'Enter' && editing && q !== '' && optionsFor.current !== q) {
      e.preventDefault();
      enterWaiting.current = true;
    } else if (e.key === 'Enter' && editing && options[active]) {
      e.preventDefault();
      pick(options[active]!);
    } else if (
      e.key === 'Tab' &&
      !e.shiftKey &&
      editing &&
      q !== '' &&
      optionsFor.current === q &&
      options[active]
    ) {
      // Typed, then Tab to the next field: the highlighted match is taken, as in accounting apps.
      pick(options[active]!);
    } else if (e.key === 'Escape' && editing) {
      e.stopPropagation();
      setEditing(false);
      setQ('');
    }
  };

  return (
    <div className="relative w-full">
      <input
        id={id}
        role="combobox"
        aria-expanded={editing}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={editing && options[active] ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        autoComplete="off"
        autoFocus={autoFocus}
        className={cx('input', inputClassName)}
        placeholder={placeholder}
        value={editing ? q : (selected?.label ?? '')}
        // The list opens on typing, a click or ↓ — not on focus, so a field focused when its page
        // opens does not cover the form. Focus selects the shown name: typing replaces it.
        onFocus={(e) => {
          clearTimeout(blurTimer.current);
          e.currentTarget.select();
        }}
        onClick={() => setEditing(true)}
        onBlur={() => {
          blurTimer.current = setTimeout(() => setEditing(false), 150);
        }}
        data-scan
        onChange={(e) => {
          clearTimeout(blurTimer.current);
          enterWaiting.current = false;
          setEditing(true);
          setQ(e.target.value);
          if (clearable && e.target.value === '') onPick(null);
        }}
        onKeyDown={onKeyDown}
      />
      {editing && (
        <div
          id={listId}
          role="listbox"
          className="absolute top-full right-0 left-0 z-50 mt-1 max-h-72 animate-pop-in overflow-y-auto overscroll-contain rounded-xl border border-line bg-surface p-1 shadow-pop"
        >
          {busy && options.length === 0 && (
            <div className="px-3 py-2 text-sm text-ink-3">
              <Spinner className="size-4" />
            </div>
          )}
          {!busy && options.length === 0 && (
            <div className={cx('px-3 py-2 text-sm', failed ? 'text-bad-ink' : 'text-ink-3')}>
              {failed ? 'جستجو انجام نشد؛ اتصال را بررسی کنید و دوباره بنویسید' : 'موردی یافت نشد'}
            </div>
          )}
          {options.map((o, i) => (
            <div
              key={o.id}
              id={`${listId}-${i}`}
              ref={i === active ? (el) => el?.scrollIntoView?.({ block: 'nearest' }) : undefined}
              role="option"
              tabIndex={-1}
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(o);
              }}
              onMouseEnter={() => setActive(i)}
              className={cx(
                'flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm pointer-coarse:py-3',
                i === active && 'bg-primary-soft text-primary-soft-ink',
              )}
            >
              <span className="truncate">{o.label}</span>
              {o.hint && <span className="shrink-0 text-xs text-ink-3">{o.hint}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
