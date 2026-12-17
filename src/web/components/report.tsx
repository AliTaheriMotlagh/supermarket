// What every report page shares: its period and choices kept in the address (so a link, the back
// button and a bookmark bring the same report back), a filter row that does not print, a line that
// does print saying which store and period the figures are for, and the print button.

import { Printer } from 'lucide-react';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { formatJalali, type PeriodKey, periodRange } from '#iran/jalali.ts';
import { Button, fa, PageHeader, PeriodPicker } from '#ui/index.ts';
import { useSettings } from '../lib/hooks.ts';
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
