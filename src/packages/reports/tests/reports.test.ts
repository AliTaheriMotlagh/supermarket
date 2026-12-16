import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIso } from '#iran/jalali.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;
let milk: number;

beforeAll(async () => {
  s = await createTestSystem();
  const warehouseId = (await s.inventory.listWarehouses())[0]!.id;
  const unit = (await s.catalog.listUnits()).find((u) => u.name === 'عدد')!.id;
  ({ id: milk } = await s.catalog.create(s.admin, {
    name: 'شیر',
    unitId: unit,
    salePrice: 550_000,
    wholesalePrice: 450_000,
    minStock: 100_000,
  }));
  const { id: supplier } = await s.parties.create(s.admin, { name: 'لبنیات', isSupplier: true });
  await s.purchasing.create(s.admin, {
    supplierId: supplier,
    warehouseId,
    lines: [{ productId: milk, qty: 60_000, unitCost: 400_000 }],
  });
  const register = (await s.sales.listRegisters())[0]!;
  const shift = await s.sales.openShift(s.admin, { registerId: register.id });
  await s.sales.posSale(s.admin, {
    clientUuid: 'receipt-1',
    shiftId: shift.id,
    lines: [{ productId: milk, qty: 2_000 }],
    payments: [{ method: 'cash', amount: 1_100_000 }],
  });
  await s.sales.posSale(s.admin, {
    clientUuid: 'receipt-2',
    shiftId: shift.id,
    lines: [{ productId: milk, qty: 1_000 }],
    payments: [{ method: 'cash', amount: 550_000 }],
  });
});
afterAll(() => s.close());

describe('dashboard', () => {
  it("shows today's net sales, profit and basket, and what needs attention", async () => {
    const d = await s.reports.dashboard();
    expect(d.today).toEqual({
      sales: 1_500_000,
      receipts: 2,
      avgBasket: 825_000,
      profit: 300_000,
      returns: 0,
    });
    expect(d.last30).toHaveLength(30);
    expect(d.last30.at(-1)).toEqual({ date: todayIso(), sales: 1_500_000, profit: 300_000 });
    expect(d.topProducts[0]).toMatchObject({ productId: milk, qty: 3_000, sales: 1_500_000 });
    expect(d.lowStock.map((p) => [p.productId, p.qty])).toEqual([[milk, 57_000]]);
    expect([d.openShifts, d.payables]).toEqual([1, 26_400_000]);
  });
});

describe('sales reports', () => {
  it('rank products with cost and margin', async () => {
    const [row] = await s.reports.productSales({});
    expect(row).toMatchObject({
      productId: milk,
      qty: 3_000,
      sales: 1_500_000,
      cost: 1_200_000,
      profit: 300_000,
      marginBp: 2_000,
    });
  });

  it('summarise VAT for the seasonal return', async () => {
    const vat = await s.reports.vatSummary({});
    expect(vat).toMatchObject({
      salesBase: 1_500_000,
      salesVat: 150_000,
      purchasesBase: 24_000_000,
      purchasesVat: 2_400_000,
      payable: -2_250_000,
    });
  });

  it('value stock by category', async () => {
    expect(await s.reports.valuation()).toEqual([
      { categoryName: 'بدون گروه', products: 1, qty: 57_000, value: 22_800_000 },
    ]);
  });
});
