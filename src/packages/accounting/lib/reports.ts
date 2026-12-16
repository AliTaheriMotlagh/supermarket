// Trial balance, ledger card, income statement and balance sheet straight from posted voucher lines.
// Year-end closing vouchers are left out so a closed year still shows its operating figures.

import { sql } from 'drizzle-orm';
import type {
  BalanceSheet,
  FiscalYear,
  IncomeStatement,
  Ledger,
  StatementSection,
  TrialBalanceRow,
} from '#contracts/accounting.ts';
import { type Db, rows } from '#db/client.ts';
import { todayIso } from '#iran/jalali.ts';
import { ensure, notFound } from '#platform/errors.ts';
import type { Books } from './books.ts';

const CLOSING = sql`('closing', 'pnl_closing')`;

export async function pickFiscalYear(db: Db, books: Books, id?: number, date?: string): Promise<FiscalYear> {
  if (!id) return books.fiscalYearFor(db, date ?? todayIso());
  const [fy] = await rows<FiscalYear>(
    db,
    sql`select id, title, start_date as "startDate", end_date as "endDate", status from fiscal_years where id = ${id}`,
  );
  if (!fy) throw notFound('سال مالی');
  return fy;
}

export async function trialBalance(
  db: Db,
  books: Books,
  q: { fiscalYearId?: number; from?: string; to?: string; level: number },
): Promise<TrialBalanceRow[]> {
  const fy = await pickFiscalYear(db, books, q.fiscalYearId, q.to);
  const from = q.from ?? fy.startDate;
  const to = q.to ?? fy.endDate;
  const raw = await rows<{
    account_id: number;
    detail_id: number | null;
    opening: number;
    debit: number;
    credit: number;
  }>(
    db,
    sql`select l.account_id, l.detail_id,
          sum(case when v.date < ${from} or v.source = 'opening' then l.debit - l.credit else 0 end) as opening,
          sum(case when v.date >= ${from} and v.source <> 'opening' then l.debit else 0 end) as debit,
          sum(case when v.date >= ${from} and v.source <> 'opening' then l.credit else 0 end) as credit
        from voucher_lines l join vouchers v on v.id = l.voucher_id
        where v.status = 'posted' and v.fiscal_year_id = ${fy.id} and v.date <= ${to} and v.source not in ${CLOSING}
        group by l.account_id, l.detail_id`,
  );
  const { byId, byCode } = await books.chart();
  const detailNames = new Map(
    (
      await rows<{ id: number; code: string; name: string }>(
        db,
        sql`select id, code, name from detail_accounts where id in (select distinct detail_id from voucher_lines where detail_id is not null)`,
      )
    ).map((d) => [d.id, d]),
  );
  const out = new Map<string, TrialBalanceRow>();
  for (const r of raw) {
    const acc = byId.get(r.account_id)!;
    const level = q.level as TrialBalanceRow['level'];
    const code = level === 1 ? acc.code.slice(0, 1) : level === 2 ? acc.code.slice(0, 3) : acc.code;
    const detail = level === 4 && r.detail_id ? detailNames.get(r.detail_id) : undefined;
    const key = detail ? `${code}/${detail.code}` : code;
    let row = out.get(key);
    if (!row) {
      const owner = byCode.get(code)!;
      row = {
        accountId: owner.id,
        code: detail ? `${code}-${detail.code}` : code,
        name: detail ? `${owner.name} / ${detail.name}` : owner.name,
        level: detail ? 4 : (Math.min(level, 3) as 1 | 2 | 3),
        detailId: detail ? r.detail_id : null,
        opening: 0,
        debit: 0,
        credit: 0,
        closing: 0,
      };
      out.set(key, row);
    }
    row.opening += r.opening;
    row.debit += r.debit;
    row.credit += r.credit;
    row.closing = row.opening + row.debit - row.credit;
  }
  return [...out.values()]
    .filter((r) => r.opening || r.debit || r.credit)
    .sort((a, b) => a.code.localeCompare(b.code));
}

