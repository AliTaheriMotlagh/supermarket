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
  custom: 'ویجت سفارشی (فرمول)',
} as const;
export type WidgetType = keyof typeof WIDGETS;

/**
 * How a widget's figures are drawn. «سهم از کل» is a bar split into parts (what a donut would show);
 * «عدد» is one figure with its change and trend; «نسبت به هدف» a meter against a target.
 */
export const CHARTS = {
  number: 'عدد',
  meter: 'نسبت به هدف',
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

/** How a custom widget's figure reads. */
export const FORMATS = { money: 'مبلغ (تومان)', number: 'عدد', percent: 'درصد' } as const;
export type FigureFormat = keyof typeof FORMATS;

/** Days, weeks or months on a custom widget's chart. */
export const GROUPS = { day: 'روزانه', week: 'هفتگی', month: 'ماهانه' } as const;
export type Group = keyof typeof GROUPS;

/** Tones a rule can give a figure: they show with an icon and a word, never colour alone. */
export const TONES = { good: 'خوب', warn: 'هشدار', bad: 'بد' } as const;
export type Tone = keyof typeof TONES;

export const Rule = z.object({
  op: z.enum(['lt', 'gt']),
  value: z.number().finite(),
  tone: z.enum(['good', 'warn', 'bad']),
});
export type Rule = z.infer<typeof Rule>;

const keys = <T extends string>(o: Record<T, unknown>) => Object.keys(o) as [T, ...T[]];

export const Widget = z.object({
  id: z.string().min(1).max(40),
  type: z.enum(keys(WIDGETS)),
  size: z.enum(keys(WIDGET_SIZES)).default('m'),
  chart: z.enum(keys(CHARTS)).optional(),
  period: z.enum(keys<PeriodKey>(PERIODS)).optional(),
  by: z.enum(keys<BreakdownBy>(BREAKDOWNS)).optional(),
  side: z.enum(['receivable', 'payable']).optional(),
  /** The user's own name for the widget. */
  title: z.string().trim().max(60).optional(),
  /** A custom widget's formula over the store's figures (dashboard/formula.ts). */
  formula: z.string().max(300).optional(),
  format: z.enum(keys(FORMATS)).optional(),
  group: z.enum(keys(GROUPS)).optional(),
  /** What a meter measures against. */
  target: z.number().finite().positive().optional(),
  /** Show the change from the period before. */
  compare: z.boolean().optional(),
  /** Tones for the figure: the first rule that holds wins. */
  rules: z.array(Rule).max(4).optional(),
});
export type Widget = z.infer<typeof Widget>;

export const DashboardLayout = z.object({ widgets: z.array(Widget).max(40, 'حداکثر ۴۰ ویجت') });
export type DashboardLayout = z.infer<typeof DashboardLayout>;

/** Where a user goes once a new person, product or document is saved. */
export const AFTER_CREATE = {
  list: 'برگشت به فهرست',
  open: 'ماندن روی همان مورد',
  new: 'فرم خالی برای ثبت بعدی',
} as const;
export type AfterCreate = keyof typeof AFTER_CREATE;

/** How the user likes to work: each one sets these for themselves. */
export const WorkPreferences = z.object({
  afterCreate: z.enum(keys(AFTER_CREATE)).default('list'),
});
export type WorkPreferences = z.infer<typeof WorkPreferences>;

/** A report the user keeps under their own name: its page with every choice made (period, dimension…). */
export const SavedReport = z.object({
  id: z.string().min(1).max(40),
  title: z.string().trim().min(1, 'نام گزارش را بنویسید').max(80),
  /** The report's address in the app, e.g. «/reports/sales?by=customer&from=…». */
  url: z
    .string()
    .max(500)
    .regex(/^\/reports(\/|\?|$)/, 'فقط گزارش‌ها ذخیره می‌شوند'),
});
export type SavedReport = z.infer<typeof SavedReport>;

/** The user's own reports, and the columns they hid in each report's table. */
const savedReports = z.array(SavedReport).max(30, 'حداکثر ۳۰ گزارش ذخیره می‌شود');
const hiddenColumns = z.record(z.string().max(60), z.array(z.string().max(40)).max(40));
export const ReportPreferences = z.object({
  saved: savedReports.default([]),
  hidden: hiddenColumns.default({}),
});
export type ReportPreferences = z.infer<typeof ReportPreferences>;

/** Saving sends only what changed; `dashboard: null` goes back to the default layout. */
export const PreferencesInput = z.object({
  dashboard: DashboardLayout.nullable().optional(),
  work: WorkPreferences.partial().optional(),
  /** Each part given replaces the stored one; a part left out stays. */
  reports: z.object({ saved: savedReports.optional(), hidden: hiddenColumns.optional() }).optional(),
});
export type Preferences = {
  dashboard?: DashboardLayout;
  work?: WorkPreferences;
  reports?: ReportPreferences;
};
