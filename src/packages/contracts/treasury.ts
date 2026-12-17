import { z } from 'zod';
import { toEnDigits } from '#iran/text.ts';
import { isValidCardNumber, isValidIban, isValidSayadId } from '#iran/validators.ts';
import {
  DateRangeQuery,
  id,
  isoDate,
  ListQuery,
  MAX_RIAL,
  optionalId,
  positiveRial,
  queryId,
  requiredText,
} from './common.ts';

export const CashBoxInput = z.object({
  name: requiredText('نام صندوق'),
  isActive: z.boolean().default(true),
});

export const BankAccountInput = z.object({
  name: requiredText('عنوان حساب'),
  bankName: requiredText('نام بانک'),
  accountNo: z.string().trim().max(30).optional().nullable(),
  iban: z
    .string()
    .trim()
    .optional()
    .nullable()
    .refine((v) => !v || isValidIban(v), 'شماره شبا نامعتبر است'),
  cardNo: z
    .string()
    .trim()
    .optional()
    .nullable()
    .refine((v) => !v || isValidCardNumber(v), 'شماره کارت نامعتبر است'),
  isActive: z.boolean().default(true),
});

/** The money a new store starts with in each of its cash boxes and bank accounts. */
export const OpeningBalancesInput = z.object({
  date: isoDate.optional(),
  funds: z
    .array(z.object({ kind: z.enum(['cash', 'bank']), id, amount: positiveRial }))
    .min(1, 'مبلغ موجودی دست‌کم یک صندوق یا حساب بانکی را وارد کنید')
    .refine(
      (list) => new Set(list.map((f) => `${f.kind}:${f.id}`)).size === list.length,
      'هر صندوق یا حساب یک بار می‌آید',
    ),
});

export const ChequeFields = z.object({
  /** شناسه صیادی (16 digits) */
  sayadId: z
    .string()
    .refine((v) => !v.trim() || isValidSayadId(v), 'شناسه صیادی ۱۶ رقم است')
    .transform((v) => toEnDigits(v).replace(/[\s-]/g, '') || null)
    .optional()
    .nullable(),
  serialNo: requiredText('سریال چک'),
  bankName: requiredText('نام بانک'),
  dueDate: isoDate,
  amount: positiveRial,
  drawer: z.string().trim().max(100).optional().nullable(),
  note: z.string().trim().max(300).optional().nullable(),
});

/** One way money moves in a receipt or payment. */
export const TreasuryItemInput = z.discriminatedUnion('method', [
  z.object({ method: z.literal('cash'), cashBoxId: id, amount: positiveRial }),
  z.object({
    method: z.literal('bank'),
    bankAccountId: id,
    amount: positiveRial,
    reference: z.string().trim().max(40).optional(),
  }),
  /** Receipt: a cheque received from the party. Payment: our cheque drawn on `bankAccountId`. */
  z.object({ method: z.literal('cheque'), cheque: ChequeFields, bankAccountId: optionalId }),
  /** Payment only: hand over (endorse, خرج) a cheque we received earlier. */
  z.object({ method: z.literal('endorse'), chequeId: id }),
]);
export type TreasuryItemInput = z.infer<typeof TreasuryItemInput>;

export const TreasuryDocInput = z
  .object({
    kind: z.enum(['receipt', 'payment']),
    date: isoDate.optional(),
    /** Customer, supplier or visitor; their receivable/payable account is used. */
    partyId: optionalId,
    /** Or any other subsidiary account, e.g. rent expense for a payment without a party. */
    accountId: optionalId,
    description: z.string().trim().max(500).default(''),
    items: z.array(TreasuryItemInput).min(1, 'حداقل یک ردیف دریافت/پرداخت لازم است'),
  })
  .refine(
    (d) => Boolean(d.partyId) !== Boolean(d.accountId),
    'یا طرف حساب یا حساب مقابل را انتخاب کنید (فقط یکی)',
  );
export type TreasuryDocInput = z.infer<typeof TreasuryDocInput>;

const fund = z
  .object({ cashBoxId: optionalId, bankAccountId: optionalId })
  .refine((f) => Boolean(f.cashBoxId) !== Boolean(f.bankAccountId), 'صندوق یا حساب بانکی را انتخاب کنید');
export const TransferInput = z.object({
  date: isoDate.optional(),
  from: fund,
  to: fund,
  amount: positiveRial,
  description: z.string().trim().max(500).default(''),
});

export const CHEQUE_STATUS = {
  in_hand: 'نزد صندوق',
  deposited: 'در جریان وصول',
  cleared: 'وصول شده',
  bounced: 'برگشتی',
  returned: 'عودت به مشتری',
  endorsed: 'خرج شده',
  issued: 'صادر شده',
  cancelled: 'ابطال شده',
} as const;
export type ChequeStatus = keyof typeof CHEQUE_STATUS;
export type ChequeAction = 'deposit' | 'clear' | 'bounce' | 'return' | 'cancel';

export const ChequeActionInput = z.object({
  action: z.enum(['deposit', 'clear', 'bounce', 'return', 'cancel']),
  date: isoDate.optional(),
  /** Bank account to deposit into / that cleared the cheque. */
  bankAccountId: optionalId,
  note: z.string().trim().max(300).optional(),
});

export const ChequeQuery = ListQuery.extend({
  direction: z.enum(['received', 'issued']).optional(),
  status: z.string().optional(),
  partyId: queryId,
  ...DateRangeQuery.shape,
});
export const TreasuryDocQuery = ListQuery.extend({
  kind: z.enum(['receipt', 'payment', 'transfer']).optional(),
  partyId: queryId,
  ...DateRangeQuery.shape,
});

