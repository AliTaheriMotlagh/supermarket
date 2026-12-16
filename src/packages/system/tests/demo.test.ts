// The demo store exercises every module together: a month of trading must leave consistent books.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_PASSWORD, seedDemo } from '#system/demo.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;

beforeAll(async () => {
  s = await createTestSystem();
  expect(await seedDemo(s, s.admin)).toBe(true);
}, 120_000);
afterAll(() => s.close());

describe('demo store', () => {
  it('has done every first-start step', async () => {
    expect(await s.setupProgress()).toEqual({
      store: true,
      bank: true,
      users: true,
      products: true,
      parties: true,
      stock: true,
      sale: true,
    });
  });

  it('runs only once', async () => {
    expect(await seedDemo(s, s.admin)).toBe(false);
  });

  it('leaves balanced books whose inventory matches the stock ledger', async () => {
    const tb = await s.accounting.trialBalance({ level: 4 });
    expect(tb.reduce((a, r) => a + r.closing, 0)).toBe(0);
    const inventory = tb.filter((r) => r.code.startsWith('10401')).reduce((a, r) => a + r.closing, 0);
    expect(inventory).toBe((await s.inventory.stock({ pageSize: 500 })).totalValue);
    expect((await s.accounting.balanceSheet({})).difference).toBe(0);
  });

  it('has staff who can sign in with the demo password', async () => {
    const session = await s.auth.login({ username: 'cashier', password: DEMO_PASSWORD });
    const me = await s.auth.me((await s.auth.resolve(session.token))!);
    expect(me.role.code).toBe('cashier');
  });

  it('fills the dashboard', async () => {
    const d = await s.reports.dashboard();
    expect(d.today.receipts).toBeGreaterThan(20);
    expect(d.last30.filter((x) => x.sales > 0).length).toBeGreaterThan(5);
    expect(d.pendingOrders).toBe(1);
    expect(d.chequesDue.length).toBe(2);
  });
});
