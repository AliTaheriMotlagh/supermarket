// What each user arranges for themselves, kept on the server so it follows them to any device: for
// now the dashboard (which widgets, in what order, how wide, drawn how, over what period).
import { z } from 'zod';
import { PERIODS, type PeriodKey } from '#iran/jalali.ts';
import { BREAKDOWNS, type BreakdownBy } from './reports.ts';

export const WIDGETS = {
  today: 'فروش امروز',
  kpis: 'شاخص‌های امروز',
  balances: 'نقد، مطالبات و بدهی‌ها',
  trend: 'روند فروش و سود',
  breakdown: 'تفکیک فروش، خرید یا هزینه',
  cashFlow: 'ورود و خروج پول',
  pnl: 'سود و زیان ماه به ماه',
  aging: 'سن مطالبات یا بدهی‌ها',
  lowStock: 'کالاهای زیر حداقل موجودی',
  cheques: 'چک‌های نزدیک سررسید',
  tasks: 'کارهای امروز',
} as const;
export type WidgetType = keyof typeof WIDGETS;

/** How a widget's figures are drawn. «سهم از کل» is a bar split into parts (what a donut would show). */
export const CHARTS = {
  line: 'خطی',
  area: 'سطحی',
  column: 'ستونی',
  bars: 'میله‌ای',
  share: 'سهم از کل',
  table: 'جدول',
} as const;
export type ChartType = keyof typeof CHARTS;

/** A quarter, half or all of the dashboard's width on a wide screen. */
export const WIDGET_SIZES = { s: 'کوچک', m: 'متوسط', l: 'تمام عرض' } as const;
export type WidgetSize = keyof typeof WIDGET_SIZES;

const keys = <T extends string>(o: Record<T, unknown>) => Object.keys(o) as [T, ...T[]];

export const Widget = z.object({
  id: z.string().min(1).max(40),
  type: z.enum(keys(WIDGETS)),
  size: z.enum(keys(WIDGET_SIZES)).default('m'),
  chart: z.enum(keys(CHARTS)).optional(),
  period: z.enum(keys<PeriodKey>(PERIODS)).optional(),
  by: z.enum(keys<BreakdownBy>(BREAKDOWNS)).optional(),
  side: z.enum(['receivable', 'payable']).optional(),
});
export type Widget = z.infer<typeof Widget>;

export const DashboardLayout = z.object({ widgets: z.array(Widget).max(40, 'حداکثر ۴۰ ویجت') });
export type DashboardLayout = z.infer<typeof DashboardLayout>;

/** Saving sends only what changed; `dashboard: null` goes back to the default layout. */
export const PreferencesInput = z.object({ dashboard: DashboardLayout.nullable().optional() });
export type Preferences = { dashboard?: DashboardLayout };
