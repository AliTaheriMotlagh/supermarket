import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Settings } from '#contracts/settings.ts';
import { toErrorResponse } from '#platform/errors.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';
import { simulator, simulatorDriver, zarinpalDriver } from '../index.ts';

// Payment by QR code, from the register's request to the receipt that takes it, through the
// simulator gateway; and the Zarinpal adapter against a recorded copy of its v4 answers.

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => toErrorResponse(e).body.error.message,
  );

const BASE = 'http://192.168.1.20:3000';
let s: TestSystem;
let shiftId: number;
let bankId: number;
let milk: number;
let clock = new Date('2026-12-17T10:00:00Z');
let uuid = 0;
const next = () => `qr-test-${++uuid}`;

/** The customer's phone: opens the pay page and taps «پرداخت» or «انصراف». */
const customer = (payUrl: string, pay: boolean) => simulator.answer(payUrl.split('/').at(-1)!, pay);
/** Time passes beyond the check interval, so the next status asks the gateway again. */
const later = (ms = 2000) => {
  clock = new Date(clock.getTime() + ms);
};

beforeAll(async () => {
  s = await createTestSystem({ gatewayDriver: (_c, base) => simulatorDriver({ base }), clock: () => clock });
  const register = (await s.sales.listRegisters())[0]!;
  ({ id: bankId } = await s.treasury.createBankAccount(s.admin, { name: 'درگاه سامان', bankName: 'سامان' }));
  const units = Object.fromEntries((await s.catalog.listUnits()).map((u) => [u.name, u.id]));
  ({ id: milk } = await s.catalog.create(s.admin, {
    name: 'شیر',
    unitId: units['عدد']!,
    salePrice: 500_000,
  }));
  await s.inventory.createDoc(s.admin, {
    kind: 'opening',
    warehouseId: register.warehouseId,
    lines: [{ productId: milk, qty: 100_000, unitCost: 400_000 }],
  });
  shiftId = (await s.sales.openShift(s.admin, { registerId: register.id, openingCash: 0 })).id;
});
afterAll(() => s.close());

const configure = async (gateway: Partial<Settings['gateway']>) => {
  const current = await s.settings.get();
  await s.settings.update(s.admin, { ...current, gateway: { ...current.gateway, ...gateway } });
};

describe('QR payment, set up', () => {
  it('is refused until the store turns it on and picks the account it settles into', async () => {
    expect(await s.gateway.ready()).toEqual({ ok: false, message: 'پرداخت با QR در تنظیمات روشن نشده است' });
    expect(
      await failure(s.gateway.start(s.admin, { clientUuid: next(), shiftId, amount: 500_000 }, BASE)),
    ).toMatch(/روشن نشده/);
    await configure({ provider: 'simulator' });
    expect((await s.gateway.ready()).message).toMatch(/حساب بانکی/);
    await configure({ bankAccountId: bankId });
    expect(await s.gateway.ready()).toEqual({ ok: true, message: null });
  });
});

