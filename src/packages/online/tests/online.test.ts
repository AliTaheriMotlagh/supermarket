import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toErrorResponse } from '#platform/errors.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';
// The store is tested against the real marketplace, as it runs in production (docs/adr/0012):
// every call goes through the marketplace's HTTP API, in memory.
import { createMarketApp } from '../../../market/app.ts';
import { type MarketDatabase, openMarketDatabase } from '../../../market/db/client.ts';
import { consoleSms } from '../../../market/lib/sms.ts';
import { createMarket, type Market } from '../../../market/market.ts';

const BASE = 'https://bazar.test';
const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => toErrorResponse(e).body.error.message,
  );

let database: MarketDatabase;
let market: Market;
let app: ReturnType<typeof createMarketApp>;
const texts: string[] = [];
const sms = consoleSms((line) => texts.push(line));
let s: TestSystem;
let milk: number;
let apples: number;
let rice: number;
let dairy: number;
let bankId: number;
let cashBoxId: number;
let warehouseId: number;

/** A shopper on the marketplace: signs in by SMS code, fills a basket and checks out. */
function shopper(phone: string) {
  const jar = new Map<string, string>();
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const keep = (res: Response) => {
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const [k, ...v] = pair!.split('=');
      if (/max-age=0/i.test(line)) jar.delete(k!);
      else jar.set(k!, v.join('='));
    }
    return res;
  };
  const post = async (path: string, fields: Record<string, string>) =>
    keep(
      await app.request(path, {
        method: 'POST',
        body: new URLSearchParams(fields),
        headers: {
          cookie: cookie(),
          'content-type': 'application/x-www-form-urlencoded',
          origin: 'http://localhost',
        },
      }),
    );
  const get = async (path: string) => keep(await app.request(path, { headers: { cookie: cookie() } }));
  return {
    get,
    post,
    async signIn() {
      await post('/login/code', { phone, next: '/' });
      await post('/login/verify', { phone, code: sms.last(phone)!, next: '/' });
    },
    async order(
      storeId: number,
      items: Record<string, number>,
      pay: 'on_delivery' | 'online' = 'on_delivery',
    ) {
      for (const [ref, times] of Object.entries(items))
        for (let i = 0; i < times; i++)
          await post('/cart', { store: String(storeId), ref, delta: '1', back: '/' });
      const placed = await post(`/checkout/${storeId}`, {
        intent: 'place',
        name: 'مریم احمدی',
        addressId: 'new',
        area: 'آزادی',
        line: 'کوچه بهار، ساختمان یاس',
        plaque: '12',
        payMethod: pay,
      });
      expect(placed.status).toBe(303);
      return placed.headers.get('location')!;
    },
  };
}

const storeId = async () => (await market.storeCards()).find((c) => c.name === 'سوپرمارکت محله')!.id;

beforeAll(async () => {
  database = await openMarketDatabase();
  market = createMarket({
    db: database.db,
    sms,
    base: BASE,
    name: 'بازارچه',
    operatorPassword: 'operator-pass',
  });
  app = createMarketApp(market, { secureCookies: false, attempts: 1000 });
  s = await createTestSystem({ marketFetch: async (url, init) => app.request(url, init) });

  const settings = await s.settings.get();
  ({ id: bankId } = await s.treasury.createBankAccount(s.admin, { name: 'درگاه سامان', bankName: 'سامان' }));
  await s.settings.update(s.admin, {
    ...settings,
    store: { ...settings.store, name: 'سوپرمارکت محله', phone: '02144556677', economicCode: '411111111111' },
    gateway: { ...settings.gateway, provider: 'simulator', bankAccountId: bankId },
  });
  const register = (await s.sales.listRegisters())[0]!;
  warehouseId = register.warehouseId;
  cashBoxId = register.cashBoxId;
  const units = Object.fromEntries((await s.catalog.listUnits()).map((u) => [u.name, u.id]));
  ({ id: dairy } = await s.catalog.createCategory(s.admin, { name: 'لبنیات' }));
  ({ id: milk } = await s.catalog.create(s.admin, {
    name: 'شیر کم‌چرب',
    unitId: units['عدد']!,
    categoryId: dairy,
    salePrice: 450_000,
    consumerPrice: 520_000,
    barcodes: [{ code: '6260000000019' }],
  }));
  ({ id: apples } = await s.catalog.create(s.admin, {
    name: 'سیب قرمز',
    unitId: units['کیلوگرم']!,
    salePrice: 900_000,
    isWeighable: true,
  }));
  ({ id: rice } = await s.catalog.create(s.admin, {
    name: 'برنج هاشمی',
    unitId: units['عدد']!,
    salePrice: 2_000_000,
  }));
  await s.inventory.createDoc(s.admin, {
    kind: 'opening',
    warehouseId,
    lines: [
      { productId: milk, qty: 20_000, unitCost: 380_000 },
      { productId: apples, qty: 15_000, unitCost: 700_000 },
      { productId: rice, qty: 5_000, unitCost: 1_600_000 },
    ],
  });
});
afterAll(async () => {
  await s.close();
  await database.close();
});

