/**
 * The customer site's pages. Each is a pure function of its data: routes load, these render. Every
 * page is complete HTML with its search-engine tags; forms post to the server and work without
 * JavaScript.
 */
import { MARKET_ORDER_STATUS, type MarketReceipt, PAY_METHODS, WEEK_DAYS } from '#contracts/market.ts';
import type { Cart, OrderView, Product, Quote, StoreCard } from '../market.ts';
import {
  dateTime,
  type Frame,
  fa,
  field,
  type Html,
  h,
  icon,
  money,
  notice,
  page,
  percentOff,
  qtyText,
  raw,
  STORE_APP_SITE,
  tileOf,
  timeAgo,
  tomanNumber,
} from './html.ts';

const photoUrl = (hash: string | null) => (hash ? `/photos/${hash}` : null);
export const storePath = (s: { slug: string }) => `/s/${s.slug}`;
export const productPath = (s: { slug: string }, ref: string) => `/s/${s.slug}/p/${encodeURIComponent(ref)}`;

// ─── Store pieces ────────────────────────────────────────────────────────────────────────────────
function cover(s: StoreCard, cls = 'cover'): Html {
  return s.cover
    ? h`<div class="${cls}"><img src="${photoUrl(s.cover)}" alt="" loading="lazy" decoding="async"></div>`
    : h`<div class="${cls} cover-tile ${tileOf(s.id)}"></div>`;
}

function logo(s: StoreCard, cls = 'logo'): Html {
  return s.logo
    ? h`<span class="${cls}"><img src="${photoUrl(s.logo)}" alt="" loading="lazy" decoding="async"></span>`
    : h`<span class="${cls} logo-letter ${tileOf(s.id)}" aria-hidden="true">${[...s.name][0] ?? ''}</span>`;
}

function rating(s: StoreCard): Html {
  return s.rating
    ? h`<span class="chip">${icon('star', 'i i-star')}<b>${fa(s.rating.toLocaleString('fa-IR'))}</b><span class="muted">(${fa(s.ratingCount)})</span></span>`
    : h`<span class="chip muted">تازه</span>`;
}

function deliveryChip(s: StoreCard): Html {
  return h`<span class="chip">${icon('clock')}${fa(s.minutes)} دقیقه</span>
    <span class="chip">${icon('bike')}${s.feeFrom === 0 ? 'ارسال رایگان' : h`ارسال از ${tomanNumber(s.feeFrom)}`}</span>`;
}

export function storeCard(s: StoreCard): Html {
  return h`<li class="store-card${s.open ? '' : ' is-closed'}">
  <a href="${storePath(s)}">
    ${cover(s)}
    <div class="store-card-body">
      ${logo(s)}
      <h3>${s.name}</h3>
      <p class="store-card-tag">${s.tagline || s.city}</p>
      <p class="chips">${rating(s)}${deliveryChip(s)}</p>
      ${s.open ? '' : h`<p class="closed-note">${s.closedReason}</p>`}
      ${s.offers > 0 && s.open ? h`<p class="offer-note">${icon('tag')}${fa(s.offers)} کالای تخفیف‌دار</p>` : ''}
      ${s.featured ? h`<span class="ribbon">برگزیده</span>` : ''}
    </div>
  </a>
</li>`;
}

// ─── Product pieces ──────────────────────────────────────────────────────────────────────────────
/** The «+» button, or the − qty + stepper once the product is in the basket. */
export function control(storeId: number, p: Product, qty: number, back: string): Html {
  const hidden = h`<input type="hidden" name="store" value="${storeId}"><input type="hidden" name="ref" value="${p.ref}"><input type="hidden" name="back" value="${back}">`;
  if (p.stock <= 0) return h`<p class="sold-out" data-control="${p.ref}">ناموجود</p>`;
  if (qty <= 0)
    return h`<form class="add" method="post" action="/cart" data-cart data-control="${p.ref}">${hidden}
      <button class="add-btn" name="delta" value="1" aria-label="افزودن ${p.name} به سبد">${icon('plus')}</button></form>`;
  const max = qty + p.step > p.stock;
  return h`<form class="stepper" method="post" action="/cart" data-cart data-control="${p.ref}">${hidden}
    <button name="delta" value="1" aria-label="یکی بیشتر" ${max ? raw('disabled') : ''}>${icon('plus')}</button>
    <output aria-live="polite">${qtyText(qty, p.unit)}</output>
    <button name="delta" value="-1" aria-label="یکی کمتر">${icon('minus')}</button></form>`;
}

function price(p: Product): Html {
  const off = percentOff(p.price, p.listPrice);
  return h`<p class="price">${off ? h`<s>${tomanNumber(p.listPrice!)}</s>` : ''}${money(p.price)}</p>`;
}

function thumb(p: Product, s: { id: number }): Html {
  return p.photo
    ? h`<img src="${photoUrl(p.photo)}" alt="${p.name}" loading="lazy" decoding="async" width="160" height="160">`
    : h`<span class="thumb-letter ${tileOf(s.id)}" aria-hidden="true">${[...p.name][0] ?? ''}</span>`;
}

function productTile(s: StoreCard, p: Product, qty: number, back: string): Html {
  const off = percentOff(p.price, p.listPrice);
  return h`<li class="tile${p.stock <= 0 ? ' is-out' : ''}" id="p-${p.ref}">
  <a class="tile-link" href="${productPath(s, p.ref)}">
    <span class="thumb">${thumb(p, s)}${off ? h`<span class="off">${fa(off)}٪</span>` : ''}</span>
    <span class="tile-name">${p.name}</span>
    <span class="tile-unit">هر ${p.step === 1000 ? p.unit : qtyText(p.step, p.unit)}</span>
  </a>
  <div class="tile-foot">${price(p)}${control(s.id, p, qty, back)}</div>
</li>`;
}

/** The basket summary: a bar fixed to the bottom on phones, a panel beside the shelves on desktops. */
export function basketBar(cart: Cart | null): Html {
  if (!cart || cart.count === 0)
    return h`<div class="basket is-empty" data-basket><p>${icon('basket')}سبد خرید شما خالی است. کالا را با «+» اضافه کنید.</p></div>`;
  const free = cart.store.freeDeliveryFrom;
  const left = free !== null ? free - cart.subtotal : null;
  return h`<div class="basket" data-basket>
  <a class="basket-go" href="/cart/${cart.store.id}">
    <span class="basket-count">${fa(cart.count)}</span>
    <span class="basket-label">مشاهده سبد و ثبت سفارش</span>
    <span class="basket-sum">${money(cart.subtotal)}</span>
  </a>
  ${
    left !== null && left > 0
      ? h`<p class="basket-nudge">${tomanNumber(left)} تومان دیگر تا ارسال رایگان<progress class="meter" max="100" value="${Math.min(100, Math.round((cart.subtotal / free!) * 100))}" aria-hidden="true"></progress></p>`
      : left !== null
        ? h`<p class="basket-nudge is-done">${icon('check')}ارسال این سفارش رایگان است</p>`
        : ''
  }
  ${cart.subtotal < cart.store.minOrder ? h`<p class="basket-nudge">حداقل سفارش ${tomanNumber(cart.store.minOrder)} تومان</p>` : ''}
</div>`;
}

