// Iranian display and input: Toman amounts (Persian digits, Latin thousands commas), quantities,
// Jalali dates. Values are always the stored form: Rial integers, thousandths, ISO dates.

import { CalendarDays, ChevronLeft, ChevronRight, Delete } from 'lucide-react';
import {
  type InputHTMLAttributes,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  formatJalali,
  formatJalaliDateTime,
  isoToJalali,
  JALALI_MONTHS,
  jalaliMonthLength,
  jalaliToIso,
  PERIODS,
  type PeriodKey,
  parseJalali,
  periodOf,
  periodRange,
  todayIso,
  WEEKDAYS,
  weekdayOf,
} from '#iran/jalali.ts';
import { formatMoney, parseMoney } from '#iran/money.ts';
import { formatQty, parseQty } from '#iran/quantity.ts';
import { formatNumber, parseNumber, toEnDigits, toFaDigits } from '#iran/text.ts';
import { amountToWords } from '#iran/words.ts';
import { cx } from './core.tsx';
import { Select } from './select.tsx';

export const fa = (n: number | string) => toFaDigits(String(n));

/** Toman with thousands separators; negative amounts in parentheses (accounting style) or with a minus. */
export function Amount({
  rial: exact,
  label = false,
  negative = 'minus',
  className,
  muted,
  whole,
}: {
  rial: number | null | undefined;
  label?: boolean;
  negative?: 'minus' | 'paren';
  className?: string;
  muted?: boolean;
  /** Rounded to whole Toman, for summaries; documents show the Rial remainder of VAT shares. */
  whole?: boolean;
}) {
  if (exact === null || exact === undefined) return <span className="text-ink-3">—</span>;
  const rial = whole ? Math.round(exact / 10) * 10 : exact;
  const text = formatMoney(Math.abs(rial), { label: false });
  const shown = rial < 0 ? (negative === 'paren' ? `(${text})` : `−${text}`) : text;
  return (
    <span className={cx('num whitespace-nowrap', muted && rial === 0 && 'text-ink-3', className)}>
      <bdi dir="ltr">{shown}</bdi>
      {label && <span className="text-[0.85em] text-ink-3"> تومان</span>}
    </span>
  );
}

export function Qty({ milli, unit, className }: { milli: number; unit?: string; className?: string }) {
  return (
    <span className={cx('num whitespace-nowrap', className)}>
      <bdi dir="ltr">{milli < 0 ? `−${formatQty(-milli)}` : formatQty(milli)}</bdi>
      {unit && <span className="ms-1 text-[0.85em] text-ink-3">{unit}</span>}
    </span>
  );
}

export function JDate({ iso, long }: { iso: string | null | undefined; long?: boolean }) {
  if (!iso) return <span className="text-ink-3">—</span>;
  return (
    <span className="num whitespace-nowrap">{formatJalali(iso.slice(0, 10), long ? 'long' : 'numeric')}</span>
  );
}

export function JDateTime({ at }: { at: string | Date | null | undefined }) {
  if (!at) return <span className="text-ink-3">—</span>;
  return <span className="num whitespace-nowrap">{formatJalaliDateTime(at)}</span>;
}

/** Keeps the caret after the same number of digits when the text is reformatted while typing. */
function useFormattedInput(format: (raw: string) => string, external: string) {
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(external);
  const caretDigits = useRef<number | null>(null);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(external);
  }, [external]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || caretDigits.current === null) return;
    let seen = 0;
    let pos = 0;
    while (pos < text.length && seen < caretDigits.current) {
      if (/[\d۰-۹.٫]/.test(text[pos]!)) seen++;
      pos++;
    }
    el.setSelectionRange(pos, pos);
    caretDigits.current = null;
  }, [text]);
  /** Reformats what was typed and returns it: callers parse this, so the value always matches the text. */
  const onChange = (raw: string, caret: number | null) => {
    caretDigits.current = (raw.slice(0, caret ?? raw.length).match(/[\d۰-۹٠-٩.٫]/g) ?? []).length;
    const shown = format(raw);
    setText(shown);
    return shown;
  };
  return { ref, text, setText, onChange, focused, ...useNumberEditing(ref) };
}

