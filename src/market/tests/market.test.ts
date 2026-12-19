import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MarketListing, MarketOrder, MarketProfile } from '#contracts/market.ts';
import { createMarketApp } from '../app.ts';
import { type MarketDatabase, openMarketDatabase } from '../db/client.ts';
import { consoleSms } from '../lib/sms.ts';
import { withinHours } from '../lib/util.ts';
import { createMarket, type Market } from '../market.ts';

const BASE = 'https://bazar.test';
const DEMO_LOGIN = { phone: '09330000001', code: '2468', name: 'مشتری آزمایشی' };
let database: MarketDatabase;
let market: Market;
let app: ReturnType<typeof createMarketApp>;
const sms = consoleSms(() => {});
let at = new Date('2026-12-16T08:00:00Z'); // Wednesday 11:30 in Tehran
const later = (minutes: number) => {
  at = new Date(at.getTime() + minutes * 60_000);
};

beforeAll(async () => {
  database = await openMarketDatabase();
  market = createMarket({
    db: database.db,
    sms,
    base: BASE,
    name: 'بازارچه',
    operatorPassword: 'operator-pass',
    clock: () => at,
    demoLogin: DEMO_LOGIN,
  });
  app = createMarketApp(market, { secureCookies: false, attempts: 1000 });
});
afterAll(() => database.close());

/** A browser: keeps cookies, sends forms from this site like a real one does. */
function browser() {
  const jar = new Map<string, string>();
  const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const keep = (res: Response) => {
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const [k, ...v] = pair!.split('=');
      const value = v.join('=');
      if (/max-age=0/i.test(line) || value === '') jar.delete(k!);
      else jar.set(k!, value);
    }
    return res;
  };
  return {
    jar,
    get: async (path: string, headers: Record<string, string> = {}) =>
      keep(await app.request(path, { headers: { cookie: cookieHeader(), ...headers } })),
    post: async (path: string, fields: Record<string, string>, headers: Record<string, string> = {}) =>
      keep(
        await app.request(path, {
          method: 'POST',
          body: new URLSearchParams(fields),
          headers: {
            cookie: cookieHeader(),
            'content-type': 'application/x-www-form-urlencoded',
            origin: 'http://localhost',
            ...headers,
          },
        }),
      ),
  };
}

