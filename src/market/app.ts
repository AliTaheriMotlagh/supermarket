/**
 * The marketplace's HTTP face: the customer site (HTML), the operator's pages, the pay pages, and
 * the API stores' servers call (`/api/store/v1`). Routes adapt HTTP to `Market` and nothing more.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Context, Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { ZodError } from 'zod';
import { MARKET_PROTOCOL } from '#contracts/market.ts';
import { simulator } from '#gateway/drivers.ts';
import { AppError, toErrorResponse } from '#platform/errors.ts';
import type { Cart, Market } from './market.ts';
import { adminLoginPage, adminPage } from './web/admin.ts';
import { BRAND_MARK, type Frame, type Html } from './web/html.ts';
import {
  accountPage,
  basketBar,
  type CheckoutForm,
  cartPage,
  checkoutPage,
  control,
  errorPage,
  homePage,
  loginPage,
  orderPage,
  productPage,
  receiptPage,
  searchPage,
  sellPage,
  simulatorPage,
  storePage,
} from './web/pages.ts';

const SESSION = 'msid';
const OPERATOR = 'mop';

type Asset = { body: Buffer; type: string; hash: string };
const asset = (file: string, type: string): Asset => {
  const body = readFileSync(file);
  return { body, type, hash: createHash('sha256').update(body).digest('hex').slice(0, 10) };
};

function loadAssets() {
  const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
  const font = fileURLToPath(
    import.meta.resolve('@fontsource-variable/vazirmatn/files/vazirmatn-arabic-wght-normal.woff2'),
  );
  return {
    'market.css': asset(here('./web/assets/market.css'), 'text/css; charset=utf-8'),
    'market.js': asset(here('./web/assets/market.js'), 'text/javascript; charset=utf-8'),
    'vazirmatn.woff2': asset(font, 'font/woff2'),
    // Made by scripts/og-images.ts: the picture of a shared link, and the home-screen icon.
    'og.jpg': asset(here('./web/assets/og.jpg'), 'image/jpeg'),
    'apple-touch-icon.png': asset(here('./web/assets/apple-touch-icon.png'), 'image/png'),
  } as Record<string, Asset>;
}

/** The visitor's address on a direct connection (Node's socket); none in tests. */
const remoteAddress = (c: Context): string | undefined =>
  (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket
    ?.remoteAddress;

/** A path inside this site to go back to after login; anything else goes home (no open redirect). */
const safeNext = (next: string | undefined) =>
  next?.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/';

export type MarketAppOptions = {
  /** Cookies only over HTTPS (a real deployment). */
  secureCookies?: boolean;
  log?: (message: string, error?: unknown) => void;
  /** Login and operator attempts one address may make in ten minutes (default 10). */
  attempts?: number;
  /** Behind a reverse proxy: take the visitor's address from X-Forwarded-For / X-Real-IP. */
  trustProxy?: boolean;
};

export function createMarketApp(market: Market, opts: MarketAppOptions = {}) {
  const assets = loadAssets();
  const assetUrl = (name: string) => `/assets/${name}?v=${assets[name]!.hash}`;
  const app = new Hono();
  const cookie = (c: Context, name: string, value: string, days: number) =>
    setCookie(c, name, value, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: opts.secureCookies ?? market.base.startsWith('https:'),
      path: '/',
      maxAge: days * 86400,
    });

  // ─── Plumbing ──────────────────────────────────────────────────────────────────────────────
  // A receipt's address is its secret: no other site learns it as a referrer. Registered before
  // secureHeaders, so this runs after it and has the last word.
  app.use('/r/*', async (c, next) => {
    await next();
    c.res.headers.set('referrer-policy', 'no-referrer');
  });
  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        styleSrc: ["'self'"],
        scriptSrc: ["'self'"],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        objectSrc: ["'none'"],
      },
      crossOriginEmbedderPolicy: false,
      referrerPolicy: 'strict-origin-when-cross-origin',
    }),
  );
  // Forms post only from this site; the stores' API (JSON with a key, from a server) is not a form.
  app.use('*', async (c, next) => (c.req.path.startsWith('/api/') ? next() : csrf()(c, next)));

  const frameOf = async (c: Context, extra: Partial<Frame> = {}, cart?: Cart | null): Promise<Frame> => {
    const raw = getCookie(c, SESSION);
    const customer = await market.customerOf(raw);
    let basket: Frame['basket'] = null;
    if (cart !== undefined)
      basket = cart?.count ? { count: cart.count, href: `/cart/${cart.store.id}` } : null;
    else if (raw) {
      const all = await market.carts(raw);
      if (all.length)
        basket = { count: all[0]!.count, href: all.length > 1 ? '/cart' : `/cart/${all[0]!.store.id}` };
    }
    return {
      market: market.name,
      base: market.base,
      assets: { css: assetUrl('market.css'), js: assetUrl('market.js'), font: assetUrl('vazirmatn.woff2') },
      customer: customer ? customer.name.split(' ')[0] || 'حساب من' : null,
      basket,
      ...extra,
    };
  };

  const html = (c: Context, body: Html, status = 200) => {
    c.header('cache-control', 'no-cache');
    return c.html(body.value, status as 200);
  };

  /** The browser's session, made on first need (a cart, a login). */
  const sessionOf = async (c: Context): Promise<string> => {
    const existing = getCookie(c, SESSION);
    if (existing && (await market.sessionExists(existing))) return existing;
    const fresh = await market.newSession();
    cookie(c, SESSION, fresh, 60);
    return fresh;
  };

  const customerOrLogin = async (c: Context) => {
    const customer = await market.customerOf(getCookie(c, SESSION));
    if (!customer) {
      const next = c.req.path + (new URL(c.req.url).search || '');
      return { customer: null, redirect: c.redirect(`/login?next=${encodeURIComponent(next)}`, 303) };
    }
    return { customer, redirect: null };
  };

  const form = async (c: Context) => {
    const body = await c.req.parseBody();
    const get = (k: string) => (typeof body[k] === 'string' ? (body[k] as string) : '');
    return get;
  };

  // ─── Static ────────────────────────────────────────────────────────────────────────────────
  app.get('/assets/:name', (c) => {
    const a = assets[c.req.param('name')];
    if (!a) return c.notFound();
    const fresh = c.req.query('v') === a.hash;
    return c.body(new Uint8Array(a.body), 200, {
      'content-type': a.type,
      'cache-control': fresh ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
    });
  });
  // At fixed addresses, which messengers and phones ask for without a version.
  for (const name of ['og.jpg', 'apple-touch-icon.png']) {
    const a = assets[name]!;
    app.get(`/${name}`, (c) =>
      c.body(new Uint8Array(a.body), 200, {
        'content-type': a.type,
        'cache-control': 'public, max-age=86400',
      }),
    );
  }
  app.get('/icon.svg', (c) =>
    c.body(
      BRAND_MARK.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" style="color:#0b7a75" '),
      200,
      { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' },
    ),
  );
  app.get('/manifest.webmanifest', (c) =>
    c.json({
      name: market.name,
      short_name: market.name,
      lang: 'fa',
      dir: 'rtl',
      start_url: '/',
      display: 'standalone',
      background_color: '#f4f6f3',
      theme_color: '#0b7a75',
      icons: [
        { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        { src: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
      ],
    }),
  );
  app.get('/robots.txt', (c) =>
    c.text(
      [
        'User-agent: *',
        'Disallow: /cart',
        'Disallow: /checkout',
        'Disallow: /orders',
        'Disallow: /account',
        'Disallow: /login',
        'Disallow: /admin',
        'Disallow: /pay',
        'Disallow: /api',
        'Disallow: /r/',
        'Disallow: /search',
        `Sitemap: ${market.base}/sitemap.xml`,
        '',
      ].join('\n'),
    ),
  );
  app.get('/sitemap.xml', async (c) => {
    const urls = await market.sitemap();
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>${esc(market.base)}/</loc></url>
<url><loc>${esc(market.base)}/sell</loc></url>
${(await market.cities()).map((city) => `<url><loc>${esc(`${market.base}/c/${encodeURIComponent(city)}`)}</loc></url>`).join('\n')}
${urls.map((u) => `<url><loc>${esc(market.base + u.path)}</loc><lastmod>${u.updated.toISOString().slice(0, 10)}</lastmod></url>`).join('\n')}
</urlset>`;
    return c.body(body, 200, {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    });
  });
  app.get('/photos/:hash', async (c) => {
    const p = await market.photo(c.req.param('hash'));
    if (!p) return c.notFound();
    return c.body(new Uint8Array(p.bytes), 200, {
      'content-type': p.mime,
      'cache-control': 'public, max-age=31536000, immutable',
    });
  });
  app.get('/healthz', (c) => c.json({ ok: true, protocol: MARKET_PROTOCOL }));

  // ─── Browsing ──────────────────────────────────────────────────────────────────────────────
  const home = async (c: Context, city: string | null) => {
    const area = c.req.query('area') || null;
    const [cities, stores] = await Promise.all([
      market.cities(),
      market.storeCards(city ? { city, area: area ?? undefined } : {}),
    ]);
    if (city && !cities.includes(city))
      return html(c, errorPage(await frameOf(c), 404, 'در این شهر هنوز فروشگاهی نداریم.'), 404);
    const areas = city
      ? [...new Set((await market.storeCards({ city })).flatMap((s) => s.areas.map((a) => a.name)))].sort(
          (a, b) => a.localeCompare(b, 'fa'),
        )
      : [];
    return html(
      c,
      homePage(await frameOf(c, { city: city ?? undefined }), { cities, city, area, areas, stores }),
    );
  };
  app.get('/', (c) => home(c, null));
  app.get('/c/:city', (c) => home(c, decodeURIComponent(c.req.param('city'))));
  app.get('/where', (c) => {
    const city = c.req.query('city');
    if (!city) return c.redirect('/', 303);
    const area = c.req.query('area');
    return c.redirect(
      `/c/${encodeURIComponent(city)}${area ? `?area=${encodeURIComponent(area)}` : ''}`,
      303,
    );
  });

  const inCartOf = (cart: Cart | null) => new Map((cart?.lines ?? []).map((l) => [l.ref, l.qty]));
  const cartIfAny = async (c: Context, storeId: number) => {
    const raw = getCookie(c, SESSION);
    return raw && (await market.sessionExists(raw)) ? market.cart(raw, storeId) : null;
  };

  app.get('/s/:slug', async (c) => {
    const store = await market.store(c.req.param('slug'));
    const category = c.req.query('c') || null;
    const search = c.req.query('q')?.trim() || null;
    const offers = c.req.query('offers') === '1';
    const pageNo = Math.max(1, Number(c.req.query('page')) || 1);
    const [categories, list, cart, reviews] = await Promise.all([
      market.categories(store.id),
      market.products(store.id, {
        category: category ?? undefined,
        search: search ?? undefined,
        offers,
        page: pageNo,
      }),
      cartIfAny(c, store.id),
      market.reviews(store.id),
    ]);
    return html(
      c,
      storePage(await frameOf(c, {}, cart), {
        store,
        categories,
        products: list.rows,
        total: list.total,
        page: pageNo,
        pageSize: 60,
        category,
        search,
        offers,
        inCart: inCartOf(cart),
        cart,
        reviews,
      }),
    );
  });

  app.get('/s/:slug/p/:ref', async (c) => {
    const store = await market.store(c.req.param('slug'));
    const product = await market.product(store.id, decodeURIComponent(c.req.param('ref')));
    const cart = await cartIfAny(c, store.id);
    const related = (
      await market.products(store.id, { category: product.category ?? undefined, pageSize: 13 })
    ).rows
      .filter((p) => p.ref !== product.ref && p.stock > 0)
      .slice(0, 12);
    const inCart = inCartOf(cart);
    return html(
      c,
      productPage(await frameOf(c, {}, cart), {
        store,
        product,
        qty: inCart.get(product.ref) ?? 0,
        cart,
        related,
        inCart,
      }),
    );
  });

  app.get('/search', async (c) => {
    const q = c.req.query('q')?.trim() ?? '';
    const city = c.req.query('city') || null;
    const results = q ? await market.search(q, city ?? undefined) : [];
    return html(c, searchPage(await frameOf(c), { q, city, results }));
  });

  app.get('/sell', async (c) => html(c, sellPage(await frameOf(c))));

  // فاکتور آنلاین. The address is the secret: kept out of referrers, shared caches and indexes.
  app.get('/r/:token', async (c) => {
    c.header('x-robots-tag', 'noindex, nofollow');
    const r = await market.receipt(c.req.param('token'));
    const out = r
      ? html(c, receiptPage(await frameOf(c), r))
      : html(
          c,
          errorPage(
            await frameOf(c),
            404,
            'این فاکتور پیدا نشد یا مدت نگهداری‌اش گذشته است. از فروشگاه بخواهید دوباره بفرستد.',
          ),
          404,
        );
    out.headers.set('cache-control', 'private, no-store');
    return out;
  });

  // ─── Cart ──────────────────────────────────────────────────────────────────────────────────
  app.post('/cart', async (c) => {
    const get = await form(c);
    const session = await sessionOf(c);
    const storeId = Number(get('store'));
    const ref = get('ref');
    const back = safeNext(get('back'));
    if (!Number.isSafeInteger(storeId) || storeId <= 0 || !ref)
      throw new AppError('VALIDATION', 'درخواست نامعتبر است');
    const delta = get('delta') === '-1' ? -1 : 1;
    const cart = await market.add(session, storeId, ref, delta);
    if (c.req.header('accept')?.includes('application/json')) {
      const product = await market.product(storeId, ref);
      const qty = cart.lines.find((l) => l.ref === ref)?.qty ?? 0;
      return c.json({
        control: control(storeId, product, qty, back).value,
        basket: basketBar(cart).value,
        count: cart.count.toLocaleString('fa-IR'),
      });
    }
    return c.redirect(back, 303);
  });

  app.get('/cart', async (c) => {
    const raw = getCookie(c, SESSION);
    const all = raw && (await market.sessionExists(raw)) ? await market.carts(raw) : [];
    if (all.length === 1) return c.redirect(`/cart/${all[0]!.store.id}`, 303);
    if (all.length > 1) {
      const [first, ...others] = all;
      const cart = await market.cart(raw!, first!.store.id);
      return html(c, cartPage(await frameOf(c, {}, cart), { cart, others }));
    }
    return html(c, errorPage(await frameOf(c), 200, 'سبد خرید شما خالی است. از یکی از فروشگاه‌ها شروع کنید.'));
  });

  app.get('/cart/:storeId', async (c) => {
    const session = await sessionOf(c);
    const storeId = Number(c.req.param('storeId'));
    const cart = await market.cart(session, storeId);
    const others = (await market.carts(session)).filter((x) => x.store.id !== storeId);
    return html(c, cartPage(await frameOf(c, {}, cart), { cart, others }));
  });

  // ─── Checkout ──────────────────────────────────────────────────────────────────────────────
  const checkout = async (c: Context, storeId: number, posted: ((k: string) => string) | null) => {
    const { customer, redirect } = await customerOrLogin(c);
    if (!customer) return redirect!;
    const session = getCookie(c, SESSION)!;
    const saved = await market.addresses(customer.id);
    const initial: CheckoutForm = {
      name: customer.name,
      addressId: saved[0] ? String(saved[0].id) : 'new',
      area: '',
      line: '',
      plaque: '',
      unit: '',
      note: '',
      payMethod: 'online',
      coupon: '',
      orderNote: '',
    };
    const f: CheckoutForm = posted
      ? {
          name: posted('name'),
          addressId: posted('addressId') || 'new',
          area: posted('area'),
          line: posted('line'),
          plaque: posted('plaque'),
          unit: posted('unit'),
          note: posted('note'),
          payMethod: posted('payMethod') === 'on_delivery' ? 'on_delivery' : 'online',
          coupon: posted('coupon'),
          orderNote: posted('orderNote'),
        }
      : initial;
    const chosen = saved.find((a) => String(a.id) === f.addressId);
    const address = chosen
      ? {
          title: chosen.title,
          area: chosen.area,
          line: chosen.line,
          plaque: chosen.plaque,
          unit: chosen.unit,
          note: chosen.note,
        }
      : { title: '', area: f.area, line: f.line, plaque: f.plaque, unit: f.unit, note: f.note };
    const { cart, quote } = await market.quote(session, storeId, {
      area: address.area || undefined,
      coupon: f.coupon || undefined,
      customerId: customer.id,
    });
    if (!cart.store.payOnline) f.payMethod = 'on_delivery';
    else if (!cart.store.payOnDelivery) f.payMethod = 'online';
    const errors: Record<string, string> = {};
    let error: string | null = null;
    if (posted && posted('intent') !== 'apply') {
      try {
        const placed = await market.place(session, customer.id, {
          storeId,
          name: f.name,
          address,
          payMethod: f.payMethod,
          coupon: f.coupon || undefined,
          note: f.orderNote,
          saveAddress: !chosen,
        });
        return c.redirect(placed.payUrl ?? `/orders/${placed.order.id}?placed=1`, 303);
      } catch (e) {
        if (e instanceof ZodError)
          for (const i of e.issues) {
            const key = String(i.path.at(-1) ?? '');
            errors[key === 'address' ? 'line' : key] ??= i.message;
          }
        else if (e instanceof AppError && e.status < 500) error = e.message;
        else throw e;
        if (!error && Object.keys(errors).length) error = 'چند خانه فرم را باید درست کنید';
      }
    }
    if (cart.lines.length === 0 && !error) return c.redirect(`/cart/${storeId}`, 303);
    return html(
      c,
      checkoutPage(await frameOf(c, {}, cart), { cart, quote, form: f, saved, errors, error }),
      error ? 422 : 200,
    );
  };
  app.get('/checkout/:storeId', (c) => checkout(c, Number(c.req.param('storeId')), null));
  app.post('/checkout/:storeId', async (c) => checkout(c, Number(c.req.param('storeId')), await form(c)));

  // ─── Orders ────────────────────────────────────────────────────────────────────────────────
  app.get('/orders/:id', async (c) => {
    const { customer, redirect } = await customerOrLogin(c);
    if (!customer) return redirect!;
    const order = await market.order(c.req.param('id'), customer.id);
    const message =
      c.req.query('placed') === '1'
        ? `سفارش ثبت شد و برای ${order.storeName} فرستاده شد.`
        : c.req.query('paid') === '1' && !order.payable
          ? `پرداخت انجام شد و سفارش برای ${order.storeName} فرستاده شد.`
          : c.req.query('rated') === '1'
            ? 'ممنون از نظرتان.'
            : null;
    return html(c, orderPage(await frameOf(c), { order, justPaid: c.req.query('paid') === '1', message }));
  });
  const orderAction =
    (fn: (customerId: number, id: string, get: (k: string) => string) => Promise<string>) =>
    async (c: Context) => {
      const { customer, redirect } = await customerOrLogin(c);
      if (!customer) return redirect!;
      return c.redirect(await fn(customer.id, c.req.param('id')!, await form(c)), 303);
    };
  app.post(
    '/orders/:id/cancel',
    orderAction(async (cid, id) => {
      await market.cancel(cid, id);
      return `/orders/${id}`;
    }),
  );
  app.post(
    '/orders/:id/pay',
    orderAction((cid, id) => market.payAgain(cid, id)),
  );
  app.post(
    '/orders/:id/rate',
    orderAction(async (cid, id, get) => {
      await market.rate(cid, id, Number(get('rating')), get('review'));
      return `/orders/${id}?rated=1`;
    }),
  );
  app.post('/orders/:id/again', async (c) => {
    const { customer, redirect } = await customerOrLogin(c);
    if (!customer) return redirect!;
    const order = await market.order(c.req.param('id'), customer.id);
    const session = await sessionOf(c);
    const store = await market.store(order.storeSlug);
    for (const item of order.items)
      await market.setQty(session, store.id, item.ref, item.qty).catch(() => undefined);
    return c.redirect(`/cart/${store.id}`, 303);
  });

  // ─── Login ─────────────────────────────────────────────────────────────────────────────────
  const tries = new Map<string, number[]>();
  const limited = (c: Context) => {
    const forwarded = opts.trustProxy
      ? (c.req.header('x-real-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim())
      : undefined;
    const ip = forwarded ?? remoteAddress(c) ?? 'unknown';
    const at = Date.now();
    const recent = (tries.get(ip) ?? []).filter((t) => at - t < 10 * 60_000);
    recent.push(at);
    tries.set(ip, recent);
    if (tries.size > 10_000) tries.clear();
    return recent.length > (opts.attempts ?? 10);
  };
  app.get('/login', async (c) =>
    html(
      c,
      loginPage(await frameOf(c), {
        step: 'phone',
        phone: '',
        next: safeNext(c.req.query('next')),
        error: null,
      }),
    ),
  );
  app.post('/login/code', async (c) => {
    const get = await form(c);
    const next = safeNext(get('next'));
    await sessionOf(c);
    try {
      if (limited(c))
        throw new AppError('RULE', 'درخواست‌های زیادی از این دستگاه آمده؛ چند دقیقه بعد امتحان کنید');
      const phone = await market.sendCode(get('phone'));
      return html(c, loginPage(await frameOf(c), { step: 'code', phone, next, error: null, sent: true }));
    } catch (e) {
      if (!(e instanceof AppError) || e.status >= 500) throw e;
      return html(
        c,
        loginPage(await frameOf(c), { step: 'phone', phone: get('phone'), next, error: e.message }),
        422,
      );
    }
  });
  app.post('/login/verify', async (c) => {
    const get = await form(c);
    const next = safeNext(get('next'));
    const session = await sessionOf(c);
    try {
      const signed = await market.verifyCode(session, get('phone'), get('code'));
      cookie(c, SESSION, signed.token, 60);
      return c.redirect(next, 303);
    } catch (e) {
      if (!(e instanceof AppError) || e.status >= 500) throw e;
      return html(
        c,
        loginPage(await frameOf(c), { step: 'code', phone: get('phone'), next, error: e.message }),
        422,
      );
    }
  });
  app.post('/logout', async (c) => {
    await market.logout(getCookie(c, SESSION));
    cookie(c, SESSION, '', 0);
    return c.redirect('/', 303);
  });
  app.get('/account', async (c) => {
    const { customer, redirect } = await customerOrLogin(c);
    if (!customer) return redirect!;
    const [orders, addresses] = await Promise.all([
      market.myOrders(customer.id),
      market.addresses(customer.id),
    ]);
    return html(c, accountPage(await frameOf(c), { customer, orders, addresses }));
  });
  app.post('/account/addresses/:id/delete', async (c) => {
    const { customer, redirect } = await customerOrLogin(c);
    if (!customer) return redirect!;
    await market.removeAddress(customer.id, Number(c.req.param('id')));
    return c.redirect('/account', 303);
  });

  // ─── Payment ───────────────────────────────────────────────────────────────────────────────
  app.get('/pay/return', async (c) => {
    const id = c.req.query('order') ?? '';
    const order = await market.paymentReturn(id, c.req.query('Authority') ?? '', c.req.query('Status') ?? '');
    return c.redirect(`/orders/${order.id}?paid=1`, 303);
  });
  app.get('/pay/sim/:authority', async (c) => {
    const p = simulator.find(c.req.param('authority'));
    if (!p) return html(c, errorPage(await frameOf(c), 404, 'این پرداخت پیدا نشد.'), 404);
    return html(
      c,
      simulatorPage(await frameOf(c), {
        authority: c.req.param('authority'),
        amount: p.amount,
        description: p.description,
      }),
    );
  });
  app.post('/pay/sim/:authority', async (c) => {
    const get = await form(c);
    const to = simulator.answer(c.req.param('authority'), get('pay') === '1');
    if (!to) return c.notFound();
    return c.redirect(to, 303);
  });

  // ─── Operator ──────────────────────────────────────────────────────────────────────────────
  const operator = async (c: Context) => market.isOperator(getCookie(c, OPERATOR));
  const admin = async (
    c: Context,
    issued: { name: string; code: string } | null = null,
    error: string | null = null,
  ) =>
    html(
      c,
      adminPage(await frameOf(c), {
        stores: await market.operatorStores(),
        orders: await market.operatorOrders(),
        issued,
        error,
      }),
    );
  app.get('/admin', async (c) =>
    (await operator(c)) ? admin(c) : html(c, adminLoginPage(await frameOf(c), null)),
  );
  app.post('/admin/login', async (c) => {
    const get = await form(c);
    if (limited(c)) return html(c, adminLoginPage(await frameOf(c), 'تلاش‌های زیادی شده؛ چند دقیقه بعد'), 429);
    const raw = await market.operatorLogin(get('password'));
    if (!raw) return html(c, adminLoginPage(await frameOf(c), 'گذرواژه درست نیست'), 401);
    cookie(c, OPERATOR, raw, 1);
    return c.redirect('/admin', 303);
  });
  app.post('/admin/logout', async (c) => {
    await market.logout(getCookie(c, OPERATOR));
    cookie(c, OPERATOR, '', 0);
    return c.redirect('/admin', 303);
  });
  app.use('/admin/stores/*', async (c, next) => {
    if (!(await operator(c))) return c.redirect('/admin', 303);
    await next();
  });
  app.post('/admin/stores', async (c) => {
    if (!(await operator(c))) return c.redirect('/admin', 303);
    const get = await form(c);
    try {
      const { code } = await market.registerStore({ name: get('name'), city: get('city') });
      return admin(c, { name: get('name'), code });
    } catch (e) {
      if (e instanceof ZodError) return admin(c, null, e.issues[0]?.message ?? 'داده نامعتبر است');
      throw e;
    }
  });
  app.post('/admin/stores/:id/code', async (c) => {
    const id = Number(c.req.param('id'));
    const code = await market.newConnectCode(id);
    const store = (await market.operatorStores()).find((s) => s.id === id);
    return admin(c, { name: store?.name ?? '', code });
  });
  app.post('/admin/stores/:id/status', async (c) => {
    const get = await form(c);
    await market.setStoreStatus(
      Number(c.req.param('id')),
      get('status') === 'suspended' ? 'suspended' : 'active',
    );
    return c.redirect('/admin', 303);
  });
  app.post('/admin/stores/:id/feature', async (c) => {
    const get = await form(c);
    await market.setFeatured(Number(c.req.param('id')), get('on') === '1');
    return c.redirect('/admin', 303);
  });

  // ─── The stores' API ───────────────────────────────────────────────────────────────────────
  const api = new Hono<{ Variables: { store: Awaited<ReturnType<Market['storeOfKey']>> } }>();
  api.post('/connect', async (c) => c.json(await market.connect(await c.req.json())));
  api.use('*', async (c, next) => {
    if (c.req.path.endsWith('/connect')) return next();
    const key = c.req.header('authorization')?.match(/^Bearer (.+)$/)?.[1];
    c.set('store', await market.storeOfKey(key));
    await next();
  });
  api.get('/me', async (c) => {
    const s = c.get('store');
    return c.json({
      storeId: s.id,
      slug: s.slug,
      url: `${market.base}/s/${s.slug}`,
      status: s.status,
      protocol: MARKET_PROTOCOL,
    });
  });
  api.put('/profile', async (c) => {
    await market.setProfile(c.get('store'), await c.req.json());
    return c.json({ ok: true });
  });
  api.put('/photos', async (c) =>
    c.json({ hash: await market.putPhoto(new Uint8Array(await c.req.arrayBuffer())) }),
  );
  api.get('/photos/:hash', async (c) => c.body(null, (await market.photo(c.req.param('hash'))) ? 204 : 404));
  api.post('/listings', async (c) => c.json(await market.syncListings(c.get('store'), await c.req.json())));
  api.get('/listings/refs', async (c) => c.json({ refs: await market.listingRefs(c.get('store')) }));
  api.put('/coupons', async (c) => {
    await market.setCoupons(c.get('store'), await c.req.json());
    return c.json({ ok: true });
  });
  api.get('/orders', async (c) => {
    const cursor = Math.max(0, Number(c.req.query('cursor')) || 0);
    const wait = Math.min(25, Math.max(0, Number(c.req.query('wait')) || 0));
    return c.json(await market.feed(c.get('store'), cursor, wait * 1000));
  });
  api.post('/orders/:id', async (c) =>
    c.json(await market.updateOrder(c.get('store'), c.req.param('id'), await c.req.json())),
  );
  api.put('/receipts/:token', async (c) =>
    c.json(await market.putReceipt(c.get('store'), c.req.param('token'), await c.req.json())),
  );
  api.delete('/receipts/:token', async (c) => {
    await market.removeReceipt(c.get('store'), c.req.param('token'));
    return c.json({ ok: true });
  });
  app.route('/api/store/v1', api);

  // ─── Errors ────────────────────────────────────────────────────────────────────────────────
  app.notFound(async (c) =>
    c.req.path.startsWith('/api/')
      ? c.json({ error: { code: 'NOT_FOUND', message: 'پیدا نشد' } }, 404)
      : html(c, errorPage(await frameOf(c), 404, 'نشانی را بررسی کنید یا از صفحه اول شروع کنید.'), 404),
  );
  app.onError(async (e, c) => {
    if (e instanceof HTTPException) {
      const message =
        e.status === 403 ? 'این فرم باید از همین سایت فرستاده شود' : e.message || 'درخواست نامعتبر است';
      if (c.req.path.startsWith('/api/')) return c.json({ error: { code: 'HTTP', message } }, e.status);
      return html(c, errorPage(await frameOf(c), e.status, message), e.status);
    }
    const { status, body } = toErrorResponse(e);
    if (status >= 500) opts.log?.(`${c.req.method} ${c.req.path} failed`, e);
    if (c.req.path.startsWith('/api/')) return c.json(body, status as 400);
    try {
      return html(c, errorPage(await frameOf(c), status, body.error.message), status);
    } catch {
      return c.text(body.error.message, status as 400);
    }
  });

  return app;
}
