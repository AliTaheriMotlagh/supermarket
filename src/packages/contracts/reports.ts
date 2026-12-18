import { z } from 'zod';
import { DateRangeQuery, queryId } from './common.ts';

export const SalesReportQuery = DateRangeQuery.extend({
  categoryId: queryId,
  limit: z.coerce.number().int().min(1).max(1000).default(50),
});

/** Net figures exclude VAT and subtract returns. Profit = net sales − cost of goods sold. */
export type DayFigures = {
  sales: number;
  receipts: number;
  avgBasket: number;
  profit: number;
  returns: number;
};

export type Dashboard = {
  date: string;
  today: DayFigures;
  yesterday: DayFigures;
  last30: { date: string; sales: number; profit: number }[];
  byHour: { hour: number; sales: number; receipts: number }[];
  topProducts: { productId: number; name: string; qty: number; sales: number }[];
  lowStock: { productId: number; name: string; qty: number; minStock: number; unitName: string }[];
  openShifts: number;
  receivables: number;
  payables: number;
  cash: number;
  chequesDue: {
    id: number;
    direction: 'received' | 'issued';
    partyName: string;
    amount: number;
    dueDate: string;
  }[];
  pendingOrders: number;
  /** Recurring expenses whose day has come and are not yet paid. */
  expensesDue: number;
};

export type ProductSalesRow = {
  productId: number;
  code: string;
  name: string;
  categoryName: string | null;
  qty: number;
  sales: number;
  cost: number;
  profit: number;
  /** Profit as basis points of sales. */
  marginBp: number;
};

export type GroupSalesRow = {
  key: string;
  label: string;
  receipts: number;
  sales: number;
  cost: number;
  profit: number;
};

export type ValuationRow = { categoryName: string; products: number; qty: number; value: number };

// ─── Analytics: the dashboard's widgets and the reports hub ──────────────────────────────────

/** One day of the store: what sold, what it earned, what came in and went out. Rial; returns net out. */
export type DailyRow = {
  date: string;
  /** Net sales, VAT excluded. */
  sales: number;
  profit: number;
  /** How many sales receipts and invoices. */
  receipts: number;
  /** Returns, VAT excluded (already subtracted from sales). */
  returns: number;
  /** Net purchases, VAT excluded. */
  purchases: number;
  /** Posted expense accounts (rent, wages, bills…). */
  expenses: number;
};

export const BREAKDOWNS = {
  product: 'کالا',
  category: 'گروه کالا',
  brand: 'برند',
  customer: 'مشتری',
  cashier: 'صندوقدار',
  register: 'صندوق فروش',
  payment: 'روش پرداخت',
  hour: 'ساعت روز',
  weekday: 'روز هفته',
  supplier: 'تأمین‌کننده (خرید)',
  purchaseProduct: 'کالای خریداری‌شده',
  expense: 'حساب هزینه',
} as const;
export type BreakdownBy = keyof typeof BREAKDOWNS;

export const BreakdownQuery = DateRangeQuery.extend({
  by: z.enum(Object.keys(BREAKDOWNS) as [BreakdownBy, ...BreakdownBy[]]),
  limit: z.coerce.number().int().min(1).max(1000).default(20),
});

/** One slice of a breakdown. `amount` is sales (or purchases or expenses for those); qty in thousandths. */
export type BreakdownRow = {
  key: string;
  label: string;
  amount: number;
  profit: number | null;
  qty: number | null;
  count: number;
};

export const AgingQuery = z.object({
  side: z.enum(['receivable', 'payable']).default('receivable'),
  asOf: z.string().optional(),
});

/** What a party owes (or is owed), by how long ago it arose: oldest charges are settled first. */
export type AgingRow = {
  partyId: number;
  name: string;
  mobile: string | null;
  total: number;
  /** 0–30, 31–60, 61–90 and over 90 days old. */
  buckets: [number, number, number, number];
  oldest: string | null;
};

export type CashFlowLine = { key: string; label: string; amount: number };
export type CashFlow = {
  from: string;
  to: string;
  opening: number;
  inflows: CashFlowLine[];
  outflows: CashFlowLine[];
  closing: number;
  months: { month: string; label: string; inflow: number; outflow: number }[];
};

export type MonthlyPnlRow = {
  month: string;
  label: string;
  revenue: number;
  cogs: number;
  grossProfit: number;
  expenses: number;
  netProfit: number;
};

export type ExpenseRow = {
  accountId: number;
  code: string;
  name: string;
  total: number;
  /** By Jalali month («1405-09»). */
  months: Record<string, number>;
};

export const DeadStockQuery = z.object({ days: z.coerce.number().int().min(1).max(3650).default(60) });
export type DeadStockRow = {
  productId: number;
  code: string;
  name: string;
  unitName: string;
  qty: number;
  value: number;
  lastSale: string | null;
};

export const JournalQuery = DateRangeQuery.extend({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(5000).default(100),
});
export type JournalRow = {
  voucherId: number;
  number: number;
  date: string;
  description: string;
  lineNo: number;
  accountCode: string;
  accountName: string;
  detailName: string | null;
  lineDescription: string;
  debit: number;
  credit: number;
};

/** گزارش اشخاص: what each customer and supplier did in the period, and where their account stands. */
export const PeopleQuery = DateRangeQuery.extend({
  role: z.enum(['all', 'customer', 'supplier']).default('all'),
  /** Only people with a sale, purchase, receipt or payment in the period. */
  active: z
    .enum(['0', '1'])
    .default('1')
    .transform((v) => v === '1'),
});

export type PersonRow = {
  partyId: number;
  name: string;
  mobile: string | null;
  isCustomer: boolean;
  isSupplier: boolean;
  /** Net of VAT, returns subtracted. */
  sales: number;
  profit: number;
  receipts: number;
  purchases: number;
  bills: number;
  received: number;
  paid: number;
  /** Today's balance of all their accounts: positive, they owe the store; negative, the store owes them. */
  balance: number;
  last: string | null;
};
