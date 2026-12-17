// The rows of a receipt or payment («دریافت وجه» / «پرداخت وجه») as the form holds them, and what
// the form derives from them: the request body, the total, settling a party's balance. Pure, so the
// form's arithmetic is tested without a browser.

export type Kind = 'receipt' | 'payment';
export type Target = 'party' | 'account';
export type Method = 'cash' | 'bank' | 'cheque' | 'endorse';

export type Row =
  | { key: number; method: 'cash'; cashBoxId: number | null; amount: number | null }
  | { key: number; method: 'bank'; bankAccountId: number | null; amount: number | null; reference: string }
  | {
      key: number;
      method: 'cheque';
      /** Payment: the account our cheque is drawn on. Receipt: unused (the cheque stays in hand). */
      bankAccountId: number | null;
      sayadId: string;
      serialNo: string;
      bankName: string;
      dueDate: string | null;
      amount: number | null;
      drawer: string;
    }
  | { key: number; method: 'endorse'; chequeId: number | null };

/** What a new row starts with: the store's usual cash box and bank account. */
export type Defaults = { cashBoxId: number | null; bankAccountId: number | null; bankName: string };

/** A received cheque that can be handed on (خرج چک). */
export type InHand = { id: number; amount: number };

export const METHOD_LABEL: Record<Kind, Record<Method, string>> = {
  receipt: {
    cash: 'نقد',
    bank: 'کارتخوان یا واریز بانکی',
    cheque: 'چک دریافتی',
    endorse: 'خرج چک دریافتی',
  },
  payment: {
    cash: 'نقد',
    bank: 'واریز یا انتقال بانکی',
    cheque: 'صدور چک',
    endorse: 'خرج چک دریافتی',
  },
};

/**
 * Cheques are always with a person; handing on a received cheque is a payment only; a store that
 * switched cheques off pays and receives in cash and through the bank.
 */
export function methodsFor(kind: Kind, target: Target, cheques = true): Method[] {
  if (target === 'account' || !cheques) return ['cash', 'bank'];
  return kind === 'receipt' ? ['cash', 'bank', 'cheque'] : ['cash', 'bank', 'cheque', 'endorse'];
}

let seq = 0;
export function newRow(method: Method, d: Defaults, amount: number | null = null): Row {
  const key = ++seq;
  switch (method) {
    case 'cash':
      return { key, method, cashBoxId: d.cashBoxId, amount };
    case 'bank':
      return { key, method, bankAccountId: d.bankAccountId, amount, reference: '' };
    case 'cheque':
      return {
        key,
        method,
        bankAccountId: d.bankAccountId,
        sayadId: '',
        serialNo: '',
        bankName: '',
        dueDate: null,
        amount,
        drawer: '',
      };
    case 'endorse':
      return { key, method, chequeId: null };
  }
}

export function rowAmount(r: Row, inHand: readonly InHand[]): number {
  if (r.method === 'endorse') return inHand.find((c) => c.id === r.chequeId)?.amount ?? 0;
  return r.amount ?? 0;
}

export const totalOf = (rows: readonly Row[], inHand: readonly InHand[]) =>
  rows.reduce((a, r) => a + rowAmount(r, inHand), 0);

/**
 * The request item for a row. A payment cheque carries the bank of the account it is drawn on, so
 * the form need not ask for it again.
 */
export function toInput(r: Row, kind: Kind, bankNameOf: (accountId: number) => string | undefined) {
  switch (r.method) {
    case 'cash':
      return { method: 'cash', cashBoxId: r.cashBoxId, amount: r.amount };
    case 'bank':
      return {
        method: 'bank',
        bankAccountId: r.bankAccountId,
        amount: r.amount,
        reference: r.reference || undefined,
      };
    case 'cheque':
      return {
        method: 'cheque',
        bankAccountId: kind === 'payment' ? r.bankAccountId : null,
        cheque: {
          sayadId: r.sayadId || null,
          serialNo: r.serialNo,
          bankName:
            kind === 'payment' && r.bankAccountId ? (bankNameOf(r.bankAccountId) ?? r.bankName) : r.bankName,
          dueDate: r.dueDate,
          amount: r.amount,
          drawer: r.drawer || null,
        },
      };
    case 'endorse':
      return { method: 'endorse', chequeId: r.chequeId };
  }
}

/**
 * What would settle the party: a debtor's balance on a receipt, a creditor's on a payment; nothing
 * when the balance runs the other way. `balance` is debit minus credit (positive = owes the store).
 */
export function settleAmount(kind: Kind, balance: number): number {
  return Math.max(kind === 'receipt' ? balance : -balance, 0);
}

/** The party's balance once this document is saved. */
export const balanceAfter = (kind: Kind, balance: number, total: number) =>
  kind === 'receipt' ? balance - total : balance + total;

/**
 * Makes the rows add up to `target`: the last row with an amount field takes the difference (never
 * below zero). Handed-on cheques keep their own amount.
 */
export function fillTo(rows: readonly Row[], target: number, inHand: readonly InHand[]): Row[] {
  let last = -1;
  rows.forEach((r, i) => {
    if (r.method !== 'endorse') last = i;
  });
  if (last < 0) return [...rows];
  const others = rows.reduce((a, r, i) => (i === last ? a : a + rowAmount(r, inHand)), 0);
  const amount = Math.max(0, target - others);
  return rows.map((r, i) => (i === last ? ({ ...r, amount: amount || null } as Row) : r));
}

/** «۱۲۳۴ ۵۶۷۸ …» while typing a 16-digit Sayad id; digits only are stored. */
export function sayadGroups(digits: string): string {
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}