// ─── Home and city ───────────────────────────────────────────────────────────────────────────────
export function homePage(
  frame: Frame,
  data: { cities: string[]; city: string | null; area: string | null; areas: string[]; stores: StoreCard[] },
): Html {
  const { city, area } = data;
  const open = data.stores.filter((s) => s.open);
  const closed = data.stores.filter((s) => !s.open);
  const title = city ? `سوپرمارکت آنلاین در ${city}` : `${frame.market}: خرید آنلاین از سوپرمارکت‌های محله`;
  const description = city
    ? `سفارش آنلاین از سوپرمارکت‌های ${city}${area ? `، محله ${area}` : ''}؛ ارسال از خود فروشگاه با قیمت فروشگاه.`
    : 'از سوپرمارکت‌های نزدیک خانه‌تان آنلاین خرید کنید: میوه، لبنیات، خواربار و نان، با ارسال از خود فروشگاه.';
  const ld: unknown[] = [
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: frame.market,
      url: `${frame.base}/`,
      inLanguage: 'fa-IR',
      potentialAction: {
        '@type': 'SearchAction',
        target: { '@type': 'EntryPoint', urlTemplate: `${frame.base}/search?q={search_term_string}` },
        'query-input': 'required name=search_term_string',
      },
    },
  ];
  if (city)
    ld.push({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: title,
      itemListElement: data.stores.slice(0, 30).map((s, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        url: `${frame.base}${storePath(s)}`,
        name: s.name,
      })),
    });
  return page(
    { ...frame, city: city ?? undefined },
    { title, description, canonical: city ? `/c/${encodeURIComponent(city)}` : '/', ld },
    h`<section class="hero">
  <div class="hero-in">
    <h1>${city ? h`سوپرمارکت‌های ${city}، آنلاین` : 'سوپرمارکت محله‌تان، آنلاین'}</h1>
    <p class="hero-sub">محله‌تان را انتخاب کنید تا فروشگاه‌هایی را ببینید که همین حالا به شما ارسال دارند.</p>
    <form class="where" action="/where" method="get">
      <div class="where-field">
        <label for="w-city">${icon('pin')}شهر</label>
        <select id="w-city" name="city" data-autosubmit>
          ${city ? '' : h`<option value="">انتخاب شهر</option>`}
          ${data.cities.map((c) => h`<option ${c === city ? raw('selected') : ''}>${c}</option>`)}
        </select>
      </div>
      ${
        city && data.areas.length
          ? h`<div class="where-field">
        <label for="w-area">محله</label>
        <select id="w-area" name="area" data-autosubmit>
          <option value="">همه محله‌ها</option>
          ${data.areas.map((a) => h`<option ${a === area ? raw('selected') : ''}>${a}</option>`)}
        </select>
      </div>`
          : ''
      }
      <button class="btn btn-ink">نمایش فروشگاه‌ها</button>
    </form>
  </div>
</section>
<div class="wrap">
  ${
    data.stores.length === 0
      ? h`<section class="empty">
    <h2>${city ? 'هنوز فروشگاهی از این شهر به ما نپیوسته' : 'شهرتان را انتخاب کنید'}</h2>
    <p>${city ? 'اگر سوپرمارکت محله‌تان را می‌شناسید، این صفحه را برایش بفرستید: ' : ''}<a href="/sell">فروشگاه‌ها چطور به ${frame.market} می‌پیوندند</a></p>
  </section>`
      : ''
  }
  ${
    open.length
      ? h`<section class="block">
    <h2 class="block-title">${area ? h`باز و با ارسال به ${area}` : 'همین حالا سفارش می‌گیرند'}</h2>
    <ul class="store-grid">${open.map(storeCard)}</ul>
  </section>`
      : ''
  }
  ${
    closed.length
      ? h`<section class="block">
    <h2 class="block-title">فعلاً بسته</h2>
    <ul class="store-grid">${closed.map(storeCard)}</ul>
  </section>`
      : ''
  }
  ${
    !city && data.cities.length
      ? h`<section class="block"><h2 class="block-title">شهرها</h2>
    <p class="city-links">${data.cities.map((c) => h`<a href="/c/${encodeURIComponent(c)}">${c}</a>`)}</p></section>`
      : ''
  }
  <section class="join">
    <div>
      <h2>سوپرمارکت دارید؟</h2>
      <p>کالاهایتان را از همان نرم‌افزار فروشگاه منتشر کنید و سفارش محله را بگیرید. پول هر سفارش مستقیم به حساب خودتان می‌رود.</p>
    </div>
    <a class="btn btn-light" href="/sell">شرایط پیوستن</a>
  </section>
</div>`,
  );
}

