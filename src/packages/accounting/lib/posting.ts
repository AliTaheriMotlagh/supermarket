// Turning entries into a posted voucher: resolve, validate, net, number, insert.

import { eq } from 'drizzle-orm';
import { DETAIL_KINDS } from '#contracts/accounting.ts';
import { type Db, nextNumber } from '#db/client.ts';
import { voucherLines, vouchers } from '#db/schema.ts';
import { formatMoney } from '#iran/money.ts';
import { toFaDigits } from '#iran/text.ts';
import type { Actor } from '#platform/actor.ts';
import { ensure, rule } from '#platform/errors.ts';
import type { AccountRef, Books, DetailRef } from './books.ts';

export type Entry = {
  account: AccountRef;
  detail?: DetailRef | number | null;
  /** Positive = debit (بدهکار), negative = credit (بستانکار). */
  amount: number;
  description?: string;
};

export type PostRequest = {
  date: string;
  description: string;
  source: string;
  sourceId?: number | null;
  entries: Entry[];
  /** Merge lines on the same account and detail (default true). Manual vouchers keep their lines. */
  net?: boolean;
  status?: 'draft' | 'posted';
  reversalOf?: number | null;
};

export type ResolvedLine = {
  accountId: number;
  detailId: number | null;
  amount: number;
  description: string;
};

export async function resolveEntries(books: Books, tx: Db, entries: Entry[]): Promise<ResolvedLine[]> {
  const out: ResolvedLine[] = [];
  for (const e of entries) {
    if (!Number.isSafeInteger(e.amount)) throw rule('مبلغ سند باید عدد صحیح ریالی باشد');
    if (e.amount === 0) continue;
    const acc = await books.account(e.account, tx);
    ensure(acc.level === 3, `حساب ${toFaDigits(acc.code)} «${acc.name}» معین نیست؛ فقط حساب معین سند می‌خورد`);
    ensure(acc.isActive, `حساب ${toFaDigits(acc.code)} «${acc.name}» غیرفعال است`);
    const detailId =
      e.detail == null ? null : typeof e.detail === 'number' ? e.detail : await books.detailId(tx, e.detail);
    if (detailId) {
      ensure(acc.detailKind, `حساب «${acc.name}» حساب تفصیلی نمی‌پذیرد`);
      const kind = await books.detailKind(tx, detailId);
      ensure(
        kind === acc.detailKind,
        `برای حساب «${acc.name}» تفصیلی از نوع «${DETAIL_KINDS[acc.detailKind]}» لازم است`,
      );
    } else ensure(!acc.detailRequired, `حساب «${acc.name}» بدون حساب تفصیلی سند نمی‌خورد`);
    out.push({ accountId: acc.id, detailId, amount: e.amount, description: e.description ?? '' });
  }
  return out;
}

/** Sums lines per account+detail, drops zeros, lists debits before credits. */
export function netLines(lines: ResolvedLine[]): ResolvedLine[] {
  const merged = new Map<string, ResolvedLine>();
  for (const l of lines) {
    const key = `${l.accountId}:${l.detailId ?? ''}`;
    const cur = merged.get(key);
    if (cur) cur.amount += l.amount;
    else merged.set(key, { ...l });
  }
  const all = [...merged.values()].filter((l) => l.amount !== 0);
  return [...all.filter((l) => l.amount > 0), ...all.filter((l) => l.amount < 0)];
}

/** Resolves and validates entries into voucher lines (netted unless `net` is false); throws unless balanced. */
export async function prepareLines(
  books: Books,
  tx: Db,
  entries: Entry[],
  net = true,
): Promise<ResolvedLine[]> {
  const resolved = await resolveEntries(books, tx, entries);
  const lines = net ? netLines(resolved) : resolved;
  const diff = lines.reduce((a, l) => a + l.amount, 0);
  if (diff !== 0) throw rule(`سند تراز نیست (اختلاف ${formatMoney(Math.abs(diff))})`);
  return lines;
}

export const totalOf = (lines: ResolvedLine[]) => lines.reduce((a, l) => a + Math.max(l.amount, 0), 0);

export async function insertLines(tx: Db, voucherId: number, lines: ResolvedLine[]): Promise<void> {
  await tx.insert(voucherLines).values(
    lines.map((l, i) => ({
      voucherId,
      lineNo: i + 1,
      accountId: l.accountId,
      detailId: l.detailId,
      debit: Math.max(l.amount, 0),
      credit: Math.max(-l.amount, 0),
      description: l.description,
    })),
  );
}

export async function writeVoucher(
  books: Books,
  tx: Db,
  actor: Pick<Actor, 'userId'>,
  req: PostRequest,
): Promise<{ id: number; number: number } | null> {
  const lines = await prepareLines(books, tx, req.entries, req.net !== false);
  if (lines.length === 0) return null;

  const fy = await books.fiscalYearFor(tx, req.date);
  ensure(fy.status === 'open', `سال مالی ${fy.title} بسته شده است`);
  const number = await nextNumber(tx, `voucher:${fy.id}`);
  const [v] = await tx
    .insert(vouchers)
    .values({
      fiscalYearId: fy.id,
      number,
      date: req.date,
      description: req.description,
      status: 'draft',
      source: req.source,
      sourceId: req.sourceId ?? null,
      total: totalOf(lines),
      reversalOf: req.reversalOf ?? null,
      createdBy: actor.userId,
    })
    .returning({ id: vouchers.id });
  await insertLines(tx, v!.id, lines);
  if ((req.status ?? 'posted') === 'posted')
    await tx.update(vouchers).set({ status: 'posted', postedAt: new Date() }).where(eq(vouchers.id, v!.id));
  return { id: v!.id, number };
}
