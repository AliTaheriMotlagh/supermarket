// The back-office menu. Each entry names the permission it needs; users see only what they may use.

import {
  BarChart3,
  BookOpenText,
  ClipboardList,
  LayoutDashboard,
  type LucideIcon,
  Package,
  Receipt,
  Settings2,
  Truck,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react';
import type { Permission } from '#contracts/permissions.ts';

export type NavItem = { to: string; label: string; perm: Permission };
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
      { to: '/sales/invoice', label: 'فاکتور فروش عمده', perm: 'sales.write' },
      { to: '/shifts', label: 'شیفت‌های صندوق', perm: 'pos.shifts' },
    ],
  },
  {
    label: 'ویزیتورها',
    icon: ClipboardList,
    items: [
      { to: '/orders', label: 'سفارش‌های ویزیتورها', perm: 'visitor.manage' },
      { to: '/commissions', label: 'کمیسیون', perm: 'visitor.manage' },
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
      { to: '/cheques', label: 'چک‌ها', perm: 'treasury.read' },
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
    ],
  },
  {
    label: 'مدیریت',
    icon: Settings2,
    items: [
      { to: '/settings', label: 'تنظیمات فروشگاه', perm: 'settings.manage' },
      { to: '/registers', label: 'صندوق‌های فروش', perm: 'settings.manage' },
      { to: '/users', label: 'کاربران و نقش‌ها', perm: 'users.manage' },
      { to: '/audit', label: 'رویدادنگاری', perm: 'audit.read' },
    ],
  },
];

/** Where a user lands after login: the first screen their role can use. */
export function homeFor(can: (p: Permission) => boolean): string {
  if (can('reports.read')) return '/dashboard';
  if (can('pos.sell')) return '/pos';
  if (can('visitor.orders') && !can('visitor.manage')) return '/visitor';
  for (const s of NAV) for (const i of s.items) if (can(i.perm)) return i.to;
  return '/no-access';
}