/**
 * How a number field edits, the same in every form: entering the field selects what it holds, so
 * typing replaces the old number instead of adding to it (a click inside it again places the caret to
 * correct one digit); Backspace or Delete beside a thousands comma removes the digit next to it, not
 * just the comma, which the field would put straight back.
 */
function useNumberEditing(ref: RefObject<HTMLInputElement | null>) {
  const selectNext = useRef(false);
  return {
    onFocusSelect: () => {
      selectNext.current = true;
      ref.current?.select();
    },
    onMouseUp: (e: ReactMouseEvent<HTMLInputElement>) => {
      // The click that focused the field would put the caret where it landed and drop the selection.
      if (selectNext.current) e.preventDefault();
      selectNext.current = false;
    },
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
      selectNext.current = false;
      const el = e.currentTarget;
      const at = el.selectionStart;
      if (at === null || at !== el.selectionEnd) return;
      if (e.key === 'Backspace' && at > 0 && el.value[at - 1] === ',') el.setSelectionRange(at - 1, at - 1);
      else if (e.key === 'Delete' && el.value[at] === ',') el.setSelectionRange(at + 1, at + 1);
    },
  };
}

const groupDigits = (raw: string, decimals: number) => {
  const en = toEnDigits(raw)
    .replace(/٫/g, '.')
    .replace(/[^\d.]/g, '');
  if (!en) return '';
  const [whole = '', frac] = en.split('.');
  // Beyond 15 digits a number loses its last digits; no amount or quantity is that long.
  const int = whole.replace(/^0+(?=\d)/, '').slice(0, 15);
  const grouped = toFaDigits(BigInt(int || '0').toLocaleString('en-US'));
  return decimals > 0 && frac !== undefined ? `${grouped}٫${toFaDigits(frac.slice(0, decimals))}` : grouped;
};

type NumberFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  invalid?: boolean;
};

/** Amount typed in Toman (Persian or Latin digits), stored as Rial. Shows the amount in words. */
export function MoneyInput({
  value,
  onChange,
  invalid,
  words = true,
  className,
  onFocus,
  onBlur,
  ...rest
}: NumberFieldProps & {
  value: number | null;
  onChange: (rial: number | null) => void;
  /** The amount in words under the field (دو میلیون تومان); off in a table's narrow cells, where it is the field's tooltip. */
  words?: boolean;
}) {
  const external = value === null ? '' : formatNumber(value / 10, { maxDecimals: 1 });
  const f = useFormattedInput((raw) => groupDigits(raw, 1), external);
  const inWords = value ? amountToWords(value) : null;
  const wordsId = rest.id ? `${rest.id}-words` : undefined;
  return (
    <div className="w-full">
      <div className="relative">
        <input
          {...rest}
          ref={f.ref}
          inputMode="decimal"
          dir="ltr"
          className={cx('input num pl-14 text-right', className)}
          aria-invalid={invalid || undefined}
          aria-describedby={cx(rest['aria-describedby'], words && inWords && wordsId) || undefined}
          title={rest.title ?? (!words && inWords ? inWords : undefined)}
          value={f.text}
          onMouseUp={f.onMouseUp}
          onKeyDown={(e) => {
            f.onKeyDown(e);
            rest.onKeyDown?.(e);
          }}
          onFocus={(e) => {
            f.focused.current = true;
            f.onFocusSelect();
            onFocus?.(e);
          }}
          onBlur={(e) => {
            f.focused.current = false;
            f.setText(external);
            onBlur?.(e);
          }}
          onChange={(e) => {
            onChange(parseMoney(f.onChange(e.target.value, e.target.selectionStart)));
          }}
        />
        <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-xs text-ink-3">
          تومان
        </span>
      </div>
      {words && inWords ? (
        <p id={wordsId} className="mt-1 animate-fade-in text-xs leading-5 text-ink-3">
          {inWords}
        </p>
      ) : null}
    </div>
  );
}