// ─── Store ───────────────────────────────────────────────────────────────────────────────────────
export function storePage(
  frame: Frame,
  data: {
    store: StoreCard;
    categories: { name: string; count: number }[];
    products: Product[];
    total: number;
    page: number;
    pageSize: number;
    category: string | null;
    search: string | null;
    offers: boolean;
    inCart: Map<string, number>;
    cart: Cart | null;
    reviews: { rating: number | null; review: string | null; name: string; at: Date | null }[];
  },
): Html {
  const s = data.store;
  const here = (extra: Record<string, string | number | null>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(extra)) if (v !== null && v !== '') q.set(k, String(v));
    const qs = q.toString();
    return `${storePath(s)}${qs ? `?${qs}` : ''}`;
  };
  const current = here({
    c: data.category,
    q: data.search,
    offers: data.offers ? 1 : null,
    page: data.page > 1 ? data.page : null,
  });
  const heading = data.search
    ? `نتیجه جستجوی «${data.search}»`
    : data.offers
      ? 'تخفیف‌دارها'
      : (data.category ?? 'همه کالاها');
  const pages = Math.ceil(data.total / data.pageSize);
  const title = data.category ? `${data.category} از ${s.name}` : `${s.name} در ${s.city}، سفارش آنلاین`;
  const description =
    s.tagline || s.about
      ? `${s.tagline || s.about.slice(0, 140)}؛ سفارش آنلاین با ارسال از خود فروشگاه.`
      : `سفارش آنلاین از ${s.name} در ${s.city}، با ارسال از خود فروشگاه.`;
  const ld = [
    {
      '@context': 'https://schema.org',
      '@type': 'GroceryStore',
      '@id': `${frame.base}${storePath(s)}`,
      name: s.name,
      url: `${frame.base}${storePath(s)}`,
      description: s.about || s.tagline || undefined,
      image: s.cover
        ? `${frame.base}/photos/${s.cover}`
        : s.logo
          ? `${frame.base}/photos/${s.logo}`
          : undefined,
      telephone: s.phone || undefined,
      priceRange: '$$',
      currenciesAccepted: 'IRR',
      address: {
        '@type': 'PostalAddress',
        addressLocality: s.city,
        streetAddress: s.address || undefined,
        addressCountry: 'IR',
      },
      areaServed: s.areas.map((a) => a.name),
      openingHoursSpecification: s.hours.map((x) => ({
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: `https://schema.org/${['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'][x.day]}`,
        opens: x.from,
        closes: x.to,
      })),
      aggregateRating:
        s.ratingCount > 0
          ? {
              '@type': 'AggregateRating',
              ratingValue: s.rating,
              reviewCount: s.ratingCount,
              bestRating: 5,
              worstRating: 1,
            }
          : undefined,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: frame.market, item: `${frame.base}/` },
        {
          '@type': 'ListItem',
          position: 2,
          name: s.city,
          item: `${frame.base}/c/${encodeURIComponent(s.city)}`,
        },
        { '@type': 'ListItem', position: 3, name: s.name, item: `${frame.base}${storePath(s)}` },
      ],
    },
  ];
  return page(
    { ...frame, city: s.city },
    {
      title,
      description,
      canonical: data.search
        ? undefined
        : here({ c: data.category, offers: data.offers ? 1 : null, page: data.page > 1 ? data.page : null }),
      noindex: Boolean(data.search),
      image: s.cover ? `/photos/${s.cover}` : s.logo ? `/photos/${s.logo}` : null,
      type: 'business.business',
      ld,
    },
    h`<article class="store">
  <header class="store-head">
    ${cover(s, 'store-cover')}
    <div class="store-id wrap">
      ${logo(s, 'logo logo-lg')}
      <div class="store-id-text">
        <nav class="crumbs" aria-label="مسیر"><a href="/c/${encodeURIComponent(s.city)}">${s.city}</a></nav>
        <h1>${s.name}</h1>
        ${s.tagline ? h`<p class="store-tagline">${s.tagline}</p>` : ''}
        <p class="chips">${rating(s)}${deliveryChip(s)}${s.minOrder ? h`<span class="chip">حداقل سفارش ${tomanNumber(s.minOrder)}</span>` : ''}</p>
      </div>
      <p class="status ${s.open ? 'is-open' : 'is-closed'}">${s.open ? 'باز است و سفارش می‌گیرد' : s.closedReason}</p>
    </div>
  </header>
  ${s.freeDeliveryFrom !== null ? h`<p class="promo wrap">${icon('truck')}ارسال رایگان برای سفارش از ${tomanNumber(s.freeDeliveryFrom)} تومان</p>` : ''}
  <div class="store-body wrap">
    <nav class="cats" aria-label="گروه‌های کالا">
      <form class="cats-search" action="${storePath(s)}" role="search">
        <label class="sr" for="s-q">جستجو در ${s.name}</label>
        ${icon('search')}<input id="s-q" name="q" type="search" value="${data.search ?? ''}" placeholder="جستجو در این فروشگاه" enterkeyhint="search">
      </form>
      <ul>
        <li><a href="${storePath(s)}" ${!data.category && !data.offers && !data.search ? raw('aria-current="page"') : ''}>همه کالاها</a></li>
        ${s.offers ? h`<li><a class="cats-offers" href="${here({ offers: 1 })}" ${data.offers ? raw('aria-current="page"') : ''}>${icon('tag')}تخفیف‌دارها <span>${fa(s.offers)}</span></a></li>` : ''}
        ${data.categories.map(
          (c) =>
            h`<li><a href="${here({ c: c.name })}" ${data.category === c.name ? raw('aria-current="page"') : ''}>${c.name} <span>${fa(c.count)}</span></a></li>`,
        )}
      </ul>
    </nav>
    <section class="shelf" aria-labelledby="shelf-title">
      <h2 id="shelf-title" class="shelf-title">${heading} <span class="muted">${fa(data.total)} کالا</span></h2>
      ${
        data.products.length
          ? h`<ul class="tiles">${data.products.map((p) => productTile(s, p, data.inCart.get(p.ref) ?? 0, `${current}#p-${p.ref}`))}</ul>`
          : h`<div class="empty"><p>${data.search ? 'کالایی با این نام پیدا نشد. نام دیگری را امتحان کنید.' : 'در این گروه کالایی نیست.'}</p><a class="btn btn-quiet" href="${storePath(s)}">همه کالاها</a></div>`
      }
      ${
        pages > 1
          ? h`<nav class="pager" aria-label="صفحه‌ها">${Array.from({ length: pages }, (_, i) => i + 1).map(
              (n) =>
                n === data.page
                  ? h`<span aria-current="page">${fa(n)}</span>`
                  : h`<a href="${here({ c: data.category, q: data.search, offers: data.offers ? 1 : null, page: n > 1 ? n : null })}">${fa(n)}</a>`,
            )}</nav>`
          : ''
      }
    </section>
    <aside class="side" aria-label="سبد خرید">${basketBar(data.cart)}</aside>
  </div>
  <section class="about wrap" aria-labelledby="about-title">
    <h2 id="about-title">درباره ${s.name}</h2>
    <div class="about-grid">
      <div>
        ${s.about ? h`<p>${s.about}</p>` : ''}
        ${s.address ? h`<p>${icon('pin')}${s.address}</p>` : ''}
        ${s.phone ? h`<p>${icon('phone')}<a href="tel:${s.phone}" dir="ltr">${fa(s.phone)}</a></p>` : ''}
        <p class="pay-ways">${s.payOnline ? h`<span class="chip">پرداخت اینترنتی</span>` : ''}${s.payOnDelivery ? h`<span class="chip">پرداخت در محل</span>` : ''}</p>
      </div>
      <div>
        <h3>ساعت کاری</h3>
        ${
          s.hours.length
            ? h`<dl class="hours">${WEEK_DAYS.map((d, i) => {
                const list = s.hours.filter((x) => x.day === i);
                return h`<dt>${d}</dt><dd>${list.length ? list.map((x) => `${fa(x.from)} تا ${fa(x.to)}`).join('، ') : 'تعطیل'}</dd>`;
              })}</dl>`
            : h`<p>همه روزها</p>`
        }
      </div>
      <div>
        <h3>محله‌های ارسال</h3>
        <ul class="areas">${s.areas.map((a) => h`<li><span>${a.name}</span><span>${a.fee ? `${tomanNumber(a.fee)} تومان` : 'رایگان'}</span></li>`)}</ul>
      </div>
    </div>
    ${
      data.reviews.length
        ? h`<h3>نظر خریداران</h3><ul class="reviews">${data.reviews.map(
            (r) =>
              h`<li><p class="stars" aria-label="${fa(r.rating ?? 0)} از ۵">${'★'.repeat(r.rating ?? 0)}<span>${'★'.repeat(5 - (r.rating ?? 0))}</span></p>${r.review ? h`<p>${r.review}</p>` : ''}<p class="muted">${firstName(r.name)}${r.at ? h`، ${timeAgo(r.at.toISOString())}` : ''}</p></li>`,
          )}</ul>`
        : ''
    }
  </section>
</article>`,
  );
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || 'خریدار';