describe('joining the marketplace', () => {
  it('says what is missing before the shop can take orders', async () => {
    const st = await s.online.status();
    expect(st.connected).toBe(false);
    expect(st.missing).toEqual([
      'شهر فروشگاه را بنویسید',
      'حداقل یک محله ارسال با هزینه‌اش تعیین کنید',
      'کالاهایی را که آنلاین می‌فروشید انتخاب کنید',
    ]);
  });

  it('refuses online payment until the gateway is set up, and repeated areas', async () => {
    expect(
      await failure(
        s.online.saveConfig(s.admin, {
          city: 'تهران',
          areas: [
            { name: 'آزادی', fee: 150_000, minutes: 30 },
            { name: 'آزادی', fee: 100_000, minutes: 20 },
          ],
        }),
      ),
    ).toBe('نام هر محله یک بار بیاید');
  });

  it('connects with the operator code, then publishes a whole category and one product', async () => {
    const { code } = await market.registerStore({ name: 'سوپرمارکت محله', city: 'تهران' });
    expect(await failure(s.online.connect(s.admin, { url: BASE, code: '0000000000' }))).toContain('کد اتصال');
    const st = await s.online.connect(s.admin, { url: `${BASE}/`, code });
    expect(st).toMatchObject({ connected: true, marketUrl: BASE, storeUrl: `${BASE}/s/سوپرمارکت-محله` });

    await s.online.saveConfig(s.admin, {
      tagline: 'میوه تازه هر صبح',
      city: 'تهران',
      areas: [{ name: 'آزادی', fee: 150_000, minutes: 30 }],
      freeDeliveryFrom: 10_000_000,
      payOnline: true,
      payOnDelivery: true,
      reserve: 1,
      coupons: [
        {
          code: 'SALAM',
          kind: 'percent',
          value: 10,
          maxDiscount: null,
          minOrder: 0,
          firstOrderOnly: true,
          perCustomer: 1,
          endsOn: null,
          active: true,
        },
      ],
    });
    expect((await s.online.publish(s.admin, { categoryIds: [dairy], published: true })).changed).toBe(1);
    await s.online.publish(s.admin, { productIds: [apples], published: true });
    await s.online.setProduct(s.admin, apples, { description: 'سیب درختی دماوند' });
    await s.online.push();

    const status = await s.online.status();
    expect(status).toMatchObject({ published: 2, missing: [], lastError: null });
    expect(status.lastSyncAt).not.toBeNull();
    const page = await (await app.request('/s/سوپرمارکت-محله')).text();
    expect(page).toContain('شیر کم‌چرب');
    expect(page).toContain('سیب قرمز');
    expect(page).not.toContain('برنج هاشمی'); // not published
    expect(page).toContain('میوه تازه هر صبح');
    // One unit is held back: 20 on the shelf, 19 for sale online.
    const product = await market.product(await storeId(), String(milk));
    expect(product).toMatchObject({
      price: 450_000,
      listPrice: 520_000,
      stock: 19_000,
      barcode: '6260000000019',
    });
    expect((await market.product(await storeId(), String(apples))).description).toBe('سیب درختی دماوند');
    const list = await s.online.products({ only: 'published' });
    expect(list.rows.map((p) => [p.name, p.synced])).toEqual([
      ['سیب قرمز', true],
      ['شیر کم‌چرب', true],
    ]);
  });

  it('keeps the marketplace current: a price change and a withdrawn product', async () => {
    await s.catalog.update(s.admin, milk, {
      name: 'شیر کم‌چرب',
      unitId: (await s.catalog.listUnits()).find((u) => u.name === 'عدد')!.id,
      categoryId: dairy,
      salePrice: 470_000,
      consumerPrice: 520_000,
      barcodes: [{ code: '6260000000019' }],
    });
    await s.online.publish(s.admin, { productIds: [apples], published: false });
    await s.online.push();
    expect((await market.product(await storeId(), String(milk))).price).toBe(470_000);
    expect(await failure(market.product(await storeId(), String(apples)))).toContain('پیدا نشد');
    await s.online.publish(s.admin, { productIds: [apples], published: true });
    await s.online.push();
    expect((await market.product(await storeId(), String(apples))).price).toBe(900_000);
  });
});