export async function ledger(
  db: Db,
  books: Books,
  q: { fiscalYearId?: number; from?: string; to?: string; accountId?: number; detailId?: number },
): Promise<Ledger> {
  ensure(q.accountId || q.detailId, 'حساب یا حساب تفصیلی را انتخاب کنید');
  const fy = await pickFiscalYear(db, books, q.fiscalYearId, q.to);
  const from = q.from ?? fy.startDate;
  const to = q.to ?? fy.endDate;
  const prefix = q.accountId ? (await books.account(q.accountId)).code : null;
  const filter = sql`v.status = 'posted' and v.fiscal_year_id = ${fy.id} and v.source not in ${CLOSING}
    ${prefix ? sql`and a.code like ${`${prefix}%`}` : sql``}
    ${q.detailId ? sql`and l.detail_id = ${q.detailId}` : sql``}`;
  const [open] = await rows<{ opening: number | null }>(
    db,
    sql`select sum(l.debit - l.credit) as opening from voucher_lines l
        join vouchers v on v.id = l.voucher_id join accounts a on a.id = l.account_id
        where ${filter} and v.date < ${from}`,
  );
  const lines = await rows<{
    voucherId: number;
    voucherNumber: number;
    date: string;
    accountCode: string;
    accountName: string;
    detailName: string | null;
    description: string;
    debit: number;
    credit: number;
  }>(
    db,
    sql`select v.id as "voucherId", v.number as "voucherNumber", v.date, a.code as "accountCode", a.name as "accountName",
          d.name as "detailName", coalesce(nullif(l.description, ''), v.description) as description, l.debit, l.credit
        from voucher_lines l join vouchers v on v.id = l.voucher_id join accounts a on a.id = l.account_id
        left join detail_accounts d on d.id = l.detail_id
        where ${filter} and v.date between ${from} and ${to}
        order by v.date, v.number, l.line_no`,
  );
  const opening = open?.opening ?? 0;
  let balance = opening;
  let debit = 0;
  let credit = 0;
  const out = lines.map((l) => {
    balance += l.debit - l.credit;
    debit += l.debit;
    credit += l.credit;
    return { ...l, balance };
  });
  return { opening, rows: out, debit, credit, closing: balance };
}

type Bal = { code: string; name: string; type: string; bal: number };

function section(
  title: string,
  list: Bal[],
  sign: 1 | -1,
  generalNames: Map<string, string>,
): StatementSection {
  const byGeneral = new Map<string, number>();
  for (const b of list)
    byGeneral.set(b.code.slice(0, 3), (byGeneral.get(b.code.slice(0, 3)) ?? 0) + sign * b.bal);
  const out = [...byGeneral.entries()]
    .filter(([, amount]) => amount !== 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, amount]) => ({ code, name: generalNames.get(code) ?? code, amount }));
  return { title, rows: out, total: out.reduce((a, r) => a + r.amount, 0) };
}

async function generalNames(books: Books): Promise<Map<string, string>> {
  const { byCode } = await books.chart();
  return new Map([...byCode.values()].filter((a) => a.level === 2).map((a) => [a.code, a.name]));
}

export async function incomeStatement(
  db: Db,
  books: Books,
  q: { fiscalYearId?: number; from?: string; to?: string },
): Promise<IncomeStatement> {
  const fy = await pickFiscalYear(db, books, q.fiscalYearId, q.to);
  const from = q.from ?? fy.startDate;
  const to = q.to ?? fy.endDate;
  const list = await rows<Bal>(
    db,
    sql`select a.code, a.name, a.type, sum(l.debit - l.credit) as bal
        from voucher_lines l join vouchers v on v.id = l.voucher_id join accounts a on a.id = l.account_id
        where v.status = 'posted' and v.date between ${from} and ${to} and v.source not in ${CLOSING}
          and a.type in ('revenue', 'cogs', 'expense')
        group by a.code, a.name, a.type`,
  );
  const names = await generalNames(books);
  const revenue = section(
    'درآمدها',
    list.filter((b) => b.type === 'revenue'),
    -1,
    names,
  );
  const cogs = section(
    'بهای تمام‌شده',
    list.filter((b) => b.type === 'cogs'),
    1,
    names,
  );
  const expenses = section(
    'هزینه‌ها',
    list.filter((b) => b.type === 'expense'),
    1,
    names,
  );
  const grossProfit = revenue.total - cogs.total;
  return { from, to, revenue, cogs, grossProfit, expenses, netProfit: grossProfit - expenses.total };
}

export async function balanceSheet(
  db: Db,
  books: Books,
  q: { fiscalYearId?: number; to?: string },
): Promise<BalanceSheet> {
  const fy = await pickFiscalYear(db, books, q.fiscalYearId, q.to);
  const date = q.to ?? [todayIso(), fy.endDate].sort()[0]!;
  const list = await rows<Bal>(
    db,
    sql`select a.code, a.name, a.type, sum(l.debit - l.credit) as bal
        from voucher_lines l join vouchers v on v.id = l.voucher_id join accounts a on a.id = l.account_id
        where v.status = 'posted' and v.fiscal_year_id = ${fy.id} and v.date <= ${date} and v.source not in ${CLOSING}
        group by a.code, a.name, a.type`,
  );
  const names = await generalNames(books);
  const assets = section(
    'دارایی‌ها',
    list.filter((b) => b.type === 'asset'),
    1,
    names,
  );
  const liabilities = section(
    'بدهی‌ها',
    list.filter((b) => b.type === 'liability'),
    -1,
    names,
  );
  const equity = section(
    'حقوق مالکانه',
    list.filter((b) => b.type === 'equity'),
    -1,
    names,
  );
  const currentProfit = -list
    .filter((b) => b.type === 'revenue' || b.type === 'cogs' || b.type === 'expense')
    .reduce((a, b) => a + b.bal, 0);
  return {
    date,
    assets,
    liabilities,
    equity,
    currentProfit,
    difference: assets.total - liabilities.total - equity.total - currentProfit,
  };
}
