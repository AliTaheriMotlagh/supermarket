// Everything a user can go to or start, for the command palette (Ctrl+K) and the «+ جدید» menu:
// the menu's pages plus the common new documents, each behind the permission it needs. Ranking is
// pure and forgiving: Persian or Arabic letters, any digits, words in any order, and text typed
// while the keyboard was left on English (`fhv` finds «فاکتور»… as the keys «ب ا ر» spell).

import type { Permission } from '#contracts/permissions.ts';
import type { Feature, Features } from '#contracts/settings.ts';
import { searchKey } from '#iran/text.ts';
import { NAV, shows } from './nav.ts';
import { REPORTS } from './reports.ts';

export type Command = {
  id: string;
  label: string;
  /** Shown beside the label: the menu section, or «ثبت سریع» for a new document. */
  group: string;
  to: string;
  /** None for a tool that needs nothing from the server. */
  perm?: Permission;
  /** The switchable part of the program it belongs to. */
  feature?: Feature;
  /** Other words people look for it by. */
  keywords?: string[];
  /** Also offered in the «+ جدید» menu. */
  create?: boolean;
};

export const QUICK = 'ثبت سریع';

/** New documents and the register, in the order the «+ جدید» menu lists them. */
export const ACTIONS: Command[] = [
  {
    id: 'pos',
    label: 'صندوق فروش',
    group: QUICK,
    to: '/pos',
    perm: 'pos.sell',
    keywords: ['فروش', 'صندوق', 'کاشیر', 'pos'],
  },
  {
    id: 'invoice',
    label: 'فاکتور فروش عمده',
    group: QUICK,
    to: '/sales/invoice',
    perm: 'sales.write',
    feature: 'wholesale',
    keywords: ['فاکتور', 'فروش', 'عمده', 'invoice'],
    create: true,
  },
  {
    id: 'quote',
    label: 'پیش‌فاکتور جدید',
    group: QUICK,
    to: '/quotes/new',
    perm: 'sales.write',
    feature: 'wholesale',
    keywords: ['پیش فاکتور', 'پیش‌فاکتور', 'استعلام قیمت', 'قیمت پیشنهادی', 'quote', 'estimate'],
    create: true,
  },
  {
    id: 'receipt',
    label: 'دریافت وجه',
    group: QUICK,
    to: '/treasury/new?kind=receipt',
    perm: 'treasury.write',
    keywords: ['وصول', 'دریافت پول', 'بدهی مشتری', 'تسویه', 'receipt'],
    create: true,
  },
  {
    id: 'payment',
    label: 'پرداخت وجه',
    group: QUICK,
    to: '/treasury/new?kind=payment',
    perm: 'treasury.write',
    keywords: ['پرداخت', 'تسویه تأمین‌کننده', 'چک', 'payment'],
    create: true,
  },
  {
    id: 'expense',
    label: 'ثبت هزینه',
    group: QUICK,
    to: '/treasury/new?kind=payment&target=account',
    perm: 'treasury.write',
    keywords: ['هزینه', 'اجاره', 'قبض', 'حقوق', 'expense'],
    create: true,
  },
  {
    id: 'purchase',
    label: 'ثبت فاکتور خرید',
    group: QUICK,
    to: '/purchases/new',
    perm: 'purchasing.write',
    keywords: ['خرید', 'فاکتور خرید', 'purchase', 'bill'],
    create: true,
  },
  {
    id: 'product',
    label: 'کالای جدید',
    group: QUICK,
    to: '/products/new',
    perm: 'catalog.write',
    keywords: ['کالا', 'محصول', 'بارکد', 'product'],
    create: true,
  },
  {
    id: 'party',
    label: 'شخص جدید',
    group: QUICK,
    to: '/parties/new',
    perm: 'parties.write',
    keywords: ['مشتری', 'تأمین‌کننده', 'customer', 'supplier'],
    create: true,
  },
  {
    id: 'stock-doc',
    label: 'سند انبار جدید',
    group: QUICK,
    to: '/stock-docs/new',
    perm: 'inventory.write',
    keywords: ['انبار', 'ورود', 'خروج', 'ضایعات', 'انتقال'],
    create: true,
  },
  {
    id: 'voucher',
    label: 'سند حسابداری جدید',
    group: QUICK,
    to: '/vouchers/new',
    perm: 'accounting.write',
    keywords: ['سند', 'دفتر روزنامه', 'journal'],
    create: true,
  },
];