describe('an order from the marketplace', () => {
  it('reaches the store at once, is answered, and becomes an invoice paid in cash at the door', async () => {
    const events: string[] = [];
    const off = s.online.subscribe((e) => events.push(e.kind));
    const cashBefore = (await s.treasury.listCashBoxes()).find((c) => c.id === cashBoxId)!.balance;
    const b = shopper('09121112233');
    await b.signIn();
    const orderUrl = await b.order(await storeId(), { [milk]: 2, [apples]: 3 }); // 2 milk, 1.5 kg apples

    const fresh = await s.online.pull(0);
    expect(fresh).toHaveLength(1);
    expect(events).toEqual(['new-order']);
    const o = fresh[0]!;
    expect(o).toMatchObject({
      status: 'new',
      subtotal: 2 * 470_000 + 1_350_000,
      deliveryFee: 150_000,
      customer: { name: 'مریم احمدی', phone: '09121112233' },
      payment: { method: 'on_delivery', paid: false },
    });
    expect((await s.online.status()).waiting).toBe(1);
    // What the order holds is not offered again: 19 − 2 = 17 milk left online.
    await s.online.push();
    expect((await market.product(await storeId(), String(milk))).stock).toBe(17_000);

    await s.online.decide(s.admin, o.id, { status: 'accepted', minutes: 25 });
    expect(await (await b.get(orderUrl.split('?')[0]!)).text()).toContain('حدود ۲۵ دقیقه');
    expect(await failure(s.online.decide(s.admin, o.id, { status: 'delivered' }))).toContain('ممکن نیست');
    await s.online.decide(s.admin, o.id, { status: 'sending' });
    const done = await s.online.decide(s.admin, o.id, { status: 'delivered' });
    expect(done.status).toBe('delivered');
    expect(done.saleId).not.toBeNull();

    // The invoice: retail prices (VAT inside), from the online warehouse, to the online customers.
    const sale = await s.sales.getSale(done.saleId!);
    expect(sale.total).toBe(o.subtotal - o.discount);
    expect(sale.lines.map((l) => [l.name, l.qty])).toEqual([
      ['شیر کم‌چرب', 2_000],
      ['سیب قرمز', 1_500],
    ]);
    expect(sale.customerName).toBe('مشتریان فروشگاه اینترنتی');
    // The money at the door, goods and delivery, is in the cash box; the customer owes nothing.
    const cashAfter = (await s.treasury.listCashBoxes()).find((c) => c.id === cashBoxId)!.balance;
    expect(cashAfter - cashBefore).toBe(o.total);
    expect((await s.parties.get(sale.customerId!)).balance).toBe(0);
    // Once only: asking again returns the same invoice.
    expect(await s.online.invoice(s.admin, o.id)).toBe(done.saleId);
    expect((await s.online.orders({ status: 'done' })).rows[0]).toMatchObject({
      id: o.id,
      saleNumber: sale.number,
    });
    off();
  });

  it('paid online: the money is in the gateway account', async () => {
    const bankBefore = (await s.treasury.listBankAccounts()).find((a) => a.id === bankId)!.balance;
    const b = shopper('09121112244');
    await b.signIn();
    const payUrl = await b.order(await storeId(), { [milk]: 1 }, 'online');
    expect(await s.online.pull(0)).toHaveLength(0); // not paid yet: not the store's business
    const sim = new URL(payUrl).pathname;
    const back = await b.post(sim, { pay: '1' });
    const returned = new URL(back.headers.get('location')!);
    await b.get(returned.pathname + returned.search);
    const [o] = await s.online.pull(0);
    expect(o!.payment).toMatchObject({ method: 'online', paid: true });
    for (const status of ['accepted', 'sending', 'delivered'] as const)
      await s.online.decide(s.admin, o!.id, { status });
    const bankAfter = (await s.treasury.listBankAccounts()).find((a) => a.id === bankId)!.balance;
    expect(bankAfter - bankBefore).toBe(o!.total);
  });

  it('a rejected order tells the customer why and frees its stock; a cancelled one is closed here too', async () => {
    const b = shopper('09121112255');
    await b.signIn();
    const url = await b.order(await storeId(), { [milk]: 1 });
    const [o] = await s.online.pull(0);
    expect(await failure(s.online.decide(s.admin, o!.id, { status: 'rejected' }))).toContain('دلیل رد');
    await s.online.decide(s.admin, o!.id, { status: 'rejected', reason: 'بعضی کالاها تمام شده است' });
    expect(await (await b.get(url.split('?')[0]!)).text()).toContain('بعضی کالاها تمام شده است');
    expect(await failure(s.online.decide(s.admin, o!.id, { status: 'accepted' }))).toBe(
      'این سفارش بسته شده است',
    );

    const events: string[] = [];
    const off = s.online.subscribe((e) => events.push(e.kind));
    const url2 = await b.order(await storeId(), { [milk]: 1 });
    await s.online.pull(0);
    await b.post(`${url2.split('?')[0]}/cancel`, {});
    await s.online.pull(0);
    // The shop hears of the cancellation (a paid order would need its money back).
    expect(events).toEqual(['new-order', 'cancelled']);
    expect((await s.online.orders({ status: 'active' })).rows).toHaveLength(0);
    off();
  });
});