/** The store's server: JSON with its key. */
function storeClient(key: string) {
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(`/api/store/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // biome-ignore lint/suspicious/noExplicitAny: test reads whatever the API answered
    return { status: res.status, body: (res.status === 204 ? null : await res.json()) as any };
  };
  return {
    call,
    feed: async (cursor: number) =>
      (await call('GET', `/orders?cursor=${cursor}`)).body as { orders: MarketOrder[]; cursor: number },
    update: (id: string, u: unknown) => call('POST', `/orders/${id}`, u),
  };
}

const profile = (over: Partial<MarketProfile> = {}): MarketProfile => ({
  name: 'سوپرمارکت نمونه',
  tagline: 'میوه تازه هر صبح',
  about: 'از سال ۱۳۷۰ در خدمت محله',
  phone: '09120000000',
  city: 'تهران',
  address: 'خیابان آزادی، پلاک ۱۲',
  open: true,
  hours: [],
  areas: [
    { name: 'آزادی', fee: 150_000, minutes: 30 },
    { name: 'صادقیه', fee: 250_000, minutes: 45 },
  ],
  minOrder: 500_000,
  freeDeliveryFrom: 5_000_000,
  payOnline: true,
  payOnDelivery: true,
  gateway: { provider: 'simulator', merchantId: '', sandbox: true },
  logo: null,
  cover: null,
  ...over,
});

const listing = (over: Partial<MarketListing> & { ref: string; name: string }): MarketListing => ({
  category: 'لبنیات',
  brand: null,
  description: null,
  unit: 'عدد',
  step: 1000,
  price: 400_000,
  listPrice: null,
  stock: 10_000,
  barcode: null,
  photo: null,
  ...over,
});

async function connectedStore(name = 'سوپرمارکت نمونه') {
  const { code } = await market.registerStore({ name, city: 'تهران' });
  const res = await app.request('/api/store/v1/connect', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  expect(res.status).toBe(200);
  const conn = (await res.json()) as { storeId: number; slug: string; key: string; url: string };
  const store = storeClient(conn.key);
  expect((await store.call('PUT', '/profile', profile({ name }))).status).toBe(200);
  expect(
    (
      await store.call('POST', '/listings', {
        upsert: [
          listing({
            ref: '1',
            name: 'شیر کم‌چرب ۱ لیتری',
            price: 450_000,
            listPrice: 520_000,
            barcode: '6260000000017',
          }),
          listing({ ref: '2', name: 'ماست موسیر', price: 600_000, stock: 2_000 }),
          listing({
            ref: '3',
            name: 'سیب قرمز',
            category: 'میوه',
            unit: 'کیلوگرم',
            step: 500,
            price: 900_000,
          }),
          listing({ ref: '4', name: 'پنیر تمام‌شده', stock: 0 }),
        ],
      })
    ).status,
  ).toBe(200);
  return { ...conn, store };
}

async function signIn(b: ReturnType<typeof browser>, phone = '09121112233') {
  await b.post('/login/code', { phone, next: '/' });
  const code = sms.last(phone)!;
  const res = await b.post('/login/verify', { phone, code, next: '/account' });
  expect(res.status).toBe(303);
  return res;
}

describe('a store joins the marketplace', () => {
  it('exchanges the one-time code for a key; the code works once', async () => {
    const { code } = await market.registerStore({ name: 'بقالی یک', city: 'کرج' });
    const connect = (c: string) =>
      app.request('/api/store/v1/connect', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: c }),
      });
    const first = await connect(code);
    expect(first.status).toBe(200);
    const conn = (await first.json()) as { key: string; url: string };
    expect(conn.key).toMatch(/^mk_/);
    expect(conn.url).toBe(`${BASE}/s/بقالی-یک`);
    const again = await connect(code);
    expect(again.status).toBe(422);
    expect(((await again.json()) as { error: { message: string } }).error.message).toContain('کد اتصال');
    // The key opens the API; a wrong key does not.
    expect((await storeClient(conn.key).call('GET', '/me')).body.slug).toBe('بقالی-یک');
    expect((await storeClient('mk_wrong').call('GET', '/me')).status).toBe(401);
  });

  it('refuses a profile that cannot take payment', async () => {
    const { store } = await connectedStore('فروشگاه پرداخت');
    const r = await store.call('PUT', '/profile', profile({ payOnline: false, payOnDelivery: false }));
    expect(r.status).toBe(422);
    expect(r.body.error.message).toContain('روش پرداخت');
  });
});

describe('pages search engines read', () => {
  it('the store page has its title, canonical address and GroceryStore data', async () => {
    const { slug } = await connectedStore('سوپر <b>آرش</b>');
    const res = await browser().get(`/s/${encodeURIComponent(slug)}`);
    expect(res.status).toBe(200);
    const page = await res.text();
    expect(page).toContain('<html lang="fa" dir="rtl">');
    expect(page).toContain('سوپر &lt;b&gt;آرش&lt;/b&gt;'); // escaped, never markup
    expect(page).not.toContain('<b>آرش</b>');
    expect(page).toContain(`<link rel="canonical" href="${BASE}/s/${slug}">`);
    expect(page).toContain('"@type":"GroceryStore"');
    expect(page).toContain('شیر کم‌چرب ۱ لیتری');
    expect(page).toContain('۱۳٪'); // the offer badge: 450,000 against 520,000
    const ld = [...page.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) =>
      JSON.parse(m[1]!),
    );
    expect(ld[0].areaServed).toEqual(['آزادی', 'صادقیه']);
  });

  it('the product page carries a Product with its price in Rial and its barcode', async () => {
    const { slug } = await connectedStore('سوپرمارکت کالا');
    const page = await (await browser().get(`/s/${encodeURIComponent(slug)}/p/1`)).text();
    const ld = [...page.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) =>
      JSON.parse(m[1]!),
    );
    const product = ld.find((x) => x['@type'] === 'Product');
    expect(product.offers).toMatchObject({
      priceCurrency: 'IRR',
      price: 450_000,
      availability: 'https://schema.org/InStock',
    });
    expect(product.gtin).toBe('6260000000017');
    expect(page).toContain('<meta property="og:type" content="product">');
  });

  it('lists stores and products in sitemap.xml and keeps private pages out of robots', async () => {
    const { slug } = await connectedStore('سوپرمارکت نقشه');
    const map = await (await app.request('/sitemap.xml')).text();
    expect(map).toContain(
      `${BASE}/s/${encodeURIComponent(slug).replace(/%[0-9A-F]{2}/g, (m) => m)}`.replace(
        encodeURIComponent(slug),
        slug,
      ),
    );
    expect(map).toContain(`/s/${slug}/p/1</loc>`);
    const robots = await (await app.request('/robots.txt')).text();
    expect(robots).toContain('Disallow: /checkout');
    expect(robots).toContain(`Sitemap: ${BASE}/sitemap.xml`);
  });

  it('search pages and checkout are not indexed; unknown pages answer 404', async () => {
    expect(await (await browser().get('/search?q=شیر')).text()).toContain('noindex');
    const missing = await browser().get('/s/no-such-store');
    expect(missing.status).toBe(404);
    expect(await missing.text()).toContain('پیدا نشد');
  });

  it('every page gives messengers a full link preview: title, description, picture and icon', async () => {
    const { slug } = await connectedStore('سوپرمارکت پیش‌نمایش');
    const meta = (page: string) => {
      const out: Record<string, string> = {};
      for (const m of page.matchAll(/<meta (?:property|name)="([^"]+)" content="([^"]*)">/g))
        out[m[1]!] = m[2]!;
      return out;
    };
    for (const path of [
      '/',
      `/s/${encodeURIComponent(slug)}`,
      `/s/${encodeURIComponent(slug)}/p/1`,
      '/sell',
      '/login',
    ]) {
      const page = await (await browser().get(path)).text();
      const m = meta(page);
      expect(m['og:locale'], path).toBe('fa_IR');
      expect(m['og:site_name'], path).toBe('بازارچه');
      for (const key of [
        'og:title',
        'og:description',
        'og:image:alt',
        'twitter:title',
        'twitter:description',
      ])
        expect(m[key], `${path} ${key}`).toBeTruthy();
      expect(m['og:image'], path).toMatch(new RegExp(`^${BASE}/`));
      expect(m['twitter:card'], path).toBe('summary_large_image');
      expect(page, path).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png">');
    }
    // A page without a picture of its own uses the marketplace's, with its size.
    const home = meta(await (await browser().get('/')).text());
    expect(home['og:image']).toBe(`${BASE}/og.jpg`);
    expect([home['og:image:width'], home['og:image:height']]).toEqual(['1200', '630']);
    const og = await app.request('/og.jpg');
    expect(og.headers.get('content-type')).toBe('image/jpeg');
    const jpeg = new Uint8Array(await og.arrayBuffer());
    expect(jpeg.length).toBeLessThan(300_000); // WhatsApp shows no picture above about 300 KB
    expect((await app.request('/apple-touch-icon.png')).headers.get('content-type')).toBe('image/png');
  });

  it("every page links to the store program's download site, and the sell page asks to install it", async () => {
    const site = 'https://alitaherimotlagh.github.io/supermarket/';
    expect(await (await browser().get('/')).text()).toContain(`href="${site}"`);
    expect(await (await browser().get('/sell')).text()).toContain('دانلود نرم‌افزار فروشگاه');
  });
});

describe('the basket', () => {
  it('adds by steps, keeps to stock, and answers the page script with fresh pieces', async () => {
    const { storeId } = await connectedStore('سوپرمارکت سبد');
    const b = browser();
    const add = (ref: string, delta = '1') =>
      b.post('/cart', { store: String(storeId), ref, delta, back: '/s/x' }, { accept: 'application/json' });
    const json = (await (await add('3')).json()) as { control: string; basket: string };
    expect(json.control).toContain('۵۰۰ گرم'); // apples by the half kilo
    expect(json.basket).toContain('مشاهده سبد');
    await add('2');
    await add('2');
    await add('2'); // only 2 in stock
    const cart = await market.cart(b.jar.get('msid')!, storeId);
    expect(cart.lines.map((l) => [l.ref, l.qty])).toEqual([
      ['3', 500],
      ['2', 2000],
    ]);
    expect(cart.subtotal).toBe(450_000 + 1_200_000);
    // Without the script, the form redirects back to the page.
    const plain = await b.post('/cart', { store: String(storeId), ref: '3', delta: '-1', back: '/s/x#p-3' });
    expect(plain.status).toBe(303);
    expect(plain.headers.get('location')).toBe('/s/x#p-3');
    const sold = await add('4');
    expect(sold.status).toBe(200);
    expect((await market.cart(b.jar.get('msid')!, storeId)).lines.some((l) => l.ref === '4')).toBe(false);
  });

  it('never redirects to another site after a form', async () => {
    const { storeId } = await connectedStore('سوپرمارکت امن');
    const res = await browser().post('/cart', {
      store: String(storeId),
      ref: '1',
      delta: '1',
      back: '//evil.example',
    });
    expect(res.headers.get('location')).toBe('/');
  });

  it('refuses forms posted from another site', async () => {
    const { storeId } = await connectedStore('سوپرمارکت جعل');
    const res = await browser().post(
      '/cart',
      { store: String(storeId), ref: '1', delta: '1', back: '/' },
      { origin: 'https://evil.example' },
    );
    expect(res.status).toBe(403);
  });
});

describe('logging in by SMS code', () => {
  it('signs in with the code, starts a new session, and keeps the basket', async () => {
    const { storeId } = await connectedStore('سوپرمارکت ورود');
    const b = browser();
    await b.post('/cart', { store: String(storeId), ref: '1', delta: '1', back: '/' });
    const before = b.jar.get('msid');
    const wrong = await b.post('/login/verify', { phone: '09121112233', code: '00000', next: '/' });
    expect(wrong.status).toBe(422);
    await signIn(b);
    expect(b.jar.get('msid')).not.toBe(before);
    expect((await market.cart(b.jar.get('msid')!, storeId)).lines).toHaveLength(1);
    expect(await market.customerOf(before)).toBeNull();
  });

  it('waits a minute between codes and accepts Persian digits', async () => {
    const b = browser();
    await b.post('/login/code', { phone: '۰۹۳۵۱۲۳۴۵۶۷', next: '/' });
    const again = await b.post('/login/code', { phone: '09351234567', next: '/' });
    expect(await again.text()).toContain('یک دقیقه صبر کنید');
    const code = sms.last('09351234567')!;
    const fa = code.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]!);
    expect((await b.post('/login/verify', { phone: '09351234567', code: fa, next: '/' })).status).toBe(303);
  });

  it('gives the demo number its fixed code, with no SMS and no wait, and no one else', async () => {
    await market.ensureDemoCustomer();
    await market.ensureDemoCustomer();
    const b = browser();
    later(2);
    await b.post('/login/code', { phone: '+98 933 000 0001', next: '/' });
    expect(sms.last(DEMO_LOGIN.phone)).toBeUndefined();
    const again = await b.post('/login/code', { phone: DEMO_LOGIN.phone, next: '/' });
    expect(again.status).toBe(200);
    const signed = await b.post('/login/verify', {
      phone: '00989330000001',
      code: DEMO_LOGIN.code,
      next: '/',
    });
    expect(signed.status).toBe(303);
    const me = await market.customerOf(b.jar.get('msid'));
    expect(me).toMatchObject({ phone: DEMO_LOGIN.phone, name: DEMO_LOGIN.name });

    const other = browser();
    await other.post('/login/code', { phone: '09121117777', next: '/' });
    const code = sms.last('09121117777')!;
    expect(code).not.toBe(DEMO_LOGIN.code);
    const guess = await other.post('/login/verify', {
      phone: '09121117777',
      code: DEMO_LOGIN.code,
      next: '/',
    });
    if (code !== DEMO_LOGIN.code.padStart(5, '0')) expect(guess.status).toBe(422);
  });

  it('allows five tries at a code, even when guesses arrive all at once', async () => {
    const b = browser();
    later(2);
    await b.post('/login/code', { phone: '09121119999', next: '/' });
    const code = sms.last('09121119999')!;
    const wrong = (n: number) => String((Number(code) + n) % 100_000).padStart(5, '0');
    const guesses = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        b
          .post('/login/verify', { phone: '09121119999', code: wrong(i + 1), next: '/' })
          .then((r) => r.text()),
      ),
    );
    expect(guesses.filter((t) => t.includes('کد درست نیست'))).toHaveLength(5);
    // The right code no longer helps: a new code is needed.
    const right = await b.post('/login/verify', { phone: '09121119999', code, next: '/' });
    expect(await right.text()).toContain('تعداد تلاش زیاد بوده');
  });
});

describe('ordering', () => {
  it('pays at the door: the store gets it, accepts, sends, delivers; the customer rates', async () => {
    const { storeId, store } = await connectedStore('سوپرمارکت تحویل');
    const b = browser();
    await signIn(b, '09120000001');
    for (let i = 0; i < 2; i++)
      await b.post('/cart', { store: String(storeId), ref: '1', delta: '1', back: '/' });
    const checkout = await b.get(`/checkout/${storeId}`);
    expect(checkout.status).toBe(200);
    expect(await checkout.text()).toContain('ثبت سفارش');
    const placed = await b.post(`/checkout/${storeId}`, {
      intent: 'place',
      name: 'مریم احمدی',
      addressId: 'new',
      area: 'آزادی',
      line: 'کوچه بهار، ساختمان یاس',
      plaque: '12',
      unit: '3',
      note: '',
      payMethod: 'on_delivery',
      coupon: '',
      orderNote: 'لطفاً نان هم بیاورید',
    });
    expect(placed.status).toBe(303);
    const orderPath = placed.headers.get('location')!.split('?')[0]!;
    const feed = await store.feed(0);
    expect(feed.orders).toHaveLength(1);
    const order = feed.orders[0]!;
    expect(order).toMatchObject({
      status: 'new',
      subtotal: 900_000,
      deliveryFee: 150_000,
      total: 1_050_000,
      customer: { name: 'مریم احمدی', phone: '09120000001' },
      payment: { method: 'on_delivery', paid: false },
      note: 'لطفاً نان هم بیاورید',
    });
    expect(order.address).toMatchObject({ area: 'آزادی', plaque: '12', unit: '3' });
    // The feed moves on: nothing new after the cursor.
    expect((await store.feed(feed.cursor)).orders).toHaveLength(0);

    expect((await store.update(order.id, { status: 'accepted', minutes: 25 })).status).toBe(200);
    expect(await (await b.get(orderPath)).text()).toContain('حدود ۲۵ دقیقه');
    expect((await store.update(order.id, { status: 'delivered' })).status).toBe(422); // must be sent first
    await store.update(order.id, { status: 'sending' });
    await store.update(order.id, { status: 'delivered' });
    const changes = await store.feed(feed.cursor);
    expect(changes.orders.map((o) => o.status)).toEqual(['delivered']);

    const rated = await b.post(`${orderPath}/rate`, { rating: '4', review: 'خیلی سریع رسید' });
    expect(rated.status).toBe(303);
    const card = (await market.storeCards()).find((s) => s.id === storeId)!;
    expect([card.rating, card.ratingCount]).toEqual([4, 1]);
    // The address is saved for next time; the basket is empty.
    expect((await market.addresses((await market.customerOf(b.jar.get('msid')))!.id))[0]).toMatchObject({
      area: 'آزادی',
    });
    expect((await market.cart(b.jar.get('msid')!, storeId)).lines).toHaveLength(0);
  });

  it('pays online through the store gateway; the store sees it only once paid', async () => {
    const { storeId, store } = await connectedStore('سوپرمارکت درگاه');
    const b = browser();
    await signIn(b, '09120000002');
    await b.post('/cart', { store: String(storeId), ref: '2', delta: '1', back: '/' });
    const placed = await b.post(`/checkout/${storeId}`, {
      intent: 'place',
      name: 'علی رضایی',
      addressId: 'new',
      area: 'صادقیه',
      line: 'خیابان گلستان، کوچه دوم',
      payMethod: 'online',
    });
    const payUrl = placed.headers.get('location')!;
    expect(payUrl).toMatch(/^https:\/\/bazar\.test\/pay\/sim\/SIM/);
    expect((await store.feed(0)).orders).toHaveLength(0); // unpaid: not the store's business yet
    const simPath = new URL(payUrl).pathname;
    const simPage = await b.get(simPath);
    expect(await simPage.text()).toContain('۸۵٬۰۰۰'); // 600,000 + 250,000 delivery = 85,000 toman
    const back = await b.post(simPath, { pay: '1' });
    const returned = new URL(back.headers.get('location')!);
    const done = await b.get(returned.pathname + returned.search);
    expect(done.status).toBe(303);
    const orderPage = await (await b.get(done.headers.get('location')!)).text();
    expect(orderPage).toContain('پرداخت انجام شد');
    const [order] = (await store.feed(0)).orders;
    expect(order!.payment).toMatchObject({ method: 'online', paid: true });
    expect(order!.payment.refId).toBeTruthy();
  });

  it('a payment that comes back after the order ran out of time still places it', async () => {
    const { storeId, store } = await connectedStore('سوپرمارکت دیرکرد');
    const b = browser();
    await signIn(b, '09120000012');
    await b.post('/cart', { store: String(storeId), ref: '2', delta: '1', back: '/' });
    const placed = await b.post(`/checkout/${storeId}`, {
      intent: 'place',
      name: 'لیلا',
      addressId: 'new',
      area: 'آزادی',
      line: 'کوچه سوم، پلاک ۹',
      payMethod: 'online',
    });
    const simPath = new URL(placed.headers.get('location')!).pathname;
    later(21);
    const customerId = (await market.customerOf(b.jar.get('msid')!))!.id;
    expect((await market.myOrders(customerId))[0]).toMatchObject({ state: 'cancelled' });
    // The bank took the money at the last minute; the payer comes back late.
    const back = await b.post(simPath, { pay: '1' });
    const returned = new URL(back.headers.get('location')!);
    await b.get(returned.pathname + returned.search);
    expect((await market.myOrders(customerId))[0]).toMatchObject({ state: 'new', reason: null });
    const [order] = (await store.feed(0)).orders;
    expect(order).toMatchObject({ status: 'new', payment: { method: 'online', paid: true } });
  });

  it('tells a payer coming back to an order they cancelled that the money returns to their card', async () => {
    const { storeId, store } = await connectedStore('سوپرمارکت لغو و پرداخت');
    const b = browser();
    await signIn(b, '09120000013');
    await b.post('/cart', { store: String(storeId), ref: '2', delta: '1', back: '/' });
    const placed = await b.post(`/checkout/${storeId}`, {
      intent: 'place',
      name: 'نیما',
      addressId: 'new',
      area: 'آزادی',
      line: 'کوچه چهارم، پلاک ۳',
      payMethod: 'online',
    });
    const simPath = new URL(placed.headers.get('location')!).pathname;
    const customerId = (await market.customerOf(b.jar.get('msid')!))!.id;
    const [mine] = await market.myOrders(customerId);
    await b.post(`/orders/${mine!.id}/cancel`, {});
    const back = await b.post(simPath, { pay: '1' });
    const returned = new URL(back.headers.get('location')!);
    const done = await b.get(returned.pathname + returned.search);
    expect(await (await b.get(done.headers.get('location')!)).text()).toContain('۷۲ ساعت');
    expect((await store.feed(0)).orders).toHaveLength(0);
  });

  it('an order left unpaid is cancelled after its time; a cancelled order cannot be accepted', async () => {
    const { storeId, store } = await connectedStore('سوپرمارکت مهلت');
    const b = browser();
    await signIn(b, '09120000003');
    await b.post('/cart', { store: String(storeId), ref: '2', delta: '1', back: '/' });
    const placed = await b.post(`/checkout/${storeId}`, {
      intent: 'place',
      name: 'سارا',
      addressId: 'new',
      area: 'آزادی',
      line: 'میدان آزادی، کوچه یک',
      payMethod: 'online',
    });
    expect(placed.status).toBe(303);
    later(21);
    const [mine] = await market.myOrders((await market.customerOf(b.jar.get('msid')))!.id);
    expect(mine).toMatchObject({ state: 'cancelled', reason: 'پرداخت در مهلت انجام نشد' });
    await store.feed(0); // the store's server keeps calling, so the shop stays open

    await b.post('/cart', { store: String(storeId), ref: '2', delta: '1', back: '/' });
    await b.post(`/checkout/${storeId}`, {
      intent: 'place',
      name: 'سارا',
      addressId: 'new',
      area: 'آزادی',
      line: 'میدان آزادی، کوچه یک',
      payMethod: 'on_delivery',
    });
    const [order] = (await store.feed(0)).orders;
    const cancel = await b.post(`/orders/${order!.id}/cancel`, {});
    expect(cancel.status).toBe(303);
    const r = await store.update(order!.id, { status: 'accepted' });
    expect(r.body.error.message).toContain('لغو کرده');
    const after = await store.feed(0);
    expect(after.orders.at(-1)!.status).toBe('cancelled');
  });

  it('checks the minimum order, the area, and whether the store is reachable', async () => {
    const { storeId } = await connectedStore('سوپرمارکت قواعد');
    const b = browser();
    await signIn(b, '09120000004');
    await b.post('/cart', { store: String(storeId), ref: '1', delta: '1', back: '/' }); // 450,000 < 500,000
    const small = await b.post(`/checkout/${storeId}`, {
      intent: 'place',
      name: 'رضا',
      addressId: 'new',
      area: 'آزادی',
      line: 'کوچه اول، پلاک یک',
      payMethod: 'on_delivery',
    });
    expect(small.status).toBe(422);
    expect(await small.text()).toContain('حداقل سفارش');
    await b.post('/cart', { store: String(storeId), ref: '1', delta: '1', back: '/' });
    const far = await b.post(`/checkout/${storeId}`, {
      intent: 'place',
      name: 'رضا',
      addressId: 'new',
      area: 'ونک',
      line: 'کوچه اول، پلاک یک',
      payMethod: 'on_delivery',
    });
    expect(await far.text()).toContain('ارسال ندارد');
    later(3); // the store's server has not called for three minutes
    const silent = await b.post(`/checkout/${storeId}`, {
      intent: 'place',
      name: 'رضا',
      addressId: 'new',
      area: 'آزادی',
      line: 'کوچه اول، پلاک یک',
      payMethod: 'on_delivery',
    });
    expect(await silent.text()).toContain('در دسترس نیست');
  });

  it('applies the store’s discount codes by their rules', async () => {
    const { storeId, store } = await connectedStore('سوپرمارکت تخفیف');
    await store.call('PUT', '/coupons', {
      coupons: [
        { code: 'welcome', kind: 'percent', value: 20, maxDiscount: 100_000, firstOrderOnly: true },
        { code: 'FREE', kind: 'delivery', value: 0, minOrder: 1_000_000 },
      ],
    });
    const b = browser();
    await signIn(b, '09120000005');
    for (let i = 0; i < 2; i++)
      await b.post('/cart', { store: String(storeId), ref: '2', delta: '1', back: '/' });
    const session = b.jar.get('msid')!;
    const customerId = (await market.customerOf(session))!.id;
    const q = (coupon: string) => market.quote(session, storeId, { area: 'آزادی', coupon, customerId });
    expect((await q('WELCOME')).quote).toMatchObject({
      subtotal: 1_200_000,
      discount: 100_000,
      coupon: 'WELCOME',
    });
    expect((await q('FREE')).quote).toMatchObject({ deliveryFee: 0, discount: 0 });
    expect((await q('NOPE')).quote.couponError).toBe('این کد تخفیف معتبر نیست');
    await b.post(`/checkout/${storeId}`, {
      intent: 'place',
      name: 'نگار',
      addressId: 'new',
      area: 'آزادی',
      line: 'کوچه گل، پلاک ۴',
      payMethod: 'on_delivery',
      coupon: 'welcome',
    });
    const [order] = (await store.feed(0)).orders;
    expect(order).toMatchObject({
      discount: 100_000,
      coupon: 'WELCOME',
      total: 1_200_000 - 100_000 + 150_000,
    });
    await b.post('/cart', { store: String(storeId), ref: '2', delta: '1', back: '/' });
    expect((await q('WELCOME')).quote.couponError).toContain('اولین سفارش');
  });

  it('holds a discount code on an order waiting for payment, until it is paid, cancelled or out of time', async () => {
    const { storeId, store } = await connectedStore('سوپرمارکت کد یک‌باره');
    await store.call('PUT', '/coupons', {
      coupons: [{ code: 'ONCE', kind: 'percent', value: 10, maxDiscount: 100_000 }],
    });
    const b = browser();
    await signIn(b, '09120000011');
    const session = b.jar.get('msid')!;
    const customerId = (await market.customerOf(session))!.id;
    const q = () => market.quote(session, storeId, { area: 'آزادی', coupon: 'ONCE', customerId });
    const addToCart = () => b.post('/cart', { store: String(storeId), ref: '2', delta: '1', back: '/' });
    await addToCart();
    await b.post(`/checkout/${storeId}`, {
      intent: 'place',
      name: 'کاوه',
      addressId: 'new',
      area: 'آزادی',
      line: 'کوچه یک، پلاک ۲',
      payMethod: 'online',
      coupon: 'once',
    });
    // Left at the bank page: a second order may not take the code too, and pay for both later.
    await addToCart();
    expect((await q()).quote.couponError).toContain('پرداخت نشده');
    later(21);
    expect((await q()).quote.couponError).toBeNull();
  });

  it('wakes a waiting store the moment an order comes in', async () => {
    const { storeId, store, key } = await connectedStore('سوپرمارکت منتظر');
    const waiting = app.request('/api/store/v1/orders?cursor=0&wait=20', {
      headers: { authorization: `Bearer ${key}` },
    });
    const b = browser();
    await signIn(b, '09120000006');
    for (let i = 0; i < 2; i++)
      await b.post('/cart', { store: String(storeId), ref: '1', delta: '1', back: '/' });
    const started = Date.now();
    await b.post(`/checkout/${storeId}`, {
      intent: 'place',
      name: 'بهرام',
      addressId: 'new',
      area: 'آزادی',
      line: 'خیابان اول، پلاک ۹',
      payMethod: 'on_delivery',
    });
    const res = await waiting;
    expect(Date.now() - started).toBeLessThan(5000);
    expect(((await res.json()) as { orders: unknown[] }).orders).toHaveLength(1);
    void store;
  });

  it('keeps one store out of another store’s orders', async () => {
    const a = await connectedStore('سوپرمارکت الف');
    const other = await connectedStore('سوپرمارکت ب');
    const b = browser();
    await signIn(b, '09120000007');
    for (let i = 0; i < 2; i++)
      await b.post('/cart', { store: String(a.storeId), ref: '1', delta: '1', back: '/' });
    await b.post(`/checkout/${a.storeId}`, {
      intent: 'place',
      name: 'کیان',
      addressId: 'new',
      area: 'آزادی',
      line: 'کوچه سوم، پلاک ۲',
      payMethod: 'on_delivery',
    });
    const [order] = (await a.store.feed(0)).orders;
    expect((await other.store.update(order!.id, { status: 'accepted' })).status).toBe(404);
    // Another customer cannot open it either.
    const stranger = browser();
    await signIn(stranger, '09120000008');
    expect((await stranger.get(`/orders/${order!.id}`)).status).toBe(404);
  });
});

describe('opening hours in Tehran time', () => {
  it('reads hours by the Iranian week and across midnight', () => {
    // 2026-12-16 is a Wednesday: day 4 counted from Saturday.
    const wed1130 = new Date('2026-12-16T08:00:00Z');
    expect(withinHours([{ day: 4, from: '09:00', to: '22:00' }], wed1130)).toBe(true);
    expect(withinHours([{ day: 3, from: '09:00', to: '22:00' }], wed1130)).toBe(false);
    const thu0100 = new Date('2026-12-17T21:30:00Z'); // Friday 01:00 Tehran
    expect(withinHours([{ day: 5, from: '18:00', to: '02:00' }], thu0100)).toBe(true);
    expect(withinHours([], thu0100)).toBe(true);
  });
});

describe('the operator', () => {
  it('signs in with the password and registers a store with a code shown once', async () => {
    const b = browser();
    expect(await (await b.get('/admin')).text()).toContain('ورود گرداننده');
    expect((await b.post('/admin/login', { password: 'nope' })).status).toBe(401);
    expect((await b.post('/admin/login', { password: 'operator-pass' })).status).toBe(303);
    const page = await (await b.post('/admin/stores', { name: 'هایپر شهر', city: 'شیراز' })).text();
    expect(page).toMatch(/class="code">\d{5} \d{5}</);
    expect((await browser().post('/admin/stores', { name: 'x', city: 'y' })).status).toBe(303); // not signed in
  });
});

describe('فاکتور آنلاین: receipts stores put here', () => {
  const receipt = (token: string, sms: string | null = null) => ({
    token,
    kind: 'sale',
    title: 'رسید ۱۲۴',
    at: '2026-12-16T08:00:00.000Z',
    store: {
      name: 'سوپرمارکت رسید',
      phone: '02144556677',
      address: 'خیابان آزادی',
      economicCode: '',
      nationalId: '',
    },
    customer: null,
    lines: [
      { name: 'نان <b>بربری</b>', qty: 2000, unit: 'عدد', unitPrice: 50_000, discount: 0, total: 100_000 },
    ],
    subtotal: 100_000,
    total: 100_000,
    payments: [{ label: 'نقد', amount: 100_000 }],
    sms,
  });

  it('shows the receipt to whoever has the link, escaped, and texts it once per request', async () => {
    const { store, slug } = await connectedStore('سوپرمارکت رسید');
    const token = 'tok_aaaaaaaaaaaaaaaaaaaa';
    const put = await store.call('PUT', `/receipts/${token}`, receipt(token, '09123334455'));
    expect(put.body).toEqual({ url: `${BASE}/r/${token}`, sent: true, smsError: null });
    const page = await (await app.request(`/r/${token}`)).text();
    expect(page).toContain('نان &lt;b&gt;بربری&lt;/b&gt;');
    expect(page).toContain(`href="/s/${slug}"`);
    expect(page).toContain('noindex');
    // A shared link's preview names the store, never what was bought or paid.
    const preview = [...page.matchAll(/<meta (?:property|name)="(?:og|twitter):[^"]+" content="([^"]*)">/g)]
      .map((m) => m[1])
      .join(' ');
    expect(preview).toContain('سوپرمارکت رسید');
    expect(preview).not.toMatch(/بربری|۱۰۰,۰۰۰|100000|09123334455/);
    // The same request again (a double tap) is not a second text.
    expect((await store.call('PUT', `/receipts/${token}`, receipt(token, '09123334455'))).body.sent).toBe(
      true,
    );
    // The token in the address and in the receipt must agree; a wrong mobile is refused.
    expect((await store.call('PUT', `/receipts/${token}`, receipt('tok_bbbbbbbbbbbbbbbbbbbb'))).status).toBe(
      422,
    );
    expect((await store.call('PUT', `/receipts/${token}`, receipt(token, '12345'))).status).toBe(422);
    // Another store cannot take over the address; the owner can withdraw it.
    const other = await connectedStore('سوپرمارکت دیگر');
    expect((await other.store.call('PUT', `/receipts/${token}`, receipt(token))).status).toBe(422);
    await other.store.call('DELETE', `/receipts/${token}`);
    expect((await app.request(`/r/${token}`)).status).toBe(200);
    await store.call('DELETE', `/receipts/${token}`);
    expect((await app.request(`/r/${token}`)).status).toBe(404);
  });

  it('a failed text or a full day leaves the link working, and says why', async () => {
    const failing = createMarket({
      db: database.db,
      sms: {
        code: async () => {},
        note: async () => {
          throw new Error('سامانه پیامک پاسخ نداد');
        },
      },
      base: BASE,
      name: 'بازارچه',
      operatorPassword: 'operator-pass',
      clock: () => at,
      receiptSmsPerDay: 1,
    });
    const { key } = await connectedStore('سوپرمارکت پیامک');
    const asStore = await failing.storeOfKey(key);
    const r = await failing.putReceipt(
      asStore,
      'tok_cccccccccccccccccccc',
      receipt('tok_cccccccccccccccccccc', '09123334466'),
    );
    expect(r).toEqual({
      url: `${BASE}/r/tok_cccccccccccccccccccc`,
      sent: false,
      smsError: 'سامانه پیامک پاسخ نداد',
    });
    expect((await app.request('/r/tok_cccccccccccccccccccc')).status).toBe(200);
    // One text a day for this marketplace: the first goes, the second is refused with the reason.
    const capped = createMarket({
      db: database.db,
      sms,
      base: BASE,
      name: 'بازارچه',
      operatorPassword: 'operator-pass',
      clock: () => at,
      receiptSmsPerDay: 1,
    });
    expect(
      (
        await capped.putReceipt(
          asStore,
          'tok_dddddddddddddddddddd',
          receipt('tok_dddddddddddddddddddd', '09123334477'),
        )
      ).sent,
    ).toBe(true);
    const full = await capped.putReceipt(
      asStore,
      'tok_eeeeeeeeeeeeeeeeeeee',
      receipt('tok_eeeeeeeeeeeeeeeeeeee', '09123334488'),
    );
    expect(full.sent).toBe(false);
    expect(full.smsError).toContain('سقف ۱ پیامک');
  });

  it('a receipt is kept a year, then gone', async () => {
    const { store } = await connectedStore('سوپرمارکت سال');
    const token = 'tok_ffffffffffffffffffff';
    await store.call('PUT', `/receipts/${token}`, receipt(token));
    expect((await app.request(`/r/${token}`)).status).toBe(200);
    later(367 * 24 * 60);
    expect((await app.request(`/r/${token}`)).status).toBe(404);
    await market.purge();
    later(-367 * 24 * 60);
    expect((await app.request(`/r/${token}`)).status).toBe(404); // purged, not only hidden
  });
});
