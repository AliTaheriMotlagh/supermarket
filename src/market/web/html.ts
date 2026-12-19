/**
 * Server-rendered HTML: a tagged template that escapes every value unless it is already `Html`,
 * the page frame (head with SEO tags, header, footer), and small shared pieces. Pages are plain
 * HTML that works without JavaScript; `/assets/market.js` only makes it quicker.
 */
import { formatQty } from '#iran/quantity.ts';
import { toFaDigits } from '#iran/text.ts';

export class Html {
  readonly value: string;
  constructor(value: string) {
    this.value = value;
  }
  toString() {
    return this.value;
  }
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]!);
export const raw = (s: string) => new Html(s);

function render(v: unknown): string {
  if (v instanceof Html) return v.value;
  if (Array.isArray(v)) return v.map(render).join('');
  if (v === null || v === undefined || v === false || v === true) return '';
  return esc(String(v));
}

/** `h\`<p>${text}</p>\``: values are escaped; arrays are joined; null, undefined and booleans vanish. */
export function h(strings: TemplateStringsArray, ...values: unknown[]): Html {
  let out = strings[0]!;
  for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1]!;
  return new Html(out);
}

/** JSON-LD for search engines; `<` is escaped so no value can close the script element. */
export const jsonLd = (data: unknown) =>
  raw(`<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`);

// ─── Numbers as people read them ─────────────────────────────────────────────────────────────────
export const fa = (n: number | string) => toFaDigits(String(n));
/** «۱۲۵٬۰۰۰» (Toman, from Rial). */
export const tomanNumber = (rial: number) => Math.round(rial / 10).toLocaleString('fa-IR');
export const money = (rial: number) =>
  h`<span class="money">${tomanNumber(rial)}<small> تومان</small></span>`;
/** «۲ عدد», «۱٫۵ کیلوگرم», «۲۵۰ گرم». */
export function qtyText(qty: number, unit: string): string {
  if (/^(کیلو|کیلوگرم|kg)$/i.test(unit.trim()) && qty < 1000) return `${fa(qty)} گرم`;
  return `${formatQty(qty)} ${unit}`;
}
export const percentOff = (price: number, list: number | null) =>
  list && list > price ? Math.round(((list - price) / list) * 100) : 0;

export function timeAgo(iso: string, now = new Date()): string {
  const m = Math.round((now.getTime() - new Date(iso).getTime()) / 60_000);
  if (m < 1) return 'همین حالا';
  if (m < 60) return `${fa(m)} دقیقه پیش`;
  const hours = Math.round(m / 60);
  if (hours < 24) return `${fa(hours)} ساعت پیش`;
  return `${fa(Math.round(hours / 24))} روز پیش`;
}

export const clock = (iso: string) =>
  new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso),
  );
export const dateTime = (iso: string) =>
  new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    timeZone: 'Asia/Tehran',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));

// ─── Icons (24×24 strokes, currentColor) ─────────────────────────────────────────────────────────
const PATHS = {
  basket: 'M3 9h18l-1.6 9.2A2 2 0 0 1 17.4 20H6.6a2 2 0 0 1-2-1.8L3 9Zm4 0 3-5m7 5-3-5M9 13v3m6-3v3',
  search: 'm20 20-4.3-4.3M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13Z',
  clock: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  star: 'm12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9L12 3.5Z',
  pin: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0',
  plus: 'M12 5v14m-7-7h14',
  minus: 'M5 12h14',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  bike: 'M5.5 18a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm13 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8 15l3-6h4l3.5 6M11 9 9.5 6H7m8 0h2',
  phone: 'M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z',
  share:
    'M8.6 13.5 15.4 17.5M15.4 6.5l-6.8 4M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm12 7a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  tag: 'M3 12V4h8l9.5 9.5-8 8L3 12Zm5-4.5a1 1 0 1 0 0 .01',
  back: 'm9 6 6 6-6 6',
  store: 'M4 10v10h16V10M3 10l2-6h14l2 6M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M10 20v-5h4v5',
  truck:
    'M3 6h11v10H3zM14 10h4l3 3v3h-7M7.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm10 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  close: 'm6 6 12 12M18 6 6 18',
  print: 'M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z',
} as const;
export type IconName = keyof typeof PATHS;
export const icon = (name: IconName, cls = 'i') =>
  raw(
    `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${PATHS[name]}"/></svg>`,
  );

/** The marketplace's mark: an eight-pointed star (شمسه), the most familiar shape of Persian tiles. */
export const BRAND_MARK =
  '<svg viewBox="0 0 48 48" aria-hidden="true"><g fill="currentColor"><rect x="10" y="10" width="28" height="28" rx="3"/><rect x="10" y="10" width="28" height="28" rx="3" transform="rotate(45 24 24)"/></g><circle cx="24" cy="24" r="6.5" fill="var(--mark-eye, #fff)"/></svg>';

/**
 * The tile colour (a class, `hue-0`…`hue-4` in market.css) a store without a cover picture is drawn
 * in, chosen by its id or name. A class, not a style attribute: the page's CSP allows no inline style.
 */
export const tileOf = (key: number | string) =>
  `hue-${(typeof key === 'number' ? key : [...key].reduce((a, ch) => a + ch.codePointAt(0)!, 0)) % 5}`;

// ─── The page frame ──────────────────────────────────────────────────────────────────────────────
export type Head = {
  title: string;
  description: string;
  /** Path of the page's canonical address; omitted for pages that are not indexed. */
  canonical?: string;
  image?: string | null;
  type?: 'website' | 'product' | 'business.business';
  noindex?: boolean;
  ld?: unknown[];
  /** Reload the page every n seconds (an order on its way). */
  refresh?: number;
};

