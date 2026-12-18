// The HTTP surface as a client sees it: sessions, permissions, Persian errors, CSRF, caching headers,
// the register's catalog sync and a full checkout, all through `app.request` (no network).
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createTestSystem, type TestSystem } from '#system/testing.ts';
import { type App, createApp } from '../app.ts';

let s: TestSystem;
let app: App;

beforeAll(async () => {
  s = await createTestSystem();
  app = createApp(s, {
    database: { kind: 'pglite', dump: async () => new Blob(['backup-bytes']) },
    log: () => {},
  });
});
afterAll(() => s.close());

type Options = { body?: unknown; cookie?: string; headers?: Record<string, string> };

async function call(method: string, path: string, opts: Options = {}, target: App = app) {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.body !== undefined) headers['content-type'] ??= 'application/json';
  if (opts.cookie) headers.cookie = opts.cookie;
  const body =
    opts.body === undefined
      ? undefined
      : typeof opts.body === 'string'
        ? opts.body
        : JSON.stringify(opts.body);
  const res = await target.request(path, { method, headers, body });
  const text = await res.text();
  // biome-ignore lint/suspicious/noExplicitAny: tests read arbitrary JSON response bodies
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: res.status, headers: res.headers, json, text };
}

async function login(username: string, password: string): Promise<string> {
  const res = await call('POST', '/api/auth/login', { body: { username, password } });
  expect(res.status).toBe(200);
  return `sid=${res.headers.get('set-cookie')!.match(/sid=([^;]+)/)![1]}`;
}

async function createUser(admin: string, username: string, roleCode: string): Promise<string> {
  const roles = (await call('GET', '/api/roles', { cookie: admin })).json as { id: number; code: string }[];
  const res = await call('POST', '/api/users', {
    cookie: admin,
    body: {
      username,
      fullName: `کاربر ${username}`,
      roleId: roles.find((r) => r.code === roleCode)!.id,
      password: 'secret12',
    },
  });
  expect(res.status).toBe(201);
  return login(username, 'secret12');
}

describe('sessions', () => {
  test('health is public; everything else needs a session', async () => {
    expect((await call('GET', '/api/health')).json).toEqual({
      ok: true,
      app: 'supermarket',
      store: expect.any(String),
      demo: false,
      db: 'pglite',
      httpsPort: null,
    });
    const res = await call('GET', '/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.json.error).toMatchObject({ code: 'UNAUTHENTICATED', message: 'لطفاً دوباره وارد شوید' });
  });

  test('login sets an HttpOnly, SameSite cookie; logout ends the session', async () => {
    const wrong = await call('POST', '/api/auth/login', { body: { username: 'admin', password: 'nope' } });
    expect(wrong.status).toBe(401);
    expect(wrong.json.error.message).toBe('نام کاربری یا رمز عبور اشتباه است');

    const res = await call('POST', '/api/auth/login', { body: { username: 'ADMIN', password: 'admin1234' } });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ username: 'admin', role: { code: 'admin' } });
    const setCookie = res.headers.get('set-cookie')!;
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    const cookie = `sid=${setCookie.match(/sid=([^;]+)/)![1]}`;

    expect((await call('GET', '/api/auth/me', { cookie })).json.username).toBe('admin');
    expect((await call('POST', '/api/auth/logout', { cookie, body: {} })).status).toBe(200);
    expect((await call('GET', '/api/auth/me', { cookie })).status).toBe(401);
  });

  test('"stay signed in" keeps the session 30 days and renews it; otherwise it ends with the browser', async () => {
    const remembered = await call('POST', '/api/auth/login', {
      body: { username: 'admin', password: 'admin1234' },
    });
    expect(remembered.headers.get('set-cookie')).toMatch(/Max-Age=2592000/);
    const once = await call('POST', '/api/auth/login', {
      body: { username: 'admin', password: 'admin1234', remember: false },
    });
    expect(once.headers.get('set-cookie')).not.toMatch(/Max-Age/i);

    // A remembered session close to its end is pushed 30 days ahead when the app opens.
    const token = remembered.headers.get('set-cookie')!.match(/sid=([^;]+)/)![1]!;
    const cookie = `sid=${token}`;
    await s.db.execute(
      sql`update sessions set expires_at = now() + interval '3 days' where user_id = (select id from users where username = 'admin')
          and expires_at > now() + interval '20 days'`,
    );
    const me = await call('GET', '/api/auth/me', { cookie });
    expect(me.status).toBe(200);
    expect(me.headers.get('set-cookie')).toMatch(/Max-Age=2592000/);
    // Renewed already: the next opening changes nothing.
    expect((await call('GET', '/api/auth/me', { cookie })).headers.get('set-cookie')).toBeNull();
    // A browser-only session is never stretched.
    const onceCookie = `sid=${once.headers.get('set-cookie')!.match(/sid=([^;]+)/)![1]}`;
    expect((await call('GET', '/api/auth/me', { cookie: onceCookie })).headers.get('set-cookie')).toBeNull();
  });

  test('API clients may send the token as a Bearer header', async () => {
    const token = (await login('admin', 'admin1234')).slice('sid='.length);
    const res = await call('GET', '/api/auth/me', { headers: { authorization: `Bearer ${token}` } });
    expect(res.status).toBe(200);
  });

  test('a disabled user is logged out at once', async () => {
    const admin = await login('admin', 'admin1234');
    const cookie = await createUser(admin, 'leaver', 'cashier');
    const users = (await call('GET', '/api/users', { cookie: admin })).json as {
      id: number;
      username: string;
      roleId: number;
    }[];
    const u = users.find((x) => x.username === 'leaver')!;
    await call('PUT', `/api/users/${u.id}`, {
      cookie: admin,
      body: { username: 'leaver', fullName: 'رفته', roleId: u.roleId, isActive: false },
    });
    expect((await call('GET', '/api/auth/me', { cookie })).status).toBe(401);
  });
});

