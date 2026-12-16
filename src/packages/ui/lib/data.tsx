// Tables, pagination and the search-as-you-type picker used for products, parties and accounts.
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { cx, EmptyState, Spinner } from './core.tsx';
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

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  empty = 'موردی یافت نشد',
  onRowClick,
  dense,
  className,
}: {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T, index: number) => string | number;
  loading?: boolean;
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
  dense?: boolean;
  className?: string;
}) {
  const align = (a?: Column<T>['align']) =>
    a === 'end' ? 'text-end' : a === 'center' ? 'text-center' : 'text-start';
  const hasFooter = columns.some((c) => c.footer !== undefined);
  const pad = dense ? 'px-3 py-1.5' : 'px-4 py-2.5';
  return (
    <div className={cx('relative overflow-x-auto', className)}>
      {/* table-stack: on phones each row is a card (theme.css), so nothing scrolls sideways. */}
      <table className="table-stack w-full border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-surface-2">
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={cx(
                  'border-b border-line font-medium whitespace-nowrap text-ink-2',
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
        <tbody className={cx(loading && rows && 'opacity-50 transition-opacity')}>
          {rows?.map((row, i) => (
            <tr
              key={rowKey(row, i)}
              tabIndex={onRowClick ? 0 : undefined}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onKeyDown={onRowClick ? (e) => e.key === 'Enter' && onRowClick(row) : undefined}
              className={cx(
                'border-b border-line last:border-b-0',
                onRowClick && 'cursor-pointer hover:bg-surface-2 focus-visible:bg-surface-2',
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
        <div className="grid place-items-center py-16 text-ink-3">
          <Spinner />
        </div>
      )}
      {rows && rows.length === 0 && <EmptyState title={empty} />}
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
    return total > 0 ? <p className="px-4 py-3 text-xs text-ink-3">{fa(total)} مورد</p> : null;
  return (
    <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-sm">
      <span className="text-xs text-ink-3">
        {fa(total)} مورد · صفحه {fa(page)} از {fa(pages)}
      </span>
      <div className="flex gap-1">
        <button
          type="button"
          aria-label="صفحه قبل"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          className="grid size-8 place-items-center rounded-lg hover:bg-surface-2 disabled:opacity-40"
        >
          <ChevronRight className="size-4" />
        </button>
        <button
          type="button"
          aria-label="صفحه بعد"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
          className="grid size-8 place-items-center rounded-lg hover:bg-surface-2 disabled:opacity-40"
        >
          <ChevronLeft className="size-4" />
        </button>
      </div>
    </div>
  );
}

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
  return (
    <div className={cx('relative', className)}>
      <Search className="pointer-events-none absolute inset-y-0 right-3 my-auto size-4 text-ink-3" />
      <input
        type="search"
        className="input pr-9"
        placeholder={placeholder}
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
      />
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
  const listId = useId();
  const searchRef = useRef(search);
  searchRef.current = search;
  /** The query `options` answer; a scanner's Enter comes before the search for its code returns. */
  const optionsFor = useRef<string | null>(null);
  /** Enter was pressed before the options for the query arrived: pick the first when they do. */
  const enterWaiting = useRef(false);
  const pickRef = useRef<(o: PickerOption | null) => void>(() => {});

  useEffect(() => {
    if (!editing) return;
    let live = true;
    setBusy(true);
    const t = setTimeout(async () => {
      try {
        const found = await searchRef.current(q);
        if (live) {
          setOptions(found);
          setActive(0);
          optionsFor.current = q;
          if (enterWaiting.current) {
            enterWaiting.current = false;
            if (found[0]) pickRef.current(found[0]);
          }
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
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, options.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && editing && q !== '' && optionsFor.current !== q) {
      e.preventDefault();
      enterWaiting.current = true;
    } else if (e.key === 'Enter' && editing && options[active]) {
      e.preventDefault();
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
        aria-invalid={invalid || undefined}
        autoComplete="off"
        autoFocus={autoFocus}
        className={cx('input', inputClassName)}
        placeholder={placeholder}
        value={editing ? q : (selected?.label ?? '')}
        onFocus={() => setEditing(true)}
        onBlur={() => setTimeout(() => setEditing(false), 150)}
        data-scan
        onChange={(e) => {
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
          className="absolute top-full right-0 left-0 z-50 mt-1 max-h-72 animate-pop-in overflow-y-auto rounded-xl border border-line bg-surface py-1 shadow-pop"
        >
          {busy && options.length === 0 && (
            <div className="px-3 py-2 text-sm text-ink-3">
              <Spinner className="size-4" />
            </div>
          )}
          {!busy && options.length === 0 && (
            <div className="px-3 py-2 text-sm text-ink-3">موردی یافت نشد</div>
          )}
          {options.map((o, i) => (
            <div
              key={o.id}
              role="option"
              tabIndex={-1}
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(o);
              }}
              onMouseEnter={() => setActive(i)}
              className={cx(
                'flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm',
                i === active && 'bg-primary-soft',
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