export type Frame = {
  market: string;
  base: string;
  assets: { css: string; js: string; font: string };
  /** The signed-in customer's first name, or null. */
  customer: string | null;
  /** Items in the basket of the store this page belongs to (or of the last basket). */
  basket: { count: number; href: string } | null;
  /** The search box's city. */
  city?: string;
  /** Pages focused on one task (checkout, login) hide the header's search. */
  focused?: boolean;
};

/** The store program's download and user-guide site (GitHub Pages, `site/`). */
export const STORE_APP_SITE = 'https://alitaherimotlagh.github.io/supermarket/';

export function page(frame: Frame, head: Head, body: Html): Html {
  const url = (path: string) => (/^https?:/.test(path) ? path : `${frame.base}${path}`);
  const title = head.title.includes(frame.market) ? head.title : `${head.title} | ${frame.market}`;
  return h`<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${head.description}">
${head.noindex ? raw('<meta name="robots" content="noindex, nofollow">') : ''}
${head.canonical ? h`<link rel="canonical" href="${url(head.canonical)}">` : ''}
${head.refresh ? h`<meta http-equiv="refresh" content="${head.refresh}">` : ''}
<meta name="theme-color" content="#0b7a75">
<meta property="og:site_name" content="${frame.market}">
<meta property="og:locale" content="fa_IR">
<meta property="og:type" content="${head.type ?? 'website'}">
<meta property="og:title" content="${head.title}">
<meta property="og:description" content="${head.description}">
${head.canonical ? h`<meta property="og:url" content="${url(head.canonical)}">` : ''}
<meta property="og:image" content="${url(head.image || '/og.jpg')}">
${head.image ? '' : raw('<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:type" content="image/jpeg">')}
<meta property="og:image:alt" content="${head.image ? head.title : `${frame.market}: خرید از سوپرمارکت‌های محله`}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${head.title}">
<meta name="twitter:description" content="${head.description}">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="preload" href="${frame.assets.font}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${frame.assets.css}">
<script src="${frame.assets.js}" defer></script>
${(head.ld ?? []).map(jsonLd)}
</head>
<body>
<a class="skip" href="#main">رفتن به محتوا</a>
<header class="top">
  <div class="top-in">
    <a class="brand" href="/" aria-label="${frame.market}، صفحه اول">${raw(BRAND_MARK)}<span>${frame.market}</span></a>
    ${
      frame.focused
        ? ''
        : h`<form class="top-search" action="/search" role="search">
      <label class="sr" for="top-q">جستجوی کالا</label>
      ${icon('search')}
      <input id="top-q" name="q" type="search" placeholder="جستجوی کالا در فروشگاه‌های نزدیک" autocomplete="off" enterkeyhint="search">
      ${frame.city ? h`<input type="hidden" name="city" value="${frame.city}">` : ''}
    </form>`
    }
    <nav class="top-nav" aria-label="حساب و سبد">
      <a class="top-link" href="${frame.customer ? '/account' : '/login'}">${icon('user')}<span>${frame.customer ?? 'ورود'}</span></a>
      ${
        frame.basket
          ? h`<a class="top-basket" href="${frame.basket.href}" data-basket-link>${icon('basket')}<span class="sr">سبد خرید: </span><b data-basket-count>${fa(frame.basket.count)}</b></a>`
          : ''
      }
    </nav>
  </div>
</header>
<main id="main">
${body}
</main>
<footer class="foot">
  <div class="foot-in">
    <p class="foot-brand">${raw(BRAND_MARK)}<span>${frame.market}</span></p>
    <p>خرید از سوپرمارکت‌های محله، با ارسال از خود فروشگاه. پول خرید مستقیم به حساب فروشگاه می‌رود.</p>
    <nav aria-label="پیوندها"><a href="/">فروشگاه‌ها</a><a href="/account">سفارش‌های من</a><a href="/sell">فروشگاه دارید؟</a><a href="${STORE_APP_SITE}">دانلود نرم‌افزار فروشگاه</a></nav>
  </div>
</footer>
</body>
</html>`;
}

/** A field with its label and error, for the forms of the site. */
export function field(opts: {
  name: string;
  label: string;
  value?: string;
  type?: string;
  error?: string | null;
  hint?: string;
  attrs?: Html;
  textarea?: boolean;
}): Html {
  const id = `f-${opts.name}`;
  const described = opts.error ? `${id}-err` : opts.hint ? `${id}-hint` : '';
  return h`<div class="field${opts.error ? ' has-error' : ''}">
  <label for="${id}">${opts.label}</label>
  ${
    opts.textarea
      ? h`<textarea id="${id}" name="${opts.name}" rows="3" ${described ? h`aria-describedby="${described}"` : ''} ${opts.attrs ?? ''}>${opts.value ?? ''}</textarea>`
      : h`<input id="${id}" name="${opts.name}" type="${opts.type ?? 'text'}" value="${opts.value ?? ''}" ${described ? h`aria-describedby="${described}"` : ''} ${opts.error ? raw('aria-invalid="true"') : ''} ${opts.attrs ?? ''}>`
  }
  ${opts.error ? h`<p class="field-err" id="${id}-err">${opts.error}</p>` : opts.hint ? h`<p class="field-hint" id="${id}-hint">${opts.hint}</p>` : ''}
</div>`;
}

export const notice = (kind: 'good' | 'bad' | 'info', text: string | Html) =>
  h`<p class="notice notice-${kind}" role="${kind === 'bad' ? 'alert' : 'status'}">${text}</p>`;