// ─── Product ─────────────────────────────────────────────────────────────────────────────────────
export function productPage(
  frame: Frame,
  data: {
    store: StoreCard;
    product: Product;
    qty: number;
    cart: Cart | null;
    related: Product[];
    inCart: Map<string, number>;
  },
): Html {
  const { store: s, product: p } = data;
  const off = percentOff(p.price, p.listPrice);
  const path = productPath(s, p.ref);
  const gtin = p.barcode && /^\d{8}$|^\d{12,14}$/.test(p.barcode) ? p.barcode : undefined;
  const ld = [
    {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: p.name,
      description: p.description || `${p.name}، از ${s.name}`,
      image: p.photo ? `${frame.base}/photos/${p.photo}` : undefined,
      brand: p.brand ? { '@type': 'Brand', name: p.brand } : undefined,
      category: p.category ?? undefined,
      gtin,
      offers: {
        '@type': 'Offer',
        url: `${frame.base}${path}`,
        priceCurrency: 'IRR',
        price: p.price,
        availability: p.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        itemCondition: 'https://schema.org/NewCondition',
        seller: { '@type': 'GroceryStore', name: s.name, '@id': `${frame.base}${storePath(s)}` },
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: s.name, item: `${frame.base}${storePath(s)}` },
        ...(p.category
          ? [
              {
                '@type': 'ListItem',
                position: 2,
                name: p.category,
                item: `${frame.base}${storePath(s)}?c=${encodeURIComponent(p.category)}`,
              },
            ]
          : []),
        { '@type': 'ListItem', position: p.category ? 3 : 2, name: p.name, item: `${frame.base}${path}` },
      ],
    },
  ];
  return page(
    { ...frame, city: s.city },
    {
      title: `${p.name}${p.brand && !p.name.includes(p.brand) ? ` ${p.brand}` : ''}، ${tomanNumber(p.price)} تومان در ${s.name}`,
      description: `${p.name} به قیمت ${tomanNumber(p.price)} تومان${off ? ` (${fa(off)}٪ تخفیف)` : ''} از ${s.name} در ${s.city}، با ارسال از خود فروشگاه.`,
      canonical: path,
      image: p.photo ? `/photos/${p.photo}` : null,
      type: 'product',
      ld,
    },
    h`<div class="wrap product-wrap">
  <nav class="crumbs" aria-label="مسیر">
    <a href="${storePath(s)}">${s.name}</a>
    ${p.category ? h`<a href="${storePath(s)}?c=${encodeURIComponent(p.category)}">${p.category}</a>` : ''}
  </nav>
  <article class="product">
    <div class="product-photo">${thumb(p, s)}${off ? h`<span class="off">${fa(off)}٪</span>` : ''}</div>
    <div class="product-info">
      <h1>${p.name}</h1>
      <p class="muted">${[p.brand, `هر ${p.step === 1000 ? p.unit : qtyText(p.step, p.unit)}`].filter(Boolean).join('، ')}</p>
      <div class="product-buy">${price(p)}${control(s.id, p, data.qty, path)}</div>
      ${s.open ? '' : notice('info', h`${s.name} الان ${s.closedReason}؛ می‌توانید سبد را پر کنید و بعداً سفارش دهید.`)}
      ${p.description ? h`<p class="product-desc">${p.description}</p>` : ''}
      <p class="product-store">${logo(s)}<span><a href="${storePath(s)}">${s.name}</a><br><span class="muted">${fa(s.minutes)} دقیقه، ${s.feeFrom ? `ارسال از ${tomanNumber(s.feeFrom)} تومان` : 'ارسال رایگان'}</span></span></p>
      <button class="btn btn-quiet share" type="button" data-share hidden>${icon('share')}فرستادن برای دیگران</button>
    </div>
  </article>
  ${
    data.related.length
      ? h`<section class="block"><h2 class="block-title">${p.category ? `دیگر ${p.category}` : 'کالاهای دیگر'} در ${s.name}</h2>
    <ul class="tiles tiles-row">${data.related.map((r) => productTile(s, r, data.inCart.get(r.ref) ?? 0, `${path}#p-${r.ref}`))}</ul></section>`
      : ''
  }
  <div class="side-float">${basketBar(data.cart)}</div>
</div>`,
  );
}

// ─── Search across stores ────────────────────────────────────────────────────────────────────────
export function searchPage(
  frame: Frame,
  data: { q: string; city: string | null; results: { store: StoreCard; product: Product }[] },
): Html {
  const groups = new Map<number, { store: StoreCard; products: Product[] }>();
  for (const r of data.results) {
    const g = groups.get(r.store.id) ?? { store: r.store, products: [] };
    g.products.push(r.product);
    groups.set(r.store.id, g);
  }
  return page(
    { ...frame, city: data.city ?? undefined },
    {
      title: data.q ? `جستجوی «${data.q}»` : 'جستجو',
      description: `نتیجه جستجوی ${data.q} در فروشگاه‌های ${frame.market}`,
      noindex: true,
    },
    h`<div class="wrap">
  <h1 class="page-title">${data.q ? h`«${data.q}» در فروشگاه‌ها${data.city ? h`ی ${data.city}` : ''}` : 'جستجو'}</h1>
  ${
    groups.size === 0
      ? h`<div class="empty"><p>${data.q ? 'در فروشگاه‌های باز چیزی با این نام پیدا نشد. نام ساده‌تری را امتحان کنید، مثلاً «شیر» به جای «شیر کم‌چرب».' : 'نام کالا را بنویسید.'}</p></div>`
      : [...groups.values()].map(
          (g) => h`<section class="block result-store">
    <h2 class="result-head"><a href="${storePath(g.store)}">${logo(g.store)}<span>${g.store.name}</span></a>${g.store.open ? '' : h`<span class="chip muted">${g.store.closedReason}</span>`}</h2>
    <ul class="tiles tiles-row">${g.products.map((p) => productTile(g.store, p, 0, `/search?q=${encodeURIComponent(data.q)}#p-${p.ref}`))}</ul>
  </section>`,
        )
  }
</div>`,
  );
}

