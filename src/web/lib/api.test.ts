// A write whose answer is lost is resent with the same key (the server records it once) and counted
// as waiting meanwhile; reads and the register's own queue do not wait.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, RETRY_DELAYS_MS, RequestError } from './api.ts';
import { connection } from './connection.ts';

type Call = { url: string; init: RequestInit };
let calls: Call[];
let answers: (Response | Error)[];

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  answers = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = answers.shift() ?? new Error('offline');
    if (next instanceof Error) throw new TypeError('Failed to fetch');
    return next;
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ok = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const header = (c: Call, name: string) => (c.init.headers as Record<string, string> | undefined)?.[name];

describe('writes over a shaky network', () => {
  it('resends after a lost connection with the same key, counted as waiting', async () => {
    answers = [new Error(), ok({ id: 7 }, 201)];
    const done = api.post<{ id: number }>('/brands', { name: 'x' });
    await vi.advanceTimersByTimeAsync(10);
    expect(connection.get()).toEqual({ online: false, pending: 1 });
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[0]!);
    expect(await done).toEqual({ id: 7 });
    expect(connection.get()).toEqual({ online: true, pending: 0 });
    expect(calls).toHaveLength(2);
    const key = header(calls[0]!, 'idempotency-key');
    expect(key).toBeTruthy();
    expect(header(calls[1]!, 'idempotency-key')).toBe(key);
    expect(header(calls[0]!, 'x-client-id')).toBeTruthy();
  });

  it('resends while the server restarts (503)', async () => {
    answers = [ok({ error: { code: 'X', message: 'm' } }, 503), ok({ ok: true })];
    const done = api.put('/settings', {});
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[0]! + 10);
    expect(await done).toEqual({ ok: true });
  });

  it('gives up with the Persian network message after about half a minute', async () => {
    const done = api.post('/brands', {}).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS.reduce((a, b) => a + b, 0) + 100);
    const e = (await done) as RequestError;
    expect(e).toBeInstanceOf(RequestError);
    expect(e.status).toBe(0);
    expect(e.message).toMatch(/ارتباط با سرور برقرار نشد/);
    expect(calls).toHaveLength(RETRY_DELAYS_MS.length + 1);
    expect(connection.get().pending).toBe(0);
  });

  it('a refused write is not resent', async () => {
    answers = [ok({ error: { code: 'RULE', message: 'موجودی کافی نیست' } }, 422)];
    await expect(api.post('/x', {})).rejects.toThrow('موجودی کافی نیست');
    expect(calls).toHaveLength(1);
  });

  it('the register’s sales and reads do not wait', async () => {
    await expect(api.post('/pos/sales', {}, { retry: false })).rejects.toMatchObject({ status: 0 });
    await expect(api.get('/products')).rejects.toMatchObject({ status: 0 });
    expect(calls).toHaveLength(2);
    expect(header(calls[1]!, 'idempotency-key')).toBeUndefined();
  });
});
