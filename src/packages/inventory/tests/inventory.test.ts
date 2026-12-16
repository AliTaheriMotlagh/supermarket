import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toErrorResponse } from '#platform/errors.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;
let main: number;
let branch: number;
let rice: number;
let oil: number;

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => toErrorResponse(e).body.error.message,
  );

const stockOf = async (productId: number, warehouseId?: number) =>
  (await s.inventory.stock({ warehouseId, pageSize: 500 })).rows.find((r) => r.productId === productId)!;

const balance = async (code: string) =>
  (await s.accounting.trialBalance({ level: 3 })).find((r) => r.code === code)?.closing ?? 0;

/** Moves goods the way sales and purchases do: inside a transaction of their own. */
const move = (
  warehouseId: number,
  moves: { productId: number; qty: number; value?: number }[],
  forbidNegative?: boolean,
) =>
  s.db.transaction((tx) =>
    s.inventory.applyMoves(tx, {
      docType: 'test',
      docId: 1,
      date: '2026-07-01',
      warehouseId,
      moves,
      forbidNegative,
    }),
  );

beforeAll(async () => {
  s = await createTestSystem();
  main = (await s.inventory.listWarehouses())[0]!.id;
  ({ id: branch } = await s.inventory.createWarehouse(s.admin, { code: '2', name: 'انبار شعبه' }));
  const unit = (await s.catalog.listUnits()).find((u) => u.name === 'کیلوگرم')!.id;
  ({ id: rice } = await s.catalog.create(s.admin, {
    name: 'برنج هاشمی',
    unitId: unit,
    salePrice: 2_000_000,
  }));
  ({ id: oil } = await s.catalog.create(s.admin, { name: 'روغن', unitId: unit, salePrice: 1_000_000 }));
});
afterAll(() => s.close());

describe('moving weighted average cost', () => {
  it('values receipts at cost and issues at the running average', async () => {
    await s.inventory.createDoc(s.admin, {
      kind: 'opening',
      date: '2026-04-01',
      warehouseId: main,
      lines: [{ productId: rice, qty: 10_000, unitCost: 1_000_000 }],
    });
    await move(main, [{ productId: rice, qty: 10_000, value: 13_000_000 }]); // second lot at 1,300,000 / kg
    const [issued] = await move(main, [{ productId: rice, qty: -5_000 }]);
    expect(issued).toBe(-5_750_000); // average 1,150,000 / kg
    expect(await stockOf(rice, main)).toMatchObject({ qty: 15_000, value: 17_250_000, avgCost: 1_150_000 });
  });

  it('takes exactly the remaining value with the last unit', async () => {
    await move(main, [{ productId: oil, qty: 3_000, value: 1_000 }]);
    const values = await move(main, [
      { productId: oil, qty: -1_000 },
      { productId: oil, qty: -2_000 },
    ]);
    expect(values).toEqual([-333, -667]);
    expect(await stockOf(oil, main)).toMatchObject({ qty: 0, value: 0 });
  });

  it('follows the negative-stock policy', async () => {
    expect(await failure(move(main, [{ productId: oil, qty: -1_000 }], true))).toMatch(
      /موجودی «روغن» کافی نیست/,
    );
    await move(main, [{ productId: oil, qty: -1_000 }], false);
    expect((await stockOf(oil, main)).qty).toBe(-1_000);
  });
});

describe('stock documents', () => {
  it('post opening stock against capital and shortages against shrinkage', async () => {
    expect(await balance('10401')).toBe(10_000_000);
    expect(await balance('50101')).toBe(-10_000_000);
    await s.inventory.createDoc(s.admin, {
      kind: 'adjust_out',
      date: '2026-07-02',
      warehouseId: main,
      lines: [{ productId: rice, qty: 1_000 }],
    });
    expect(await balance('70102')).toBe(1_150_000);
    expect(await balance('10401')).toBe(10_000_000 - 1_150_000);
  });

  it('transfer at cost between warehouses without touching the books', async () => {
    const before = await balance('10401');
    const doc = await s.inventory.createDoc(s.admin, {
      kind: 'transfer',
      date: '2026-07-03',
      warehouseId: main,
      toWarehouseId: branch,
      lines: [{ productId: rice, qty: 4_000 }],
    });
    expect(await stockOf(rice, branch)).toMatchObject({ qty: 4_000, value: 4_600_000 });
    expect((await stockOf(rice, main)).qty).toBe(10_000);
    expect(await balance('10401')).toBe(before);
    expect((await s.inventory.getDoc(doc.id)).voucherId).toBeNull();
  });

  it('refuse a transfer to the same warehouse', async () => {
    await expect(
      s.inventory.createDoc(s.admin, {
        kind: 'transfer',
        warehouseId: main,
        toWarehouseId: main,
        lines: [{ productId: rice, qty: 1 }],
      }),
    ).rejects.toThrow(/انبار مقصد/);
  });
});

describe('stocktake', () => {
  it('adjusts counted products from their current book quantity and posts the difference', async () => {
    const { id } = await s.inventory.startStocktake(s.admin, { warehouseId: branch, date: '2026-07-10' });
    expect(await failure(s.inventory.startStocktake(s.admin, { warehouseId: branch }))).toMatch(/باز است/);
    await s.inventory.countStocktake(s.admin, id, { counts: [{ productId: rice, counted: 3_000 }] });
    await s.inventory.countStocktake(s.admin, id, { counts: [{ productId: rice, counted: 3_500 }] }); // recount wins
    const sheet = await s.inventory.stocktakeSheet(id);
    expect(sheet.find((r) => r.productId === rice)).toMatchObject({ bookQty: 4_000, counted: 3_500 });

    const shrinkageBefore = await balance('70102');
    const result = await s.inventory.finishStocktake(s.admin, id);
    expect(result).toEqual({ surplus: 0, shortage: 575_000 });
    expect((await stockOf(rice, branch)).qty).toBe(3_500);
    expect(await balance('70102')).toBe(shrinkageBefore + 575_000);
    const doc = await s.inventory.getDoc(id);
    expect([doc.status, doc.lines[0]?.systemQty]).toEqual(['posted', 4_000]);
  });
});

describe('kardex', () => {
  it('lists every move with running balances', async () => {
    const k = await s.inventory.kardex({
      productId: rice,
      warehouseId: main,
      from: '2026-03-21',
      to: '2026-12-31',
    });
    expect(k.opening).toEqual({ qty: 0, value: 0 });
    expect(k.rows.map((r) => r.balanceQty)).toEqual([10_000, 20_000, 15_000, 14_000, 10_000]);
    expect(k.rows.at(-1)?.balanceValue).toBe((await stockOf(rice, main)).value);
  });
});
