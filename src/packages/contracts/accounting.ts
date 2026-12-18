import { z } from 'zod';
import { DateRangeQuery, id, isoDate, ListQuery, optionalId, queryId, requiredText, rial } from './common.ts';

export const ACCOUNT_TYPES = {
  asset: 'دارایی',
  liability: 'بدهی',
  equity: 'حقوق مالکانه',
  revenue: 'درآمد',
  cogs: 'بهای تمام‌شده',
  expense: 'هزینه',
  memo: 'انتظامی',
} as const;
export type AccountType = keyof typeof ACCOUNT_TYPES;

export const DETAIL_KINDS = {
  party: 'اشخاص',
  cash_box: 'صندوق',
  bank: 'بانک',
  cost_center: 'مرکز هزینه',
} as const;
export type DetailKind = keyof typeof DETAIL_KINDS;

/** Levels of the chart: 1 گروه, 2 کل, 3 معین. Detail accounts (تفصیلی) are a separate dimension. */
export const ACCOUNT_LEVELS = { 1: 'گروه', 2: 'کل', 3: 'معین' } as const;

export const AccountInput = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{1,8}$/, 'کد حساب عددی است'),
  name: requiredText('نام حساب'),
  parentId: optionalId,
  type: z.enum(['asset', 'liability', 'equity', 'revenue', 'cogs', 'expense', 'memo']).optional(),
  nature: z.enum(['debit', 'credit', 'none']).optional(),
  detailKind: z.enum(['party', 'cash_box', 'bank', 'cost_center']).nullable().optional(),
  detailRequired: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

