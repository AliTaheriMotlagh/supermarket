// Year-end closing (بستن حساب‌ها):
//   1. «بستن حساب‌های موقت»: every revenue/cost/expense balance → retained earnings (dated year end);
//   2. «اختتامیه»: every remaining balance zeroed (dated year end);
//   3. «افتتاحیه»: the same balances reopened on the first day of the next fiscal year.
// All three vouchers and the year's status change commit together or not at all.

import { and, eq, sql } from 'drizzle-orm';
import type { FiscalYear } from '#contracts/accounting.ts';
import { type Db, rows } from '#db/client.ts';
import { fiscalYears, vouchers } from '#db/schema.ts';
import { addDays } from '#iran/jalali.ts';
import type { Actor } from '#platform/actor.ts';
import { ensure } from '#platform/errors.ts';
import type { Books } from './books.ts';
import { type Entry, writeVoucher } from './posting.ts';

export type ClosingGuard = (tx: Db, fy: FiscalYear) => Promise<void>;

type Balance = { account_id: number; detail_id: number | null; type: string; bal: number };

async function balances(tx: Db, fyId: number): Promise<Balance[]> {
  return rows<Balance>(
    tx,
    sql`select l.account_id, l.detail_id, a.type, sum(l.debit - l.credit) as bal
        from voucher_lines l join vouchers v on v.id = l.voucher_id join accounts a on a.id = l.account_id
        where v.status = 'posted' and v.fiscal_year_id = ${fyId}
        group by l.account_id, l.detail_id, a.type having sum(l.debit - l.credit) <> 0`,
  );
}

const PNL = new Set(['revenue', 'cogs', 'expense']);

export async function closeFiscalYear(
  db: Db,
  books: Books,
  actor: Actor,
  fiscalYearId: number,
  guards: ClosingGuard[],
): Promise<{
  pnlVoucherId: number | null;
  closingVoucherId: number | null;
  openingVoucherId: number | null;
  nextYearId: number;
}> {
  return db.transaction(async (tx) => {
    const [fy] = await tx.select().from(fiscalYears).where(eq(fiscalYears.id, fiscalYearId)).for('update');
    ensure(fy, 'سال مالی پیدا نشد');
    ensure(fy.status === 'open', `سال مالی ${fy.title} قبلاً بسته شده است`);
    const [draft] = await tx
      .select({ id: vouchers.id })
      .from(vouchers)
      .where(and(eq(vouchers.fiscalYearId, fy.id), eq(vouchers.status, 'draft')))
      .limit(1);
    ensure(!draft, 'سند موقت (یادداشت) در این سال وجود دارد؛ ابتدا آن را قطعی یا حذف کنید');
    for (const guard of guards) await guard(tx, fy);

    const next = await books.fiscalYearFor(tx, addDays(fy.endDate, 1));
    ensure(next.status === 'open', `سال مالی بعد (${next.title}) باز نیست`);

    const pnl = (await balances(tx, fy.id)).filter((b) => PNL.has(b.type));
    const profitEntries: Entry[] = pnl.map((b) => ({
      account: b.account_id,
      detail: b.detail_id,
      amount: -b.bal,
    }));
    const net = pnl.reduce((a, b) => a + b.bal, 0);
    profitEntries.push({ account: 'retainedEarnings', amount: net, description: 'انتقال سود (زیان) سال' });
    const pnlVoucher = await writeVoucher(books, tx, actor, {
      date: fy.endDate,
      description: `بستن حساب‌های موقت سال ${fy.title}`,
      source: 'pnl_closing',
      entries: profitEntries,
    });

    const permanent = (await balances(tx, fy.id)).filter((b) => !PNL.has(b.type));
    const closingVoucher = await writeVoucher(books, tx, actor, {
      date: fy.endDate,
      description: `سند اختتامیه سال ${fy.title}`,
      source: 'closing',
      entries: permanent.map((b) => ({ account: b.account_id, detail: b.detail_id, amount: -b.bal })),
    });
    const openingVoucher = await writeVoucher(books, tx, actor, {
      date: next.startDate,
      description: `سند افتتاحیه سال ${next.title}`,
      source: 'opening',
      entries: permanent.map((b) => ({ account: b.account_id, detail: b.detail_id, amount: b.bal })),
    });

    await tx
      .update(fiscalYears)
      .set({ status: 'closed', closedAt: new Date() })
      .where(eq(fiscalYears.id, fy.id));
    return {
      pnlVoucherId: pnlVoucher?.id ?? null,
      closingVoucherId: closingVoucher?.id ?? null,
      openingVoucherId: openingVoucher?.id ?? null,
      nextYearId: next.id,
    };
  });
}