/** What this user may open or start: the actions first, then every page of their menu, then every report. */
export function commandsFor(can: (p: Permission) => boolean, features?: Features): Command[] {
  const pages: Command[] = NAV.flatMap((s) =>
    s.items.map((i) => ({
      id: i.to,
      label: i.label,
      group: s.label,
      to: i.to,
      perm: i.perm,
      feature: i.feature,
      keywords: i.keywords,
    })),
  );
  const seen = new Set(pages.map((p) => p.to));
  const reports: Command[] = REPORTS.filter((r) => !seen.has(r.to)).map((r) => ({
    id: r.to,
    label: r.title,
    group: 'گزارش‌ها',
    to: r.to,
    perm: r.perm,
    keywords: r.keywords,
  }));
  return [...ACTIONS, ...pages, ...reports].filter(shows(can, features));
}

/** The Persian letter on each key of the standard Persian layout (ISIRI 9147), by its Latin letter. */
const LAYOUT: Record<string, string> = {
  q: 'ض',
  w: 'ص',
  e: 'ث',
  r: 'ق',
  t: 'ف',
  y: 'غ',
  u: 'ع',
  i: 'ه',
  o: 'خ',
  p: 'ح',
  '[': 'ج',
  ']': 'چ',
  a: 'ش',
  s: 'س',
  d: 'ی',
  f: 'ب',
  g: 'ل',
  h: 'ا',
  j: 'ت',
  k: 'ن',
  l: 'م',
  ';': 'ک',
  "'": 'گ',
  '\\': 'پ',
  z: 'ظ',
  x: 'ط',
  c: 'ز',
  v: 'ر',
  b: 'ذ',
  n: 'د',
  m: 'پ',
  ',': 'و',
  C: 'ژ',
};

/** Text typed while the keyboard was on English, as the same keys spell in Persian; null if it is not Latin. */
export function fromEnglishLayout(text: string): string | null {
  if (!/[a-z;'[\]\\,]/i.test(text) || /[؀-ۿ]/.test(text)) return null;
  return [...text].map((ch) => LAYOUT[ch] ?? LAYOUT[ch.toLowerCase()] ?? ch).join('');
}

/**
 * The commands that match `query`, best first: a label that starts with it, then one whose words
 * start with its words, then one that merely contains them; keywords count a little less than the
 * label (one typed in full counts as much: «هزینه» is «ثبت هزینه» before «هزینه‌های تکراری»), the
 * section name least. Ties keep the list's order, new documents first.
 */
export function rankCommands<T extends Pick<Command, 'label' | 'group' | 'keywords'>>(
  list: readonly T[],
  query: string,
): T[] {
  const q = searchKey(query);
  if (!q) return [...list];
  const latin = fromEnglishLayout(query);
  const variants = latin ? [q, searchKey(latin)] : [q];
  const scored = list.map((c, order) => {
    const fields = [c.label, ...(c.keywords ?? []), c.group].map(searchKey);
    let best = 0;
    for (const v of variants) {
      const tokens = v.split(' ');
      fields.forEach((f, i) => {
        const weight = i === 0 ? 3 : i === fields.length - 1 ? 1 : 2;
        const words = f.split(' ');
        if (f === v && i < fields.length - 1) best = Math.max(best, 30);
        else if (f.startsWith(v)) best = Math.max(best, 10 * weight);
        else if (tokens.every((t) => words.some((w) => w.startsWith(t)))) best = Math.max(best, 6 * weight);
        else if (tokens.every((t) => f.includes(t))) best = Math.max(best, 3 * weight);
      });
    }
    return { c, best, order };
  });
  return scored
    .filter((s) => s.best > 0)
    .sort((a, b) => b.best - a.best || a.order - b.order)
    .map((s) => s.c);
}