/** Partial update of an account: omitted fields keep their current value. */
export const AccountUpdate = z.object({
  code: AccountInput.shape.code.optional(),
  name: requiredText('نام حساب').optional(),
  nature: AccountInput.shape.nature,
  detailKind: AccountInput.shape.detailKind,
  detailRequired: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export const DetailInput = z.object({ name: requiredText('نام'), isActive: z.boolean().default(true) });

export const VoucherLineInput = z
  .object({
    accountId: id,
    detailId: optionalId,
    debit: rial.default(0),
    credit: rial.default(0),
    description: z.string().trim().max(300).default(''),
  })
  .refine((l) => l.debit > 0 !== l.credit > 0, 'هر ردیف یا بدهکار است یا بستانکار');

export const VoucherInput = z
  .object({
    date: isoDate,
    description: requiredText('شرح سند', 500),
    lines: z.array(VoucherLineInput).min(2, 'سند حداقل دو ردیف دارد'),
  })
  .refine(
    (v) => v.lines.reduce((a, l) => a + l.debit - l.credit, 0) === 0,
    'جمع بدهکار و بستانکار برابر نیست',
  );
export type VoucherInput = z.infer<typeof VoucherInput>;

export const VoucherQuery = ListQuery.extend({
  fiscalYearId: queryId,
  status: z.enum(['draft', 'posted']).optional(),
  source: z.string().optional(),
  ...DateRangeQuery.shape,
});

export const TrialBalanceQuery = DateRangeQuery.extend({
  fiscalYearId: queryId,
  level: z.coerce.number().int().min(1).max(4).default(3),
});

export const LedgerQuery = DateRangeQuery.extend({
  fiscalYearId: queryId,
  accountId: queryId,
  detailId: queryId,
});
export const StatementQueryFY = DateRangeQuery.extend({ fiscalYearId: queryId });

export const FiscalYearInput = z.object({
  jalaliYear: z
    .number({ error: 'سال مالی را وارد کنید' })
    .int('سال مالی را وارد کنید')
    .min(1390, 'سال مالی از ۱۳۹۰ به بعد است')
    .max(1500, 'سال مالی تا ۱۵۰۰ است'),
});

export type FiscalYear = {
  id: number;
  title: string;
  startDate: string;
  endDate: string;
  status: 'open' | 'closed';
};

export type Account = {
  id: number;
  code: string;
  name: string;
  level: 1 | 2 | 3;
  parentId: number | null;
  type: AccountType;
  nature: 'debit' | 'credit' | 'none';
  detailKind: DetailKind | null;
  detailRequired: boolean;
  isActive: boolean;
  isSystem: boolean;
};

export type DetailAccount = {
  id: number;
  code: string;
  name: string;
  kind: DetailKind;
  refId: number | null;
  isActive: boolean;
};

export const VOUCHER_SOURCES: Record<string, string> = {
  manual: 'دستی',
  pos_shift: 'شیفت صندوق',
  sale: 'فاکتور فروش',
  sale_return: 'برگشت از فروش',
  purchase: 'فاکتور خرید',
  purchase_return: 'برگشت از خرید',
  receipt: 'دریافت',
  payment: 'پرداخت',
  transfer: 'انتقال وجه',
  cheque: 'عملیات چک',
  inventory: 'سند انبار',
  commission: 'کمیسیون ویزیتور',
  opening: 'افتتاحیه',
  closing: 'اختتامیه',
  pnl_closing: 'بستن حساب‌های موقت',
  reversal: 'سند معکوس',
  offset: 'تهاتر حساب شخص',
};

export type VoucherLine = {
  lineNo: number;
  accountId: number;
  accountCode: string;
  accountName: string;
  detailId: number | null;
  detailName: string | null;
  debit: number;
  credit: number;
  description: string;
};

export type Voucher = {
  id: number;
  fiscalYearId: number;
  number: number;
  date: string;
  description: string;
  status: 'draft' | 'posted';
  source: string;
  sourceId: number | null;
  total: number;
  createdByName: string | null;
  lines: VoucherLine[];
};

export type VoucherRow = Omit<Voucher, 'lines'>;

/** Six-column trial balance row (تراز شش‌ستونی). Balances are debit-positive. */
export type TrialBalanceRow = {
  accountId: number | null;
  code: string;
  name: string;
  level: 1 | 2 | 3 | 4;
  detailId: number | null;
  opening: number;
  debit: number;
  credit: number;
  closing: number;
};

export type LedgerRow = {
  voucherId: number;
  voucherNumber: number;
  date: string;
  accountCode: string;
  accountName: string;
  detailName: string | null;
  description: string;
  debit: number;
  credit: number;
  balance: number;
};

export type Ledger = { opening: number; rows: LedgerRow[]; debit: number; credit: number; closing: number };

export type StatementSection = {
  title: string;
  rows: { code: string; name: string; amount: number }[];
  total: number;
};

export type IncomeStatement = {
  from: string;
  to: string;
  revenue: StatementSection;
  cogs: StatementSection;
  grossProfit: number;
  expenses: StatementSection;
  netProfit: number;
};

export type BalanceSheet = {
  date: string;
  assets: StatementSection;
  liabilities: StatementSection;
  equity: StatementSection;
  /** Profit of the open period not yet closed into retained earnings. */
  currentProfit: number;
  /** Always 0 when the books balance: assets − (liabilities + equity + currentProfit). */
  difference: number;
};

/**
 * The accounts that vouchers made by sales, purchases, payments and stock use, one per job.
 * Each can point at another level-3 account of the same kind (settings.accounts).
 */
export const POSTING_GROUPS = [
  'نقد و بانک',
  'اشخاص و چک‌ها',
  'کالا و مالیات',
  'فروش و درآمد',
  'بهای تمام‌شده و هزینه‌ها',
  'سرمایه',
] as const;

export const POSTING_ROLES = {
  cash: { group: 0, label: 'صندوق', hint: 'دریافت و پرداخت نقدی صندوق‌ها و فروش نقدی' },
  bank: { group: 0, label: 'بانک', hint: 'کارتخوان، واریز و برداشت بانکی' },
  chequesInCollection: { group: 0, label: 'چک‌های در جریان وصول', hint: 'چکی که به بانک سپرده شده' },
  receivable: { group: 1, label: 'بدهی مشتری‌ها', hint: 'فروش نسیه و دریافت از مشتری' },
  notesReceivable: { group: 1, label: 'چک‌های دریافتی', hint: 'چکی که از مشتری گرفته می‌شود' },
  payable: { group: 1, label: 'طلب تأمین‌کننده‌ها', hint: 'خرید نسیه و پرداخت به تأمین‌کننده' },
  notesPayable: { group: 1, label: 'چک‌های پرداختی', hint: 'چکی که به تأمین‌کننده داده می‌شود' },
  commissionPayable: { group: 1, label: 'پورسانت پرداختنی بازاریاب‌ها', hint: 'پورسانت فروش ویزیتورها' },
  inventory: { group: 2, label: 'موجودی کالا', hint: 'خرید، فروش و جابه‌جایی کالا به بهای تمام‌شده' },
  vatIn: { group: 2, label: 'مالیات ارزش افزوده خرید', hint: 'مالیاتی که در فاکتور خرید پرداخت می‌شود' },
  vatOut: { group: 2, label: 'مالیات ارزش افزوده فروش', hint: 'مالیاتی که از مشتری گرفته می‌شود' },
  sales: { group: 3, label: 'فروش کالا', hint: 'مبلغ فاکتورهای فروش' },
  salesReturns: { group: 3, label: 'برگشت از فروش', hint: 'کالایی که مشتری پس می‌آورد' },
  salesDiscounts: { group: 3, label: 'تخفیف فروش', hint: 'تخفیف فاکتور و ردیف‌ها' },
  otherIncome: { group: 3, label: 'سایر درآمدها', hint: 'اضافه صندوق و درآمدهای غیر فروش' },
  cogs: { group: 4, label: 'بهای تمام‌شده کالای فروش‌رفته', hint: 'هزینه کالایی که فروخته می‌شود' },
  shrinkage: { group: 4, label: 'کسری و ضایعات کالا', hint: 'انبارگردانی و کالای خراب' },
  bankFees: { group: 4, label: 'کارمزد بانکی', hint: 'کارمزد کارتخوان و انتقال' },
  commissionExpense: { group: 4, label: 'هزینه پورسانت', hint: 'پورسانت فروش ویزیتورها' },
  cashOverShort: { group: 4, label: 'کسری صندوق', hint: 'اختلاف شمارش صندوق در بستن شیفت' },
  loyalty: { group: 4, label: 'هزینه باشگاه مشتریان', hint: 'امتیازی که در خرید خرج می‌شود' },
  capital: { group: 5, label: 'سرمایه', hint: 'سرمایه اول دوره' },
  retainedEarnings: { group: 5, label: 'سود و زیان انباشته', hint: 'بستن سال مالی' },
} as const satisfies Record<string, { group: number; label: string; hint: string }>;
export type PostingRole = keyof typeof POSTING_ROLES;

export type PostingAccount = {
  role: PostingRole;
  /** The account vouchers use now, and the program's own default. */
  code: string;
  defaultCode: string;
  account: { id: number; name: string } | null;
};

/** role → account code; a role left out, or set to its default, goes back to the default. */
export const PostingAccountsInput = z.partialRecord(
  z.enum(Object.keys(POSTING_ROLES) as [PostingRole, ...PostingRole[]]),
  z.string().regex(/^\d{5}$/, 'کد حساب معین پنج رقمی است'),
);
