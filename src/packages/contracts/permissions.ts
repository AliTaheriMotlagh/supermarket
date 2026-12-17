/**
 * What a user may do. A role is a named set of permissions; the server checks them on every request
 * and the UI hides what the user cannot use. Labels are shown on the role editor.
 */
export const PERMISSIONS = {
  'pos.sell': 'فروش در صندوق',
  'pos.discount': 'تخفیف در صندوق',
  'pos.price': 'تغییر قیمت در صندوق',
  'pos.return': 'مرجوعی در صندوق',
  'pos.credit': 'فروش نسیه',
  'pos.shifts': 'مدیریت شیفت همه صندوق‌ها',
  'catalog.read': 'مشاهده کالاها',
  'catalog.write': 'تعریف و ویرایش کالا',
  'catalog.price': 'تغییر قیمت کالا',
  'inventory.read': 'مشاهده موجودی و کاردکس',
  'inventory.write': 'اسناد انبار و انبارگردانی',
  'purchasing.read': 'مشاهده خریدها',
  'purchasing.write': 'ثبت فاکتور خرید و برگشت',
  'sales.read': 'مشاهده فروش‌ها',
  'sales.write': 'صدور فاکتور فروش',
  'parties.read': 'مشاهده اشخاص',
  'parties.write': 'تعریف و ویرایش اشخاص',
  'visitor.orders': 'ثبت سفارش برای مشتریان خود (ویزیتور)',
  'visitor.manage': 'تأیید سفارش و کمیسیون ویزیتورها',
  'treasury.read': 'مشاهده خزانه‌داری',
  'treasury.write': 'دریافت، پرداخت و عملیات چک',
  'accounting.read': 'مشاهده اسناد و گزارش‌های مالی',
  'accounting.write': 'ثبت و تأیید سند حسابداری',
  'accounting.close': 'بستن سال مالی',
  'online.orders': 'پاسخ به سفارش‌های اینترنتی',
  'online.manage': 'راه‌اندازی فروشگاه اینترنتی و انتشار کالا',
  'club.read': 'مشاهده باشگاه مشتریان و امتیازها',
  'club.manage': 'قواعد باشگاه، اصلاح امتیاز و پیامک به مشتریان',
  'reports.read': 'گزارش‌های مدیریتی و داشبورد',
  'settings.manage': 'تنظیمات فروشگاه و صندوق‌ها',
  'users.manage': 'کاربران و نقش‌ها',
  'audit.read': 'رویدادنگاری (لاگ)',
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const PERMISSION_GROUPS: { title: string; prefix: string }[] = [
  { title: 'صندوق فروش', prefix: 'pos.' },
  { title: 'کالا', prefix: 'catalog.' },
  { title: 'انبار', prefix: 'inventory.' },
  { title: 'خرید', prefix: 'purchasing.' },
  { title: 'فروش', prefix: 'sales.' },
  { title: 'اشخاص', prefix: 'parties.' },
  { title: 'ویزیتوری', prefix: 'visitor.' },
  { title: 'خزانه‌داری', prefix: 'treasury.' },
  { title: 'حسابداری', prefix: 'accounting.' },
  { title: 'فروشگاه اینترنتی', prefix: 'online.' },
  { title: 'باشگاه مشتریان', prefix: 'club.' },
  { title: 'مدیریت', prefix: '' },
];

const reads = ALL_PERMISSIONS.filter((p) => p.endsWith('.read'));

export const DEFAULT_ROLES: { code: string; name: string; permissions: Permission[] }[] = [
  { code: 'admin', name: 'مدیر سیستم', permissions: ALL_PERMISSIONS },
  {
    code: 'manager',
    name: 'مدیر فروشگاه',
    permissions: ALL_PERMISSIONS.filter(
      (p) => !['accounting.close', 'users.manage', 'settings.manage'].includes(p),
    ),
  },
  {
    code: 'accountant',
    name: 'حسابدار',
    permissions: [
      ...reads,
      'accounting.write',
      'accounting.close',
      'treasury.write',
      'parties.write',
      'sales.write',
    ],
  },
  {
    code: 'cashier',
    name: 'صندوقدار',
    permissions: ['pos.sell', 'pos.return', 'catalog.read', 'parties.read', 'online.orders'],
  },
  {
    code: 'warehouse',
    name: 'انباردار',
    permissions: ['inventory.read', 'inventory.write', 'catalog.read', 'catalog.write', 'purchasing.read'],
  },
  {
    code: 'purchaser',
    name: 'کارپرداز خرید',
    permissions: [
      'purchasing.read',
      'purchasing.write',
      'catalog.read',
      'catalog.write',
      'catalog.price',
      'parties.read',
      'parties.write',
      'inventory.read',
    ],
  },
  { code: 'visitor', name: 'ویزیتور', permissions: ['visitor.orders', 'catalog.read'] },
  { code: 'auditor', name: 'حسابرس (فقط مشاهده)', permissions: [...reads, 'audit.read'] },
];
