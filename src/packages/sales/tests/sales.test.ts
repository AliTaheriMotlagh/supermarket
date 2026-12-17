import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIso } from '#iran/jalali.ts';
import type { Actor } from '#platform/actor.ts';
import { toErrorResponse } from '#platform/errors.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;
let cashier: Actor;
let register: { id: number; name: string; warehouseId: number; cashBoxId: number };
let milk: number;
let bread: number;
let soda: number;
let carton: number;
let customer: number;
let shiftId: number;
let uuid = 0;

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => toErrorResponse(e).body.error.message,
  );

const nextUuid = () => `test-uuid-${++uuid}`;
const stock = async (productId: number) =>
  (await s.inventory.stock({ pageSize: 500 })).rows.find((r) => r.productId === productId)!.qty;
const balance = async (code: string, detail?: string) =>
  (await s.accounting.trialBalance({ level: detail ? 4 : 3 }))
    .filter((r) => r.code.startsWith(code) && (!detail || r.name.endsWith(`/ ${detail}`)))
    .reduce((a, r) => a + r.closing, 0);

const sell = (
  lines: { productId: number; qty: number; unitId?: number; discount?: number }[],
  payments: { method: 'cash' | 'card' | 'credit' | 'transfer'; amount: number }[],
  extra: Record<string, unknown> = {},
  actor = cashier,
) => s.sales.posSale(actor, { clientUuid: nextUuid(), shiftId, lines, payments, ...extra });

beforeAll(async () => {
  s = await createTestSystem();
  const { id: userId } = await s.auth.createUser(s.admin, {
    username: 'cashier1',
    fullName: 'زهرا صندوقدار',
    roleId: await s.auth.roleIdByCode('cashier'),
    password: '123456',
  });
  cashier = (await s.auth.actorOf(userId))!;
  register = (await s.sales.listRegisters())[0]!;
  const units = Object.fromEntries((await s.catalog.listUnits()).map((u) => [u.name, u.id]));
  carton = units['کارتن']!;
  ({ id: milk } = await s.catalog.create(s.admin, {
    name: 'شیر',
    unitId: units['عدد']!,
    salePrice: 500_000,
    wholesalePrice: 420_000,
    consumerPrice: 550_000,
  }));
  ({ id: bread } = await s.catalog.create(s.admin, {
    name: 'نان',
    unitId: units['عدد']!,
    salePrice: 50_000,
    vatExempt: true,
  }));
  ({ id: soda } = await s.catalog.create(s.admin, {
    name: 'نوشابه',
    unitId: units['عدد']!,
    salePrice: 300_000,
    units: [{ unitId: carton, factor: 24_000, salePrice: 6_900_000 }],
  }));
  ({ id: customer } = await s.parties.create(s.admin, {
    name: 'رستوران نمونه',
    isCustomer: true,
    creditLimit: 3_000_000,
  }));
  await s.inventory.createDoc(s.admin, {
    kind: 'opening',
    warehouseId: register.warehouseId,
    lines: [
      { productId: milk, qty: 100_000, unitCost: 400_000 },
      { productId: soda, qty: 240_000, unitCost: 250_000 },
      { productId: bread, qty: 50_000, unitCost: 40_000 },
    ],
  });
});
afterAll(() => s.close());

describe('shifts', () => {
  it('one open shift per cashier', async () => {
    const shift = await s.sales.openShift(cashier, { registerId: register.id, openingCash: 2_000_000 });
    shiftId = shift.id;
    expect(shift.status).toBe('open');
    expect(await failure(s.sales.openShift(cashier, { registerId: register.id }))).toMatch(/شیفت باز دارید/);
    expect((await s.sales.myShift(cashier))?.id).toBe(shiftId);
  });

  it('no one else sells on it', async () => {
    expect(
      await failure(
        sell([{ productId: milk, qty: 1_000 }], [{ method: 'cash', amount: 500_000 }], {}, s.admin),
      ),
    ).toMatch(/کاربر دیگری/);
  });
});