// ─── Cart and checkout ───────────────────────────────────────────────────────────────────────────
export function cartPage(
  frame: Frame,
  data: { cart: Cart; others: { store: StoreCard; count: number }[] },
): Html {
  const { cart } = data;
  const s = cart.store;
  const back = `/cart/${s.id}`;
  return page(
    frame,
    { title: `سبد خرید از ${s.name}`, description: 'سبد خرید', noindex: true },
    h`<div class="wrap narrow">
  <h1 class="page-title">سبد خرید <a href="${storePath(s)}">${s.name}</a></h1>
  ${
    cart.lines.length === 0
      ? h`<div class="empty"><p>سبد خرید از این فروشگاه خالی است.</p><a class="btn" href="${storePath(s)}">رفتن به ${s.name}</a></div>`
      : h`<ul class="lines">${cart.lines.map(
          (l) => h`<li class="line" id="p-${l.ref}">
      <span class="thumb thumb-sm">${thumb(l, s)}</span>
      <span class="line-name"><a href="${productPath(s, l.ref)}">${l.name}</a><span class="muted">${money(l.price)} هر ${l.unit}</span></span>
      ${control(s.id, l, l.qty, `${back}#p-${l.ref}`)}
      <span class="line-total">${money(l.total)}</span>
    </li>`,
        )}</ul>
  <dl class="sum">
    <dt>جمع کالاها</dt><dd>${money(cart.subtotal)}</dd>
  </dl>
  ${cart.subtotal < s.minOrder ? notice('info', `حداقل سفارش در ${s.name} ${tomanNumber(s.minOrder)} تومان است؛ ${tomanNumber(s.minOrder - cart.subtotal)} تومان دیگر اضافه کنید.`) : ''}
  ${s.open ? '' : notice('info', `${s.name} الان ${s.closedReason}. سبد شما می‌ماند تا بعداً سفارش دهید.`)}
  <div class="actions">
    <a class="btn btn-quiet" href="${storePath(s)}">ادامه خرید</a>
    ${s.open && cart.subtotal >= s.minOrder ? h`<a class="btn btn-big" href="/checkout/${s.id}">تکمیل سفارش</a>` : ''}
  </div>`
  }
  ${
    data.others.length
      ? h`<section class="block"><h2 class="block-title">سبدهای دیگر شما</h2><ul class="others">${data.others.map(
          (o) =>
            h`<li><a href="/cart/${o.store.id}">${logo(o.store)}<span>${o.store.name}</span><span class="muted">${fa(o.count)} قلم</span></a></li>`,
        )}</ul></section>`
      : ''
  }
</div>`,
  );
}

export type CheckoutForm = {
  name: string;
  addressId: string;
  area: string;
  line: string;
  plaque: string;
  unit: string;
  note: string;
  payMethod: 'online' | 'on_delivery';
  coupon: string;
  orderNote: string;
};

export function checkoutPage(
  frame: Frame,
  data: {
    cart: Cart;
    quote: Quote;
    form: CheckoutForm;
    saved: { id: number; title: string; area: string; line: string; plaque: string; unit: string }[];
    errors: Record<string, string>;
    error: string | null;
  },
): Html {
  const { cart, quote: q, form, errors } = data;
  const s = cart.store;
  const servedSaved = data.saved.filter((a) => s.areas.some((x) => x.name === a.area));
  const usingSaved =
    form.addressId !== '' &&
    form.addressId !== 'new' &&
    servedSaved.some((a) => String(a.id) === form.addressId);
  return page(
    { ...frame, focused: true },
    { title: `تکمیل سفارش از ${s.name}`, description: 'تکمیل سفارش', noindex: true },
    h`<div class="wrap narrow">
  <h1 class="page-title">تکمیل سفارش از ${s.name}</h1>
  ${data.error ? notice('bad', data.error) : ''}
  <form class="checkout" method="post" action="/checkout/${s.id}" novalidate>
    <fieldset class="panel">
      <legend>تحویل‌گیرنده</legend>
      ${field({ name: 'name', label: 'نام و نام خانوادگی', value: form.name, error: errors.name, attrs: raw('autocomplete="name" required') })}
    </fieldset>
    <fieldset class="panel">
      <legend>نشانی</legend>
      ${
        servedSaved.length
          ? h`<div class="choices">${servedSaved.map(
              (a) =>
                h`<label class="choice"><input type="radio" name="addressId" value="${a.id}" ${String(a.id) === form.addressId ? raw('checked') : ''}><span><b>${a.title || a.area}</b><span class="muted">${a.area}، ${a.line}${a.plaque ? `، پلاک ${a.plaque}` : ''}${a.unit ? `، واحد ${a.unit}` : ''}</span></span></label>`,
            )}<label class="choice"><input type="radio" name="addressId" value="new" ${usingSaved ? '' : raw('checked')}><span><b>نشانی تازه</b></span></label></div>`
          : h`<input type="hidden" name="addressId" value="new">`
      }
      <div class="new-address" ${usingSaved ? raw('data-hidden') : ''}>
        <div class="field${errors.area ? ' has-error' : ''}">
          <label for="f-area">محله</label>
          <select id="f-area" name="area">
            <option value="">انتخاب محله</option>
            ${s.areas.map((a) => h`<option value="${a.name}" ${a.name === form.area ? raw('selected') : ''}>${a.name} (${a.fee ? `ارسال ${tomanNumber(a.fee)} تومان` : 'ارسال رایگان'})</option>`)}
          </select>
          ${errors.area ? h`<p class="field-err">${errors.area}</p>` : h`<p class="field-hint">${s.name} فقط به این محله‌ها ارسال دارد.</p>`}
        </div>
        ${field({ name: 'line', label: 'نشانی دقیق', value: form.line, error: errors.line, textarea: true, attrs: raw('autocomplete="street-address"') })}
        <div class="row">
          ${field({ name: 'plaque', label: 'پلاک', value: form.plaque, attrs: raw('inputmode="numeric"') })}
          ${field({ name: 'unit', label: 'واحد', value: form.unit, attrs: raw('inputmode="numeric"') })}
        </div>
        ${field({ name: 'note', label: 'نشانه برای پیک (اختیاری)', value: form.note, hint: 'مثلاً: زنگ دوم، درِ سبز' })}
      </div>
    </fieldset>
    <fieldset class="panel">
      <legend>پرداخت</legend>
      <div class="choices pay">
        ${s.payOnline ? h`<label class="choice"><input type="radio" name="payMethod" value="online" ${form.payMethod === 'online' ? raw('checked') : ''}><span><b>${PAY_METHODS.online}</b><span class="muted">با کارت بانکی، در درگاه شاپرکی خود فروشگاه</span></span></label>` : ''}
        ${s.payOnDelivery ? h`<label class="choice"><input type="radio" name="payMethod" value="on_delivery" ${form.payMethod === 'on_delivery' || !s.payOnline ? raw('checked') : ''}><span><b>${PAY_METHODS.on_delivery}</b><span class="muted">نقد یا کارت‌خوان پیک، هنگام تحویل</span></span></label>` : ''}
      </div>
      <div class="coupon">
        ${field({ name: 'coupon', label: 'کد تخفیف', value: form.coupon, error: q.couponError, attrs: raw('autocomplete="off" dir="ltr" autocapitalize="characters"') })}
        <button class="btn btn-quiet" name="intent" value="apply">اعمال</button>
      </div>
      ${field({ name: 'orderNote', label: 'توضیح برای فروشگاه (اختیاری)', value: form.orderNote, textarea: true })}
    </fieldset>
    <section class="panel">
      <h2 class="panel-title">صورت‌حساب</h2>
      <ul class="mini-lines">${cart.lines.map((l) => h`<li><span>${l.name}</span><span class="muted">${qtyText(l.qty, l.unit)}</span><span>${money(l.total)}</span></li>`)}</ul>
      <dl class="sum">
        <dt>جمع کالاها</dt><dd>${money(q.subtotal)}</dd>
        ${q.discount ? h`<dt>تخفیف (${q.coupon})</dt><dd class="good">− ${money(q.discount)}</dd>` : ''}
        <dt>هزینه ارسال</dt><dd>${form.area || usingSaved ? (q.deliveryFee ? money(q.deliveryFee) : 'رایگان') : h`<span class="muted">پس از انتخاب محله</span>`}</dd>
        <dt class="sum-total">مبلغ قابل پرداخت</dt><dd class="sum-total">${money(q.total)}</dd>
      </dl>
    </section>
    <div class="pay-bar">
      <button class="btn btn-big" name="intent" value="place">${form.payMethod === 'online' && s.payOnline ? 'ثبت سفارش و پرداخت' : 'ثبت سفارش'}</button>
      <p class="muted">${form.payMethod === 'online' && s.payOnline ? 'به درگاه بانکی فروشگاه می‌روید؛ مبلغ مستقیم به حساب فروشگاه واریز می‌شود.' : 'مبلغ را هنگام تحویل به پیک فروشگاه بپردازید.'}</p>
    </div>
  </form>
</div>`,
  );
}

// ─── An order ────────────────────────────────────────────────────────────────────────────────────
const STEPS = [
  { key: 'placed', label: 'ثبت شد' },
  { key: 'accepted', label: 'فروشگاه پذیرفت' },
  { key: 'sending', label: 'پیک در راه است' },
  { key: 'delivered', label: 'تحویل شد' },
] as const;

export function orderPage(
  frame: Frame,
  data: { order: OrderView; justPaid: boolean; message: string | null },
): Html {
  const o = data.order;
  const done = {
    placed: true,
    accepted: Boolean(o.acceptedAt),
    sending: Boolean(o.sentAt),
    delivered: o.state === 'delivered',
  };
  const times = { placed: o.placedAt, accepted: o.acceptedAt, sending: o.sentAt, delivered: o.doneAt };
  const live = o.state === 'new' || o.state === 'accepted' || o.state === 'sending';
  const headline =
    o.state === 'unpaid'
      ? 'در انتظار پرداخت'
      : o.state === 'new'
        ? `منتظر تأیید ${o.storeName}`
        : o.state === 'accepted'
          ? o.minutes
            ? `حدود ${fa(o.minutes)} دقیقه تا رسیدن`
            : 'فروشگاه در حال آماده کردن سفارش است'
          : o.state === 'sending'
            ? 'پیک در راه است'
            : MARKET_ORDER_STATUS[o.state];
  return page(
    { ...frame, focused: true },
    {
      title: `سفارش ${fa(o.number)} از ${o.storeName}`,
      description: 'پیگیری سفارش',
      noindex: true,
      refresh: live ? 20 : undefined,
    },
    h`<div class="wrap narrow">
  ${data.message ? notice('good', data.message) : ''}
  ${data.justPaid && !o.payment.paid ? notice('bad', 'پرداخت انجام نشد. اگر مبلغی از حساب شما کم شده، تا ۷۲ ساعت به همان کارت برمی‌گردد.') : ''}
  <section class="order-head panel">
    <p class="muted">سفارش ${fa(o.number)} از <a href="/s/${o.storeSlug}">${o.storeName}</a></p>
    <h1>${headline}</h1>
    ${
      o.state === 'rejected' || o.state === 'cancelled'
        ? h`<p>${o.reason ?? ''}${o.payment.paid ? '، مبلغ پرداخت‌شده را فروشگاه به کارت شما برمی‌گرداند.' : ''}</p>`
        : ''
    }
    ${
      o.state !== 'rejected' && o.state !== 'cancelled' && o.state !== 'unpaid'
        ? h`<ol class="track">${STEPS.map(
            (st) =>
              h`<li class="${done[st.key] ? 'is-done' : ''}"><span class="dot">${done[st.key] ? icon('check') : ''}</span><span>${st.label}</span>${times[st.key] ? h`<time datetime="${times[st.key]}">${clockOf(times[st.key]!)}</time>` : ''}</li>`,
          )}</ol>`
        : ''
    }
    <div class="actions">
      ${o.payable ? h`<form method="post" action="/orders/${o.id}/pay"><button class="btn btn-big">پرداخت ${tomanNumber(o.total)} تومان</button></form>` : ''}
      ${o.state === 'new' || o.state === 'unpaid' ? h`<form method="post" action="/orders/${o.id}/cancel"><button class="btn btn-quiet">لغو سفارش</button></form>` : ''}
      ${o.storePhone ? h`<a class="btn btn-quiet" href="tel:${o.storePhone}">${icon('phone')}تماس با فروشگاه</a>` : ''}
      ${o.state === 'delivered' || o.state === 'rejected' || o.state === 'cancelled' ? h`<form method="post" action="/orders/${o.id}/again"><button class="btn btn-quiet">سفارش دوباره همین سبد</button></form>` : ''}
    </div>
  </section>
  ${
    o.state === 'delivered' && o.rating === null
      ? h`<form class="panel rate" method="post" action="/orders/${o.id}/rate">
    <h2 class="panel-title">از ${o.storeName} راضی بودید؟</h2>
    <fieldset class="stars-input"><legend class="sr">امتیاز</legend>
      ${[5, 4, 3, 2, 1].map((n) => h`<input type="radio" id="r${n}" name="rating" value="${n}" ${n === 5 ? raw('required') : ''}><label for="r${n}" title="${fa(n)} از ۵">★</label>`)}
    </fieldset>
    ${field({ name: 'review', label: 'نظر شما (اختیاری)', textarea: true })}
    <button class="btn">ثبت نظر</button>
  </form>`
      : o.rating
        ? h`<p class="panel">امتیاز شما: <span class="stars">${'★'.repeat(o.rating)}<span>${'★'.repeat(5 - o.rating)}</span></span></p>`
        : ''
  }
  <section class="panel">
    <h2 class="panel-title">اقلام</h2>
    <ul class="mini-lines">${o.items.map((l) => h`<li><span>${l.name}</span><span class="muted">${qtyText(l.qty, l.unit)}</span><span>${money(l.total)}</span></li>`)}</ul>
    <dl class="sum">
      <dt>جمع کالاها</dt><dd>${money(o.subtotal)}</dd>
      ${o.discount ? h`<dt>تخفیف${o.coupon ? ` (${o.coupon})` : ''}</dt><dd class="good">− ${money(o.discount)}</dd>` : ''}
      <dt>هزینه ارسال</dt><dd>${o.deliveryFee ? money(o.deliveryFee) : 'رایگان'}</dd>
      <dt class="sum-total">مبلغ کل</dt><dd class="sum-total">${money(o.total)}</dd>
      <dt>پرداخت</dt><dd>${PAY_METHODS[o.payment.method]}${o.payment.paid ? h`، پرداخت شد${o.payment.refId ? h` (پیگیری ${fa(o.payment.refId)})` : ''}` : ''}</dd>
    </dl>
  </section>
  <section class="panel">
    <h2 class="panel-title">ارسال به</h2>
    <p>${o.customer.name}، ${o.address.area}، ${o.address.line}${o.address.plaque ? `، پلاک ${o.address.plaque}` : ''}${o.address.unit ? `، واحد ${o.address.unit}` : ''}</p>
    ${o.address.note ? h`<p class="muted">${o.address.note}</p>` : ''}
    <p class="muted">ثبت: ${dateTime(o.placedAt)}</p>
  </section>
</div>`,
  );
}

const clockOf = (iso: string) =>
  new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso),
  );

// ─── Login and account ───────────────────────────────────────────────────────────────────────────
export function loginPage(
  frame: Frame,
  data: { step: 'phone' | 'code'; phone: string; next: string; error: string | null; sent?: boolean },
): Html {
  return page(
    { ...frame, focused: true },
    { title: 'ورود', description: `ورود به ${frame.market} با شماره موبایل`, noindex: true },
    h`<div class="wrap narrow login">
  <h1 class="page-title">${data.step === 'phone' ? 'ورود با شماره موبایل' : 'کد پیامک‌شده را بنویسید'}</h1>
  ${data.error ? notice('bad', data.error) : ''}
  ${
    data.step === 'phone'
      ? h`<form class="panel" method="post" action="/login/code">
    <input type="hidden" name="next" value="${data.next}">
    ${field({ name: 'phone', label: 'شماره موبایل', value: data.phone, type: 'tel', hint: 'کد ورود برایتان پیامک می‌شود.', attrs: raw('inputmode="numeric" autocomplete="tel" dir="ltr" placeholder="09121234567" required autofocus') })}
    <button class="btn btn-big">دریافت کد</button>
  </form>`
      : h`<form class="panel" method="post" action="/login/verify">
    <input type="hidden" name="next" value="${data.next}">
    <input type="hidden" name="phone" value="${data.phone}">
    ${data.sent ? notice('info', h`کد به <bdi dir="ltr">${fa(data.phone)}</bdi> فرستاده شد.`) : ''}
    ${field({ name: 'code', label: 'کد ورود', type: 'text', attrs: raw('inputmode="numeric" autocomplete="one-time-code" dir="ltr" maxlength="5" pattern="[0-9۰-۹]*" required autofocus') })}
    <button class="btn btn-big">ورود</button>
    <p class="muted"><a href="/login?next=${encodeURIComponent(data.next)}">شماره را عوض کنید</a> یا یک دقیقه بعد کد تازه بگیرید.</p>
  </form>`
  }
</div>`,
  );
}

export function accountPage(
  frame: Frame,
  data: {
    customer: { name: string; phone: string };
    orders: OrderView[];
    addresses: { id: number; title: string; area: string; line: string; city: string }[];
  },
): Html {
  return page(
    frame,
    { title: 'سفارش‌های من', description: 'سفارش‌ها و نشانی‌ها', noindex: true },
    h`<div class="wrap narrow">
  <h1 class="page-title">${data.customer.name || 'حساب من'}</h1>
  <p class="muted" dir="ltr">${fa(data.customer.phone)}</p>
  <section class="block">
    <h2 class="block-title">سفارش‌ها</h2>
    ${
      data.orders.length
        ? h`<ul class="orders">${data.orders.map(
            (o) => h`<li><a href="/orders/${o.id}">
        <span><b>${o.storeName}</b><span class="muted">سفارش ${fa(o.number)}، ${dateTime(o.placedAt)}</span></span>
        <span class="state state-${o.state}">${o.state === 'unpaid' ? 'پرداخت نشده' : MARKET_ORDER_STATUS[o.state]}</span>
        <span>${money(o.total)}</span>
      </a></li>`,
          )}</ul>`
        : h`<div class="empty"><p>هنوز سفارشی نداده‌اید.</p><a class="btn" href="/">دیدن فروشگاه‌ها</a></div>`
    }
  </section>
  ${
    data.addresses.length
      ? h`<section class="block"><h2 class="block-title">نشانی‌ها</h2><ul class="addresses">${data.addresses.map(
          (
            a,
          ) => h`<li><span><b>${a.title || a.area}</b><span class="muted">${a.city}، ${a.area}، ${a.line}</span></span>
        <form method="post" action="/account/addresses/${a.id}/delete"><button class="btn btn-quiet btn-sm" aria-label="حذف نشانی ${a.title || a.area}">حذف</button></form></li>`,
        )}</ul></section>`
      : ''
  }
  <form method="post" action="/logout"><button class="btn btn-quiet">خروج از حساب</button></form>
</div>`,
  );
}

// ─── For store owners, errors ────────────────────────────────────────────────────────────────────
export function sellPage(frame: Frame): Html {
  return page(
    frame,
    {
      title: `فروش آنلاین برای سوپرمارکت‌ها در ${frame.market}`,
      description:
        'سوپرمارکت خود را آنلاین کنید: کالاها را از نرم‌افزار فروشگاه منتشر کنید و سفارش‌های محله را بگیرید.',
      canonical: '/sell',
    },
    h`<div class="wrap narrow prose">
  <h1 class="page-title">سوپرمارکت‌تان را آنلاین کنید</h1>
  <p>${frame.market} ویترین آنلاین سوپرمارکت‌های محله است. شما کالا و قیمت را از همان نرم‌افزار صندوق و انبار فروشگاه منتشر می‌کنید؛ مشتری سفارش می‌دهد؛ سفارش روی صفحه فروشگاه شما با صدا اعلام می‌شود؛ شما آماده می‌کنید و با پیک خودتان می‌فرستید.</p>
  <ol class="steps">
    <li><b>نرم‌افزار فروشگاه را نصب کنید.</b> صندوق فروش و حسابداری سوپرمارکت را از سایت آن بگیرید: <a href="${STORE_APP_SITE}">دانلود و راهنمای نصب</a>.</li>
    <li><b>کد اتصال بگیرید.</b> با ${frame.market} تماس بگیرید؛ فروشگاه شما ثبت می‌شود و یک کد ده‌رقمی می‌گیرید.</li>
    <li><b>وصل شوید.</b> در نرم‌افزار فروشگاه، بخش «فروشگاه اینترنتی»، کد را وارد کنید.</li>
    <li><b>منتشر کنید.</b> گروه‌ها یا کالاهایی را که می‌خواهید آنلاین بفروشید انتخاب کنید، محله‌های ارسال و هزینه هر کدام را بنویسید.</li>
    <li><b>سفارش بگیرید.</b> قیمت و موجودی خودبه‌خود به‌روز می‌ماند؛ هر سفارش تحویل‌شده فاکتور فروش و دریافت آن را در حساب‌های شما ثبت می‌کند.</li>
  </ol>
  <p><a class="btn" href="${STORE_APP_SITE}">دانلود نرم‌افزار فروشگاه</a></p>
  <p>پرداخت اینترنتی از درگاه شاپرکی خود شما انجام می‌شود و پول مستقیم به حساب فروشگاه می‌رود؛ ${frame.market} پولی نگه نمی‌دارد.</p>
</div>`,
  );
}

export function errorPage(frame: Frame, status: number, message: string): Html {
  return page(
    frame,
    { title: status === 404 ? 'پیدا نشد' : 'خطا', description: message, noindex: true },
    h`<div class="wrap narrow empty">
  <h1 class="page-title">${status === 404 ? 'این صفحه پیدا نشد' : 'کار انجام نشد'}</h1>
  <p>${message}</p>
  <a class="btn" href="/">صفحه اول</a>
</div>`,
  );
}

/** The simulator's pay page (training and tests): stands in for a bank's page. */
export function simulatorPage(
  frame: Frame,
  data: { authority: string; amount: number; description: string },
): Html {
  return page(
    { ...frame, focused: true },
    { title: 'درگاه آزمایشی', description: 'درگاه پرداخت آزمایشی', noindex: true },
    h`<div class="wrap narrow">
  <section class="panel sim">
    <p class="chip">درگاه آزمایشی؛ پولی جابه‌جا نمی‌شود</p>
    <h1>${money(data.amount)}</h1>
    <p>${data.description}</p>
    <form method="post" action="/pay/sim/${data.authority}" class="actions">
      <button class="btn btn-big" name="pay" value="1">پرداخت</button>
      <button class="btn btn-quiet" name="pay" value="0">انصراف</button>
    </form>
  </section>
</div>`,
  );
}

/**
 * فاکتور آنلاین: a sale's receipt as the buyer opens it from the store's link or SMS. Never indexed;
 * prints as the paper would, and leads to the store's online shop when it sells here.
 */
export function receiptPage(
  frame: Frame,
  data: {
    doc: Omit<MarketReceipt, 'sms'>;
    store: { slug: string; name: string; logo: string | null } | null;
    until: Date;
  },
): Html {
  const d = data.doc;
  const s = d.store;
  const when = new Date(d.at);
  const date = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(when);
  const time = new Intl.DateTimeFormat('fa-IR', {
    timeZone: 'Asia/Tehran',
    hour: '2-digit',
    minute: '2-digit',
  }).format(when);
  const until = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(data.until);
  const sign = d.kind === 'return' ? '−' : '';
  return page(
    { ...frame, focused: true, basket: null },
    { title: `${d.title} ${s.name}`, description: `${d.title} خرید از ${s.name}`, noindex: true },
    h`<div class="wrap narrow receipt-page">
  <div class="receipt-paper"><article class="receipt" aria-labelledby="receipt-title">
    <header class="receipt-head">
      ${data.store?.logo ? h`<img class="receipt-logo" src="/photos/${data.store.logo}" alt="" width="56" height="56">` : h`<span class="receipt-logo logo-letter ${tileOf(s.name)}" aria-hidden="true">${[...s.name.trim()][0] ?? ''}</span>`}
      <div>
        <p class="receipt-store">${s.name}</p>
        <h1 id="receipt-title">${d.kind === 'return' ? 'برگشت از فروش' : d.title}</h1>
        <p class="muted"><time datetime="${d.at}">${date}، ساعت ${time}</time></p>
      </div>
    </header>
    ${d.customer ? h`<p class="receipt-who">خریدار: <b>${d.customer}</b></p>` : ''}
    <table class="receipt-lines">
      <caption class="sr">اقلام</caption>
      <thead><tr><th scope="col">کالا</th><th scope="col">مقدار × فی</th><th scope="col">مبلغ</th></tr></thead>
      <tbody>${d.lines.map(
        (l) => h`<tr>
        <th scope="row">${l.name}${l.discount ? h`<small class="good">تخفیف ${tomanNumber(l.discount)}</small>` : ''}</th>
        <td>${qtyText(Math.abs(l.qty), l.unit)} × ${tomanNumber(l.unitPrice)}</td>
        <td>${sign}${tomanNumber(Math.abs(l.total))}</td>
      </tr>`,
      )}</tbody>
    </table>
    <dl class="sum">
      ${d.discount || d.vat ? h`<dt>جمع اقلام</dt><dd>${money(Math.abs(d.subtotal))}</dd>` : ''}
      ${d.discount ? h`<dt>تخفیف</dt><dd class="good">− ${money(d.discount)}</dd>` : ''}
      ${d.vat ? h`<dt>مالیات بر ارزش افزوده</dt><dd>${money(d.vat)}</dd>` : ''}
      <dt class="sum-total">${d.kind === 'return' ? 'مبلغ برگشتی' : 'مبلغ کل'}</dt><dd class="sum-total">${money(Math.abs(d.total))}</dd>
      ${d.payments.map((p) => h`<dt>${p.label}</dt><dd>${money(Math.abs(p.amount))}</dd>`)}
    </dl>
    ${
      d.taxId || s.economicCode || s.nationalId
        ? h`<dl class="receipt-ids">
      ${d.taxId ? h`<dt>شماره منحصربه‌فرد مالیاتی</dt><dd dir="ltr">${d.taxId}</dd>` : ''}
      ${s.economicCode ? h`<dt>کد اقتصادی فروشنده</dt><dd>${fa(s.economicCode)}</dd>` : ''}
      ${s.nationalId ? h`<dt>شناسه ملی</dt><dd>${fa(s.nationalId)}</dd>` : ''}
    </dl>`
        : ''
    }
    <footer class="receipt-foot">
      ${d.note ? h`<p>${d.note}</p>` : ''}
      ${s.address ? h`<p class="muted">${s.address}</p>` : ''}
      ${s.phone ? h`<p class="muted">تلفن: <a href="tel:${s.phone}">${fa(s.phone)}</a></p>` : ''}
    </footer>
  </article></div>
  <div class="actions receipt-actions">
    <button class="btn" type="button" data-print hidden>${icon('print')}چاپ یا ذخیره PDF</button>
    <button class="btn btn-quiet" type="button" data-share hidden>${icon('share')}فرستادن</button>
    ${data.store ? h`<a class="btn btn-quiet" href="/s/${data.store.slug}">${icon('basket')}خرید اینترنتی از ${data.store.name}</a>` : ''}
  </div>
  <p class="muted receipt-note">این فاکتور را ${s.name} برای شما فرستاده است و تا ${until} در همین نشانی می‌ماند. نشانی را فقط به کسی بدهید که باید آن را ببیند.</p>
</div>`,
  );
}
