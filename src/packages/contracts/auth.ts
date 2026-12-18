import { z } from 'zod';
import { id, isoDate, ListQuery, optionalId, queryId, requiredText } from './common.ts';
import { ALL_PERMISSIONS, type Permission } from './permissions.ts';

export const LoginInput = z.object({
  username: requiredText('نام کاربری'),
  password: z.string().min(1, 'رمز عبور الزامی است'),
  /** Stay signed in on this device for 30 days (renewed while used); otherwise until the browser closes. */
  remember: z.boolean().default(true),
});

export const ChangePasswordInput = z.object({
  current: z.string().min(1, 'رمز فعلی الزامی است'),
  next: z.string().min(6, 'رمز جدید باید حداقل ۶ نویسه باشد'),
});

export const UserInput = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'نام کاربری حداقل ۳ نویسه')
    .regex(/^[a-zA-Z0-9_.-]+$/, 'نام کاربری فقط حروف انگلیسی و عدد'),
  fullName: requiredText('نام و نام خانوادگی'),
  roleId: id,
  partyId: optionalId,
  isActive: z.boolean().default(true),
  password: z.string().min(6, 'رمز عبور حداقل ۶ نویسه').optional(),
});

export const RoleInput = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .regex(/^[a-z0-9_]+$/, 'کد نقش فقط حروف کوچک انگلیسی'),
  name: requiredText('نام نقش'),
  permissions: z.array(z.enum(ALL_PERMISSIONS as [Permission, ...Permission[]])),
});

export type Me = {
  id: number;
  username: string;
  fullName: string;
  role: { code: string; name: string };
  permissions: Permission[];
  /** Party record of a visitor user (their customers and commission hang off it). */
  partyId: number | null;
};

export type User = {
  id: number;
  username: string;
  fullName: string;
  roleId: number;
  roleName: string;
  partyId: number | null;
  isActive: boolean;
  lastLoginAt: string | null;
};

export type Role = { id: number; code: string; name: string; permissions: Permission[]; isSystem: boolean };

export type AuditEntry = {
  id: number;
  at: string;
  userId: number | null;
  userName: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  data: unknown;
};

/** Each action the log records: its name in a filter, and how a sentence about it ends. */
export const AUDIT_ACTIONS: Record<string, { label: string; past: string }> = {
  create: { label: 'ایجاد', past: 'ثبت کرد' },
  update: { label: 'ویرایش', past: 'ویرایش کرد' },
  delete: { label: 'حذف', past: 'حذف کرد' },
  post: { label: 'قطعی کردن', past: 'قطعی کرد' },
  reverse: { label: 'برگشت سند', past: 'برگشت زد' },
  approve: { label: 'تأیید', past: 'تأیید کرد' },
  reject: { label: 'رد', past: 'رد کرد' },
  cancel: { label: 'لغو', past: 'لغو کرد' },
  open: { label: 'باز کردن', past: 'باز کرد' },
  close: { label: 'بستن', past: 'بست' },
  finish: { label: 'پایان', past: 'به پایان رساند' },
  invoice: { label: 'صدور فاکتور', past: 'به فاکتور تبدیل کرد' },
  adjust: { label: 'اصلاح', past: 'اصلاح کرد' },
  count: { label: 'شمارش', past: 'شمارش کرد' },
  record: { label: 'ثبت', past: 'ثبت کرد' },
  renumber: { label: 'شماره‌گذاری دوباره', past: 'دوباره شماره‌گذاری کرد' },
  bulk_price: { label: 'تغییر گروهی قیمت', past: 'قیمت‌ها را گروهی تغییر داد' },
  offset: { label: 'تهاتر', past: 'تهاتر کرد' },
  reconcile: { label: 'مغایرت‌گیری', past: 'مغایرت‌گیری کرد' },
  undo_reconcile: { label: 'برگرداندن مغایرت‌گیری', past: 'مغایرت‌گیری را برگرداند' },
  connect: { label: 'اتصال', past: 'وصل کرد' },
  disconnect: { label: 'قطع اتصال', past: 'قطع کرد' },
  send: { label: 'ارسال', past: 'فرستاد' },
  retry: { label: 'ارسال دوباره', past: 'دوباره فرستاد' },
  skip: { label: 'رد شدن', past: 'از آن گذشت' },
  share: { label: 'اشتراک', past: 'به اشتراک گذاشت' },
  upload: { label: 'بارگذاری', past: 'بارگذاری کرد' },
  publish: { label: 'انتشار', past: 'منتشر کرد' },
  unpublish: { label: 'برداشتن از انتشار', past: 'از انتشار برداشت' },
  deposit: { label: 'واگذاری به بانک', past: 'به بانک سپرد' },
  clear: { label: 'وصول', past: 'وصول کرد' },
  bounce: { label: 'برگشت چک', past: 'برگشتی زد' },
  return: { label: 'عودت', past: 'عودت داد' },
  accepted: { label: 'پذیرش سفارش', past: 'پذیرفت' },
  sending: { label: 'ارسال سفارش', past: 'به ارسال سپرد' },
  delivered: { label: 'تحویل سفارش', past: 'تحویل‌شده زد' },
  rejected: { label: 'رد سفارش', past: 'رد کرد' },
  login: { label: 'ورود', past: 'وارد برنامه شد' },
  logout: { label: 'خروج', past: 'از برنامه خارج شد' },
  login_failed: { label: 'ورود ناموفق', past: 'نتوانست وارد شود' },
  reset_password: { label: 'بازنشانی رمز', past: 'رمز را بازنشانی کرد' },
  change_password: { label: 'تغییر رمز', past: 'رمز را تغییر داد' },
};

