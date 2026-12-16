// Server-side checkout on the embedded database: the cost of one receipt to the store server.

import { afterAll, expect, test } from 'vitest';
import { createTestSystem } from '#system/testing.ts';

const s = await createTestSystem();
afterAll(() => s.close());

test('recording a 10-line cash receipt stays under 25 ms on the embedded database', async ({ bench }) => {
  const unit = (await s.catalog.listUnits())[0]!.id;
  const ids: number[] = [];
  for (let i = 0; i < 40; i++)
    ids.push((await s.catalog.create(s.admin, { name: `کالای ${i}`, unitId: unit, salePrice: 100_000 })).id);
  const register = (await s.sales.listRegisters())[0]!;
  const shift = await s.sales.openShift(s.admin, { registerId: register.id, openingCash: 0 });
  let n = 0;
  const r = await bench('pos sale', async () => {
    const start = n * 10;
    n++;
    await s.sales.posSale(s.admin, {
      clientUuid: `bench-sale-${n}`,
      shiftId: shift.id,
      lines: Array.from({ length: 10 }, (_, i) => ({
        productId: ids[(start + i) % ids.length]!,
        qty: 1_000,
      })),
      payments: [{ method: 'cash', amount: 1_000_000 }],
    });
  }).run({ iterations: 200, time: 0 });
  expect(n).toBeGreaterThanOrEqual(200);
  expect(r.latency.mean).toBeLessThan(25);
});