describe('preferences', () => {
  test('each user keeps their own dashboard, checked and in Persian when wrong', async () => {
    const admin = await login('admin', 'admin1234');
    const other = await createUser(admin, 'prefs2', 'manager');
    const none = { work: { afterCreate: 'list' }, reports: { saved: [], hidden: {} } };
    expect((await call('GET', '/api/auth/preferences', { cookie: admin })).json).toEqual(none);
    const layout = {
      widgets: [
        { id: 'a', type: 'today', size: 's' },
        { id: 'b', type: 'breakdown', by: 'payment', chart: 'share', period: 'month' },
      ],
    };
    const saved = await call('PUT', '/api/auth/preferences', { cookie: admin, body: { dashboard: layout } });
    expect(saved.status).toBe(200);
    expect(saved.json.dashboard.widgets[1]).toMatchObject({ type: 'breakdown', size: 'm', chart: 'share' });
    expect(
      (await call('GET', '/api/auth/preferences', { cookie: admin })).json.dashboard.widgets,
    ).toHaveLength(2);
    expect((await call('GET', '/api/auth/preferences', { cookie: other })).json).toEqual(none);

    const bad = await call('PUT', '/api/auth/preferences', {
      cookie: admin,
      body: { dashboard: { widgets: [{ id: 'x', type: 'weather' }] } },
    });
    expect(bad.status).toBe(400);
    expect(bad.json.error.message).toMatch(/[آ-ی]/);

    await call('PUT', '/api/auth/preferences', { cookie: admin, body: { dashboard: null } });
    expect((await call('GET', '/api/auth/preferences', { cookie: admin })).json).toEqual(none);
  });

  test('each user says where a new record leaves them, without touching their dashboard', async () => {
    const admin = await login('admin', 'admin1234');
    const layout = { widgets: [{ id: 'a', type: 'today', size: 's' }] };
    await call('PUT', '/api/auth/preferences', { cookie: admin, body: { dashboard: layout } });
    const saved = await call('PUT', '/api/auth/preferences', {
      cookie: admin,
      body: { work: { afterCreate: 'new' } },
    });
    expect(saved.json.work).toEqual({ afterCreate: 'new' });
    const read = (await call('GET', '/api/auth/preferences', { cookie: admin })).json;
    expect(read.work.afterCreate).toBe('new');
    expect(read.dashboard.widgets).toHaveLength(1);
    const bad = await call('PUT', '/api/auth/preferences', {
      cookie: admin,
      body: { work: { afterCreate: 'somewhere' } },
    });
    expect(bad.status).toBe(400);
    await call('PUT', '/api/auth/preferences', { cookie: admin, body: { dashboard: null } });
  });

  test('each user keeps their own reports and hidden columns', async () => {
    const admin = await login('admin', 'admin1234');
    const mine = { id: 'r1', title: 'فروش مشتری‌ها', url: '/reports/sales?by=customer' };
    const saved = await call('PUT', '/api/auth/preferences', {
      cookie: admin,
      body: { reports: { saved: [mine] } },
    });
    expect(saved.json.reports).toEqual({ saved: [mine], hidden: {} });
    await call('PUT', '/api/auth/preferences', {
      cookie: admin,
      body: { reports: { hidden: { people: ['mobile'] } } },
    });
    const read = (await call('GET', '/api/auth/preferences', { cookie: admin })).json;
    expect(read.reports).toEqual({ saved: [mine], hidden: { people: ['mobile'] } });
    // Only report pages of this app can be saved.
    const elsewhere = await call('PUT', '/api/auth/preferences', {
      cookie: admin,
      body: { reports: { saved: [{ ...mine, url: 'https://example.com/reports' }] } },
    });
    expect(elsewhere.status).toBe(400);
    expect(elsewhere.json.error.message).toMatch(/گزارش/);
    await call('PUT', '/api/auth/preferences', {
      cookie: admin,
      body: { reports: { saved: [], hidden: {} } },
    });
  });

  test('needs a signed-in user', async () => {
    expect((await call('GET', '/api/auth/preferences')).status).toBe(401);
  });
});

