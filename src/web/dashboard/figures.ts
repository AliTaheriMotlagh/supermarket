// What a custom widget shows, worked out from the store's day-by-day figures: the formula over the
// whole period, over each day, week or month of it, and over the period before; the tone its rules
// give; how the figure reads. Pure, so it is tested without a browser.

import type { FigureFormat, Group, Rule, Tone } from '#contracts/preferences.ts';
import type { DailyRow } from '#contracts/reports.ts';
import {
  addDays,
  daysBetween,
  formatJalali,
  type IsoDate,
  monthKey,
  monthLabel,
  weekdayOf,
} from '#iran/jalali.ts';
import { formatMoney } from '#iran/money.ts';
import { toFaDigits } from '#iran/text.ts';
import { type Expr, evaluate, type Values } from './formula.ts';

type Balances = { cash: number; receivables: number; payables: number };

/** The period of the same length just before. */
export function previousRange(r: { from: IsoDate; to: IsoDate }): { from: IsoDate; to: IsoDate } {
  const days = daysBetween(r.from, r.to) + 1;
  return { from: addDays(r.from, -days), to: addDays(r.from, -1) };
}

/** The daily figures added up, with the number of days and, if known, today's balances. */
export function totals(rows: readonly DailyRow[], balances?: Balances | null): Values {
  const v: Values = {
    sales: 0,
    profit: 0,
    receipts: 0,
    returns: 0,
    purchases: 0,
    expenses: 0,
    days: rows.length,
  };
  for (const r of rows) {
    v.sales! += r.sales;
    v.profit! += r.profit;
    v.receipts! += r.receipts;
    v.returns! += r.returns;
    v.purchases! += r.purchases;
    v.expenses! += r.expenses;
  }
  return balances ? { ...v, ...balances } : v;
}

/** The formula over each day, week (from Saturday) or month of the period, oldest first. */
export function series(
  expr: Expr,
  rows: readonly DailyRow[],
  group: Group,
): { key: string; label: string; value: number | null }[] {
  const buckets = new Map<string, { label: string; rows: DailyRow[] }>();
  for (const r of rows) {
    const key =
      group === 'day' ? r.date : group === 'month' ? monthKey(r.date) : addDays(r.date, -weekdayOf(r.date));
    const label =
      group === 'day'
        ? formatJalali(r.date).slice(5)
        : group === 'month'
          ? monthLabel(key)
          : `هفته ${formatJalali(key).slice(5)}`;
    const b = buckets.get(key) ?? { label, rows: [] };
    b.rows.push(r);
    buckets.set(key, b);
  }
  return [...buckets].map(([key, b]) => ({ key, label: b.label, value: evaluate(expr, totals(b.rows)) }));
}

/** A raw figure (Rial for money) in the units the user reads and writes rules in (Toman for money). */
export const shown = (value: number, format: FigureFormat) => (format === 'money' ? value / 10 : value);

/** «۱۲,۵۰۰ تومان», «۲۴٫۵٪», «۴۰». */
export function formatFigure(value: number | null, format: FigureFormat): string {
  if (value === null || !Number.isFinite(value)) return '—';
  if (format === 'money') return formatMoney(Math.round(value / 10) * 10, { label: false });
  const rounded = Math.round(value * (Math.abs(value) < 100 ? 10 : 1)) / (Math.abs(value) < 100 ? 10 : 1);
  const text = toFaDigits(rounded.toLocaleString('en-US')).replace('.', '٫');
  return format === 'percent' ? `${text}٪` : text;
}

/** The tone of the first rule that holds for the figure as the user reads it. */
export function toneOf(value: number | null, format: FigureFormat, rules: readonly Rule[] = []): Tone | null {
  if (value === null) return null;
  const v = shown(value, format);
  return rules.find((r) => (r.op === 'lt' ? v < r.value : v > r.value))?.tone ?? null;
}

/** Change from the period before, in percent; null without a figure to compare with. */
export function change(now: number | null, before: number | null): number | null {
  if (now === null || before === null || before === 0) return null;
  return Math.round(((now - before) / Math.abs(before)) * 1000) / 10;
}

/** Ready-made formulas to start a custom widget from. */
export const PRESETS: { title: string; formula: string; format: FigureFormat; hint: string }[] = [
  {
    title: 'میانگین سبد خرید',
    formula: 'فروش / رسید',
    format: 'money',
    hint: 'هر رسید به طور میانگین چقدر است',
  },
  {
    title: 'حاشیه سود',
    formula: 'سود / فروش × ۱۰۰',
    format: 'percent',
    hint: 'چند درصد فروش سود ناخالص است',
  },
  {
    title: 'سود پس از هزینه‌ها',
    formula: 'سود - هزینه',
    format: 'money',
    hint: 'سود ناخالص منهای اجاره، حقوق و قبوض',
  },
  {
    title: 'نسبت مرجوعی',
    formula: 'مرجوعی / (فروش + مرجوعی) × ۱۰۰',
    format: 'percent',
    hint: 'چه سهمی از فروش برگشت خورده',
  },
  {
    title: 'فروش روزانه میانگین',
    formula: 'فروش / روز',
    format: 'money',
    hint: 'فروش خالص تقسیم بر روزهای دوره',
  },
  {
    title: 'نقد منهای بدهی',
    formula: 'نقد - بدهی',
    format: 'money',
    hint: 'اگر همین حالا همه بدهی‌ها پرداخت شود',
  },
];
