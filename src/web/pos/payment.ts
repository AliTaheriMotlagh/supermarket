// How a receipt is paid, as pure functions: one method for the whole amount (most sales), or a split
// across cash, card reader, card-to-card and credit where cash takes whatever the others leave. The
// rules match the server's (sales.posSale): payments add up to the total, the cash handed over covers
// the cash share, credit needs a customer and the permission, and card or card-to-card need the
// register's bank account.
import { formatMoney } from '#iran/money.ts';
import { paymentsOf } from './cart.ts';

export type Method = 'cash' | 'card' | 'transfer' | 'credit';
export const METHODS: readonly Method[] = ['cash', 'card', 'transfer', 'credit'];
/** The register's keys for «all of it by …». */
export const METHOD_KEYS: Record<Method, string> = { cash: 'F6', card: 'F7', transfer: 'F8', credit: 'F9' };
export const METHOD_LABEL: Record<Method, string> = {
  cash: 'نقد',
  card: 'کارتخوان',
  transfer: 'کارت به کارت',
  credit: 'نسیه',
};

export type PayDraft = {
  /** false: `method` takes the whole amount. true: card, transfer and credit as typed, cash the rest. */
  split: boolean;
  method: Method;
  card: number;
  transfer: number;
  credit: number;
  /** Cash the customer handed over; null = exactly the cash share. */
  tendered: number | null;
  /** Reference numbers typed by hand (a standalone card reader's receipt, a card-to-card transfer). */
  cardRef: string;
  transferRef: string;
};

export const newDraft = (): PayDraft => ({
  split: false,
  method: 'cash',
  card: 0,
  transfer: 0,
  credit: 0,
  tendered: null,
  cardRef: '',
  transferRef: '',
});

/** What the register allows for this sale. */
export type PayContext = {
  canCredit: boolean;
  hasCustomer: boolean;
  /** The register settles card and card-to-card payments into a bank account. */
  bankLinked: boolean;
};

export const NO_BANK =
  'این صندوق به حساب بانکی وصل نشده است؛ مدیر در «صندوق‌های فروش» حساب بانکی کارتخوان را انتخاب کند';
export const NEEDS_CUSTOMER = 'برای فروش نسیه، مشتری را انتخاب کنید';

/** Why a method cannot be used for this sale, or null. */
export function methodBlocked(m: Method, ctx: PayContext): string | null {
  if ((m === 'card' || m === 'transfer') && !ctx.bankLinked) return NO_BANK;
  if (m === 'credit' && !ctx.canCredit) return 'اجازه فروش نسیه ندارید';
  return null;
}

/** The non-cash amounts of a draft; in a single-method draft that method takes the total. */
export function amountsOf(total: number, d: PayDraft): { card: number; transfer: number; credit: number } {
  if (!d.split)
    return {
      card: d.method === 'card' ? total : 0,
      transfer: d.method === 'transfer' ? total : 0,
      credit: d.method === 'credit' ? total : 0,
    };
  return { card: d.card, transfer: d.transfer, credit: d.credit };
}

export type Settlement = {
  card: number;
  transfer: number;
  credit: number;
  /** The cash share: the total less the other methods. */
  cash: number;
  /** Cash handed over (the cash share when none was typed). */
  tendered: number;
  change: number;
  /** Cash still missing from what was handed over. */
  shortfall: number;
  payments: { method: Method; amount: number; reference?: string }[];
  problem: string | null;
};

export function settle(total: number, d: PayDraft, ctx: PayContext): Settlement {
  const amounts = amountsOf(total, d);
  const cash = total - amounts.card - amounts.transfer - amounts.credit;
  const tendered = d.tendered ?? Math.max(cash, 0);
  const base = paymentsOf(total, { ...amounts, tendered });
  const ref = { card: d.cardRef.trim(), transfer: d.transferRef.trim() } as Partial<Record<Method, string>>;
  const payments = base.payments.map((p) => (ref[p.method] ? { ...p, reference: ref[p.method] } : p));
  const shortfall = Math.max(0, cash - tendered);
  let problem: string | null = null;
  if (cash < 0) problem = `جمع پرداخت‌ها ${formatMoney(-cash)} از مبلغ فاکتور بیشتر است`;
  else if (shortfall > 0) problem = `مبلغ دریافتی نقد ${formatMoney(shortfall)} کم است`;
  else
    for (const m of METHODS)
      if (m !== 'cash' && amounts[m] > 0) {
        problem = methodBlocked(m, ctx) ?? (m === 'credit' && !ctx.hasCustomer ? NEEDS_CUSTOMER : null);
        if (problem) break;
      }
  return { ...amounts, cash, tendered, change: base.change, shortfall, payments, problem };
}

/** «All of it by m»: a single-method draft (the reference numbers typed so far stay). */
export function payAllBy(d: PayDraft, m: Method): PayDraft {
  return { ...d, split: false, method: m, card: 0, transfer: 0, credit: 0, tendered: null };
}

/** Starts a split from the current choice: the single method's share becomes its typed amount. */
export function startSplit(total: number, d: PayDraft): PayDraft {
  if (d.split) return d;
  return { ...d, split: true, ...amountsOf(total, d), tendered: null };
}

/** Puts what cash would take on method m instead (the «باقی‌مانده» button of a split row). */
export function fillRest(total: number, d: PayDraft, m: Exclude<Method, 'cash'>): PayDraft {
  const s = startSplit(total, d);
  const rest = total - s.card - s.transfer - s.credit;
  if (rest <= 0) return s;
  return { ...s, [m]: s[m] + rest, tendered: null };
}