describe('store pictures', () => {
  // The smallest PNG there is: one transparent pixel.
  const png = Uint8Array.from(
    atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='),
    (ch) => ch.charCodeAt(0),
  );
  const put = (cookie: string, kind: string, bytes: Uint8Array, type = 'image/png') =>
    app.request(`/api/settings/images/${kind}`, {
      method: 'PUT',
      headers: { cookie, 'content-type': type },
      body: bytes as Uint8Array<ArrayBuffer>,
    });

  test('the manager uploads a logo; every screen can show it; removing it leaves none', async () => {
    const admin = await login('admin', 'admin1234');
    const cashier = await createUser(admin, 'pics1', 'cashier');
    expect((await call('GET', '/api/settings/images', { cookie: cashier })).json).toEqual({
      logo: null,
      stamp: null,
    });

    expect((await put(cashier, 'logo', png)).status).toBe(403);
    const res = await put(admin, 'logo', png);
    expect(res.status).toBe(200);
    const versions = (await res.json()) as { logo: string | null };
    expect(versions.logo).toEqual(expect.any(String));

    const got = await app.request('/api/settings/images/logo', { headers: { cookie: cashier } });
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(png);
    const again = await app.request('/api/settings/images/logo', {
      headers: { cookie: cashier, 'if-none-match': got.headers.get('etag')! },
    });
    expect(again.status).toBe(304);

    const del = await call('DELETE', '/api/settings/images/logo', {
      cookie: admin,
      headers: { 'content-type': 'application/json' },
    });
    expect(del.json.logo).toBeNull();
    expect((await call('GET', '/api/settings/images/logo', { cookie: cashier })).status).toBe(404);
  });

  test('refuses what is not a picture, a picture too big, and an unknown kind, in Persian', async () => {
    const admin = await login('admin', 'admin1234');
    const text = await put(admin, 'logo', new TextEncoder().encode('<svg onload=alert(1)>'), 'image/svg+xml');
    expect(text.status).toBe(422);
    expect(((await text.json()) as { error: { message: string } }).error.message).toMatch(/PNG یا JPEG/);
    const big = new Uint8Array(400 * 1024);
    big.set(png.subarray(0, 8));
    const tooBig = await put(admin, 'stamp', big);
    expect(tooBig.status).toBe(422);
    expect(((await tooBig.json()) as { error: { message: string } }).error.message).toMatch(/۳۰۰ کیلوبایت/);
    expect((await put(admin, 'cover', png)).status).toBe(404);
  });
});

