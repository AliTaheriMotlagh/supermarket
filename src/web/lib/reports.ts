// Every report the store has, grouped as the «گزارش‌ها» page lists them; the command palette finds
// them all by name or keyword. Each needs the permission its figures do.

import type { Permission } from '#contracts/permissions.ts';

export type ReportLink = {
  to: string;
  title: string;
  description: string;
  perm: Permission;
  keywords?: string[];
};

export type ReportGroup = { title: string; reports: ReportLink[] };

export const REPORT_GROUPS: ReportGroup[] = [
  {
    title: 'فروش',
    reports: [
      {
        to: '/reports/sales',
        title: 'تحلیل فروش',
        description:
          'فروش و سود به تفکیک کالا، گروه، برند، مشتری، صندوقدار، صندوق، روش پرداخت، ساعت و روز هفته',
        perm: 'reports.read',
        keywords: ['پرفروش', 'فروش کالا', 'فروش مشتری', 'صندوقدار', 'ساعت شلوغ'],
      },
      {
        to: '/reports/daily',
        title: 'گزارش روزانه',
        description: 'فروش، سود، مرجوعی، دریافت، خرید و هزینه هر روز',
        perm: 'reports.read',
        keywords: ['روز به روز', 'خلاصه روز', 'فروش روزانه'],
      },
    ],
  },
  {
    title: 'خرید و هزینه',
    reports: [
      {
        to: '/reports/purchases',
        title: 'تحلیل خرید',
        description: 'خرید به تفکیک تأمین‌کننده و کالا',
        perm: 'reports.read',
        keywords: ['خرید از تأمین‌کننده', 'خرید کالا'],
      },
      {
        to: '/reports/expenses',
        title: 'هزینه‌ها ماه به ماه',
        description: 'هر حساب هزینه در هر ماه: اجاره، حقوق، قبض‌ها و…',
        perm: 'reports.read',
        keywords: ['هزینه', 'اجاره', 'حقوق', 'قبض'],
      },
    ],
  },
  {
    title: 'اشخاص',
    reports: [
      {
        to: '/reports/people',
        title: 'گزارش اشخاص',
        description: 'فروش، خرید، دریافت، پرداخت و مانده هر مشتری و تأمین‌کننده؛ ستون‌ها را خودتان انتخاب کنید',
        perm: 'reports.read',
        keywords: ['مشتریان', 'تأمین‌کنندگان', 'مانده اشخاص', 'گردش شخص', 'بهترین مشتری'],
      },
      {
        to: '/reports/aging?side=receivable',
        title: 'سن مطالبات',
        description: 'بدهی هر مشتری به تفکیک قدمت: تا ۳۰، ۶۰، ۹۰ و بیش از ۹۰ روز',
        perm: 'reports.read',
        keywords: ['بدهکاران', 'طلب از مشتری', 'وصول', 'معوق'],
      },
      {
        to: '/reports/aging?side=payable',
        title: 'سن بدهی‌ها',
        description: 'طلب تأمین‌کنندگان به تفکیک قدمت، برای برنامه پرداخت',
        perm: 'reports.read',
        keywords: ['بستانکاران', 'بدهی به تأمین‌کننده', 'پرداخت'],
      },
    ],
  },
  {
    title: 'مالی و حسابداری',
    reports: [
      {
        to: '/reports/pnl',
        title: 'سود و زیان ماه به ماه',
        description: 'درآمد، بهای تمام‌شده، سود ناخالص، هزینه‌ها و سود خالص هر ماه',
        perm: 'reports.read',
        keywords: ['سود', 'زیان', 'سود خالص', 'عملکرد'],
      },
      {
        to: '/reports/cash-flow',
        title: 'جریان وجوه نقد',
        description: 'پولی که به صندوق‌ها و بانک‌ها آمد و رفت، به تفکیک منبع',
        perm: 'reports.read',
        keywords: ['نقدینگی', 'ورود و خروج پول', 'گردش نقد'],
      },
      {
        to: '/reports/journal',
        title: 'دفتر روزنامه',
        description: 'سطرهای همه اسناد قطعی به ترتیب تاریخ',
        perm: 'accounting.read',
        keywords: ['روزنامه', 'اسناد', 'دفتر قانونی'],
      },
      {
        to: '/trial-balance',
        title: 'تراز آزمایشی',
        description: 'مانده ابتدا، گردش و مانده پایان هر حساب',
        perm: 'accounting.read',
      },
      {
        to: '/ledger',
        title: 'دفتر حساب',
        description: 'گردش یک حساب یا تفصیلی با مانده لحظه‌ای',
        perm: 'accounting.read',
        keywords: ['دفتر کل', 'معین', 'گردش حساب'],
      },
      {
        to: '/statements',
        title: 'صورت‌های مالی',
        description: 'ترازنامه و صورت سود و زیان',
        perm: 'accounting.read',
        keywords: ['ترازنامه', 'سود و زیان'],
      },
      {
        to: '/reports/vat',
        title: 'مالیات بر ارزش افزوده',
        description: 'مالیات فروش و اعتبار خرید هر فصل، برای اظهارنامه',
        perm: 'reports.read',
        keywords: ['ارزش افزوده', 'اظهارنامه', 'مالیات'],
      },
    ],
  },
  {
    title: 'انبار',
    reports: [
      {
        to: '/reports/valuation',
        title: 'ارزش موجودی',
        description: 'ارزش کالاهای انبار به بهای میانگین، به تفکیک گروه',
        perm: 'reports.read',
      },
      {
        to: '/reports/dead-stock',
        title: 'کالاهای راکد',
        description: 'کالاهای دارای موجودی که مدتی فروش نرفته‌اند',
        perm: 'reports.read',
        keywords: ['راکد', 'کم‌فروش', 'خواب سرمایه'],
      },
      {
        to: '/stock',
        title: 'موجودی کالا',
        description: 'موجودی هر کالا در هر انبار و کالاهای زیر حداقل',
        perm: 'inventory.read',
      },
      {
        to: '/kardex',
        title: 'کاردکس کالا',
        description: 'ورود و خروج یک کالا با مانده و بهای میانگین',
        perm: 'inventory.read',
      },
    ],
  },
];

export const REPORTS: ReportLink[] = REPORT_GROUPS.flatMap((g) => g.reports);
