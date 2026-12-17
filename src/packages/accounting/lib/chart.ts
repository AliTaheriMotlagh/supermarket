// Default chart of accounts (کدینگ حساب‌ها) for an Iranian retail business.
// Codes: group 1 digit, general (کل) 3 digits, subsidiary (معین) 5 digits. Types and natures follow
// Iranian accounting standards; contra accounts (returns, discounts, depreciation) have the opposite nature.
import type { AccountType, DetailKind } from '#contracts/accounting.ts';

type Nature = 'debit' | 'credit' | 'none';
export type ChartEntry = {
  code: string;
  name: string;
  type: AccountType;
  nature: Nature;
  detail?: DetailKind;
  required?: boolean;
};

const g = (code: string, name: string, type: AccountType, nature: Nature): ChartEntry => ({
  code,
  name,
  type,
  nature,
});

export const DEFAULT_CHART: ChartEntry[] = [
  g('1', 'دارایی‌های جاری', 'asset', 'debit'),
  g('101', 'موجودی نقد و بانک', 'asset', 'debit'),
  { ...g('10101', 'صندوق', 'asset', 'debit'), detail: 'cash_box', required: true },
  { ...g('10102', 'بانک', 'asset', 'debit'), detail: 'bank', required: true },
  g('10103', 'تنخواه‌گردان', 'asset', 'debit'),
  g('102', 'حساب‌ها و اسناد دریافتنی تجاری', 'asset', 'debit'),
  { ...g('10201', 'حساب‌های دریافتنی', 'asset', 'debit'), detail: 'party', required: true },
  { ...g('10202', 'اسناد دریافتنی', 'asset', 'debit'), detail: 'party', required: true },
  { ...g('10203', 'اسناد در جریان وصول', 'asset', 'debit'), detail: 'bank', required: true },
  g('103', 'سایر دریافتنی‌ها', 'asset', 'debit'),
  g('10301', 'مالیات بر ارزش افزوده خرید', 'asset', 'debit'),
  { ...g('10302', 'سایر حساب‌های دریافتنی', 'asset', 'debit'), detail: 'party' },
  g('104', 'موجودی کالا', 'asset', 'debit'),
  g('10401', 'موجودی کالای تجاری', 'asset', 'debit'),
  g('105', 'پیش‌پرداخت‌ها', 'asset', 'debit'),
  { ...g('10501', 'پیش‌پرداخت خرید', 'asset', 'debit'), detail: 'party', required: true },

  g('2', 'دارایی‌های غیرجاری', 'asset', 'debit'),
  g('201', 'دارایی‌های ثابت مشهود', 'asset', 'debit'),
  g('20101', 'اثاثه و منصوبات', 'asset', 'debit'),
  g('20102', 'تجهیزات فروشگاه', 'asset', 'debit'),
  g('20103', 'وسایط نقلیه', 'asset', 'debit'),
  g('202', 'استهلاک انباشته', 'asset', 'credit'),
  g('20201', 'استهلاک انباشته اثاثه و تجهیزات', 'asset', 'credit'),

  g('3', 'بدهی‌های جاری', 'liability', 'credit'),
  g('301', 'حساب‌ها و اسناد پرداختنی تجاری', 'liability', 'credit'),
  { ...g('30101', 'حساب‌های پرداختنی', 'liability', 'credit'), detail: 'party', required: true },
  { ...g('30102', 'اسناد پرداختنی', 'liability', 'credit'), detail: 'party', required: true },
  g('302', 'سایر پرداختنی‌ها', 'liability', 'credit'),
  g('30201', 'مالیات بر ارزش افزوده فروش', 'liability', 'credit'),
  g('30202', 'حقوق و دستمزد پرداختنی', 'liability', 'credit'),
  g('30203', 'بیمه پرداختنی', 'liability', 'credit'),
  { ...g('30204', 'کمیسیون پرداختنی ویزیتورها', 'liability', 'credit'), detail: 'party', required: true },
  g('303', 'پیش‌دریافت‌ها', 'liability', 'credit'),
  { ...g('30301', 'پیش‌دریافت از مشتریان', 'liability', 'credit'), detail: 'party', required: true },

  g('4', 'بدهی‌های غیرجاری', 'liability', 'credit'),
  g('401', 'تسهیلات مالی بلندمدت', 'liability', 'credit'),
  g('40101', 'وام‌های بانکی بلندمدت', 'liability', 'credit'),

  g('5', 'حقوق مالکانه', 'equity', 'credit'),
  g('501', 'سرمایه', 'equity', 'credit'),
  g('50101', 'سرمایه', 'equity', 'credit'),
  g('502', 'سود (زیان) انباشته', 'equity', 'credit'),
  g('50201', 'سود (زیان) انباشته', 'equity', 'credit'),
  g('503', 'برداشت‌ها', 'equity', 'debit'),
  g('50301', 'برداشت مالک', 'equity', 'debit'),

  g('6', 'درآمدها', 'revenue', 'credit'),
  g('601', 'فروش', 'revenue', 'credit'),
  g('60101', 'فروش کالا', 'revenue', 'credit'),
  g('60102', 'برگشت از فروش', 'revenue', 'debit'),
  g('60103', 'تخفیفات فروش', 'revenue', 'debit'),
  g('602', 'سایر درآمدها', 'revenue', 'credit'),
  g('60201', 'سایر درآمدهای عملیاتی', 'revenue', 'credit'),

  g('7', 'بهای تمام‌شده کالای فروش رفته', 'cogs', 'debit'),
  g('701', 'بهای تمام‌شده', 'cogs', 'debit'),
  g('70101', 'بهای تمام‌شده کالای فروش رفته', 'cogs', 'debit'),
  g('70102', 'ضایعات و کسری انبار', 'cogs', 'debit'),

  g('8', 'هزینه‌ها', 'expense', 'debit'),
  g('801', 'هزینه‌های عمومی، اداری و فروش', 'expense', 'debit'),
  { ...g('80101', 'حقوق و دستمزد', 'expense', 'debit'), detail: 'cost_center' },
  { ...g('80102', 'اجاره', 'expense', 'debit'), detail: 'cost_center' },
  g('80103', 'آب، برق، گاز و تلفن', 'expense', 'debit'),
  g('80104', 'کارمزد بانکی', 'expense', 'debit'),
  g('80105', 'کمیسیون ویزیتورها', 'expense', 'debit'),
  g('80106', 'هزینه استهلاک', 'expense', 'debit'),
  { ...g('80107', 'سایر هزینه‌ها', 'expense', 'debit'), detail: 'cost_center' },
  g('80108', 'کسر و اضافه صندوق', 'expense', 'debit'),
  g('80109', 'هزینه باشگاه مشتریان', 'expense', 'debit'),
  g('802', 'هزینه‌های مالی', 'expense', 'debit'),
  g('80201', 'هزینه‌های مالی', 'expense', 'debit'),

  g('9', 'حساب‌های انتظامی', 'memo', 'none'),
  g('901', 'حساب‌های انتظامی', 'memo', 'debit'),
  g('90101', 'اسناد تضمینی دریافتی', 'memo', 'debit'),
  g('902', 'طرف حساب‌های انتظامی', 'memo', 'credit'),
  g('90201', 'طرف اسناد تضمینی دریافتی', 'memo', 'credit'),
];

/** Posting roles → default subsidiary account codes. Overridable per store in settings.accounts. */
export const ACCOUNT_ROLES = {
  cash: '10101',
  bank: '10102',
  receivable: '10201',
  notesReceivable: '10202',
  chequesInCollection: '10203',
  vatIn: '10301',
  inventory: '10401',
  payable: '30101',
  notesPayable: '30102',
  vatOut: '30201',
  commissionPayable: '30204',
  capital: '50101',
  retainedEarnings: '50201',
  sales: '60101',
  salesReturns: '60102',
  salesDiscounts: '60103',
  otherIncome: '60201',
  cogs: '70101',
  shrinkage: '70102',
  bankFees: '80104',
  commissionExpense: '80105',
  cashOverShort: '80108',
  /** What points paid of receipts: the store's cost of its customer club. */
  loyalty: '80109',
} as const;
export type AccountRole = keyof typeof ACCOUNT_ROLES;

export const parentCode = (code: string): string | null =>
  code.length === 5 ? code.slice(0, 3) : code.length === 3 ? code.slice(0, 1) : null;
export const levelOf = (code: string): 1 | 2 | 3 => (code.length === 1 ? 1 : code.length === 3 ? 2 : 3);