/** Quantity in the item's unit, stored in thousandths. Whole units reject decimals. */
export function QtyInput({
  value,
  onChange,
  decimal = true,
  unit,
  invalid,
  className,
  onFocus,
  onBlur,
  ...rest
}: NumberFieldProps & {
  value: number | null;
  onChange: (milli: number | null) => void;
  decimal?: boolean;
  unit?: string;
}) {
  const external = value === null ? '' : formatQty(value);
  const f = useFormattedInput((raw) => groupDigits(raw, decimal ? 3 : 0), external);
  return (
    <div className="relative w-full">
      <input
        {...rest}
        ref={f.ref}
        inputMode={decimal ? 'decimal' : 'numeric'}
        dir="ltr"
        className={cx('input num text-right', unit && 'pl-14', className)}
        aria-invalid={invalid || undefined}
        value={f.text}
        onMouseUp={f.onMouseUp}
        onKeyDown={(e) => {
          f.onKeyDown(e);
          rest.onKeyDown?.(e);
        }}
        onFocus={(e) => {
          f.focused.current = true;
          f.onFocusSelect();
          onFocus?.(e);
        }}
        onBlur={(e) => {
          f.focused.current = false;
          f.setText(external);
          onBlur?.(e);
        }}
        onChange={(e) => {
          onChange(parseQty(f.onChange(e.target.value, e.target.selectionStart)));
        }}
      />
      {unit && (
        <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-xs text-ink-3">
          {unit}
        </span>
      )}
    </div>
  );
}

/** A whole number (minutes, a count, times), typed in either digit set; the unit shows inside the field. */
export function CountInput({
  value,
  onChange,
  unit,
  invalid,
  className,
  onFocus,
  onBlur,
  ...rest
}: NumberFieldProps & { value: number | null; onChange: (n: number | null) => void; unit?: string }) {
  const external = value === null ? '' : groupDigits(String(value), 0);
  const f = useFormattedInput((raw) => groupDigits(raw, 0), external);
  return (
    <div className="relative w-full">
      <input
        {...rest}
        ref={f.ref}
        inputMode="numeric"
        dir="ltr"
        className={cx('input num text-right', unit && 'pl-14', className)}
        aria-invalid={invalid || undefined}
        value={f.text}
        onMouseUp={f.onMouseUp}
        onKeyDown={(e) => {
          f.onKeyDown(e);
          rest.onKeyDown?.(e);
        }}
        onFocus={(e) => {
          f.focused.current = true;
          f.onFocusSelect();
          onFocus?.(e);
        }}
        onBlur={(e) => {
          f.focused.current = false;
          f.setText(external);
          onBlur?.(e);
        }}
        onChange={(e) => {
          const shown = f.onChange(e.target.value, e.target.selectionStart);
          onChange(shown ? Number(toEnDigits(shown).replace(/,/g, '')) : null);
        }}
      />
      {unit && (
        <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-xs text-ink-3">
          {unit}
        </span>
      )}
    </div>
  );
}

