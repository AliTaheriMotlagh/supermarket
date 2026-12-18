/**
 * The figures behind the dashboard's widgets and the reports hub: the store day by day, any sales,
 * purchase or expense figure broken down by one dimension, receivables and payables by age, cash flow,
 * profit and loss and expenses month by month, stock that does not sell, and the journal. Read-only SQL
 * over sales, purchases, stock and the posted books; amounts in Rial, net of VAT, returns subtracted.
 */

import { type SQL, sql } from 'drizzle-orm';
import type { AccountingModule } from '#accounting/index.ts';
import type { Page } from '#contracts/common.ts';
import {
  type AgingRow,
  BREAKDOWNS,
  type BreakdownBy,
  type BreakdownRow,
  type CashFlow,
  type CashFlowLine,
  type DailyRow,
  type DeadStockRow,
  type ExpenseRow,
  type JournalRow,
  type MonthlyPnlRow,
  type PersonRow,
} from '#contracts/reports.ts';
import { type Db, rows } from '#db/client.ts';
import {
  addDays,
  daysBetween,
  monthKey,
  monthLabel,
  monthsBetween,
  todayIso,
  WEEKDAYS,
} from '#iran/jalali.ts';
import { toFaDigits } from '#iran/text.ts';

export type Range = { from: string; to: string };

/** The hours of a typical store day: an hourly chart always spans them, wider when sales fall outside. */
const DAY_HOURS = [8, 22] as const;

/** Rows for every key from `first` to `last` in order, a missing one as zero. */
function fill(
  list: BreakdownRow[],
  first: number,
  last: number,
  label: (k: number) => string,
): BreakdownRow[] {
  const byKey = new Map(list.map((x) => [Number(x.key), x]));
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const k = first + i;
    const x = byKey.get(k);
    return {
      key: String(k),
      label: label(k),
      amount: x?.amount ?? 0,
      profit: x?.profit ?? 0,
      qty: null,
      count: x?.count ?? 0,
    };
  });
}

const NET = sql`case when s.kind = 'sale' then 1 else -1 end`;
const PNET = sql`case when p.kind = 'purchase' then 1 else -1 end`;
/** Year-end closing vouchers move balances, not business: reports leave them out. */
const NOT_CLOSING = sql`v.source not in ('closing', 'pnl_closing')`;

export const PAYMENT_LABEL: Record<string, string> = {
  cash: 'نقد',
  card: 'کارتخوان',
  transfer: 'کارت به کارت',
  credit: 'نسیه (به حساب مشتری)',
  online: 'پرداخت با QR',
  points: 'امتیاز باشگاه',
};