describe('POS sale', () => {
  it('prices with VAT included, sells packs, gives change and moves stock', async () => {
    const sale = await sell(
      [
        { productId: milk, qty: 2_000 },
        { productId: soda, qty: 1_000, unitId: carton },
        { productId: bread, qty: 3_000 },
      ],
      [{ method: 'cash', amount: 8_050_000 }],
      { cashTendered: 8_100_000 },
    );
    expect(sale.total).toBe(8_050_000);
    expect(sale.change).toBe(50_000);
    expect(sale.vat).toBe(90_909 + 627_273);
    expect(sale.savings).toBe(100_000);
    expect(sale.lines.map((l) => [l.name, l.unitName, l.qty, l.total])).toEqual([
      ['شیر', 'عدد', 2_000, 1_000_000],
      ['نوشابه', 'کارتن', 1_000, 6_900_000],
      ['نان', 'عدد', 3_000, 150_000],
    ]);
    expect([await stock(milk), await stock(soda), await stock(bread)]).toEqual([98_000, 216_000, 47_000]);
  });

  it('is idempotent on the terminal id', async () => {
    const input = {
      clientUuid: 'same-receipt-1',
      shiftId,
      lines: [{ productId: milk, qty: 1_000 }],
      payments: [{ method: 'cash' as const, amount: 500_000 }],
    };
    const [a, b] = await Promise.all([s.sales.posSale(cashier, input), s.sales.posSale(cashier, input)]);
    const c = await s.sales.posSale(cashier, input);
    expect(new Set([a.id, b.id, c.id]).size).toBe(1);
    expect(await stock(milk)).toBe(97_000);
  });

  it('rounds the total down to the cash step', async () => {
    await s.catalog.update(s.admin, bread, {
      name: 'نان',
      unitId: (await s.catalog.get(bread)).unitId,
      salePrice: 50_300,
      vatExempt: true,
    });
    const sale = await sell([{ productId: bread, qty: 1_000 }], [{ method: 'cash', amount: 50_000 }]);
    expect([sale.total, sale.rounding]).toEqual([50_000, -300]);
  });

  it('keeps the time of a sale sent late from the offline outbox, inside its shift', async () => {
    const opened = new Date((await s.sales.myShift(cashier))!.openedAt).getTime();
    const ring = (soldAt: string) =>
      sell([{ productId: bread, qty: 1_000 }], [{ method: 'cash', amount: 50_000 }], { soldAt });
    const mid = new Date(Math.floor((opened + Date.now()) / 2)).toISOString();
    expect((await ring(mid)).at).toBe(mid);
    // A device clock that is wrong cannot move a sale out of its shift.
    expect((await ring('2020-01-01T08:00:00.000Z')).at).toBe(new Date(opened).toISOString());
    const late = await ring('2099-01-01T08:00:00.000Z');
    expect(new Date(late.at).getTime()).toBeLessThanOrEqual(Date.now());
    expect(late.date).toBe(todayIso());
  });

  it('requires payments to match the total exactly', async () => {
    expect(
      await failure(sell([{ productId: milk, qty: 1_000 }], [{ method: 'cash', amount: 400_000 }])),
    ).toMatch(/برابر نیست/);
  });

  it('checks the cashier may discount, sell on credit and use the card reader', async () => {
    expect(
      await failure(
        sell([{ productId: milk, qty: 1_000, discount: 10_000 }], [{ method: 'cash', amount: 490_000 }]),
      ),
    ).toMatch(/تخفیف در صندوق/);
    expect(
      await failure(
        sell([{ productId: milk, qty: 1_000 }], [{ method: 'credit', amount: 500_000 }], {
          customerId: customer,
        }),
      ),
    ).toMatch(/فروش نسیه/);
    expect(
      await failure(sell([{ productId: milk, qty: 1_000 }], [{ method: 'card', amount: 500_000 }])),
    ).toMatch(/کارتخوان/);
  });
});