export type CashBox = { id: number; name: string; isActive: boolean; detailId: number; balance: number };
export type BankAccount = {
  id: number;
  name: string;
  bankName: string;
  accountNo: string | null;
  iban: string | null;
  cardNo: string | null;
  isActive: boolean;
  detailId: number;
  balance: number;
};

export type Cheque = {
  id: number;
  direction: 'received' | 'issued';
  sayadId: string | null;
  serialNo: string;
  bankName: string;
  dueDate: string;
  amount: number;
  partyId: number;
  partyName: string;
  bankAccountId: number | null;
  bankAccountName: string | null;
  status: ChequeStatus;
  drawer: string | null;
  note: string | null;
  actions: ChequeAction[];
};

export type TreasuryDoc = {
  id: number;
  number: number;
  kind: 'receipt' | 'payment' | 'transfer';
  date: string;
  partyId: number | null;
  partyName: string | null;
  accountId: number | null;
  accountName: string | null;
  amount: number;
  description: string;
  voucherId: number | null;
  items: { method: string; title: string; amount: number; reference: string | null }[];
};

// ── Recurring expenses (هزینه‌های تکراری) ────────────────────────────────────────────────

/** How often a recurring expense falls due, in Jalali months. */
export const EVERY_MONTHS = { 1: 'ماهانه', 2: 'هر دو ماه', 3: 'سه‌ماهه', 6: 'شش‌ماهه', 12: 'سالانه' } as const;

/** Rent, bills, salaries…: paid from one fund to one expense account on a schedule. */
export const RecurringExpenseInput = z
  .object({
    name: requiredText('عنوان هزینه', 100),
    /** The expense account (معین) the payment is posted to. */
    accountId: id,
    amount: positiveRial,
    method: z.enum(['cash', 'bank']),
    cashBoxId: optionalId,
    bankAccountId: optionalId,
    everyMonths: z
      .number()
      .int()
      .min(1, 'دوره تکرار نامعتبر است')
      .max(12, 'دوره تکرار نامعتبر است')
      .default(1),
    /** The next day it falls due. */
    nextDate: isoDate,
    isActive: z.boolean().default(true),
    note: z.string().trim().max(300).optional().nullable(),
  })
  .refine((r) => (r.method === 'cash' ? Boolean(r.cashBoxId) : Boolean(r.bankAccountId)), {
    message: 'صندوق یا حساب بانکی پرداخت را انتخاب کنید',
    path: ['fund'],
  });
export type RecurringExpenseInput = z.infer<typeof RecurringExpenseInput>;

/** Paying this period: the date the money left and, for a bill that varies, this period's amount. */
export const RecordRecurringInput = z.object({ date: isoDate.optional(), amount: positiveRial.optional() });

export type RecurringExpense = {
  id: number;
  name: string;
  accountId: number;
  accountName: string;
  amount: number;
  method: 'cash' | 'bank';
  cashBoxId: number | null;
  bankAccountId: number | null;
  /** The cash box or bank account it is paid from. */
  fundName: string;
  everyMonths: number;
  nextDate: string;
  isActive: boolean;
  /** Its last payment (a treasury document). */
  lastDocId: number | null;
  lastDocNumber: number | null;
  note: string | null;
  /** Active and its day has come. */
  due: boolean;
};

// ── Bank reconciliation (مغایرت‌گیری بانکی) ────────────────────────────────────────────────

/** A bank account's book lines a statement has not yet shown, up to the statement's day. */
export const ReconcileQuery = z.object({
  bankAccountId: z.coerce
    .number({ error: 'حساب بانکی را انتخاب کنید' })
    .int()
    .positive('حساب بانکی را انتخاب کنید'),
  date: isoDate.optional(),
});

/** Earlier statements, of one bank account or of all. */
export const ReconciliationListQuery = z.object({ bankAccountId: queryId });

/** The statement's closing balance and the book lines it shows; saved only when they agree. */
export const ReconcileInput = z.object({
  bankAccountId: id,
  statementDate: isoDate,
  /** The statement's closing balance (negative when overdrawn). */
  statementBalance: z
    .number({ error: 'مانده صورت‌حساب را وارد کنید' })
    .int()
    .min(-MAX_RIAL, 'مبلغ بیش از حد مجاز است')
    .max(MAX_RIAL, 'مبلغ بیش از حد مجاز است'),
  /** Voucher lines on the bank's account that appear on this statement. */
  lineIds: z.array(id).max(5000),
  note: z.string().trim().max(300).optional().nullable(),
});

export type BankBookLine = {
  /** The voucher line. */
  id: number;
  date: string;
  voucherId: number;
  voucherNumber: number;
  description: string;
  /** Money into the account (debit) or out of it (credit). */
  amount: number;
};

export type BankReconciliationState = {
  bankAccountId: number;
  bankAccountName: string;
  date: string;
  /** Book balance of the account up to `date`. */
  bookBalance: number;
  /** What earlier statements already showed: the balance they agree on. */
  clearedBalance: number;
  /** Book lines up to `date` no statement has shown yet, oldest first. */
  open: BankBookLine[];
  last: { id: number; statementDate: string; statementBalance: number } | null;
};

export type BankReconciliation = {
  id: number;
  bankAccountId: number;
  bankAccountName: string;
  statementDate: string;
  statementBalance: number;
  lineCount: number;
  note: string | null;
  createdByName: string | null;
  createdAt: string;
};