/** Percent typed as 5 or 2.5, stored as basis points (500, 250). */
export function PercentInput({
  value,
  onChange,
  invalid,
  className,
  ...rest
}: NumberFieldProps & { value: number | null; onChange: (bp: number | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const editing = useNumberEditing(ref);
  const [text, setText] = useState(value === null ? '' : fa(value / 100));
  useEffect(() => {
    setText((t) =>
      parseNumber(t) === (value === null ? null : value / 100) ? t : value === null ? '' : fa(value / 100),
    );
  }, [value]);
  return (
    <div className="relative w-full">
      <input
        {...rest}
        ref={ref}
        inputMode="decimal"
        dir="ltr"
        className={cx('input num pl-9 text-right', className)}
        aria-invalid={invalid || undefined}
        value={text}
        onMouseUp={editing.onMouseUp}
        onFocus={(e) => {
          editing.onFocusSelect();
          rest.onFocus?.(e);
        }}
        onChange={(e) => {
          setText(e.target.value);
          const n = parseNumber(e.target.value);
          onChange(n === null ? null : Math.round(n * 100));
        }}
      />
      <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-sm text-ink-3">
        ٪
      </span>
    </div>
  );
}

/** Jalali date field: type «۱۴۰۵/۹/۲۵» or pick from the calendar. Value is an ISO date. */
export function DateInput({
  value,
  onChange,
  invalid,
  id,
  placeholder = '۱۴۰۵/۰۱/۰۱',
  clearable,
}: {
  value: string | null;
  onChange: (iso: string | null) => void;
  invalid?: boolean;
  id?: string;
  placeholder?: string;
  clearable?: boolean;
}) {
  const [text, setText] = useState(value ? formatJalali(value) : '');
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setText(value ? formatJalali(value) : ''), [value]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const commit = () => {
    if (!text.trim()) return onChange(clearable ? null : value);
    const iso = parseJalali(text);
    if (iso) onChange(iso);
    else setText(value ? formatJalali(value) : '');
  };
  return (
    <div ref={box} className="relative w-full">
      <input
        id={id}
        dir="ltr"
        className="input num pl-10 text-right"
        aria-invalid={invalid || undefined}
        placeholder={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          }
          if (e.key === 'ArrowDown' && e.altKey) setOpen(true);
        }}
      />
      <button
        type="button"
        aria-label="انتخاب از تقویم"
        className="absolute inset-y-0 left-1 grid w-8 place-items-center text-ink-3 hover:text-ink"
        onClick={() => setOpen((o) => !o)}
      >
        <CalendarDays className="size-4.5" />
      </button>
      {open && (
        <div className="absolute top-full right-0 z-50 mt-1 animate-pop-in">
          <Calendar
            value={value}
            onPick={(iso) => {
              onChange(iso);
              setOpen(false);
            }}
          />
        </div>
      )}
    </div>
  );
}