describe('credit sales', () => {
  it('respect the customer credit limit, counting unposted shift sales', async () => {
    const shift2 = await s.sales.openShift(s.admin, {
      registerId: (
        await s.sales.createRegister(s.admin, {
          name: 'صندوق ۲',
          warehouseId: register.warehouseId,
          cashBoxId: register.cashBoxId,
        })
      ).id,
    });
    const credit = (qty: number) =>
      s.sales.posSale(s.admin, {
        clientUuid: nextUuid(),
        shiftId: shift2.id,
        customerId: customer,
        lines: [{ productId: milk, qty }],
        payments: [{ method: 'credit', amount: qty * 500 }],
      });
    await credit(4_000); // 2,000,000
    expect(await failure(credit(3_000))).toMatch(/سقف اعتبار/); // would reach 3,500,000
    await credit(2_000); // exactly 3,000,000
    await s.sales.closeShift(s.admin, shift2.id, { countedCash: 0 });
    expect(await balance('10201', 'رستوران نمونه')).toBe(3_000_000);
  });
});

describe('POS return', () => {
  it('refunds the share of the original line and restocks at original cost', async () => {
    const sale = await sell([{ productId: milk, qty: 3_000 }], [{ method: 'cash', amount: 1_500_000 }]);
    const before = await stock(milk);
    const ret = await s.sales.posReturn(cashier, {
      clientUuid: nextUuid(),
      shiftId,
      originalSaleId: sale.id,
      lines: [{ saleLineId: sale.lines[0]!.id, qty: 1_000 }],
    });
    expect([ret.kind, ret.total, ret.payments[0]?.method]).toEqual(['return', 500_000, 'cash']);
    expect(await stock(milk)).toBe(before + 1_000);
    expect((await s.sales.getSale(sale.id)).lines[0]?.returnedQty).toBe(1_000);
    expect(
      await failure(
        s.sales.posReturn(cashier, {
          clientUuid: nextUuid(),
          shiftId,
          originalSaleId: sale.id,
          lines: [{ saleLineId: sale.lines[0]!.id, qty: 2_500 }],
        }),
      ),
    ).toMatch(/حداکثر مقدار قابل مرجوع/);
  });
});

describe('closing the shift', () => {
  it('posts one balanced voucher with cash over/short', async () => {
    const open = await s.sales.myShift(cashier);
    const counted = open!.expectedCash - 10_000;
    const closed = await s.sales.closeShift(cashier, shiftId, { countedCash: counted });
    expect([closed.status, closed.variance]).toEqual(['closed', -10_000]);
    expect(closed.expectedCash).toBe(2_000_000 + closed.byMethod.cash);

    const voucher = await s.accounting.getVoucher(closed.voucherId!);
    const sum = (k: 'debit' | 'credit') => voucher.lines.reduce((a, l) => a + l[k], 0);
    expect(sum('debit')).toBe(sum('credit'));
    expect(voucher.lines.find((l) => l.accountCode === '80108')?.debit).toBe(10_000);
    expect(await failure(s.sales.closeShift(cashier, shiftId, { countedCash: 0 }))).toMatch(/قبلاً بسته/);
  });

  it('cash in the box equals what was counted, net of the opening float', async () => {
    const shift = await s.sales.shiftSummary(shiftId);
    const box = (await s.treasury.listCashBoxes()).find((c) => c.id === register.cashBoxId)!;
    expect(box.balance).toBe(shift.countedCash! - shift.openingCash);
  });

  it('blocks closing the fiscal year while any shift is open', async () => {
    const reg = await s.sales.createRegister(s.admin, {
      name: 'صندوق ۳',
      warehouseId: register.warehouseId,
      cashBoxId: register.cashBoxId,
    });
    await s.sales.openShift(cashier, { registerId: reg.id });
    const fy = await s.accounting.fiscalYearFor('2026-12-16');
    expect(await failure(s.accounting.closeFiscalYear(s.admin, fy.id))).toMatch(/شیفت باز/);
  });
});