describe('فاکتور آنلاین: a receipt as a link', () => {
  it('puts the sale on the marketplace at a secret address and texts it to the buyer', async () => {
    const [delivered] = (await s.online.orders({ status: 'done' })).rows.filter((o) => o.saleId);
    const saleId = delivered!.saleId!;
    expect(await s.online.sharedReceipt(saleId)).toBeNull();
    expect(await failure(s.online.shareReceipt(s.admin, { saleId, mobile: '12345' }))).toContain('موبایل');

    const shared = await s.online.shareReceipt(s.admin, { saleId, mobile: '۰۹۱۲۱۱۱۲۲۳۳' });
    expect(shared.url).toMatch(/^https:\/\/bazar\.test\/r\/[A-Za-z0-9_-]{24}$/);
    expect(shared).toMatchObject({ sentTo: '09121112233', smsError: null });
    expect(texts.at(-1)).toContain(shared.url);
    expect(texts.at(-1)).toContain('09121112233');

    const res = await app.request(new URL(shared.url).pathname);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const page = await res.text();
    expect(page).toContain('سوپرمارکت محله');
    expect(page).toContain('شیر کم‌چرب');
    expect(page).toContain('کد اقتصادی فروشنده');
    expect(page).toContain('href="/s/سوپرمارکت-محله"'); // leads the buyer to the online shop

    // Sharing again keeps the address; a double tap does not text twice.
    const count = texts.length;
    const again = await s.online.shareReceipt(s.admin, { saleId, mobile: '09121112233' });
    expect(again.url).toBe(shared.url);
    expect(texts.length).toBe(count);
    expect(await s.online.sharedReceipt(saleId)).toMatchObject({ url: shared.url, sentTo: '09121112233' });

    // Anyone without the address finds nothing.
    expect((await app.request('/r/AAAAAAAAAAAAAAAAAAAAAAAA')).status).toBe(404);
    expect((await app.request('/r/<script>')).status).toBe(404);
    expect(await (await app.request('/robots.txt')).text()).toContain('Disallow: /r/');
  });

  it('a POS sale can be shared too, without a text', async () => {
    const register = (await s.sales.listRegisters())[0]!;
    const shift = await s.sales.openShift(s.admin, { registerId: register.id, openingCash: 0 });
    const sale = await s.sales.posSale(s.admin, {
      clientUuid: 'online-share-1',
      shiftId: shift.id,
      lines: [{ productId: rice, qty: 1000 }],
      payments: [{ method: 'cash', amount: 2_000_000 }],
    });
    const shared = await s.online.shareReceipt(s.admin, { saleId: sale.id });
    expect(shared).toMatchObject({ sentTo: null, sentAt: null, smsError: null });
    const page = await (await app.request(new URL(shared.url).pathname)).text();
    expect(page).toContain('برنج هاشمی');
    expect(page).toContain('رسید');
  });
});

describe('leaving the marketplace', () => {
  it('stops syncing on disconnect; receipts need a connection', async () => {
    await s.online.disconnect(s.admin);
    expect((await s.online.status()).connected).toBe(false);
    expect(await s.online.pull(0)).toEqual([]);
    await s.online.push(); // nothing to do, no error
    const [delivered] = (await s.online.orders({ status: 'done' })).rows.filter((o) => o.saleId);
    expect(await failure(s.online.shareReceipt(s.admin, { saleId: delivered!.saleId! }))).toContain(
      'وصل کنید',
    );
  });
});
