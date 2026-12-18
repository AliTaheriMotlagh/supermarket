/**
 * Management reports (گزارش‌ها): the dashboard, sales by product / day / category / cashier, stock
 * valuation and the seasonal VAT summary. Read-only SQL over sales, stock and the books.
 * "Net" sales exclude VAT and subtract returns; profit is net sales minus cost of goods sold.
 */

import { type SQL, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { AccountingModule } from '#accounting/index.ts';
import { DateRangeQuery } from '#contracts/common.ts';
import {
  AgingQuery,
  BreakdownQuery,
  type Dashboard,
  type DayFigures,
  DeadStockQuery,
  type GroupSalesRow,
  JournalQuery,
  PeopleQuery,
  type ProductSalesRow,
  SalesReportQuery,
  type ValuationRow,
} from '#contracts/reports.ts';
import { type Db, rows } from '#db/client.ts';
import { addDays, formatJalali, isoToJalali, jalaliMonthBounds, todayIso } from '#iran/jalali.ts';
import { divRound } from '#iran/money.ts';
import { createAnalytics } from './lib/analytics.ts';

type Range = { from?: string; to?: string };
const NET = sql`case when s.kind = 'sale' then 1 else -1 end`;

function range(q: Range) {
  // A date typed into the address is checked here, so a wrong one is a Persian message, not a crash.
  q = DateRangeQuery.parse({ from: q.from || undefined, to: q.to || undefined });
  const today = todayIso();
  const month = isoToJalali(today);
  return { from: q.from ?? jalaliMonthBounds(month.jy, month.jm).start, to: q.to ?? today };
}

/** The longest period one analytics request covers: three years of days. */
const MAX_DAYS = 3 * 366;

/** A period from a query, this Jalali month by default, never longer than three years. */
export function period(q: Range): { from: string; to: string } {
  const r = range(q);
  if (r.from > r.to) return { from: r.to, to: r.from };
  return r.from < addDays(r.to, -MAX_DAYS) ? { from: addDays(r.to, -MAX_DAYS), to: r.to } : r;
}

export function createReports({ db, accounting }: { db: Db; accounting: AccountingModule }) {
  const analytics = createAnalytics({ db, accounting });
  async function dayFigures(date: string): Promise<DayFigures> {
    const [r] = await rows<{
      sales: number;
      receipts: number;
      paid: number;
      profit: number;
      returns: number;
    }>(
      db,
      sql`select coalesce(sum(${NET} * (s.total - s.vat)), 0) as sales,
            count(*) filter (where s.kind = 'sale')::int as receipts,
            coalesce(sum(s.total) filter (where s.kind = 'sale'), 0) as paid,
            coalesce(sum(${NET} * (s.total - s.vat - s.cost)), 0) as profit,
            coalesce(sum(s.total) filter (where s.kind = 'return'), 0) as returns
          from sales s where s.date = ${date}`,
    );
    return {
      sales: r!.sales,
      receipts: r!.receipts,
      avgBasket: r!.receipts ? divRound(r!.paid, r!.receipts) : 0,
      profit: r!.profit,
      returns: r!.returns,
    };
  }

  async function grouped(key: SQL, label: SQL, q: Range, joins: SQL = sql``): Promise<GroupSalesRow[]> {
    const { from, to } = range(q);
    return rows<GroupSalesRow>(
      db,
      sql`select ${key}::text as key, ${label} as label, count(*) filter (where s.kind = 'sale')::int as receipts,
            coalesce(sum(${NET} * (s.total - s.vat)), 0) as sales, coalesce(sum(${NET} * s.cost), 0) as cost,
            coalesce(sum(${NET} * (s.total - s.vat - s.cost)), 0) as profit
          from sales s ${joins}
          where s.date between ${from} and ${to}
          group by 1, 2 order by 1`,
    );
  }

  return {
    daily: async (q: Range = {}) => analytics.daily(period(q)),
    async breakdown(q: z.input<typeof BreakdownQuery>) {
      const b = BreakdownQuery.parse(q);
      return analytics.breakdown(b.by, period(b), b.limit);
    },
    async people(q: z.input<typeof PeopleQuery> = {}) {
      const p = PeopleQuery.parse(q);
      return analytics.people(period(p), p.role, p.active);
    },
    async aging(q: z.input<typeof AgingQuery> = {}) {
      const a = AgingQuery.parse(q);
      return analytics.aging(a.side, a.asOf);
    },
    cashFlow: async (q: Range = {}) => analytics.cashFlow(period(q)),
    monthlyPnl: async (q: Range = {}) => analytics.monthlyPnl(period(q)),
    expenses: async (q: Range = {}) => analytics.expenses(period(q)),
    deadStock: async (q: z.input<typeof DeadStockQuery> = {}) =>
      analytics.deadStock(DeadStockQuery.parse(q).days),
    async journal(q: z.input<typeof JournalQuery> = {}) {
      const j = JournalQuery.parse(q);
      return analytics.journal(period(j), j.page, j.pageSize);
    },

    async dashboard(date = todayIso()): Promise<Dashboard> {
      const since = addDays(date, -29);
      const [
        today,
        yesterday,
        last30,
        byHour,
        topProducts,
        lowStock,
        counts,
        chequesDue,
        receivables,
        payables,
        cash,
      ] = await Promise.all([
        dayFigures(date),
        dayFigures(addDays(date, -1)),
        rows<{ date: string; sales: number; profit: number }>(
          db,
          sql`select d::date::text as date, coalesce(sum(${NET} * (s.total - s.vat)), 0) as sales,
                coalesce(sum(${NET} * (s.total - s.vat - s.cost)), 0) as profit
              from generate_series(${since}::date, ${date}::date, interval '1 day') d
              left join sales s on s.date = d::date
              group by d order by d`,
        ),
        rows<{ hour: number; sales: number; receipts: number }>(
          db,
          sql`select extract(hour from s.at at time zone 'Asia/Tehran')::int as hour,
                coalesce(sum(${NET} * (s.total - s.vat)), 0) as sales, count(*) filter (where s.kind = 'sale')::int as receipts
              from sales s where s.date = ${date} group by 1 order by 1`,
        ),
        rows<{ productId: number; name: string; qty: number; sales: number }>(
          db,
          sql`select l.product_id as "productId", p.name, sum(${NET} * l.qty * l.unit_factor / 1000)::bigint as qty,
                sum(${NET} * (l.total - l.vat)) as sales
              from sale_lines l join sales s on s.id = l.sale_id join products p on p.id = l.product_id
              where s.date between ${addDays(date, -6)} and ${date}
              group by l.product_id, p.name order by sales desc limit 10`,
        ),
        rows<Dashboard['lowStock'][number]>(
          db,
          sql`select p.id as "productId", p.name, coalesce(l.qty, 0) as qty, p.min_stock as "minStock", u.name as "unitName"
              from products p join units u on u.id = p.unit_id
              left join (select product_id, sum(qty) as qty from stock_levels group by product_id) l on l.product_id = p.id
              where p.is_active and p.min_stock > 0 and coalesce(l.qty, 0) < p.min_stock
              order by coalesce(l.qty, 0)::float / p.min_stock limit 10`,
        ),
        rows<{ shifts: number; orders: number; expenses: number }>(
          db,
          sql`select (select count(*)::int from shifts where status = 'open') as shifts,
                (select count(*)::int from sales_orders where status = 'submitted') as orders,
                (select count(*)::int from recurring_expenses where is_active and next_date <= ${date}) as expenses`,
        ),
        rows<Dashboard['chequesDue'][number]>(
          db,
          sql`select c.id, c.direction, p.name as "partyName", c.amount, c.due_date as "dueDate"
              from cheques c join parties p on p.id = c.party_id
              where c.status in ('in_hand', 'deposited', 'issued') and c.due_date <= ${addDays(date, 7)}
              order by c.due_date limit 10`,
        ),
        accounting.roleBalance(['receivable', 'notesReceivable']),
        accounting.roleBalance(['payable', 'notesPayable']),
        accounting.roleBalance(['cash', 'bank']),
      ]);
      return {
        date,
        today,
        yesterday,
        last30,
        byHour,
        topProducts,
        lowStock,
        openShifts: counts[0]!.shifts,
        receivables,
        payables: -payables,
        cash,
        chequesDue,
        pendingOrders: counts[0]!.orders,
        expensesDue: counts[0]!.expenses,
      };
    },

    /** Best sellers with cost and margin. */
    async productSales(query: z.input<typeof SalesReportQuery> = {}): Promise<ProductSalesRow[]> {
      const q = SalesReportQuery.parse(query);
      const { from, to } = range(q);
      const { limit, categoryId } = q;
      const list = await rows<Omit<ProductSalesRow, 'marginBp'>>(
        db,
        sql`select l.product_id as "productId", p.code, p.name, c.name as "categoryName",
              sum(${NET} * l.qty * l.unit_factor / 1000)::bigint as qty,
              sum(${NET} * (l.total - l.vat)) as sales, sum(${NET} * l.cost) as cost,
              sum(${NET} * (l.total - l.vat - l.cost)) as profit
            from sale_lines l join sales s on s.id = l.sale_id join products p on p.id = l.product_id
            left join categories c on c.id = p.category_id
            where s.date between ${from} and ${to}
              ${categoryId ? sql`and p.category_id in (select id from categories where code like (select code from categories where id = ${categoryId}) || '%')` : sql``}
            group by l.product_id, p.code, p.name, c.name
            order by sales desc limit ${limit}`,
      );
      return list.map((r) => ({ ...r, marginBp: r.sales ? divRound(r.profit * 10_000, r.sales) : 0 }));
    },

    salesByDay: async (q: Range = {}) =>
      (await grouped(sql`s.date`, sql`''`, q)).map((r) => ({ ...r, label: formatJalali(r.key) })),

    /** By category, from lines (a receipt may span categories). */
    async salesByCategory(q: Range = {}): Promise<GroupSalesRow[]> {
      const { from, to } = range(q);
      return rows<GroupSalesRow>(
        db,
        sql`select coalesce(c.code, '-') as key, coalesce(c.name, 'بدون گروه') as label,
              count(distinct s.id) filter (where s.kind = 'sale')::int as receipts,
              sum(${NET} * (l.total - l.vat)) as sales, sum(${NET} * l.cost) as cost, sum(${NET} * (l.total - l.vat - l.cost)) as profit
            from sale_lines l join sales s on s.id = l.sale_id join products p on p.id = l.product_id
            left join categories c on c.id = p.category_id
            where s.date between ${from} and ${to}
            group by 1, 2 order by sales desc`,
      );
    },

    salesByCashier: (q: Range = {}) =>
      grouped(sql`s.created_by`, sql`u.full_name`, q, sql`join users u on u.id = s.created_by`),

    salesByHour: (q: Range = {}) =>
      grouped(sql`lpad(extract(hour from s.at at time zone 'Asia/Tehran')::text, 2, '0')`, sql`''`, q).then(
        (list) => list.map((r) => ({ ...r, label: `${r.key}:00` })),
      ),

    /** Stock value by category at moving average cost. */
    async valuation(warehouseId?: number): Promise<ValuationRow[]> {
      return rows<ValuationRow>(
        db,
        sql`select coalesce(c.name, 'بدون گروه') as "categoryName", count(distinct p.id)::int as products,
              coalesce(sum(l.qty), 0) as qty, coalesce(sum(l.value), 0) as value
            from stock_levels l join products p on p.id = l.product_id left join categories c on c.id = p.category_id
            where l.qty <> 0 ${warehouseId ? sql`and l.warehouse_id = ${warehouseId}` : sql``}
            group by c.name order by value desc`,
      );
    },

    /** Seasonal VAT return (اظهارنامه فصلی ارزش افزوده): VAT charged on sales minus VAT paid on purchases. */
    async vatSummary(q: Range = {}) {
      const { from, to } = range(q);
      const [s] = await rows<{ base: number; vat: number }>(
        db,
        sql`select coalesce(sum(${NET} * (s.total - s.vat - s.rounding)), 0) as base, coalesce(sum(${NET} * s.vat), 0) as vat
            from sales s where s.date between ${from} and ${to}`,
      );
      const [p] = await rows<{ base: number; vat: number }>(
        db,
        sql`select coalesce(sum(case when kind = 'purchase' then 1 else -1 end * (total - vat)), 0) as base,
              coalesce(sum(case when kind = 'purchase' then 1 else -1 end * vat), 0) as vat
            from purchases where date between ${from} and ${to}`,
      );
      return {
        from,
        to,
        salesBase: s!.base,
        salesVat: s!.vat,
        purchasesBase: p!.base,
        purchasesVat: p!.vat,
        payable: s!.vat - p!.vat,
      };
    },
  };
}

export type ReportsModule = ReturnType<typeof createReports>;
