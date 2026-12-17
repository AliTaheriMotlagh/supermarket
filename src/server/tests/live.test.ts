// Many screens on one server: a write on one tells the others, and a write resent after a lost
// answer is recorded once.
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createTestSystem, type TestSystem } from '#system/testing.ts';
import { type App, createApp } from '../app.ts';

let s: TestSystem;
let app: App;
let admin: string;

beforeAll(async () => {
  s = await createTestSystem();
  app = createApp(s, { log: () => {} });
  const res = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin1234' }),
  });
  admin = `sid=${res.headers.get('set-cookie')!.match(/sid=([^;]+)/)![1]}`;
});
afterAll(() => s.close());

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  app.request(`/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: admin, ...headers },
    body: JSON.stringify(body),
  });
const brands = async () => (await s.catalog.listBrands()).map((b) => b.name);

describe('writes safe to resend', () => {
  test('the same key returns the first answer and records once', async () => {
    const first = await post('/brands', { name: 'برند تکرار' }, { 'idempotency-key': 'k-1' });
    const again = await post('/brands', { name: 'برند تکرار' }, { 'idempotency-key': 'k-1' });
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect(again.headers.get('idempotent-replay')).toBe('true');
    expect(await again.json()).toEqual(await first.json());
    expect((await brands()).filter((n) => n === 'برند تکرار')).toHaveLength(1);
  });

  test('two copies sent at once are recorded once', async () => {
    const [a, b] = await Promise.all([
      post('/brands', { name: 'برند همزمان' }, { 'idempotency-key': 'k-2' }),
      post('/brands', { name: 'برند همزمان' }, { 'idempotency-key': 'k-2' }),
    ]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect((await brands()).filter((n) => n === 'برند همزمان')).toHaveLength(1);
  });

  test('a refused write is refused again, the same way', async () => {
    const a = await post('/brands', { name: '' }, { 'idempotency-key': 'k-3' });
    const b = await post('/brands', { name: '' }, { 'idempotency-key': 'k-3' });
    expect([a.status, b.status]).toEqual([400, 400]);
    expect(await b.json()).toEqual(await a.json());
  });
});

describe('live updates', () => {
  test('another screen hears of a write, the writer does not, and nobody hears a replay', async () => {
    const res = await app.request('/api/events?client=screen-a', { headers: { cookie: admin } });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const nextEvent = async () => {
      for (;;) {
        const end = buffer.indexOf('\n\n');
        if (end >= 0) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          return block;
        }
        const { value, done } = await reader.read();
        if (done) throw new Error('stream ended');
        buffer += decoder.decode(value, { stream: true });
      }
    };
    expect(await nextEvent()).toContain('event: ready');

    await post('/brands', { name: 'از همین صفحه' }, { 'x-client-id': 'screen-a' });
    await post(
      '/brands',
      { name: 'برند صفحه دیگر' },
      { 'x-client-id': 'screen-b', 'idempotency-key': 'k-4' },
    );
    await post(
      '/brands',
      { name: 'برند صفحه دیگر' },
      { 'x-client-id': 'screen-b', 'idempotency-key': 'k-4' },
    );
    await post('/brands', { name: '' }, { 'x-client-id': 'screen-b' });
    await app.request('/api/units', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: admin, 'x-client-id': 'screen-b' },
      body: JSON.stringify({ name: 'بسته ۶تایی' }),
    });
    // Only screen B's first brand and its unit: not A's own write, the replay or the refused one.
    const first = await nextEvent();
    expect(first).toContain('event: change');
    expect(first).toContain('"topic":"brands"');
    expect(await nextEvent()).toContain('"topic":"units"');
    await reader.cancel();
  });

  test('without a session there are no events', async () => {
    const res = await app.request('/api/events');
    expect(res.status).toBe(401);
  });
});
