import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestSystem, type TestSystem } from '#system/testing.ts';
import { bridgeDriver, simulatorDriver } from '../index.ts';

// Card payments go from the register to its terminal through the server, and every attempt is kept.
let s: TestSystem;
let shiftId: number;
let registerId: number;
const charges: { reference: string; amount: number }[] = [];

// A bridge as a PSP connector would implement it: approves, declines amounts ending in 13 Toman,
// and answers a repeated reference with its first answer.
const answers = new Map<string, unknown>();
const fakeBridge = (async (input: string | URL | Request, init?: RequestInit) => {
  if (init?.method === 'GET') return new Response('not found', { status: 404 });
  expect(String(input)).toBe('http://card.local:8085/pay');
  const req = JSON.parse(String(init?.body)) as { amount: number; reference: string; terminalId?: string };
  if (!answers.has(req.reference)) {
    charges.push(req);
    answers.set(
      req.reference,
      Math.floor(req.amount / 10) % 100 === 13
        ? { approved: false, message: 'رمز نادرست است', code: '55' }
        : {
            approved: true,
            rrn: `RRN${charges.length}`,
            trace: '000123',
            pan: '610433******9012',
            terminalId: req.terminalId,
          },
    );
  }
  return new Response(JSON.stringify(answers.get(req.reference)), { status: 200 });
}) as typeof fetch;

beforeAll(async () => {
  s = await createTestSystem({
    cardDriver: (c) =>
      c.driver === 'bridge'
        ? bridgeDriver({ url: c.url!, fetch: fakeBridge })
        : simulatorDriver({ delayMs: 0 }),
  });
  const register = (await s.sales.listRegisters())[0]!;
  registerId = register.id;
  const bank = await s.treasury.createBankAccount(s.admin, { name: 'ملت جاری', bankName: 'ملت' });
  await s.sales.updateRegister(s.admin, register.id, {
    ...register,
    bankAccountId: bank.id,
    cardReader: { driver: 'bridge', url: 'http://card.local:8085', terminalId: '12345678', timeoutSec: 60 },
  });
  shiftId = (await s.sales.openShift(s.admin, { registerId: register.id, openingCash: 0 })).id;
});
afterAll(() => s.close());

describe('card reader', () => {
  it('charges through the bridge and returns the reference number for the receipt', async () => {
    const r = await s.cardReader.pay(s.admin, { clientUuid: 'card-test-0001', shiftId, amount: 1_250_000 });
    expect(r).toMatchObject({
      status: 'approved',
      rrn: 'RRN1',
      maskedPan: '610433******9012',
      terminalId: '12345678',
      amount: 1_250_000,
    });
    expect(charges.at(-1)).toEqual({
      amount: 1_250_000,
      reference: 'card-test-0001',
      terminalId: '12345678',
    });
  });

  it('never charges twice for the same request', async () => {
    const again = await s.cardReader.pay(s.admin, {
      clientUuid: 'card-test-0001',
      shiftId,
      amount: 1_250_000,
    });
    expect(again.rrn).toBe('RRN1');
    expect(charges).toHaveLength(1);
  });

  it('reports a decline with the terminal message', async () => {
    const r = await s.cardReader.pay(s.admin, { clientUuid: 'card-test-0002', shiftId, amount: 130 });
    expect(r).toMatchObject({ status: 'declined', message: 'رمز نادرست است (کد ۵۵)', rrn: null });
  });

  it('flags an approved charge that no receipt of the shift refers to', async () => {
    const product = (
      await s.catalog.create(s.admin, {
        name: 'چای',
        unitId: (await s.catalog.listUnits())[0]!.id,
        salePrice: 500_000,
      })
    ).id;
    const paid = await s.cardReader.pay(s.admin, { clientUuid: 'card-test-0003', shiftId, amount: 500_000 });
    await s.sales.posSale(s.admin, {
      clientUuid: 'card-sale-0003',
      shiftId,
      lines: [{ productId: product, qty: 1000 }],
      payments: [{ method: 'card', amount: 500_000, reference: paid.rrn! }],
    });
    const list = await s.cardReader.forShift(shiftId);
    expect(list.map((t) => [t.clientUuid, t.status, t.unmatched])).toEqual([
      ['card-test-0001', 'approved', true],
      ['card-test-0002', 'declined', false],
      ['card-test-0003', 'approved', false],
    ]);
  });

  it('a register without a card reader asks for the amount to be keyed in', async () => {
    const register = (await s.sales.listRegisters()).find((r) => r.id === registerId)!;
    await s.sales.updateRegister(s.admin, registerId, { ...register, cardReader: null });
    await expect(
      s.cardReader.pay(s.admin, { clientUuid: 'card-test-0004', shiftId, amount: 1000 }),
    ).rejects.toThrow(/کارتخوان متصل تعریف نشده/);
  });

  it('the simulator approves, and declines amounts ending in 99 Toman', async () => {
    const sim = simulatorDriver({ delayMs: 0 });
    const signal = new AbortController().signal;
    expect((await sim({ amount: 100_000, reference: 'x' }, signal)).status).toBe('approved');
    expect((await sim({ amount: 990, reference: 'y' }, signal)).status).toBe('declined');
  });

  it('a bridge that does not answer in time is reported as an error, not a decline', async () => {
    const slow = bridgeDriver({
      url: 'http://card.local:8085',
      fetch: ((_: unknown, init?: RequestInit) =>
        new Promise((_r, fail) =>
          init?.signal?.addEventListener('abort', () => fail(new Error('aborted'))),
        )) as typeof fetch,
    });
    const r = await slow({ amount: 1000, reference: 'z' }, AbortSignal.timeout(20));
    expect(r.status).toBe('error');
    expect(r.message).toMatch(/در زمان مقرر پاسخ نداد/);
  });

  it('checks a reader for the device page without charging anything', async () => {
    const register = (await s.sales.listRegisters()).find((r) => r.id === registerId)!;
    await s.sales.updateRegister(s.admin, registerId, { ...register, cardReader: null });
    expect((await s.cardReader.check(registerId)).message).toMatch(/تعریف نشده/);
    await s.sales.updateRegister(s.admin, registerId, {
      ...register,
      cardReader: { driver: 'bridge', url: 'http://card.local:8085', timeoutSec: 60 },
    });
    const before = charges.length;
    expect(await s.cardReader.check(registerId)).toEqual({ ok: true, message: 'رابط کارتخوان پاسخ داد' });
    expect(charges.length).toBe(before);
    const down = bridgeDriver({
      url: 'http://card.local:8085',
      fetch: (async () => {
        throw new Error('ECONNREFUSED');
      }) as typeof fetch,
    });
    expect(await down.probe!(AbortSignal.timeout(1000))).toMatchObject({ ok: false });
    expect((await simulatorDriver().probe!(AbortSignal.timeout(1000))).ok).toBe(true);
    await expect(s.cardReader.check(99_999)).rejects.toThrow('صندوق');
  });
});
