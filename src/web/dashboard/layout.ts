// The dashboard's arrangement as data: which widgets a new user starts with, what each kind of widget
// may be set to (chart, period, dimension), and moving one to another place. Pure, so it is tested
// without a browser; the page draws and saves it.

import {
  CHARTS,
  type ChartType,
  type DashboardLayout,
  WIDGETS,
  type Widget,
  type WidgetType,
} from '#contracts/preferences.ts';
import { BREAKDOWNS, type BreakdownBy } from '#contracts/reports.ts';
import { PERIODS, type PeriodKey } from '#iran/jalali.ts';
import { isDaily, tryParse } from './formula.ts';

/** What a kind of widget can be set to; the first chart and the period are its defaults. */
export type WidgetSpec = {
  charts: ChartType[];
  period?: PeriodKey;
  by?: BreakdownBy;
  side?: 'receivable' | 'payable';
  size: Widget['size'];
};

export const SPECS: Record<WidgetType, WidgetSpec> = {
  today: { charts: [], size: 'm' },
  kpis: { charts: [], size: 'm' },
  balances: { charts: [], size: 's' },
  trend: { charts: ['line', 'area', 'column', 'table'], period: 'days30', size: 'm' },
  breakdown: { charts: ['bars', 'column', 'share', 'table'], period: 'week', by: 'product', size: 'm' },
  cashFlow: { charts: ['line', 'table'], period: 'year', size: 'm' },
  pnl: { charts: ['line', 'table'], period: 'year', size: 'm' },
  aging: { charts: ['share', 'bars', 'table'], side: 'receivable', size: 'm' },
  lowStock: { charts: [], size: 's' },
  cheques: { charts: [], size: 's' },
  tasks: { charts: [], size: 's' },
  custom: { charts: ['number', 'line', 'area', 'column', 'meter', 'table'], period: 'month', size: 's' },
};

/** A new custom widget's formula: the average receipt. */
export const DEFAULT_FORMULA = 'فروش / رسید';

/** Dimensions in a natural order (hours, weekdays) read best as columns in that order. */
export const ORDERED_BY: BreakdownBy[] = ['hour', 'weekday'];

/** The charts a widget can be drawn as: hours and weekdays keep their order, as columns or a table. */
function chartsOf(w: Widget): ChartType[] {
  if (w.type === 'breakdown' && ORDERED_BY.includes(byOf(w))) return ['column', 'table'];
  // Balances are known only as of now: a formula with them is one figure, not a trend.
  if (w.type === 'custom') {
    const { expr } = tryParse(w.formula ?? DEFAULT_FORMULA);
    if (expr && !isDaily(expr)) return ['number', 'meter'];
  }
  return SPECS[w.type].charts;
}

/** The chart a widget is drawn as: its own choice if it can be drawn so, else the first it can. */
export function chartOf(w: Widget): ChartType | null {
  const allowed = chartsOf(w);
  if (!allowed.length) return null;
  return w.chart && allowed.includes(w.chart) ? w.chart : allowed[0]!;
}

export function periodOf(w: Widget): PeriodKey | null {
  const spec = SPECS[w.type];
  return spec.period ? (w.period ?? spec.period) : null;
}

export function byOf(w: Widget): BreakdownBy {
  return w.by ?? SPECS.breakdown.by!;
}

/** «فروش بر حسب کالا — ۷ روز اخیر» and the like. */
export function titleOf(w: Widget): string {
  if (w.title?.trim()) return w.title.trim();
  switch (w.type) {
    case 'breakdown': {
      const by = byOf(w);
      const what =
        by === 'supplier' || by === 'purchaseProduct' ? 'خرید' : by === 'expense' ? 'هزینه' : 'فروش';
      return `${what} بر حسب ${BREAKDOWNS[by].replace(/ \(.*\)$/, '')}`;
    }
    case 'aging':
      return (w.side ?? 'receivable') === 'receivable' ? 'سن مطالبات از مشتریان' : 'سن بدهی به تأمین‌کنندگان';
    default:
      return WIDGETS[w.type];
  }
}

export function subtitleOf(w: Widget): string | null {
  const p = periodOf(w);
  return p ? PERIODS[p] : null;
}

let seq = 0;
/** A fresh id for a new widget, unique within the layout. */
export function newId(list: readonly { id: string }[]): string {
  const taken = new Set(list.map((w) => w.id));
  let id: string;
  do id = `w${Date.now().toString(36)}${(seq++).toString(36)}`;
  while (taken.has(id));
  return id;
}

export function newWidget(
  type: WidgetType,
  list: readonly { id: string }[],
  over: Partial<Widget> = {},
): Widget {
  const spec = SPECS[type];
  return {
    id: newId(list),
    type,
    size: spec.size,
    ...(spec.charts.length ? { chart: spec.charts[0] } : {}),
    ...(spec.period ? { period: spec.period } : {}),
    ...(spec.by ? { by: spec.by } : {}),
    ...(spec.side ? { side: spec.side } : {}),
    ...(type === 'custom'
      ? { formula: DEFAULT_FORMULA, format: 'money' as const, group: 'day' as const, compare: true }
      : {}),
    ...over,
  };
}

/** What a manager sees before arranging anything: today, the trend, what sells and what needs doing. */
export function defaultLayout(): DashboardLayout {
  const w = (id: string, type: WidgetType, over: Partial<Widget> = {}): Widget => ({
    ...newWidget(type, [], over),
    id,
  });
  return {
    widgets: [
      w('today', 'today'),
      w('kpis', 'kpis'),
      w('trend', 'trend'),
      w('hours', 'breakdown', { by: 'hour', period: 'days30', chart: 'column' }),
      w('products', 'breakdown', { by: 'product', period: 'week', chart: 'bars' }),
      w('payments', 'breakdown', { by: 'payment', period: 'month', chart: 'share' }),
      w('balances', 'balances'),
      w('tasks', 'tasks'),
      w('low', 'lowStock'),
      w('cheques', 'cheques'),
    ],
  };
}

/** The list with the item at `from` moved to `to` (both clamped). */
export function move<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(Math.min(Math.max(to, 0), next.length), 0, item!);
  return next;
}

type Box = { id: string; left: number; top: number; right: number; bottom: number };

/**
 * Where a dragged widget goes for a pointer at (x, y): the place of the widget under the pointer, or
 * of the nearest one when the pointer is between them. Null while it is over itself.
 */
export function dropTarget(boxes: Box[], dragged: string, x: number, y: number): number | null {
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  boxes.forEach((b, i) => {
    const inside = x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
    const cx = (b.left + b.right) / 2;
    const cy = (b.top + b.bottom) / 2;
    const d = inside ? -1 : Math.hypot(x - cx, y - cy);
    if (d < bestDistance) {
      bestDistance = d;
      best = i;
    }
  });
  if (best < 0 || boxes[best]!.id === dragged) return null;
  return best;
}

/** A copy of a widget, placed right after it. */
export function duplicate(list: readonly Widget[], id: string): Widget[] {
  const at = list.findIndex((w) => w.id === id);
  if (at < 0) return [...list];
  const copy = { ...list[at]!, id: newId(list) };
  return [...list.slice(0, at + 1), copy, ...list.slice(at + 1)];
}

/** Labels of the chart choices a widget offers. */
export const chartOptions = (w: Widget) => chartsOf(w).map((c) => ({ value: c, label: CHARTS[c] }));