export function Calendar({ value, onPick }: { value: string | null; onPick: (iso: string) => void }) {
  const today = todayIso();
  const start = isoToJalali(value ?? today);
  const [view, setView] = useState({ jy: start.jy, jm: start.jm });
  const first = jalaliToIso(view.jy, view.jm, 1);
  const lead = weekdayOf(first);
  const days = jalaliMonthLength(view.jy, view.jm);
  const move = (delta: number) =>
    setView((v) => {
      const m = v.jm + delta;
      return m < 1 ? { jy: v.jy - 1, jm: 12 } : m > 12 ? { jy: v.jy + 1, jm: 1 } : { jy: v.jy, jm: m };
    });
  return (
    <div className="w-72 rounded-xl border border-line bg-surface p-3 shadow-pop">
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          aria-label="ماه قبل"
          className="grid size-8 place-items-center rounded-lg hover:bg-surface-2"
          onClick={() => move(-1)}
        >
          <ChevronRight className="size-4" />
        </button>
        <span className="text-sm font-semibold">
          {JALALI_MONTHS[view.jm - 1]} {fa(view.jy)}
        </span>
        <button
          type="button"
          aria-label="ماه بعد"
          className="grid size-8 place-items-center rounded-lg hover:bg-surface-2"
          onClick={() => move(1)}
        >
          <ChevronLeft className="size-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center text-xs">
        {WEEKDAYS.map((w) => (
          <span key={w} className="py-1 text-ink-3" title={w}>
            {w[0]}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`lead-${i}`} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const iso = jalaliToIso(view.jy, view.jm, i + 1);
          return (
            <button
              key={iso}
              type="button"
              onClick={() => onPick(iso)}
              className={cx(
                'num grid h-8 place-items-center rounded-lg text-sm transition-colors',
                iso === value ? 'bg-primary text-primary-ink' : 'hover:bg-surface-2',
                iso === today && iso !== value && 'font-bold text-primary',
              )}
            >
              {fa(i + 1)}
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex justify-end border-t border-line pt-2">
        <button type="button" className="text-xs font-medium text-primary" onClick={() => onPick(today)}>
          امروز
        </button>
      </div>
    </div>
  );
}

/** Two date fields for a report period. */
export function DateRange({
  from,
  to,
  onChange,
}: {
  from: string | null;
  to: string | null;
  onChange: (r: { from: string | null; to: string | null }) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <div className="w-36">
        <DateInput
          value={from}
          clearable
          onChange={(v) => onChange({ from: v, to })}
          placeholder="از تاریخ"
        />
      </div>
      <span className="text-ink-3">تا</span>
      <div className="w-36">
        <DateInput value={to} clearable onChange={(v) => onChange({ from, to: v })} placeholder="تا تاریخ" />
      </div>
    </div>
  );
}

/**
 * A report's period: a menu of the usual ones (امروز، این ماه، فصل قبل، امسال…) and, for «بازه
 * دلخواه», two dates. The menu shows the period the range is, whichever way it was chosen.
 */
export function PeriodPicker({
  from,
  to,
  onChange,
  periods = Object.keys(PERIODS) as PeriodKey[],
}: {
  from: string | null;
  to: string | null;
  onChange: (r: { from: string | null; to: string | null }) => void;
  periods?: PeriodKey[];
}) {
  const preset = periodOf({ from, to });
  const [custom, setCustom] = useState(preset === null || !periods.includes(preset));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        className="w-auto"
        aria-label="دوره گزارش"
        value={custom ? 'custom' : (preset ?? 'custom')}
        onChange={(e) => {
          const v = e.target.value;
          if (v === 'custom') return setCustom(true);
          setCustom(false);
          onChange(periodRange(v as PeriodKey));
        }}
      >
        {periods.map((k) => (
          <option key={k} value={k}>
            {PERIODS[k]}
          </option>
        ))}
        <option value="custom">بازه دلخواه…</option>
      </Select>
      {custom && <DateRange from={from} to={to} onChange={onChange} />}
    </div>
  );
}

/**
 * Digits for a touch screen: edits a whole-Toman amount (stored as Rial) key by key. «۰۰۰» adds three
 * zeros, ⌫ removes the last digit, «پاک» empties it.
 */
export function NumberPad({
  value,
  onChange,
  className,
}: {
  value: number | null;
  onChange: (rial: number | null) => void;
  className?: string;
}) {
  const toman = value === null ? 0 : Math.floor(value / 10);
  const set = (t: number) => onChange(t > 0 ? t * 10 : null);
  // Past 15 digits a number stops being exact; no till sees such an amount.
  const append = (digits: string) => {
    const next = `${toman || ''}${digits}`.replace(/^0+/, '');
    if (next.length <= 13) set(Number(next || '0'));
  };
  const keys: { label: ReactNode; aria: string; press: () => void; tone?: string }[] = [
    ...['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => ({
      label: fa(d),
      aria: fa(d),
      press: () => append(d),
    })),
    { label: '۰۰۰', aria: 'سه صفر', press: () => append('000') },
    { label: '۰', aria: '۰', press: () => append('0') },
    {
      label: <Delete className="size-5" />,
      aria: 'پاک کردن یک رقم',
      press: () => set(Math.floor(toman / 10)),
    },
  ];
  return (
    <div className={cx('grid grid-cols-3 gap-1.5', className)} dir="ltr">
      {keys.map((k) => (
        <button
          key={k.aria}
          type="button"
          aria-label={k.aria}
          // Keep the focus (and the caret) in the field the pad is typing into.
          onMouseDown={(e) => e.preventDefault()}
          onClick={k.press}
          className="num grid h-12 place-items-center rounded-xl border border-line bg-surface text-lg font-semibold shadow-xs transition-colors select-none hover:bg-surface-2 active:bg-surface-3"
        >
          {k.label}
        </button>
      ))}
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onChange(null)}
        className="col-span-3 h-10 rounded-xl text-sm text-ink-2 hover:bg-surface-2"
      >
        پاک کردن مبلغ
      </button>
    </div>
  );
}
