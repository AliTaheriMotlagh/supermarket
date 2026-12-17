// A POS shift is posted as ONE voucher when it closes: sales, returns, VAT, discounts and rounding,
// money by fund (cash box, card bank account, customer accounts for credit), cost of goods sold, and
// the cash over/short found when counting the drawer. Thousands of receipts, one balanced voucher.

import { sql } from 'drizzle-orm';
import type { Entry } from '#accounting/index.ts';
import type { PaymentMethod, ShiftSummary } from '#contracts/sales.ts';
import { type Db, rows } from '#db/client.ts';

type Totals = {
  n: number;
  total: number;
  grossEx: number;
  discountEx: number;
  vat: number;
  rounding: number;
  cost: number;
};
type Money = {
  kind: 'sale' | 'return';
  method: PaymentMethod;
  customerId: number | null;
  /** For QR payments: the account the gateway settled into. */
  bankAccountId: number | null;
  amount: number;
};

export type ShiftFigures = { sales: Totals; returns: Totals; money: Money[] };

const ZERO: Totals = { n: 0, total: 0, grossEx: 0, discountEx: 0, vat: 0, rounding: 0, cost: 0 };

export async function shiftFigures(tx: Db, shiftId: number): Promise<ShiftFigures> {
  const totals = await rows<Totals & { kind: 'sale' | 'return' }>(
    tx,
    sql`select kind, count(*)::int as n, sum(total) as total, sum(gross_ex) as "grossEx", sum(discount_ex) as "discountEx",
          sum(vat) as vat, sum(rounding) as rounding, sum(cost) as cost
        from sales where shift_id = ${shiftId} group by kind`,
  );
  const money = await rows<Money>(
    tx,
    sql`select s.kind, p.method, s.customer_id as "customerId", o.bank_account_id as "bankAccountId",
          sum(p.amount) as amount
        from sale_payments p join sales s on s.id = p.sale_id
        left join online_payments o on o.sale_id = s.id and p.method = 'online'
        where s.shift_id = ${shiftId} group by s.kind, p.method, s.customer_id, o.bank_account_id`,
  );
  return {
    sales: totals.find((t) => t.kind === 'sale') ?? ZERO,
    returns: totals.find((t) => t.kind === 'return') ?? ZERO,
    money,
  };
}

/** Net amount per payment method (sales minus refunds). */
export function byMethod(f: ShiftFigures): Record<PaymentMethod, number> {
  const out: Record<PaymentMethod, number> = {
    cash: 0,
    card: 0,
    transfer: 0,
    credit: 0,
    online: 0,
    points: 0,
  };
  for (const m of f.money) out[m.method] += m.kind === 'sale' ? m.amount : -m.amount;
  return out;
}

export function shiftEntries(
  f: ShiftFigures,
  funds: { cashBoxId: number; bankAccountId: number | null },
  variance: number,
): Entry[] {
  const { sales: S, returns: R } = f;
  const entries: Entry[] = [
    { account: 'sales', amount: -S.grossEx },
    { account: 'salesDiscounts', amount: S.discountEx - S.rounding },
    { account: 'vatOut', amount: -S.vat },
    { account: 'salesReturns', amount: R.grossEx },
    { account: 'salesDiscounts', amount: R.rounding - R.discountEx },
    { account: 'vatOut', amount: R.vat },
    { account: 'cogs', amount: S.cost - R.cost },
    { account: 'inventory', amount: R.cost - S.cost },
  ];
  for (const m of f.money) {
    const amount = m.kind === 'sale' ? m.amount : -m.amount;
    if (m.method === 'cash')
      entries.push({ account: 'cash', detail: { kind: 'cash_box', refId: funds.cashBoxId }, amount });
    else if (m.method === 'credit')
      entries.push({ account: 'receivable', detail: { kind: 'party', refId: m.customerId! }, amount });
    else if (m.method === 'online')
      entries.push({ account: 'bank', detail: { kind: 'bank', refId: m.bankAccountId! }, amount });
    else if (m.method === 'points') entries.push({ account: 'loyalty', amount });
    else entries.push({ account: 'bank', detail: { kind: 'bank', refId: funds.bankAccountId! }, amount });
  }
  if (variance)
    entries.push(
      {
        account: 'cash',
        detail: { kind: 'cash_box', refId: funds.cashBoxId },
        amount: variance,
        description: variance > 0 ? 'اضافه صندوق' : 'کسر صندوق',
      },
      { account: 'cashOverShort', amount: -variance },
    );
  return entries;
}

export function summary(
  base: Omit<
    ShiftSummary,
    'salesCount' | 'returnsCount' | 'salesTotal' | 'returnsTotal' | 'byMethod' | 'expectedCash' | 'variance'
  >,
  f: ShiftFigures,
): ShiftSummary {
  const methods = byMethod(f);
  const expectedCash = base.openingCash + methods.cash;
  return {
    ...base,
    salesCount: f.sales.n,
    returnsCount: f.returns.n,
    salesTotal: f.sales.total,
    returnsTotal: f.returns.total,
    byMethod: methods,
    expectedCash,
    variance: base.countedCash == null ? null : base.countedCash - expectedCash,
  };
}