describe('QR payment at the register', () => {
  it('starts a payment whose QR opens the pay page on the store network', async () => {
    const p = await s.gateway.start(s.admin, { clientUuid: next(), shiftId, amount: 500_000 }, BASE);
    expect(p).toMatchObject({ status: 'pending', amount: 500_000, provider: 'simulator', refId: null });
    expect(p.payUrl).toMatch(/^http:\/\/192\.168\.1\.20:3000\/pay\/sim\/SIM/);
    expect(simulator.find(p.payUrl!.split('/').at(-1)!)).toMatchObject({
      amount: 500_000,
      callbackUrl: `${BASE}/pay/return`,
    });
  });

  it('the same request sent twice starts one payment', async () => {
    const id = next();
    const a = await s.gateway.start(s.admin, { clientUuid: id, shiftId, amount: 700_000 }, BASE);
    const b = await s.gateway.start(s.admin, { clientUuid: id, shiftId, amount: 700_000 }, BASE);
    expect(b.id).toBe(a.id);
    expect(b.payUrl).toBe(a.payUrl);
  });

  it('is verified once the customer pays, and a receipt takes it into the gateway account', async () => {
    const p = await s.gateway.start(s.admin, { clientUuid: next(), shiftId, amount: 500_000 }, BASE);
    expect((await s.gateway.status(p.id, BASE)).status).toBe('pending');
    expect(customer(p.payUrl!, true)).toMatch(/\/pay\/return\?Authority=SIM\w+&Status=OK$/);
    expect((await s.gateway.status(p.id, BASE)).status).toBe('pending'); // asked again too soon
    later();
    const paid = await s.gateway.status(p.id, BASE);
    expect(paid).toMatchObject({ status: 'paid', cardPan: '603799******1234' });
    expect(paid.refId).toBeTruthy();

    const sale = await s.sales.posSale(s.admin, {
      clientUuid: next(),
      shiftId,
      lines: [{ productId: milk, qty: 1000 }],
      payments: [{ method: 'online', amount: 500_000, onlinePaymentId: p.id }],
    });
    expect(sale.payments).toEqual([{ method: 'online', amount: 500_000, reference: paid.refId }]);
    expect((await s.gateway.status(p.id, BASE)).saleId).toBe(sale.id);

    // Taken once: a second receipt with the same payment is refused.
    expect(
      await failure(
        s.sales.posSale(s.admin, {
          clientUuid: next(),
          shiftId,
          lines: [{ productId: milk, qty: 1000 }],
          payments: [{ method: 'online', amount: 500_000, onlinePaymentId: p.id }],
        }),
      ),
    ).toMatch(/قبلاً در رسید دیگری/);
  });

  it('a receipt cannot take a payment not yet made, or with another amount', async () => {
    const p = await s.gateway.start(s.admin, { clientUuid: next(), shiftId, amount: 1_000_000 }, BASE);
    const ring = (amount: number, qty: number) =>
      failure(
        s.sales.posSale(s.admin, {
          clientUuid: next(),
          shiftId,
          lines: [{ productId: milk, qty }],
          payments: [{ method: 'online', amount, onlinePaymentId: p.id }],
        }),
      );
    expect(await ring(1_000_000, 2000)).toMatch(/هنوز انجام نشده/);
    customer(p.payUrl!, true);
    later();
    await s.gateway.status(p.id, BASE);
    expect(await ring(500_000, 1000)).toMatch(/مبلغ پرداخت با QR/);
    expect(
      await failure(
        s.sales.posSale(s.admin, {
          clientUuid: next(),
          shiftId,
          lines: [{ productId: milk, qty: 1000 }],
          payments: [{ method: 'online', amount: 500_000 }],
        }),
      ),
    ).toMatch(/بدون شناسه پرداخت/);
  });

  it('a customer who cancels on the pay page ends the payment as failed', async () => {
    const p = await s.gateway.start(s.admin, { clientUuid: next(), shiftId, amount: 300_000 }, BASE);
    expect(customer(p.payUrl!, false)).toMatch(/Status=NOK$/);
    later();
    expect(await s.gateway.status(p.id, BASE)).toMatchObject({ status: 'failed', refId: null });
  });

  it('cancelled at the register before paying, it is never verified', async () => {
    const p = await s.gateway.start(s.admin, { clientUuid: next(), shiftId, amount: 300_000 }, BASE);
    expect((await s.gateway.cancel(p.id, BASE)).status).toBe('cancelled');
    // The customer pays later anyway: the store never verifies it, so the gateway gives it back.
    customer(p.payUrl!, true);
    later();
    expect((await s.gateway.status(p.id, BASE)).status).toBe('cancelled');
  });

  it('cancelled after the customer paid, it is kept for the receipt instead', async () => {
    const p = await s.gateway.start(s.admin, { clientUuid: next(), shiftId, amount: 300_000 }, BASE);
    customer(p.payUrl!, true);
    expect((await s.gateway.cancel(p.id, BASE)).status).toBe('paid');
  });

  it('the shift lists its QR payments, a paid one no receipt took marked', async () => {
    const list = await s.gateway.forShift(shiftId);
    expect(list.filter((p) => p.unmatched).map((p) => p.amount)).toEqual([1_000_000, 300_000]);
    expect(list.find((p) => p.saleId)?.unmatched).toBe(false);
  });

  it('closing the shift puts the QR money in the gateway account', async () => {
    const closed = await s.sales.closeShift(s.admin, shiftId, { countedCash: 0 });
    expect(closed.byMethod.online).toBe(500_000);
    const bank = (await s.treasury.listBankAccounts()).find((b) => b.id === bankId)!;
    expect(bank.balance).toBe(500_000);
  });
});

describe('expiry', () => {
  it('a payment not made in ten minutes expires; one made in time is still kept', async () => {
    let now = new Date('2026-12-17T12:00:00Z');
    const t = await createTestSystem({
      gatewayDriver: (_c, base) => simulatorDriver({ base }),
      clock: () => now,
    });
    try {
      const register = (await t.sales.listRegisters())[0]!;
      const { id: bank } = await t.treasury.createBankAccount(t.admin, { name: 'درگاه', bankName: 'ملت' });
      const current = await t.settings.get();
      await t.settings.update(t.admin, {
        ...current,
        gateway: { ...current.gateway, provider: 'simulator', bankAccountId: bank },
      });
      const shift = (await t.sales.openShift(t.admin, { registerId: register.id, openingCash: 0 })).id;
      const slow = await t.gateway.start(
        t.admin,
        { clientUuid: 'expiry-0001', shiftId: shift, amount: 200_000 },
        BASE,
      );
      const late = await t.gateway.start(
        t.admin,
        { clientUuid: 'expiry-0002', shiftId: shift, amount: 200_000 },
        BASE,
      );
      now = new Date(now.getTime() + 11 * 60_000);
      expect((await t.gateway.status(slow.id, BASE)).status).toBe('expired');
      customer(late.payUrl!, true);
      expect((await t.gateway.status(late.id, BASE)).status).toBe('paid');
    } finally {
      await t.close();
    }
  });
});

