// The register prices the cart itself (instant totals, works while the server restarts); the server
// prices it again when the receipt arrives. A payment equal to the register's total must always be
// accepted: for any cart, both must agree to the Rial. A cart whose discounts the register already
// knows to be impossible is refused by the server with the very message the register showed.

import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { gtinCheckDigit } from '#barcode/index.ts';
import { toErrorResponse } from '#platform/errors.ts';
import { cartProblem, indexCatalog, priceCart, resolveScan } from '#pricing/cart.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;
let shiftId: number;
let units: Record<string, number>;
let uuid = 0;
const gtin = (body: string) => body + gtinCheckDigit(body);
const MILK = gtin('626000000001');

beforeAll(async () => {
  s = await createTestSystem();
  units = Object.fromEntries((await s.catalog.listUnits()).map((u) => [u.name, u.id]));
  const each = units['عدد']!;
  await s.catalog.create(s.admin, {
    name: 'شیر',
    unitId: each,
    salePrice: 500_000,
    consumerPrice: 550_000,
    barcodes: [{ code: MILK }],
  });
  await s.catalog.create(s.admin, { name: 'نان', unitId: each, salePrice: 50_000, vatExempt: true });
  await s.catalog.create(s.admin, {
    name: 'نوشابه',
    unitId: each,
    salePrice: 300_000,
    units: [{ unitId: units['کارتن']!, factor: 24_000, salePrice: 6_900_000 }],
  });
  await s.catalog.create(s.admin, {
    name: 'آب معدنی',
    unitId: each,
    salePrice: 123_456,
    units: [{ unitId: units['بسته']!, factor: 6_000 }],
  });
  await s.catalog.create(s.admin, {
    name: 'پنیر فله',
    unitId: units['کیلوگرم']!,
    salePrice: 5_230_000,
    isWeighable: true,
    scaleCode: 101,
  });
  const [register] = await s.sales.listRegisters();
  shiftId = (await s.sales.openShift(s.admin, { registerId: register!.id })).id;
});
afterAll(() => s.close());

async function agreeOnRandomCarts(runs: number) {
  const { items } = await s.catalog.posCatalog(0);
  const settings = await s.settings.get();
  const byId = new Map(items.map((i) => [i.id, i]));
  const line = fc
    .record({
      item: fc.constantFrom(...items),
      packed: fc.boolean(),
      n: fc.integer({ min: 1, max: 5_000 }),
      override: fc.option(fc.integer({ min: 1_000, max: 9_000_000 })),
      discount: fc.option(fc.integer({ min: 0, max: 200_000 })),
    })
    .map(({ item, packed, n, override, discount }) => {
      const unit = packed && item.units[0] ? item.units[0].unitId : null;
      return {
        productId: item.id,
        unitId: unit,
        qty: item.decimal && unit === null ? n : (1 + (n % 5)) * 1000,
        unitPrice: override ?? undefined,
        discount: discount ?? undefined,
      };
    });
  await fc.assert(
    fc.asyncProperty(
      fc.array(line, { minLength: 1, maxLength: 6 }),
      fc.option(fc.integer({ min: 0, max: 300_000 })),
      async (lines, invoiceDiscount) => {
        const opts = {
          invoiceDiscount: invoiceDiscount ?? undefined,
          rounding: { step: settings.pos.roundingStep, mode: settings.pos.roundingMode },
          maxDiscountBp: settings.pos.maxDiscountBp,
        };
        const itemOf = (id: number) => byId.get(id)!;
        const problem = cartProblem(lines, itemOf, opts);
        const local = priceCart(lines, itemOf, opts);
        const ring = s.sales.posSale(s.admin, {
          clientUuid: `agreement-${++uuid}`,
          shiftId,
          lines,
          invoiceDiscount: invoiceDiscount ?? undefined,
          payments: local.total > 0 ? [{ method: 'cash', amount: local.total }] : [],
        });
        if (problem) {
          expect(
            await ring.then(
              () => null,
              (e) => toErrorResponse(e).body.error.message,
            ),
          ).toBe(problem);
          return;
        }
        const sale = await ring;
        expect({ total: sale.total, vat: sale.vat, discount: sale.discount, savings: sale.savings }).toEqual({
          total: local.total,
          vat: local.vat,
          discount: local.discount,
          savings: local.savings,
        });
      },
    ),
    { numRuns: runs },
  );
}

describe('register and server price every cart the same', () => {
  test('default cash rounding (down to 100 Toman)', () => agreeOnRandomCarts(40));

  test('rounding to the nearest 1,000 Toman', async () => {
    await s.settings.update(s.admin, {
      ...(await s.settings.get()),
      pos: {
        ...(await s.settings.get()).pos,
        roundingStep: 10_000,
        roundingMode: 'nearest',
        maxDiscountBp: 2_000,
      },
    });
    await agreeOnRandomCarts(25);
  });
});

describe('scanning at the register', () => {
  test('barcodes, product codes and scale labels', async () => {
    const { items } = await s.catalog.posCatalog(0);
    const index = indexCatalog(items);
    const { scale } = await s.settings.get();
    expect(resolveScan(index, MILK, scale)?.item.name).toBe('شیر');
    const cheese = items.find((i) => i.name === 'پنیر فله')!;
    expect(resolveScan(index, cheese.code, scale)).toMatchObject({ item: { id: cheese.id }, qty: null });
    // 21 00101 01250 + check digit: item 101, 1.250 kg
    expect(resolveScan(index, gtin('210010101250'), scale)).toMatchObject({
      item: { id: cheese.id },
      qty: 1_250,
    });
    expect(resolveScan(index, gtin('210099901250'), scale)).toBeNull();
    expect(resolveScan(index, 'nothing', scale)).toBeNull();
  });

  test('a whole-number unit cannot be sold in fractions', async () => {
    const milk = (await s.catalog.posCatalog(0)).items.find((i) => i.name === 'شیر')!;
    await expect(
      s.sales.posSale(s.admin, {
        clientUuid: 'fraction-1',
        shiftId,
        lines: [{ productId: milk.id, qty: 1_500 }],
        payments: [{ method: 'cash', amount: 750_000 }],
      }),
    ).rejects.toThrow('مقدار «شیر» باید عدد صحیح باشد');
  });
});