export function createAnalytics({ db, accounting }: { db: Db; accounting: AccountingModule }) {
  /** Sales grouped by a key over sale lines (product, category, brand) or whole receipts (the rest). */
  async function salesBy(r: Range, key: SQL, label: SQL, from: SQL, limit: number, lines: boolean) {
    const amount = lines ? sql`(l.total - l.vat)` : sql`(s.total - s.vat)`;
    const cost = lines ? sql`l.cost` : sql`s.cost`;
    return rows<BreakdownRow>(
      db,
      sql`select (${key})::text as key, ${label} as label,
            coalesce(sum(${NET} * ${amount}), 0) as amount,
            coalesce(sum(${NET} * (${amount} - ${cost})), 0) as profit,
            ${lines ? sql`sum(${NET} * l.qty * l.unit_factor / 1000)::bigint` : sql`null::bigint`} as qty,
            count(distinct s.id) filter (where s.kind = 'sale')::int as count
          ${from}
          where s.date between ${r.from} and ${r.to}
          group by 1, 2 order by amount desc limit ${limit}`,
    );
  }

  return {
    async daily(r: Range): Promise<DailyRow[]> {
      return rows<DailyRow>(
        db,
        sql`with days as (select d::date as day from generate_series(${r.from}::date, ${r.to}::date, interval '1 day') d),
            s as (select s.date, sum(${NET} * (s.total - s.vat)) as sales, sum(${NET} * (s.total - s.vat - s.cost)) as profit,
                    count(*) filter (where s.kind = 'sale') as receipts,
                    coalesce(sum(s.total - s.vat) filter (where s.kind = 'return'), 0) as returns
                  from sales s where s.date between ${r.from} and ${r.to} group by s.date),
            p as (select p.date, sum(${PNET} * (p.total - p.vat)) as purchases
                  from purchases p where p.date between ${r.from} and ${r.to} group by p.date),
            e as (select v.date, sum(l.debit - l.credit) as expenses
                  from voucher_lines l join vouchers v on v.id = l.voucher_id join accounts a on a.id = l.account_id
                  where v.status = 'posted' and a.type = 'expense' and ${NOT_CLOSING}
                    and v.date between ${r.from} and ${r.to} group by v.date)
            select days.day::text as date, coalesce(s.sales, 0) as sales, coalesce(s.profit, 0) as profit,
              coalesce(s.receipts, 0)::int as receipts, coalesce(s.returns, 0) as returns,
              coalesce(p.purchases, 0) as purchases, coalesce(e.expenses, 0) as expenses
            from days left join s on s.date = days.day left join p on p.date = days.day left join e on e.date = days.day
            order by days.day`,
      );
    },

    /** One figure broken down by one dimension, largest first. */
    async breakdown(by: BreakdownBy, r: Range, limit: number): Promise<BreakdownRow[]> {
      const lines = sql`from sale_lines l join sales s on s.id = l.sale_id join products pr on pr.id = l.product_id`;
      switch (by) {
        case 'product':
          return salesBy(r, sql`pr.id`, sql`pr.name`, lines, limit, true);
        case 'category':
          return salesBy(
            r,
            sql`coalesce(c.id, 0)`,
            sql`coalesce(c.name, 'بدون گروه')`,
            sql`${lines} left join categories c on c.id = pr.category_id`,
            limit,
            true,
          );
        case 'brand':
          return salesBy(
            r,
            sql`coalesce(b.id, 0)`,
            sql`coalesce(b.name, 'بدون برند')`,
            sql`${lines} left join brands b on b.id = pr.brand_id`,
            limit,
            true,
          );
        case 'customer':
          return salesBy(
            r,
            sql`coalesce(s.customer_id, 0)`,
            sql`coalesce(c.name, 'مشتری عمومی')`,
            sql`from sales s left join parties c on c.id = s.customer_id`,
            limit,
            false,
          );
        case 'cashier':
          return salesBy(
            r,
            sql`s.created_by`,
            sql`u.full_name`,
            sql`from sales s join users u on u.id = s.created_by`,
            limit,
            false,
          );
        case 'register':
          return salesBy(
            r,
            sql`coalesce(s.register_id, 0)`,
            sql`coalesce(g.name, 'فاکتور عمده')`,
            sql`from sales s left join registers g on g.id = s.register_id`,
            limit,
            false,
          );
        case 'hour': {
          const list = await salesBy(
            r,
            sql`extract(hour from s.at at time zone 'Asia/Tehran')::int`,
            sql`''`,
            sql`from sales s`,
            100,
            false,
          );
          // Every hour of a store day shows, an empty one as zero, so the columns keep their places.
          const hours = list.map((x) => Number(x.key));
          return fill(
            list,
            Math.min(DAY_HOURS[0], ...hours),
            Math.max(DAY_HOURS[1], ...hours),
            (h) => `ساعت ${toFaDigits(h)}`,
          );
        }
        case 'weekday': {
          // Postgres counts from Sunday; the Iranian week starts on Saturday.
          const list = await salesBy(
            r,
            sql`(extract(dow from s.date)::int + 1) % 7`,
            sql`''`,
            sql`from sales s`,
            7,
            false,
          );
          return fill(list, 0, 6, (d) => WEEKDAYS[d]!);
        }
        case 'payment':
          // What each sale was settled with, VAT included; a wholesale invoice (or the part of a sale
          // not paid at the till) went onto the customer's account, which is «نسیه».
          return rows<BreakdownRow>(
            db,
            sql`with s as (
                  select s.id, s.kind, s.total, coalesce((select sum(m.amount) from sale_payments m where m.sale_id = s.id), 0) as paid
                  from sales s where s.date between ${r.from} and ${r.to}),
                x as (
                  select m.method as key, s.id, s.kind, m.amount from sale_payments m join s on s.id = m.sale_id
                  union all
                  select 'credit', s.id, s.kind, s.total - s.paid from s where s.total <> s.paid)
                select key, key as label, coalesce(sum(case when kind = 'sale' then amount else -amount end), 0) as amount,
                  null::bigint as profit, null::bigint as qty, count(distinct id) filter (where kind = 'sale')::int as count
                from x group by 1, 2 order by amount desc`,
          ).then((list) => list.map((x) => ({ ...x, label: PAYMENT_LABEL[x.key] ?? x.key })));
        case 'supplier':
          return rows<BreakdownRow>(
            db,
            sql`select p.supplier_id::text as key, sp.name as label, sum(${PNET} * (p.total - p.vat)) as amount,
                  null::bigint as profit, null::bigint as qty, count(*) filter (where p.kind = 'purchase')::int as count
                from purchases p join parties sp on sp.id = p.supplier_id
                where p.date between ${r.from} and ${r.to}
                group by 1, 2 order by amount desc limit ${limit}`,
          );
        case 'purchaseProduct':
          return rows<BreakdownRow>(
            db,
            sql`select pr.id::text as key, pr.name as label, sum(${PNET} * (l.total - l.vat)) as amount, null::bigint as profit,
                  sum(${PNET} * l.qty * l.unit_factor / 1000)::bigint as qty, count(distinct p.id)::int as count
                from purchase_lines l join purchases p on p.id = l.purchase_id join products pr on pr.id = l.product_id
                where p.date between ${r.from} and ${r.to}
                group by 1, 2 order by amount desc limit ${limit}`,
          );
        case 'expense':
          return rows<BreakdownRow>(
            db,
            sql`select a.id::text as key, a.name as label, sum(l.debit - l.credit) as amount, null::bigint as profit,
                  null::bigint as qty, count(distinct v.id)::int as count
                from voucher_lines l join vouchers v on v.id = l.voucher_id join accounts a on a.id = l.account_id
                where v.status = 'posted' and a.type = 'expense' and ${NOT_CLOSING} and v.date between ${r.from} and ${r.to}
                group by 1, 2 having sum(l.debit - l.credit) <> 0 order by amount desc limit ${limit}`,
          );
        default:
          throw new Error(`unknown breakdown ${by satisfies never} (${Object.keys(BREAKDOWNS).join(', ')})`);
      }
    },

    /**
     * Receivables (or payables) by age. Each party's charges are settled oldest first by its
     * payments and returns; what is left of each charge is aged from its date to `asOf`.
     */
    async people(r: { from: string; to: string }, role: 'all' | 'customer' | 'supplier', active: boolean) {
      const list = await rows<Omit<PersonRow, 'balance'> & { detailId: number | null }>(
        db,
        sql`with s as (
              select s.customer_id as id, sum(${NET} * (s.total - s.vat)) as sales,
                sum(${NET} * (s.total - s.vat - s.cost)) as profit,
                count(*) filter (where s.kind = 'sale')::int as receipts, max(s.date) as last
              from sales s where s.customer_id is not null and s.date between ${r.from} and ${r.to} group by 1),
            p as (
              select p.supplier_id as id, sum(${PNET} * (p.total - p.vat)) as purchases,
                count(*) filter (where p.kind = 'purchase')::int as bills, max(p.date) as last
              from purchases p where p.date between ${r.from} and ${r.to} group by 1),
            t as (
              select t.party_id as id, sum(t.amount) filter (where t.kind = 'receipt') as received,
                sum(t.amount) filter (where t.kind = 'payment') as paid, max(t.date) as last
              from treasury_docs t where t.party_id is not null and t.date between ${r.from} and ${r.to} group by 1)
            select pa.id as "partyId", pa.name, pa.mobile, pa.is_customer as "isCustomer",
              pa.is_supplier as "isSupplier", pa.detail_id as "detailId",
              coalesce(s.sales, 0) as sales, coalesce(s.profit, 0) as profit, coalesce(s.receipts, 0) as receipts,
              coalesce(p.purchases, 0) as purchases, coalesce(p.bills, 0) as bills,
              coalesce(t.received, 0) as received, coalesce(t.paid, 0) as paid,
              greatest(s.last, p.last, t.last)::text as last
            from parties pa left join s on s.id = pa.id left join p on p.id = pa.id left join t on t.id = pa.id
            where pa.is_active and not (pa.is_visitor and not pa.is_customer and not pa.is_supplier)
              ${role === 'customer' ? sql`and pa.is_customer` : role === 'supplier' ? sql`and pa.is_supplier` : sql``}
              ${active ? sql`and (s.id is not null or p.id is not null or t.id is not null)` : sql``}
            order by coalesce(s.sales, 0) + coalesce(p.purchases, 0) desc, pa.name`,
      );
      const balances = await accounting.balances(list.flatMap((p) => (p.detailId ? [p.detailId] : [])));
      return list.map(
        ({ detailId, ...p }): PersonRow => ({
          ...p,
          balance: detailId ? (balances.get(detailId) ?? 0) : 0,
        }),
      );
    },

    async aging(side: 'receivable' | 'payable', asOf = todayIso()): Promise<AgingRow[]> {
      const account = await accounting.accountId(side);
      const moves = await rows<{
        partyId: number;
        name: string;
        mobile: string | null;
        date: string;
        amount: number;
      }>(
        db,
        sql`select p.id as "partyId", p.name, p.mobile, v.date::text as date,
              ${side === 'receivable' ? sql`l.debit - l.credit` : sql`l.credit - l.debit`} as amount
            from voucher_lines l join vouchers v on v.id = l.voucher_id
            join detail_accounts d on d.id = l.detail_id and d.kind = 'party' join parties p on p.id = d.ref_id
            where l.account_id = ${account} and v.status = 'posted' and ${NOT_CLOSING} and v.date <= ${asOf}
            order by p.id, v.date, v.id, l.id`,
      );
      const out: AgingRow[] = [];
      let i = 0;
      while (i < moves.length) {
        const first = moves[i]!;
        const open: { date: string; left: number }[] = [];
        let credit = 0;
        for (; i < moves.length && moves[i]!.partyId === first.partyId; i++) {
          const m = moves[i]!;
          if (m.amount > 0) open.push({ date: m.date, left: m.amount });
          else credit -= m.amount;
          // Payments settle the oldest charges first.
          while (credit > 0 && open.length) {
            const take = Math.min(credit, open[0]!.left);
            open[0]!.left -= take;
            credit -= take;
            if (open[0]!.left === 0) open.shift();
          }
        }
        const total = open.reduce((a, c) => a + c.left, 0) - credit;
        if (total <= 0) continue;
        const buckets: AgingRow['buckets'] = [0, 0, 0, 0];
        for (const c of open) {
          const age = daysBetween(c.date, asOf);
          buckets[age <= 30 ? 0 : age <= 60 ? 1 : age <= 90 ? 2 : 3] += c.left;
        }
        out.push({
          partyId: first.partyId,
          name: first.name,
          mobile: first.mobile,
          total,
          buckets,
          oldest: open[0]?.date ?? null,
        });
      }
      return out.sort((a, b) => b.total - a.total);
    },

    /** Money into and out of the cash boxes and bank accounts, by where it came from or went. */
    async cashFlow(r: Range): Promise<CashFlow> {
      const [cash, bank] = await Promise.all([accounting.accountId('cash'), accounting.accountId('bank')]);
      const funds = sql`(${cash}, ${bank})`;
      const [open] = await rows<{ amount: number }>(
        db,
        sql`select coalesce(sum(l.debit - l.credit), 0) as amount
            from voucher_lines l join vouchers v on v.id = l.voucher_id
            where l.account_id in ${funds} and v.status = 'posted' and ${NOT_CLOSING} and v.date < ${r.from}`,
      );
      // A transfer between two funds moves nothing in or out: it nets to zero per voucher and drops.
      const list = await rows<{ date: string; source: string; kind: string; amount: number }>(
        db,
        sql`select v.date::text as date, v.source,
              case when v.source = 'payment' and t.account_id is not null then 'expense' else v.source end as kind,
              sum(l.debit - l.credit) as amount
            from voucher_lines l join vouchers v on v.id = l.voucher_id
            left join treasury_docs t on v.source in ('receipt', 'payment') and t.id = v.source_id
            where l.account_id in ${funds} and v.status = 'posted' and ${NOT_CLOSING}
              and v.date between ${r.from} and ${r.to}
            group by v.id, v.date, v.source, t.account_id having sum(l.debit - l.credit) <> 0`,
      );
      const LABEL: Record<string, string> = {
        sale: 'فروش',
        pos_shift: 'فروش صندوق‌ها',
        sale_return: 'مرجوعی فروش',
        receipt: 'دریافت از اشخاص',
        payment: 'پرداخت به اشخاص',
        expense: 'هزینه‌ها',
        purchase: 'خرید',
        purchase_return: 'برگشت از خرید',
        cheque: 'وصول و پرداخت چک',
        opening: 'مانده اول دوره',
        manual: 'اسناد دستی',
        commission: 'کمیسیون ویزیتورها',
      };
      const inflow = new Map<string, number>();
      const outflow = new Map<string, number>();
      const months = new Map<string, { inflow: number; outflow: number }>();
      for (const m of monthsBetween(r.from, r.to)) months.set(m, { inflow: 0, outflow: 0 });
      for (const x of list) {
        const into = x.amount > 0 ? inflow : outflow;
        into.set(x.kind, (into.get(x.kind) ?? 0) + Math.abs(x.amount));
        const month = months.get(monthKey(x.date));
        if (month) {
          if (x.amount > 0) month.inflow += x.amount;
          else month.outflow -= x.amount;
        }
      }
      const lines = (m: Map<string, number>): CashFlowLine[] =>
        [...m]
          .map(([key, amount]) => ({ key, label: LABEL[key] ?? 'سایر', amount }))
          .sort((a, b) => b.amount - a.amount);
      const inflows = lines(inflow);
      const outflows = lines(outflow);
      const opening = open!.amount;
      const net = inflows.reduce((a, l) => a + l.amount, 0) - outflows.reduce((a, l) => a + l.amount, 0);
      return {
        from: r.from,
        to: r.to,
        opening,
        inflows,
        outflows,
        closing: opening + net,
        months: [...months].map(([month, v]) => ({ month, label: monthLabel(month), ...v })),
      };
    },

    /** The income statement month by month (Jalali months). */
    async monthlyPnl(r: Range): Promise<MonthlyPnlRow[]> {
      const list = await rows<{ date: string; type: string; bal: number }>(
        db,
        sql`select v.date::text as date, a.type, sum(l.debit - l.credit) as bal
            from voucher_lines l join vouchers v on v.id = l.voucher_id join accounts a on a.id = l.account_id
            where v.status = 'posted' and ${NOT_CLOSING} and v.date between ${r.from} and ${r.to}
              and a.type in ('revenue', 'cogs', 'expense')
            group by 1, 2`,
      );
      const months = new Map<string, MonthlyPnlRow>();
      for (const m of monthsBetween(r.from, r.to))
        months.set(m, {
          month: m,
          label: monthLabel(m),
          revenue: 0,
          cogs: 0,
          grossProfit: 0,
          expenses: 0,
          netProfit: 0,
        });
      for (const x of list) {
        const m = months.get(monthKey(x.date));
        if (!m) continue;
        if (x.type === 'revenue') m.revenue -= x.bal;
        else if (x.type === 'cogs') m.cogs += x.bal;
        else m.expenses += x.bal;
      }
      return [...months.values()].map((m) => {
        const grossProfit = m.revenue - m.cogs;
        return { ...m, grossProfit, netProfit: grossProfit - m.expenses };
      });
    },

    /** Each expense account's total and its months. */
    async expenses(r: Range): Promise<ExpenseRow[]> {
      const list = await rows<{
        accountId: number;
        code: string;
        name: string;
        date: string;
        amount: number;
      }>(
        db,
        sql`select a.id as "accountId", a.code, a.name, v.date::text as date, sum(l.debit - l.credit) as amount
            from voucher_lines l join vouchers v on v.id = l.voucher_id join accounts a on a.id = l.account_id
            where v.status = 'posted' and a.type = 'expense' and ${NOT_CLOSING} and v.date between ${r.from} and ${r.to}
            group by 1, 2, 3, 4`,
      );
      const byAccount = new Map<number, ExpenseRow>();
      for (const x of list) {
        const row = byAccount.get(x.accountId) ?? {
          accountId: x.accountId,
          code: x.code,
          name: x.name,
          total: 0,
          months: {},
        };
        const k = monthKey(x.date);
        row.months[k] = (row.months[k] ?? 0) + x.amount;
        row.total += x.amount;
        byAccount.set(x.accountId, row);
      }
      return [...byAccount.values()].filter((r) => r.total !== 0).sort((a, b) => b.total - a.total);
    },

    /** Products in stock that have not sold for `days` days (or ever), the costliest first. */
    async deadStock(days: number, today = todayIso()): Promise<DeadStockRow[]> {
      return rows<DeadStockRow>(
        db,
        sql`select pr.id as "productId", pr.code, pr.name, u.name as "unitName", st.qty, st.value, ls.last::text as "lastSale"
            from products pr join units u on u.id = pr.unit_id
            join (select product_id, sum(qty) as qty, sum(value) as value from stock_levels group by product_id) st
              on st.product_id = pr.id and st.qty > 0
            left join (select l.product_id, max(s.date) as last from sale_lines l join sales s on s.id = l.sale_id
                        where s.kind = 'sale' group by l.product_id) ls on ls.product_id = pr.id
            where pr.is_active and (ls.last is null or ls.last < ${addDays(today, -days)})
            order by st.value desc limit 500`,
      );
    },

    /** The general journal (دفتر روزنامه): every posted line, in date and voucher order. */
    async journal(
      r: Range,
      page: number,
      pageSize: number,
    ): Promise<Page<JournalRow> & { debit: number; credit: number }> {
      const where = sql`v.status = 'posted' and v.date between ${r.from} and ${r.to}`;
      const [t] = await rows<{ n: number; debit: number; credit: number }>(
        db,
        sql`select count(*)::int as n, coalesce(sum(l.debit), 0) as debit, coalesce(sum(l.credit), 0) as credit
            from voucher_lines l join vouchers v on v.id = l.voucher_id where ${where}`,
      );
      const list = await rows<JournalRow>(
        db,
        sql`select v.id as "voucherId", v.number, v.date::text as date, v.description, l.line_no as "lineNo",
              a.code as "accountCode", a.name as "accountName", d.name as "detailName",
              l.description as "lineDescription", l.debit, l.credit
            from voucher_lines l join vouchers v on v.id = l.voucher_id join accounts a on a.id = l.account_id
            left join detail_accounts d on d.id = l.detail_id
            where ${where}
            order by v.date, v.number, l.line_no
            limit ${pageSize} offset ${(page - 1) * pageSize}`,
      );
      return { rows: list, total: t!.n, page, pageSize, debit: t!.debit, credit: t!.credit };
    },
  };
}

export type Analytics = ReturnType<typeof createAnalytics>;
