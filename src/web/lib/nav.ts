// The back-office menu. Each entry names the permission it needs; users see only what they may use.

import {
  BarChart3,
  BookOpenText,
  ClipboardList,
  Globe,
  LayoutDashboard,
  type LucideIcon,
  Package,
  Receipt,
  Settings2,
  Star,
  Truck,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react';
import type { Permission } from '#contracts/permissions.ts';
import type { Feature, Features } from '#contracts/settings.ts';

/**
 * A menu entry: the permission it needs (none for a tool that works on this computer only, as the
 * file viewer), the switchable part of the program it belongs to, and other words people look for it by.
 */
export type NavItem = {
  to: string;
  label: string;
  perm?: Permission;
  feature?: Feature;
  keywords?: string[];
};
export type NavSection = { label: string; icon: LucideIcon; items: NavItem[] };

export const NAV: NavSection[] = [
  {
    label: 'داشبورد',
    icon: LayoutDashboard,
    items: [{ to: '/dashboard', label: 'داشبورد', perm: 'reports.read' }],
  },
  {
    label: 'فروش',
    icon: Receipt,
    items: [
      { to: '/sales', label: 'رسیدها و فاکتورها', perm: 'sales.read' },
      { to: '/sales/invoice', label: 'فاکتور فروش عمده', perm: 'sales.write', feature: 'wholesale' },
      { to: '/quotes', label: 'پیش‌فاکتورها', perm: 'sales.read', feature: 'wholesale' },
      { to: '/shifts', label: 'شیفت‌های صندوق', perm: 'pos.shifts' },
    ],
  },
  {
    label: 'فروشگاه اینترنتی',
    icon: Globe,
    items: [
      {
        to: '/online',
        label: 'سفارش‌های اینترنتی',
        perm: 'online.orders',
        feature: 'online',
        keywords: ['بازار', 'آنلاین', 'سفارش', 'پیک', 'ارسال', 'اسنپ'],
      },
      {
        to: '/online/products',
        label: 'کالاهای فروش اینترنتی',
        perm: 'online.manage',
        feature: 'online',
        keywords: ['انتشار', 'عکس کالا', 'بازار'],
      },
      {
        to: '/online/settings',
        label: 'راه‌اندازی فروشگاه اینترنتی',
        perm: 'online.manage',
        feature: 'online',
        keywords: ['اتصال به بازار', 'محله ارسال', 'هزینه ارسال', 'ساعت کاری', 'کد تخفیف'],
      },
    ],
  },
  {
    label: 'باشگاه مشتریان',
    icon: Star,
    items: [
      {
        to: '/club',
        label: 'اعضا و امتیازها',
        perm: 'club.read',
        feature: 'club',
        keywords: ['امتیاز', 'وفاداری', 'سطح', 'مشتری وفادار', 'کارت عضویت'],
      },
      {
        to: '/club/campaigns',
        label: 'پیامک به مشتریان',
        perm: 'club.manage',
        feature: 'club',
        keywords: ['پیامک', 'اس‌ام‌اس', 'کمپین', 'تبلیغ', 'تخفیف'],
      },
      {
        to: '/club/settings',
        label: 'قواعد باشگاه',
        perm: 'club.manage',
        feature: 'club',
        keywords: ['ارزش امتیاز', 'انقضا', 'هدیه تولد', 'پنل پیامک', 'کاوه‌نگار'],
      },
    ],
  },
  {
    label: 'ویزیتورها',
    icon: ClipboardList,
    items: [
      { to: '/orders', label: 'سفارش‌های ویزیتورها', perm: 'visitor.manage', feature: 'visitors' },
      { to: '/commissions', label: 'کمیسیون', perm: 'visitor.manage', feature: 'visitors' },
    ],
  },
  {
    label: 'کالا',
    icon: Package,
    items: [
      { to: '/products', label: 'کالاها', perm: 'catalog.read' },
      { to: '/categories', label: 'گروه‌ها و کدینگ', perm: 'catalog.read' },
      { to: '/catalog-setup', label: 'برندها و واحدها', perm: 'catalog.write' },
      { to: '/bulk-price', label: 'تغییر گروهی قیمت', perm: 'catalog.price' },
      { to: '/labels', label: 'چاپ برچسب و بارکد', perm: 'catalog.read' },
    ],
  },
  {
    label: 'انبار',
    icon: Warehouse,
    items: [
      { to: '/stock', label: 'موجودی کالا', perm: 'inventory.read' },
      { to: '/kardex', label: 'کاردکس', perm: 'inventory.read' },
      { to: '/stock-docs', label: 'اسناد انبار', perm: 'inventory.read' },
      { to: '/stocktakes', label: 'انبارگردانی', perm: 'inventory.write' },
      { to: '/warehouses', label: 'انبارها', perm: 'inventory.write' },
    ],
  },
  {
    label: 'خرید',
    icon: Truck,
    items: [
      { to: '/purchases', label: 'فاکتورهای خرید', perm: 'purchasing.read' },
      { to: '/purchases/new', label: 'ثبت خرید', perm: 'purchasing.write' },
    ],
  },
  {
    label: 'اشخاص',
    icon: Users,
    items: [{ to: '/parties', label: 'مشتریان، تأمین‌کنندگان، ویزیتورها', perm: 'parties.read' }],
  },
  {
    label: 'خزانه‌داری',
    icon: Wallet,
    items: [
      { to: '/funds', label: 'صندوق‌ها و بانک‌ها', perm: 'treasury.read' },
      { to: '/treasury', label: 'دریافت و پرداخت', perm: 'treasury.read' },
      { to: '/cheques', label: 'چک‌ها', perm: 'treasury.read', feature: 'cheques' },
      { to: '/recurring-expenses', label: 'هزینه‌های تکراری', perm: 'treasury.read' },
      { to: '/bank-reconciliation', label: 'مغایرت‌گیری بانکی', perm: 'treasury.read' },
    ],
  },
  {
    label: 'حسابداری',
    icon: BookOpenText,
    items: [
      { to: '/vouchers', label: 'اسناد حسابداری', perm: 'accounting.read' },
      { to: '/accounts', label: 'سرفصل حساب‌ها', perm: 'accounting.read' },
      { to: '/trial-balance', label: 'تراز آزمایشی', perm: 'accounting.read' },
      { to: '/ledger', label: 'دفتر حساب', perm: 'accounting.read' },
      { to: '/statements', label: 'صورت‌های مالی', perm: 'accounting.read' },
      { to: '/fiscal-years', label: 'سال مالی', perm: 'accounting.read' },
      { to: '/moadian', label: 'سامانه مؤدیان', perm: 'accounting.read' },
    ],
  },
  {
    label: 'گزارش‌ها',
    icon: BarChart3,
    items: [
      { to: '/reports', label: 'همه گزارش‌ها', perm: 'reports.read' },
      { to: '/reports/sales', label: 'تحلیل فروش', perm: 'reports.read' },
      { to: '/reports/pnl', label: 'سود و زیان ماه به ماه', perm: 'reports.read' },
      { to: '/reports/aging', label: 'سن مطالبات و بدهی‌ها', perm: 'reports.read' },
      { to: '/reports/vat', label: 'مالیات بر ارزش افزوده', perm: 'reports.read' },
      {
        to: '/files',
        label: 'باز کردن فایل اکسل',
        keywords: ['اکسل', 'excel', 'xlsx', 'csv', 'فایل', 'نمایش فایل', 'ویرایش فایل', 'جدول'],
      },
    ],
  },
  {
    label: 'مدیریت',
    icon: Settings2,
    items: [
      { to: '/settings', label: 'تنظیمات فروشگاه', perm: 'settings.manage' },
      {
        to: '/print-settings',
        label: 'قالب چاپ',
        perm: 'settings.manage',
        keywords: ['چاپ', 'لوگو', 'مهر', 'رسید', 'فاکتور', 'A5', 'سربرگ'],
      },
      { to: '/registers', label: 'صندوق‌های فروش', perm: 'settings.manage' },
      { to: '/devices', label: 'آزمایش دستگاه‌ها', perm: 'pos.sell' },
      { to: '/users', label: 'کاربران و نقش‌ها', perm: 'users.manage', feature: 'staff' },
      { to: '/audit', label: 'رویدادنگاری', perm: 'audit.read', feature: 'staff' },
    ],
  },
];

/** Whether a menu entry or command shows: the user may use it and the store has its part switched on. */
export const shows =
  (can: (p: Permission) => boolean, features?: Features) => (x: { perm?: Permission; feature?: Feature }) =>
    (!x.perm || can(x.perm)) && (!x.feature || !features || features[x.feature]);

/** The menu as this user sees it: sections with nothing left in them drop out. */
export function visibleNav(can: (p: Permission) => boolean, features?: Features): NavSection[] {
  const show = shows(can, features);
  return NAV.map((s) => ({ ...s, items: s.items.filter(show) })).filter((s) => s.items.length > 0);
}

/** Where a user lands after login: the first screen their role can use. */
export function homeFor(can: (p: Permission) => boolean): string {
  if (can('reports.read')) return '/dashboard';
  if (can('pos.sell')) return '/pos';
  if (can('visitor.orders') && !can('visitor.manage')) return '/visitor';
  for (const s of NAV) for (const i of s.items) if (i.perm && can(i.perm)) return i.to;
  return '/no-access';
}
