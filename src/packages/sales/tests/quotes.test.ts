// Quotes (پیش‌فاکتور): offered at wholesale prices with VAT on top, nothing posted; accepted, they
// become an invoice at the quoted prices, once.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Actor } from '#platform/actor.ts';
import { toErrorResponse } from '#platform/errors.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;
let milk: number;
let customer: number;
let warehouseId: number;

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => toErrorResponse(e).body.error.message,
  );
const stock = async () =>
  (await s.inventory.stock({ pageSize: 500 })).rows.find((r) => r.productId === milk)!.qty;
const voucherCount = async () => (await s.accounting.listVouchers({ page: 1, pageSize: 500 })).total;

beforeAll(async () => {
  s = await createTestSystem();
  const units = Object.fromEntries((await s.catalog.listUnits()).map((u) => [u.name, u.id]));
  ({ id: milk } = await s.catalog.create(s.admin, {
    name: 'شیر',
    unitId: units['عدد']!,
    salePrice: 500_000,
    wholesalePrice: 420_000,
  }));
  ({ id: customer } = await s.parties.create(s.admin, { name: 'رستوران نمونه', isCustomer: true }));
  warehouseId = (await s.sales.listRegisters())[0]!.warehouseId;
  await s.inventory.createDoc(s.admin, {
    kind: 'opening',
    warehouseId,
    lines: [{ productId: milk, qty: 100_000, unitCost: 400_000 }],
  });
});
afterAll(() => s.close());

describe('quotes', () => {
  let quoteId: number;

  it('are priced like the invoice they become, with nothing posted or moved', async () => {
    const vouchers = await voucherCount();
    const q = await s.quotes.create(s.admin, {
      customerId: customer,
      lines: [{ productId: milk, qty: 10_000 }],
      note: 'برای ماه آینده',
    });
    quoteId = q.id;
    expect([q.status, q.base, q.vat, q.total]).toEqual(['open', 4_200_000, 420_000, 4_620_000]);
    expect(q.lines).toEqual([
      expect.objectContaining({
        productName: 'شیر',
        unitName: 'عدد',
        qty: 10_000,
        unitPrice: 420_000,
        total: 4_620_000,
      }),
    ]);
    expect(await voucherCount()).toBe(vouchers);
    expect(await stock()).toBe(100_000);
    const list = await s.quotes.list({ status: 'open' });
    expect(list.rows.map((r) => [r.number, r.customerName, r.total, r.itemCount])).toEqual([
      [q.number, 'رستوران نمونه', 4_620_000, 1],
    ]);
  });

  it('are changed while open, at an agreed price and with a validity date', async () => {
    const q = await s.quotes.update(s.admin, quoteId, {
      customerId: customer,
      validUntil: '2099-01-01',
      lines: [{ productId: milk, qty: 10_000, unitPrice: 400_000 }],
      invoiceDiscount: 100_000,
    });
    expect([q.validUntil, q.base, q.vat, q.total]).toEqual(['2099-01-01', 3_900_000, 390_000, 4_290_000]);
  });

  it('become one invoice at the quoted prices, and stay closed after', async () => {
    const q = await s.quotes.invoice(s.admin, quoteId, { warehouseId });
    expect(q.status).toBe('invoiced');
    const sale = await s.sales.getSale(q.saleId!);
    expect([sale.channel, sale.customerId, sale.total, sale.vat]).toEqual([
      'invoice',
      customer,
      4_290_000,
      390_000,
    ]);
    expect(sale.note).toContain('پیش‌فاکتور شماره');
    expect(q.saleNumber).toBe(sale.number);
    expect(await stock()).toBe(90_000);
    expect(await failure(s.quotes.invoice(s.admin, quoteId, { warehouseId }))).toMatch(/قبلاً فاکتور شده/);
    expect(
      await failure(
        s.quotes.update(s.admin, quoteId, { customerId: customer, lines: [{ productId: milk, qty: 1_000 }] }),
      ),
    ).toMatch(/قبلاً فاکتور شده/);
  });

  it('a cancelled quote never becomes an invoice', async () => {
    const q = await s.quotes.create(s.admin, {
      customerId: customer,
      lines: [{ productId: milk, qty: 1_000 }],
    });
    expect((await s.quotes.cancel(s.admin, q.id)).status).toBe('cancelled');
    expect(await failure(s.quotes.invoice(s.admin, q.id, { warehouseId }))).toMatch(/لغو شده/);
  });

  it('may be offered beyond the credit limit, but the invoice checks it and the quote stays open', async () => {
    const { id: small } = await s.parties.create(s.admin, {
      name: 'بقالی کوچک',
      isCustomer: true,
      creditLimit: 1_000_000,
    });
    const q = await s.quotes.create(s.admin, {
      customerId: small,
      lines: [{ productId: milk, qty: 10_000 }],
    });
    expect(await failure(s.quotes.invoice(s.admin, q.id, { warehouseId }))).toMatch(/اعتبار/);
    expect((await s.quotes.get(q.id)).status).toBe('open');
    expect(await stock()).toBe(90_000);
  });

  it('refuse a validity date before the quote, a supplier as customer, and a user who may not sell', async () => {
    expect(
      await failure(
        s.quotes.create(s.admin, {
          customerId: customer,
          date: '2026-05-01',
          validUntil: '2026-04-01',
          lines: [{ productId: milk, qty: 1_000 }],
        }),
      ),
    ).toMatch(/تاریخ اعتبار پیش از تاریخ پیش‌فاکتور/);
    const { id: gone } = await s.parties.create(s.admin, {
      name: 'پخش البرز',
      isCustomer: true,
      isActive: false,
    });
    expect(
      await failure(s.quotes.create(s.admin, { customerId: gone, lines: [{ productId: milk, qty: 1_000 }] })),
    ).toMatch(/مشتری انتخاب‌شده فعال نیست/);
    const { id: userId } = await s.auth.createUser(s.admin, {
      username: 'store1',
      fullName: 'انباردار',
      roleId: await s.auth.roleIdByCode('warehouse'),
      password: '123456',
    });
    const keeper = (await s.auth.actorOf(userId)) as Actor;
    expect(
      await failure(
        s.quotes.create(keeper, { customerId: customer, lines: [{ productId: milk, qty: 1_000 }] }),
      ),
    ).toBeTruthy();
  });
});
