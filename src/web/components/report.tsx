// What every report page shares: its period and choices kept in the address (so a link, the back
// button and a bookmark bring the same report back), a filter row that does not print, a line that
// does print saying which store and period the figures are for, and the print button.

import { BookmarkCheck, BookmarkPlus, Columns3, Printer } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { formatJalali, type PeriodKey, periodRange } from '#iran/jalali.ts';
import { Button, Checkbox, Dialog, Field, fa, PageHeader, PeriodPicker, TextInput } from '#ui/index.ts';
import { useSettings } from '../lib/hooks.ts';
import { useReportPrefs } from '../lib/report-prefs.ts';
import { Toolbar } from './page.tsx';

export type Range = { from: string | null; to: string | null };

/** The report's period, from the address; `fallback` until the user picks one. */
export function useRange(fallback: PeriodKey = 'month'): [Range, (r: Range) => void] {
  const [params, setParams] = useSearchParams();
  const from = params.get('from');
  const to = params.get('to');
  const range = from || to ? { from, to } : periodRange(fallback);
  const set = (r: Range) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        for (const k of ['from', 'to'] as const) {
          if (r[k]) next.set(k, r[k]);
          else next.delete(k);
        }
        return next;
      },
      { replace: true },
    );
  return [range, set];
}

/** One choice of the report (a dimension, a side), from the address. */
export function useChoice<T extends string>(
  name: string,
  allowed: readonly T[],
  fallback: T,
): [T, (v: T) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get(name) as T | null;
  const value = raw && allowed.includes(raw) ? raw : fallback;
  const set = (v: T) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.set(name, v);
        return next;
      },
      { replace: true },
    );
  return [value, set];
}

/** «از ۱ آذر ۱۴۰۵ تا ۲۶ آذر ۱۴۰۵». */
export function periodText(r: Range): string {
  if (r.from && r.to)
    return r.from === r.to
      ? formatJalali(r.from, 'long')
      : `از ${formatJalali(r.from, 'long')} تا ${formatJalali(r.to, 'long')}`;
  if (r.from) return `از ${formatJalali(r.from, 'long')}`;
  if (r.to) return `تا ${formatJalali(r.to, 'long')}`;
  return 'همه دوره‌ها';
}

export function ReportPage({
  title,
  subtitle,
  range,
  onRange,
  filters,
  actions,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  /** The period, when the report has one: a period menu in the filter row and on paper. */
  range?: Range;
  onRange?: (r: Range) => void;
  filters?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const settings = useSettings();
  return (
    <>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          <>
            {actions}
            <SaveReport title={title} range={range} />
            <span className="max-sm:hidden">
              <Button variant="ghost" icon={<Printer className="size-4" />} onClick={() => window.print()}>
                چاپ
              </Button>
            </span>
          </>
        }
      />
      <p className="mb-3 hidden text-sm print:block">
        {settings?.store.name ? `${settings.store.name} — ` : ''}
        {range ? periodText(range) : ''}
      </p>
      {(range || filters) && (
        <div className="no-print mb-4 rounded-xl border border-line bg-surface shadow-card [&>div]:border-b-0">
          <Toolbar>
            {range && onRange && <PeriodPicker from={range.from} to={range.to} onChange={onRange} />}
            {filters}
          </Toolbar>
        </div>
      )}
      <div className="flex flex-col gap-4">{children}</div>
    </>
  );
}

/** «۱۲٫۵٪» of a part in a whole, or «—» when the whole is zero. */
export const share = (part: number, whole: number) =>
  whole ? `${fa(Math.round((part / whole) * 1000) / 10)}٪` : '—';

/** «ذخیره در گزارش‌های من»: keeps this report, with every choice made on it, under a name of the user's. */
function SaveReport({ title, range }: { title: string; range?: Range }) {
  const here = useLocation();
  const { saved, save } = useReportPrefs();
  const url = here.pathname + here.search;
  const kept = saved.find((r) => r.url === url);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!name?.trim()) return;
    setBusy(true);
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const ok = await save(
      { saved: [...saved, { id, title: name.trim(), url }] },
      'در «گزارش‌های من» ذخیره شد',
    );
    setBusy(false);
    if (ok) setName(null);
  };
  return (
    <span className="no-print">
      {kept ? (
        <Button
          variant="ghost"
          icon={<BookmarkCheck className="size-4" />}
          onClick={() =>
            void save({ saved: saved.filter((r) => r.id !== kept.id) }, 'از «گزارش‌های من» برداشته شد')
          }
          title="برداشتن از گزارش‌های من"
        >
          در گزارش‌های من
        </Button>
      ) : (
        <Button
          variant="ghost"
          icon={<BookmarkPlus className="size-4" />}
          onClick={() => setName(range ? `${title}، ${periodText(range)}` : title)}
        >
          ذخیره گزارش
        </Button>
      )}
      <Dialog
        open={name !== null}
        onClose={() => setName(null)}
        title="ذخیره در گزارش‌های من"
        description="همین گزارش با همین دوره و انتخاب‌ها، در بالای صفحه گزارش‌ها می‌آید"
        size="sm"
        busy={busy}
        footer={
          <>
            <Button variant="secondary" onClick={() => setName(null)}>
              انصراف
            </Button>
            <Button loading={busy} disabled={!name?.trim()} onClick={() => void submit()}>
              ذخیره
            </Button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Field label="نام گزارش">
            {(id) => (
              <TextInput id={id} autoFocus value={name ?? ''} onChange={(e) => setName(e.target.value)} />
            )}
          </Field>
        </form>
      </Dialog>
    </span>
  );
}

/** «ستون‌ها»: which columns of a report's table this user sees (kept for them on the server). */
export function ColumnChooser({
  columns,
  hidden,
  onChange,
  locked = columns[0]?.key,
}: {
  columns: { key: string; header: ReactNode }[];
  hidden: Set<string>;
  onChange: (hidden: string[]) => void;
  /** The column that names the row, which always stays (the first unless said). */
  locked?: string;
}) {
  const [open, setOpen] = useState(false);
  const shown = columns.filter((c) => !hidden.has(c.key)).length;
  return (
    <>
      <Button variant="secondary" icon={<Columns3 className="size-4" />} onClick={() => setOpen(true)}>
        ستون‌ها {hidden.size > 0 && <span className="num text-ink-3">({fa(shown)})</span>}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="ستون‌های جدول" size="sm">
        <div className="flex flex-col gap-2">
          {columns.map((c) => (
            <Checkbox
              key={c.key}
              label={c.header}
              checked={!hidden.has(c.key)}
              disabled={c.key === locked}
              onChange={(on) => onChange(on ? [...hidden].filter((k) => k !== c.key) : [...hidden, c.key])}
            />
          ))}
        </div>
        {hidden.size > 0 && (
          <button
            type="button"
            className="mt-3 text-sm text-primary hover:underline"
            onClick={() => onChange([])}
          >
            نمایش همه ستون‌ها
          </button>
        )}
      </Dialog>
    </>
  );
}