describe('event log', () => {
  test('finds entries by Persian words, action, person and day', async () => {
    const admin = await login('admin', 'admin1234');
    const { id } = (
      await call('POST', '/api/parties', {
        cookie: admin,
        body: { name: 'نمایشگاه رویداد', isCustomer: true },
      })
    ).json;
    const find = async (query: string) =>
      (await call('GET', `/api/audit?${query}`, { cookie: admin })).json as {
        rows: { action: string; entity: string; entityId: string; userId: number | null }[];
      };
    const added = await find(`q=${encodeURIComponent('ایجاد شخص')}`);
    expect(added.rows.some((r) => r.entity === 'party' && r.entityId === String(id))).toBe(true);
    expect(added.rows.every((r) => r.entity === 'party' && r.action === 'create')).toBe(true);
    const byName = await find(`q=${encodeURIComponent('نمایشگاه رویداد')}`);
    expect(byName.rows[0]).toMatchObject({ entity: 'party', entityId: String(id), action: 'create' });

    const users = (await call('GET', '/api/audit/users', { cookie: admin })).json as { id: number }[];
    const me = byName.rows[0]!.userId!;
    expect(users.map((u) => u.id)).toContain(me);
    expect((await find(`userId=${me}&entity=party&entityId=${id}`)).rows).toHaveLength(1);
    expect((await find(`from=2000-01-01&to=2000-01-02`)).rows).toHaveLength(0);
    expect((await call('GET', '/api/audit?from=fardaa', { cookie: admin })).status).toBe(400);
  });
});

describe('posting accounts', () => {
  test('change only through the accounting settings, which check them', async () => {
    const admin = await login('admin', 'admin1234');
    const settings = (await call('GET', '/api/settings', { cookie: admin })).json;
    // The store settings form cannot slip an unchecked account in.
    await call('PUT', '/api/settings', {
      cookie: admin,
      body: { ...settings, accounts: { sales: '10101' } },
    });
    expect((await call('GET', '/api/settings', { cookie: admin })).json.accounts).toEqual({});

    const wrong = await call('PUT', '/api/posting-accounts', { cookie: admin, body: { sales: '10101' } });
    expect(wrong.status).toBe(422);
    const list = (await call('GET', '/api/posting-accounts', { cookie: admin })).json;
    expect(list.find((p: { role: string }) => p.role === 'sales').code).toBe('60101');
    const ok = await call('PUT', '/api/posting-accounts', { cookie: admin, body: { sales: '60101' } });
    expect(ok.status).toBe(200);
  });
});

describe('QR payment pages a customer opens', () => {
  test('the return page needs no sign-in and escapes the store name', async () => {
    const admin = await login('admin', 'admin1234');
    const settings = (await call('GET', '/api/settings', { cookie: admin })).json;
    await call('PUT', '/api/settings', {
      cookie: admin,
      body: { ...settings, store: { ...settings.store, name: '<script>alert(1)</script> شیراز' } },
    });
    const ok = await app.request('/pay/return?Authority=A1&Status=OK');
    expect(ok.status).toBe(200);
    const html = await ok.text();
    expect(html).toContain('پرداخت انجام شد');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; شیراز');
    expect(html).not.toContain('<script>');
    expect(await (await app.request('/pay/return?Status=NOK')).text()).toContain('پرداخت انجام نشد');
    await call('PUT', '/api/settings', { cookie: admin, body: settings });
  });

  test('the training gateway shows the amount, and an unknown payment is a 404', async () => {
    const { simulatorDriver } = await import('#gateway/index.ts');
    const started = await simulatorDriver({ base: 'http://shop.local' }).start({
      amount: 1_250_000,
      description: 'خرید از <b>فروشگاه</b>',
      callbackUrl: 'http://shop.local/pay/return',
      orderId: 'POS-1',
    });
    const path = new URL(started.payUrl).pathname;
    const page = await (await app.request(path)).text();
    expect(page).toContain('۱۲۵,۰۰۰ تومان');
    expect(page).toContain('&lt;b&gt;فروشگاه&lt;/b&gt;');
    const paid = await app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'pay=1',
    });
    expect(paid.status).toBe(303);
    expect(paid.headers.get('location')).toMatch(
      /^http:\/\/shop\.local\/pay\/return\?Authority=SIM\w+&Status=OK$/,
    );
    expect((await app.request('/pay/sim/NOPE')).status).toBe(404);
  });
});

