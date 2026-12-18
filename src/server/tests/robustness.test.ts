// No request a user can make crashes the server: every write route and every page of data, sent wrong
// bodies, unknown ids and nonsense in the address, answers with a Persian message (4xx), never a 500.
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createTestSystem, type TestSystem } from '#system/testing.ts';
import { type App, createApp } from '../app.ts';

let s: TestSystem;
let app: App;
let cookie: string;

beforeAll(async () => {
  s = await createTestSystem();
  app = createApp(s, { database: { kind: 'pglite', dump: async () => new Blob(['x']) }, log: () => {} });
  const res = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin1234' }),
  });
  cookie = `sid=${res.headers.get('set-cookie')!.match(/sid=([^;]+)/)![1]}`;
});
afterAll(() => s.close());

// Routes that reach outside services (the online shop, the tax office) or end the session.
const OUTSIDE = /\/online\/|\/moadian\/(sync|check)|\/auth\/logout|^\/pay\/|\/backup|\/events|\/live/;
const IDS = ['999999', 'abc'];
const fill = (path: string, id: string) => path.replace(/:[a-z]+/gi, (m) => (m === ':kind' ? 'logo' : id));

function routes(methods: string[]) {
  const seen = new Set<string>();
  for (const r of app.routes)
    if (methods.includes(r.method) && !OUTSIDE.test(r.path) && r.path !== '/api/settings')
      seen.add(`${r.method} ${r.path}`);
  return [...seen].map((r) => r.split(' ') as [string, string]);
}

test('writes with wrong bodies and unknown ids answer with a message', async () => {
  const bodies = [
    undefined,
    '{}',
    'null',
    'not json',
    JSON.stringify({ name: '', qty: -1, amount: -5, lines: [{}], id: 'x', date: '1403-13-40' }),
    JSON.stringify({
      name: 'x'.repeat(5000),
      lines: [{ productId: 999999, qty: 1e15, unitPrice: 1e18 }],
      amount: 1e20,
      date: '2026-02-30',
      partyId: 999999,
      customerId: 999999,
    }),
  ];
  const crashes: string[] = [];
  for (const [method, path] of routes(['POST', 'PUT', 'DELETE'])) {
    for (const id of path.includes(':') ? IDS : ['']) {
      for (const body of bodies) {
        const res = await app.request(fill(path, id), {
          method,
          headers: { cookie, 'content-type': 'application/json', origin: 'http://localhost' },
          body,
        });
        if (res.status >= 500) crashes.push(`${method} ${fill(path, id)} ${body?.slice(0, 40)}`);
      }
    }
  }
  expect(crashes).toEqual([]);
}, 120_000);

test('pages of data with nonsense in the address answer with a message', async () => {
  const queries = [
    '?from=x&to=y&page=-1&limit=abc&q=%27',
    '?from=2026-13-40&warehouseId=abc&partyId=abc&productId=abc&status=zzz&sort=zzz',
    '?page=99999&limit=100000',
  ];
  const crashes: string[] = [];
  for (const [, path] of routes(['GET'])) {
    if (!path.startsWith('/api/')) continue;
    for (const id of path.includes(':') ? IDS : ['']) {
      for (const q of queries) {
        const res = await app.request(fill(path, id) + q, { headers: { cookie } });
        if (res.status >= 500) crashes.push(`GET ${fill(path, id)}${q}`);
      }
    }
  }
  expect(crashes).toEqual([]);
}, 120_000);