describe('invoices', () => {
  it('sell wholesale with VAT on top, on the customer account, posted at once', async () => {
    const { id } = await s.parties.create(s.admin, { name: 'سوپرمارکت محله', isCustomer: true });
    const inv = await s.sales.createInvoice(s.admin, {
      customerId: id,
      warehouseId: register.warehouseId,
      lines: [{ productId: milk, qty: 10_000 }],
    });
    expect([inv.channel, inv.vatInclusive, inv.total, inv.vat]).toEqual([
      'invoice',
      false,
      4_620_000,
      420_000,
    ]);
    expect(await balance('10201', 'سوپرمارکت محله')).toBe(4_620_000);
    expect((await s.accounting.getVoucher(inv.voucherId!)).source).toBe('sale');

    const ret = await s.sales.createInvoiceReturn(s.admin, {
      originalSaleId: inv.id,
      lines: [{ saleLineId: inv.lines[0]!.id, qty: 2_000 }],
    });
    expect(ret.total).toBe(924_000);
    expect(await balance('10201', 'سوپرمارکت محله')).toBe(4_620_000 - 924_000);
  });
});

describe('books after a day of trading', () => {
  it('stay balanced, with inventory on the books equal to the stock valuation', async () => {
    const tb = await s.accounting.trialBalance({ level: 3 });
    expect(tb.reduce((a, r) => a + r.closing, 0)).toBe(0);
    expect(await balance('10401')).toBe((await s.inventory.stock({ pageSize: 500 })).totalValue);
  });
});

describe('POS discounts', () => {
  // The administrator rings these up on a register shift of their own.
  let adminShift: number;
  const sellAsAdmin = (
    lines: { productId: number; qty: number; discount?: number }[],
    payments: { method: 'cash'; amount: number }[],
    extra: Record<string, unknown> = {},
  ) => s.sales.posSale(s.admin, { clientUuid: nextUuid(), shiftId: adminShift, lines, payments, ...extra });
  beforeAll(async () => {
    const other = await s.sales.createRegister(s.admin, {
      name: 'صندوق آزمون تخفیف',
      warehouseId: register.warehouseId,
      cashBoxId: register.cashBoxId,
    });
    adminShift = (await s.sales.openShift(s.admin, { registerId: other.id })).id;
  });
  afterAll(() => s.sales.closeShift(s.admin, adminShift, { countedCash: 450_000 }));

  it('refuses a discount larger than the line or the receipt instead of shrinking it', async () => {
    expect(
      await failure(
        sellAsAdmin(
          [{ productId: milk, qty: 1_000, discount: 600_000 }],
          [{ method: 'cash', amount: 0 }],
          {},
        ),
      ),
    ).toBe('تخفیف ردیف ۱ (۶۰,۰۰۰ تومان) از مبلغ آن (۵۰,۰۰۰ تومان) بیشتر است');
    expect(
      await failure(
        sellAsAdmin([{ productId: milk, qty: 1_000 }], [{ method: 'cash', amount: 0 }], {
          invoiceDiscount: 510_000,
        }),
      ),
    ).toMatch(/تخفیف فاکتور .* از جمع فاکتور .* بیشتر است/);
  });

  it('holds receipts to the store discount cap', async () => {
    const settings = await s.settings.get();
    await s.settings.update(s.admin, { ...settings, pos: { ...settings.pos, maxDiscountBp: 1_000 } });
    try {
      expect(
        await failure(
          sellAsAdmin(
            [{ productId: milk, qty: 1_000, discount: 60_000 }],
            [{ method: 'cash', amount: 440_000 }],
            {},
          ),
        ),
      ).toMatch(/سقف تخفیف صندوق/);
      const ok = await sellAsAdmin(
        [{ productId: milk, qty: 1_000, discount: 50_000 }],
        [{ method: 'cash', amount: 450_000 }],
        {},
      );
      expect(ok.discount).toBe(50_000);
    } finally {
      await s.settings.update(s.admin, settings);
    }
  });
});