describe('Zarinpal adapter', () => {
  const MERCHANT = '1344b5d4-0048-11e8-94db-005056a205be';
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const reply = (answers: Record<string, unknown>) =>
    (async (url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      sent.push({ url: String(url), body });
      const kind = String(url).match(/payment\/(\w+)\.json$/)![1]!;
      return new Response(JSON.stringify(answers[kind]), { status: 200 });
    }) as typeof fetch;

  it('asks for a payment in Rial and gives the StartPay page', async () => {
    const z = zarinpalDriver({
      merchantId: MERCHANT,
      sandbox: false,
      fetch: reply({
        request: {
          data: {
            code: 100,
            message: 'Success',
            authority: 'A0000000000000000000000000000wwOGYpd',
            fee_type: 'Merchant',
            fee: 100,
          },
          errors: [],
        },
      }),
    });
    const started = await z.start({
      amount: 1_250_000,
      description: 'خرید',
      callbackUrl: 'https://shop.ir/pay/return',
      orderId: 'POS-7',
    });
    expect(started).toEqual({
      authority: 'A0000000000000000000000000000wwOGYpd',
      payUrl: 'https://payment.zarinpal.com/pg/StartPay/A0000000000000000000000000000wwOGYpd',
    });
    expect(sent.at(-1)).toEqual({
      url: 'https://payment.zarinpal.com/pg/v4/payment/request.json',
      body: {
        merchant_id: MERCHANT,
        amount: 1_250_000,
        currency: 'IRR',
        description: 'خرید',
        callback_url: 'https://shop.ir/pay/return',
        metadata: { order_id: 'POS-7' },
      },
    });
  });

  it('uses the sandbox host when asked', async () => {
    const z = zarinpalDriver({
      merchantId: MERCHANT,
      sandbox: true,
      fetch: reply({
        request: { data: { code: 100, authority: 'S000000000000000000000000000000abcde' }, errors: [] },
      }),
    });
    expect(
      (await z.start({ amount: 10_000, description: 'x', callbackUrl: 'https://a.ir', orderId: '1' })).payUrl,
    ).toBe('https://sandbox.zarinpal.com/pg/StartPay/S000000000000000000000000000000abcde');
  });

  it('turns a refusal into a Persian message', async () => {
    const z = zarinpalDriver({
      merchantId: MERCHANT,
      sandbox: false,
      fetch: reply({
        request: {
          data: [],
          errors: { code: -14, message: 'The callback URL domain does not match', validations: [] },
        },
      }),
    });
    await expect(
      z.start({
        amount: 10_000,
        description: 'x',
        callbackUrl: 'http://192.168.1.2/pay/return',
        orderId: '1',
      }),
    ).rejects.toThrow(/نشانی بازگشت با دامنه ثبت‌شده/);
  });

  it('reads the inquiry states and verifies (first time 100, again 101)', async () => {
    const answers: Record<string, unknown> = {
      inquiry: { data: { status: 'IN_BANK', code: 100 }, errors: [] },
    };
    const z = zarinpalDriver({ merchantId: MERCHANT, sandbox: false, fetch: reply(answers) });
    expect(await z.inquiry('A1')).toBe('pending');
    answers.inquiry = { data: { status: 'PAID', code: 100, message: 'Success' }, errors: [] };
    expect(await z.inquiry('A1')).toBe('paid');
    answers.inquiry = { message: 'Invalid authority', errors: { authority: ['Invalid authority.', '-54'] } };
    expect(await z.inquiry('A1')).toBe('pending');
    answers.inquiry = { data: { status: 'REVERSED', code: 100 }, errors: [] };
    expect(await z.inquiry('A1')).toBe('failed');

    answers.verify = {
      data: {
        code: 100,
        message: 'Verified',
        card_hash: 'X',
        card_pan: '502229******5995',
        ref_id: 201,
        fee_type: 'Merchant',
        fee: 0,
      },
      errors: [],
    };
    expect(await z.verify('A1', 1_250_000)).toEqual({ ok: true, refId: '201', cardPan: '502229******5995' });
    expect(sent.at(-1)!.body).toEqual({ merchant_id: MERCHANT, authority: 'A1', amount: 1_250_000 });
    answers.verify = {
      data: { code: 101, message: 'Verified', ref_id: 201, card_pan: '502229******5995' },
      errors: [],
    };
    expect(await z.verify('A1', 1_250_000)).toMatchObject({ ok: true, refId: '201' });
    answers.verify = { data: [], errors: { code: -51, message: 'Session is not valid' } };
    expect(await z.verify('A1', 1_250_000)).toEqual({ ok: false, message: 'پرداخت انجام نشد', final: true });
  });

  it('a gateway it cannot reach is a Persian error, not a crash', async () => {
    const z = zarinpalDriver({
      merchantId: MERCHANT,
      sandbox: false,
      fetch: (async () => {
        throw new TypeError('fetch failed');
      }) as typeof fetch,
    });
    await expect(
      z.start({ amount: 10_000, description: 'x', callbackUrl: 'https://a.ir', orderId: '1' }),
    ).rejects.toThrow(/ارتباط با زرین‌پال برقرار نشد/);
  });
});