describe('errors and protection', () => {
  test('validation errors are Persian, with field details', async () => {
    const admin = await login('admin', 'admin1234');
    const res = await call('POST', '/api/products', { cookie: admin, body: {} });
    expect(res.status).toBe(400);
    expect(res.json.error.code).toBe('VALIDATION');
    expect(res.json.error.message).toBe('نام کالا الزامی است');
    expect(res.json.error.details).toContainEqual({ path: 'unitId', message: 'این فیلد الزامی است' });
    expect(res.json.error.details.map((d: { path: string }) => d.path)).toEqual(
      expect.arrayContaining(['name', 'unitId', 'salePrice']),
    );

    const bad = await call('POST', '/api/products', { cookie: admin, body: '{not json' });
    expect(bad.status).toBe(400);
    expect(bad.json.error.message).toBe('بدنه درخواست JSON معتبر نیست');
  });

  test('a role without the permission gets 403 on both reads and writes', async () => {
    const admin = await login('admin', 'admin1234');
    const cashier = await createUser(admin, 'cashier1', 'cashier');
    for (const [method, path] of [
      ['GET', '/api/users'],
      ['GET', '/api/reports/trial-balance'],
      ['GET', '/api/dashboard'],
      ['POST', '/api/vouchers'],
      ['PUT', '/api/settings'],
    ] as const) {
      const res = await call(method, path, { cookie: cashier, body: method === 'GET' ? undefined : {} });
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(res.json.error.code).toBe('FORBIDDEN');
    }
    expect((await call('GET', '/api/products', { cookie: cashier })).status).toBe(200);
  });

  test('cross-site form posts are refused (CSRF); JSON from the app is accepted', async () => {
    const admin = await login('admin', 'admin1234');
    const forged = await call('POST', '/api/auth/logout', {
      cookie: admin,
      body: 'x=1',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'http://evil.example' },
    });
    expect(forged.status).toBe(403);
    expect((await call('GET', '/api/auth/me', { cookie: admin })).status).toBe(200);
  });

  test('security headers on every response; API responses are never cached', async () => {
    const admin = await login('admin', 'admin1234');
    const res = await call('GET', '/api/auth/me', { cookie: admin });
    // Same-origin framing only: the register prints receipts through a hidden frame of its own.
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'self'");
    expect(res.headers.get('content-security-policy')).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  test('unknown API paths answer JSON 404', async () => {
    const admin = await login('admin', 'admin1234');
    const res = await call('GET', '/api/nope', { cookie: admin });
    expect(res.status).toBe(404);
    expect(res.json.error.code).toBe('NOT_FOUND');
  });

  test('barcode images: SVG for printable codes, 400 for anything else', async () => {
    const admin = await login('admin', 'admin1234');
    const ok = await call('GET', '/api/barcode/6260000000017.svg', { cookie: admin });
    expect(ok.headers.get('content-type')).toBe('image/svg+xml');
    expect(ok.text).toContain('<svg');
    const markup = await call('GET', `/api/barcode/${encodeURIComponent('<script>')}`, { cookie: admin });
    expect(markup.text).not.toContain('<script>');
    expect((await call('GET', `/api/barcode/${encodeURIComponent('شیر')}`, { cookie: admin })).status).toBe(
      400,
    );
  });

  test('backup download is for settings managers only', async () => {
    const admin = await login('admin', 'admin1234');
    const res = await call('GET', '/api/system/backup', { cookie: admin });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/gzip');
    expect(res.headers.get('content-disposition')).toMatch(
      /attachment; filename="backup-\d{4}-\d{2}-\d{2}\.tar\.gz"/,
    );
    const accountant = await createUser(admin, 'acc1', 'accountant');
    expect((await call('GET', '/api/system/backup', { cookie: accountant })).status).toBe(403);
  });

  test('lists the addresses registers use to reach this server, for signed-in users only', async () => {
    expect((await call('GET', '/api/system/addresses')).status).toBe(401);
    const admin = await login('admin', 'admin1234');
    const res = await call('GET', 'http://localhost:3000/api/system/addresses', { cookie: admin });
    expect(res.status).toBe(200);
    expect(
      (res.json as { urls: string[] }).urls.every((u) => /^http:\/\/\d+\.\d+\.\d+\.\d+:3000$/.test(u)),
    ).toBe(true);
  });
});

describe('checkout through the API', () => {
  test('catalog sync with ETag, a sale (idempotent on retry), and closing the shift', async () => {
    const admin = await login('admin', 'admin1234');
    const units = (await call('GET', '/api/units', { cookie: admin })).json as { id: number; name: string }[];
    const created = await call('POST', '/api/products', {
      cookie: admin,
      body: {
        name: 'شیر کم‌چرب',
        unitId: units.find((u) => u.name === 'عدد')!.id,
        salePrice: 520_000,
        generateBarcode: true,
      },
    });
    expect(created.status).toBe(201);
    const productId = created.json.id as number;

    const cashier = await createUser(admin, 'cashier2', 'cashier');
    const [register] = (await call('GET', '/api/registers', { cookie: cashier })).json;
    const shift = await call('POST', '/api/pos/shifts', {
      cookie: cashier,
      body: { registerId: register.id, openingCash: 1_000_000 },
    });
    expect(shift.status).toBe(201);

    const first = await call('GET', '/api/pos/catalog', { cookie: cashier });
    expect(first.status).toBe(200);
    expect(first.json.items.find((i: { id: number }) => i.id === productId)).toMatchObject({
      name: 'شیر کم‌چرب',
      price: 520_000,
    });
    const etag = first.headers.get('etag')!;
    expect(
      (await call('GET', '/api/pos/catalog', { cookie: cashier, headers: { 'if-none-match': etag } })).status,
    ).toBe(304);

    // A price change produces a new version: the register fetches only what changed.
    const product = (await call('GET', `/api/products/${productId}`, { cookie: admin })).json;
    await call('PUT', `/api/products/${productId}`, {
      cookie: admin,
      body: { ...product, salePrice: 540_000 },
    });
    expect(
      (await call('GET', '/api/pos/catalog', { cookie: cashier, headers: { 'if-none-match': etag } })).status,
    ).toBe(200);
    const delta = await call('GET', `/api/pos/catalog?since=${first.json.version}`, { cookie: cashier });
    expect(delta.json.items).toEqual([expect.objectContaining({ id: productId, price: 540_000 })]);

    const sale = {
      clientUuid: 'api-test-sale-1',
      shiftId: shift.json.id,
      lines: [{ productId, qty: 2_000 }],
      payments: [{ method: 'cash', amount: 1_080_000 }],
      cashTendered: 1_100_000,
    };
    const receipt = await call('POST', '/api/pos/sales', { cookie: cashier, body: sale });
    expect(receipt.status).toBe(201);
    expect(receipt.json).toMatchObject({ total: 1_080_000, change: 20_000 });
    const retry = await call('POST', '/api/pos/sales', { cookie: cashier, body: sale });
    expect(retry.json.id).toBe(receipt.json.id);
    // A cashier finds the receipt by its printed number for a return, without sales.read.
    const found = await call('GET', `/api/pos/receipts/${receipt.json.number}`, { cookie: cashier });
    expect(found.json.id).toBe(receipt.json.id);
    expect((await call('GET', '/api/pos/receipts/999999', { cookie: cashier })).status).toBe(404);

    const wrongTotal = await call('POST', '/api/pos/sales', {
      cookie: cashier,
      body: { ...sale, clientUuid: 'api-test-sale-2', payments: [{ method: 'cash', amount: 1_000 }] },
    });
    expect(wrongTotal.status).toBe(422);
    expect(wrongTotal.json.error.code).toBe('RULE');

    const closed = await call('POST', `/api/pos/shifts/${shift.json.id}/close`, {
      cookie: cashier,
      body: { countedCash: 2_080_000 },
    });
    expect(closed.status).toBe(200);
    expect(closed.json).toMatchObject({ expectedCash: 2_080_000, variance: 0 });
  });
});

describe('import from a file', () => {
  test('products go in with their quantities as one opening-stock document', async () => {
    const admin = await login('admin', 'admin1234');
    const warehouseId = (await call('GET', '/api/warehouses', { cookie: admin })).json[0].id;
    const rows = [
      {
        row: 2,
        name: 'عدس ۹۰۰ گرمی',
        code: 'IMP-1',
        salePrice: 1_200_000,
        qty: 24_000,
        purchasePrice: 1_000_000,
      },
      { row: 3, name: 'لوبیا ۹۰۰ گرمی', code: 'IMP-2', salePrice: 1_300_000 },
    ];
    const check = await call('POST', '/api/products/import', {
      cookie: admin,
      body: { rows, warehouseId, dryRun: true },
    });
    expect(check.json).toMatchObject({ created: 2, updated: 0, errors: [], stockDocId: null });
    const res = await call('POST', '/api/products/import', { cookie: admin, body: { rows, warehouseId } });
    expect(res.status).toBe(200);
    expect(res.json.stockDocId).toEqual(expect.any(Number));
    const stock = await call('GET', '/api/stock', { cookie: admin, headers: {} });
    const lentil = (stock.json.rows as { name: string; qty: number }[]).find(
      (r) => r.name === 'عدس ۹۰۰ گرمی',
    );
    expect(lentil?.qty).toBe(24_000);
  });

  test('a cashier may not import', async () => {
    const admin = await login('admin', 'admin1234');
    const cashier = await createUser(admin, 'importer', 'cashier');
    const res = await call('POST', '/api/products/import', {
      cookie: cashier,
      body: { rows: [{ row: 1, name: 'x' }] },
    });
    expect(res.status).toBe(403);
  });

  test('parties: a purchaser imports suppliers, but opening balances need the accounting permission', async () => {
    const admin = await login('admin', 'admin1234');
    const purchaser = await createUser(admin, 'party-importer', 'purchaser');
    const plain = await call('POST', '/api/parties/import', {
      cookie: purchaser,
      body: { rows: [{ row: 2, name: 'پخش البرز', mobile: '09121234567' }], isSupplier: true },
    });
    expect(plain.status).toBe(200);
    expect(plain.json).toMatchObject({ created: 1, errors: [] });
    const withBalance = await call('POST', '/api/parties/import', {
      cookie: purchaser,
      body: { rows: [{ row: 2, name: 'پخش زاگرس', balance: -5_000_000 }], isSupplier: true },
    });
    expect(withBalance.status).toBe(403);
    const cashier = await createUser(admin, 'party-cashier', 'cashier');
    const denied = await call('POST', '/api/parties/import', {
      cookie: cashier,
      body: { rows: [{ row: 2, name: 'x' }], isCustomer: true },
    });
    expect(denied.status).toBe(403);
  });
});

describe('web app hosting', () => {
  test('hashed assets are immutable, pages fall back to index.html, /api never does', async () => {
    const root = mkdtempSync(join(tmpdir(), 'web-'));
    mkdirSync(join(root, 'assets'));
    writeFileSync(join(root, 'index.html'), '<!doctype html><title>app</title>');
    writeFileSync(join(root, 'assets', 'app-1a2b.js'), 'console.log(1)');
    const web = createApp(s, { webRoot: root, log: () => {} });

    const asset = await call('GET', '/assets/app-1a2b.js', {}, web);
    expect(asset.headers.get('cache-control')).toContain('immutable');
    const page = await call('GET', '/pos/checkout', {}, web);
    expect(page.status).toBe(200);
    expect(page.text).toContain('<title>app</title>');
    expect(page.headers.get('cache-control')).toBe('no-cache');
    expect((await call('GET', '/api/missing', {}, web)).status).toBe(401);
  });

  test('after an update no page is kept stale and a removed asset is a 404, never the page', async () => {
    const root = mkdtempSync(join(tmpdir(), 'web-'));
    mkdirSync(join(root, 'assets'));
    mkdirSync(join(root, 'help'));
    const html = '<!doctype html><title>app</title>'.repeat(60);
    writeFileSync(join(root, 'index.html'), html);
    writeFileSync(join(root, 'index.html.gz'), gzipSync(html));
    writeFileSync(join(root, 'help', 'index.html'), '<!doctype html><title>help</title>');
    writeFileSync(join(root, 'favicon.svg'), '<svg/>');
    const web = createApp(s, { webRoot: root, log: () => {} });

    // The window opens at «/»: a cached copy of it would load the previous version's code.
    for (const path of ['/', '/index.html', '/pos', '/help/', '/help/index.html']) {
      for (const gzip of [false, true]) {
        const res = await web.request(path, { headers: gzip ? { 'accept-encoding': 'gzip' } : {} });
        expect(res.status, path).toBe(200);
        expect(res.headers.get('cache-control'), `${path} gzip=${gzip}`).toBe('no-cache');
      }
    }
    const missing = await call('GET', '/assets/pos-page-old1234.js', {}, web);
    expect(missing.status).toBe(404);
    expect(missing.headers.get('content-type') ?? '').not.toMatch(/html/);
    expect((await call('GET', '/favicon.svg', {}, web)).headers.get('cache-control')).toBe('no-cache');
  });

  test('a browser that accepts gzip gets the file gzipped at build time', async () => {
    const root = mkdtempSync(join(tmpdir(), 'web-'));
    mkdirSync(join(root, 'assets'));
    writeFileSync(join(root, 'index.html'), '<!doctype html>');
    const js = 'console.log("register");'.repeat(100);
    writeFileSync(join(root, 'assets', 'pos-9f8e.js'), js);
    writeFileSync(join(root, 'assets', 'pos-9f8e.js.gz'), gzipSync(js));
    const web = createApp(s, { webRoot: root, log: () => {} });

    const res = await web.request('/assets/pos-9f8e.js', { headers: { 'accept-encoding': 'gzip, deflate' } });
    expect(res.headers.get('content-encoding')).toBe('gzip');
    expect(res.headers.get('content-type')).toMatch(/javascript/);
    expect(res.headers.get('vary')).toMatch(/accept-encoding/i);
    expect(gunzipSync(Buffer.from(await res.arrayBuffer())).toString()).toBe(js);
    const plain = await web.request('/assets/pos-9f8e.js');
    expect(plain.headers.get('content-encoding')).toBeNull();
    expect(await plain.text()).toBe(js);
  });
});

describe('every write route refuses bad input in Persian', () => {
  test('an empty or malformed body gets a 4xx with a Persian message, never a 500', async () => {
    const admin = await login('admin', 'admin1234');
    const writes = app.routes.filter(
      (r) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method) && r.path.startsWith('/api/'),
    );
    const seen = new Set<string>();
    const failures: string[] = [];
    for (const r of writes) {
      const path = r.path.replace(/:[a-zA-Z]+/g, '999999').replace(/\*$/, '');
      if (
        seen.has(`${r.method} ${path}`) ||
        path.includes('/auth/logout') ||
        path.includes('/system/restore')
      )
        continue;
      seen.add(`${r.method} ${path}`);
      for (const body of [{}, { lines: 'x', amount: -5, date: '2026-13-45', name: '' }]) {
        const res = await call(r.method, path, { cookie: admin, body });
        const message: string = res.json?.error?.message ?? '';
        if (res.status >= 500 || (res.status >= 400 && !/[؀-ۿ]/.test(message)))
          failures.push(
            `${r.method} ${path} ${JSON.stringify(body)} → ${res.status} ${message || res.text.slice(0, 80)}`,
          );
      }
    }
    expect(seen.size).toBeGreaterThan(40);
    expect(failures).toEqual([]);
  });
});
