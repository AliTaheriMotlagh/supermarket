import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toErrorResponse } from '#platform/errors.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;
let supplier: number;
let soda: number;
let carton: number;
let warehouseId: number;

const balance = async (code: string) =>
  (await s.accounting.trialBalance({ level: 3 }))
    .filter((r) => r.code === code)
    .reduce((a, r) => a + r.closing, 0);
const stockOf = async (id: number) =>
  (await s.inventory.stock({ pageSize: 500 })).rows.find((r) => r.productId === id)!;

beforeAll(async () => {
  s = await createTestSystem();
  warehouseId = (await s.inventory.listWarehouses())[0]!.id;
  const units = Object.fromEntries((await s.catalog.listUnits()).map((u) => [u.name, u.id]));
  carton = units['کارتن']!;
  ({ id: soda } = await s.catalog.create(s.admin, {
    name: 'نوشابه',
    unitId: units['عدد']!,
    salePrice: 300_000,
    units: [{ unitId: carton, factor: 24_000 }],
  }));
  ({ id: supplier } = await s.parties.create(s.admin, { name: 'پخش نوشابه', isSupplier: true }));
});
afterAll(() => s.close());

describe('purchase invoice', () => {
  it('brings stock in at net cost, records VAT paid and credits the supplier', async () => {
    const p = await s.purchasing.create(s.admin, {
      supplierId: supplier,
      warehouseId,
      supplierRef: 'F-1001',
      lines: [{ productId: soda, unitId: carton, qty: 10_000, unitCost: 6_000_000, discount: 600_000 }],
    });
    expect([p.gross, p.discount, p.vat, p.total]).toEqual([60_000_000, 600_000, 5_940_000, 65_340_000]);
    expect(await stockOf(soda)).toMatchObject({ qty: 240_000, value: 59_400_000, avgCost: 247_500 });
    expect((await s.catalog.get(soda)).lastCost).toBe(247_500);
    expect([await balance('10401'), await balance('10301'), await balance('30101')]).toEqual([
      59_400_000, 5_940_000, -65_340_000,
    ]);
  });

  it('returns goods at average cost, booking the price difference to cost of sales', async () => {
    const r = await s.purchasing.create(s.admin, {
      kind: 'return',
      supplierId: supplier,
      warehouseId,
      lines: [{ productId: soda, unitId: carton, qty: 1_000, unitCost: 6_000_000 }],
    });
    expect(r.total).toBe(6_600_000);
    expect((await stockOf(soda)).qty).toBe(216_000);
    expect(await balance('30101')).toBe(-65_340_000 + 6_600_000);
    expect(await balance('70101')).toBe(5_940_000 - 6_000_000);
    const tb = await s.accounting.trialBalance({ level: 3 });
    expect(tb.reduce((a, row) => a + row.closing, 0)).toBe(0);
  });

  it('lists purchases with their net sum', async () => {
    const list = await s.purchasing.list({});
    expect(list.total).toBe(2);
    expect(list.sum).toBe(65_340_000 - 6_600_000);
  });

  it('a customer who sells to the store becomes a supplier too; an inactive party is refused', async () => {
    const { id } = await s.parties.create(s.admin, { name: 'مشتری فروشنده', isCustomer: true });
    await s.purchasing.create(s.admin, {
      supplierId: id,
      warehouseId,
      lines: [{ productId: soda, qty: 1_000, unitCost: 10_000 }],
    });
    expect((await s.parties.get(id)).isSupplier).toBe(true);

    const { id: gone } = await s.parties.create(s.admin, {
      name: 'غیرفعال',
      isCustomer: true,
      isActive: false,
    });
    const error = await s.purchasing
      .create(s.admin, {
        supplierId: gone,
        warehouseId,
        lines: [{ productId: soda, qty: 1_000, unitCost: 1 }],
      })
      .catch((e) => toErrorResponse(e).body.error.message);
    expect(error).toMatch(/تأمین‌کننده.*فعال نیست/);
  });
});