/** What each kind of record is called on screen. */
export const AUDIT_ENTITIES: Record<string, string> = {
  account: 'حساب',
  bank_account: 'حساب بانکی',
  brand: 'برند',
  cash_box: 'صندوق',
  category: 'گروه کالا',
  cheque: 'چک',
  club_campaign: 'کمپین باشگاه',
  club_member: 'عضو باشگاه',
  club_points: 'امتیاز باشگاه',
  club_sms: 'پیامک باشگاه',
  commission: 'کمیسیون',
  detail: 'حساب تفصیلی',
  fiscal_year: 'سال مالی',
  invoice: 'فاکتور فروش',
  invoice_return: 'برگشت از فروش',
  online: 'فروشگاه آنلاین',
  'online-cover': 'تصویر فروشگاه آنلاین',
  'online-order': 'سفارش آنلاین',
  'online-photo': 'عکس کالای آنلاین',
  'online-product': 'کالای آنلاین',
  'online-products': 'کالاهای آنلاین',
  order: 'سفارش ویزیتور',
  party: 'شخص',
  payment: 'پرداخت وجه',
  product: 'کالا',
  purchase: 'فاکتور خرید',
  purchase_return: 'برگشت از خرید',
  quote: 'پیش‌فاکتور',
  receipt: 'دریافت وجه',
  recurring_expense: 'هزینه تکراری',
  register: 'صندوق فروش',
  role: 'نقش',
  sale_return: 'مرجوعی',
  settings: 'تنظیمات',
  shift: 'شیفت',
  stock_doc: 'سند انبار',
  stocktake: 'انبارگردانی',
  store_image: 'تصویر فروشگاه',
  tax_invoice: 'صورتحساب مؤدیان',
  transfer: 'انتقال وجه',
  unit: 'واحد',
  user: 'کاربر',
  voucher: 'سند حسابداری',
  warehouse: 'انبار',
};

export const AuditQuery = ListQuery.extend({
  entity: z.string().trim().optional(),
  entityId: z.string().trim().optional(),
  action: z.string().trim().optional(),
  userId: queryId,
  from: isoDate.optional(),
  to: isoDate.optional(),
});
export type AuditQuery = z.infer<typeof AuditQuery>;
