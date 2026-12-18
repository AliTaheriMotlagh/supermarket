// The card every dashboard widget sits in: its name, period, the table view of its chart and, while
// arranging, its controls.

import { ChevronLeft, TableProperties } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link } from 'react-router';
import type { Widget } from '#contracts/preferences.ts';
import { formatMoney } from '#iran/money.ts';
import { type Column, cx, DataTable, Skeleton } from '#ui/index.ts';
import { chartOf, subtitleOf, titleOf } from './layout.ts';

export const whole = (rial: number) => Math.round(rial / 10) * 10;
export const toman = (rial: number) => formatMoney(whole(rial));
export const pct = (now: number, before: number) =>
  before === 0 ? null : Math.round(((now - before) / before) * 100);
export const MINUTE = 60_000;

export type Table<T> = { columns: Column<T>[]; rows: T[]; rowKey: (r: T, i: number) => string | number };

/** A widget's card: its name, period, the table-view switch for a chart, and (while arranging) its controls. */
export function Frame<T>({
  widget,
  controls,
  table,
  link,
  children,
  loading,
}: {
  widget: Widget;
  controls?: ReactNode;
  table?: Table<T>;
  link?: { to: string; label: string };
  children: ReactNode;
  loading?: boolean;
}) {
  const [asTable, setAsTable] = useState(false);
  const title = titleOf(widget);
  const subtitle = subtitleOf(widget);
  const headingId = `widget-${widget.id}`;
  return (
    <section
      aria-labelledby={headingId}
      className="flex h-full min-w-0 flex-col rounded-xl border border-line bg-surface p-4 shadow-card"
    >
      <header className="mb-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id={headingId} className="truncate text-[0.9375rem] font-semibold">
            {title}
          </h2>
          {subtitle && <p className="mt-0.5 text-xs text-ink-2">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {table && !controls && chartOf(widget) !== 'table' && (
            <button
              type="button"
              aria-pressed={asTable}
              onClick={() => setAsTable((v) => !v)}
              className={cx(
                'inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-xs text-ink-2 hover:bg-surface-2 pointer-coarse:min-h-10',
                asTable && 'bg-surface-2 text-ink',
              )}
            >
              <TableProperties className="size-3.5" aria-hidden />
              جدول
            </button>
          )}
          {controls}
        </div>
      </header>
      <div className="min-h-0 grow">
        {loading ? (
          <Skeleton className="h-40 w-full" />
        ) : table && (asTable || chartOf(widget) === 'table') ? (
          <div className="max-h-72 overflow-y-auto">
            <DataTable columns={table.columns} rows={table.rows} rowKey={table.rowKey} dense />
          </div>
        ) : (
          children
        )}
      </div>
      {link && (
        <Link
          to={link.to}
          className="mt-3 inline-flex min-h-8 items-center gap-1 self-start rounded-lg px-1 text-xs font-medium text-primary hover:underline pointer-coarse:min-h-10"
        >
          {link.label}
          <ChevronLeft className="size-3.5" aria-hidden />
        </Link>
      )}
    </section>
  );
}

export const Nothing = ({ children = 'هنوز چیزی ثبت نشده' }: { children?: ReactNode }) => (
  <p className="py-8 text-center text-sm text-ink-3">{children}</p>
);
