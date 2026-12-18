// The figures behind the dashboard and the reports hub, from real documents: a purchase, two receipts
// at the register (one on credit), back-dated charges and a payment from a customer, rent paid in cash.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, monthKey, monthsBetween, todayIso, WEEKDAYS } from '#iran/jalali.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;
let milk: number;
let customer: number;
let supplier: number;
let rent: number;
let warehouseId: number;
const today = todayIso();
const month = { from: addDays(today, -120), to: today };

beforeAll(async () => {
  s = await createTestSystem();
  warehouseId = (await s.inventory.listWarehouses())[0]!.id;
  const unit = (await s.catalog.listUnits()).find((u) => u.name === 'عدد')!.id;
  ({ id: milk } = await s.catalog.create(s.admin, { name: 'شیر', unitId: unit, salePrice: 550_000 }));
  await s.catalog.create(s.admin, { name: 'کره', unitId: unit, salePrice: 900_000 });
  ({ id: supplier } = await s.parties.create(s.admin, { name: 'لبنیات کوثر', isSupplier: true }));
  ({ id: customer } = await s.parties.create(s.admin, {
    name: 'رضا',
    isCustomer: true,
    creditLimit: 100_000_000,
  }));
  await s.purchasing.create(s.admin, {
    supplierId: supplier,
    warehouseId,
    lines: [{ productId: milk, qty: 60_000, unitCost: 400_000 }],
  });
  const register = (await s.sales.listRegisters())[0]!;
  const shift = await s.sales.openShift(s.admin, { registerId: register.id });
  await s.sales.posSale(s.admin, {
    clientUuid: 'analytics-1',
    shiftId: shift.id,
    lines: [{ productId: milk, qty: 2_000 }],
    payments: [{ method: 'cash', amount: 1_100_000 }],
  });
  await s.sales.posSale(s.admin, {
    clientUuid: 'analytics-2',
    shiftId: shift.id,
    customerId: customer,
    lines: [{ productId: milk, qty: 1_000 }],
    payments: [{ method: 'credit', amount: 550_000 }],
  });

  // Rezā's older charges, then a payment that settles the oldest part first.
  const receivable = await s.accounting.accountId('receivable');
  const otherIncome = await s.accounting.accountId('otherIncome');
  const detailId = (await s.parties.get(customer)).detailId;
  for (const [days, amount] of [
    [100, 3_000_000],
    [45, 2_000_000],
  ] as const)
    await s.accounting.createVoucher(
      s.admin,
      {
        date: addDays(today, -days),
        description: 'فروش نسیه قدیمی',
        lines: [
          { accountId: receivable, detailId, debit: amount },
          { accountId: otherIncome, credit: amount },
        ],
      },
      { post: true },
    );
  const cashBoxId = (await s.treasury.listCashBoxes())[0]!.id;
  await s.treasury.createDoc(s.admin, {
    kind: 'receipt',
    date: addDays(today, -10),
    partyId: customer,
    items: [{ method: 'cash', cashBoxId, amount: 1_000_000 }],
  });
  // Rent, paid from the cash box to an expense account.
  rent = (await s.accounting.listAccounts()).find((a) => a.type === 'expense' && a.level === 3)!.id;
  await s.treasury.createDoc(s.admin, {
    kind: 'payment',
    date: addDays(today, -5),
    accountId: rent,
    items: [{ method: 'cash', cashBoxId, amount: 8_000_000 }],
  });
});
afterAll(() => s.close());

describe('the store day by day', () => {
  it('gives every day of the period, with sales, profit, purchases and expenses', async () => {
    const days = await s.reports.daily({ from: addDays(today, -6), to: today });
    expect(days).toHaveLength(7);
    expect(days.at(-1)).toMatchObject({
      date: today,
      sales: 1_500_000,
      profit: 300_000,
      receipts: 2,
      purchases: 24_000_000,
    });
    expect(days.find((d) => d.date === addDays(today, -5))!.expenses).toBe(8_000_000);
    expect(days[0]).toMatchObject({ sales: 0, receipts: 0 });
  });
});

describe('breakdowns', () => {
  it('by product, payment method, customer and weekday', async () => {
    const products = await s.reports.breakdown({ by: 'product', ...month });
    expect(products).toEqual([
      { key: String(milk), label: 'شیر', amount: 1_500_000, profit: 300_000, qty: 3_000, count: 2 },
    ]);
    const payments = await s.reports.breakdown({ by: 'payment', ...month });
    expect(payments.map((p) => [p.label, p.amount])).toEqual([
      ['نقد', 1_100_000],
      ['نسیه (به حساب مشتری)', 550_000],
    ]);
    const customers = await s.reports.breakdown({ by: 'customer', ...month });
    expect(customers.map((c) => c.label).sort()).toEqual(['رضا', 'مشتری عمومی'].sort());
  });

  it('by weekday and hour, every column in its place and an empty one as zero', async () => {
    const weekdays = await s.reports.breakdown({ by: 'weekday', ...month });
    expect(weekdays.map((d) => d.label)).toEqual([...WEEKDAYS]);
    expect(weekdays.filter((d) => d.amount !== 0)).toHaveLength(1);
    const hours = await s.reports.breakdown({ by: 'hour', ...month });
    const keys = hours.map((h) => Number(h.key));
    expect(keys[0]).toBeLessThanOrEqual(8);
    expect(keys.at(-1)).toBeGreaterThanOrEqual(22);
    expect(keys).toEqual(keys.map((_, i) => keys[0]! + i));
    expect(hours.reduce((a, h) => a + h.amount, 0)).toBe(1_500_000);
    expect(hours.find((h) => h.key === '8')).toMatchObject({ label: 'ساعت ۸', count: expect.any(Number) });
  });

  it('by supplier and expense account', async () => {
    const suppliers = await s.reports.breakdown({ by: 'supplier', ...month });
    expect(suppliers).toEqual([
      { key: String(supplier), label: 'لبنیات کوثر', amount: 24_000_000, profit: null, qty: null, count: 1 },
    ]);
    const expenses = await s.reports.breakdown({ by: 'expense', ...month });
    expect(expenses.map((e) => [e.key, e.amount])).toEqual([[String(rent), 8_000_000]]);
  });

  it('refuses an unknown dimension in Persian', async () => {
    await expect(s.reports.breakdown({ by: 'colour' as never })).rejects.toThrow(/معتبر نیست/);
  });
});

describe('receivables by age', () => {
  it('settles the oldest charge first and ages what is left', async () => {
    const [rez] = await s.reports.aging({ side: 'receivable' });
    // 3,000,000 (100 days) − 1,000,000 paid = 2,000,000 over 90 days; 2,000,000 at 45 days; today's
    // credit sale is still in the open shift (posted when the shift closes).
    expect(rez).toMatchObject({
      partyId: customer,
      name: 'رضا',
      total: 4_000_000,
      buckets: [0, 2_000_000, 0, 2_000_000],
    });
    expect(rez!.oldest).toBe(addDays(today, -100));
  });

  it('owes the supplier for the purchase', async () => {
    const [row] = await s.reports.aging({ side: 'payable' });
    expect(row).toMatchObject({ partyId: supplier, total: 26_400_000, buckets: [26_400_000, 0, 0, 0] });
  });
});

describe('people', () => {
  it('what each customer and supplier did in the period, and where their account stands', async () => {
    const all = await s.reports.people(month);
    const rez = all.find((p) => p.partyId === customer)!;
    expect(rez).toMatchObject({
      name: 'رضا',
      isCustomer: true,
      receipts: 1,
      received: 1_000_000,
      balance: 4_000_000,
    });
    expect(rez.sales).toBeGreaterThan(0);
    expect(rez.last).toBe(today);
    const kowsar = all.find((p) => p.partyId === supplier)!;
    expect(kowsar).toMatchObject({ bills: 1, purchases: 24_000_000, balance: -26_400_000, sales: 0 });

    expect((await s.reports.people({ ...month, role: 'supplier' })).map((p) => p.partyId)).toEqual([
      supplier,
    ]);
    // A period with nothing in it lists nobody unless asked for everyone.
    const old = { from: addDays(today, -400), to: addDays(today, -300) };
    expect(await s.reports.people(old)).toEqual([]);
    const everyone = await s.reports.people({ ...old, active: '0' });
    expect(everyone.find((p) => p.partyId === customer)).toMatchObject({
      sales: 0,
      balance: 4_000_000,
      last: null,
    });
  });
});

describe('money in and out', () => {
  it('cash flow: what came in from people, what went to expenses, opening and closing', async () => {
    const f = await s.reports.cashFlow(month);
    expect(f.inflows).toEqual([{ key: 'receipt', label: 'دریافت از اشخاص', amount: 1_000_000 }]);
    expect(f.outflows).toEqual([{ key: 'expense', label: 'هزینه‌ها', amount: 8_000_000 }]);
    expect(f.closing - f.opening).toBe(-7_000_000);
    expect(f.months.reduce((a, m) => a + m.inflow - m.outflow, 0)).toBe(-7_000_000);
  });

  it('profit and loss by month, and expenses by account and month', async () => {
    const pnl = await s.reports.monthlyPnl(month);
    expect(pnl.map((m) => m.month)).toEqual(monthsBetween(month.from, month.to));
    expect(pnl.reduce((a, m) => a + m.revenue, 0)).toBe(5_000_000);
    expect(pnl.reduce((a, m) => a + m.netProfit, 0)).toBe(5_000_000 - 8_000_000);
    const [e] = await s.reports.expenses(month);
    expect(e).toMatchObject({
      accountId: rent,
      total: 8_000_000,
      months: { [monthKey(addDays(today, -5))]: 8_000_000 },
    });
  });
});

describe('stock that does not sell', () => {
  it('lists stocked products without a sale in the period', async () => {
    expect(await s.reports.deadStock({ days: 30 })).toEqual([]);
    // Nothing sells «tomorrow»: milk has stock and its last sale is today.
    const later = await s.reports.deadStock({ days: 1 });
    expect(later).toEqual([]);
  });
});

describe('the journal', () => {
  it('lists posted lines in order, with the period’s totals equal on both sides', async () => {
    const j = await s.reports.journal({ ...month, pageSize: 500 });
    expect(j.total).toBe(j.rows.length);
    expect(j.debit).toBe(j.credit);
    expect(j.rows.map((r) => r.date)).toEqual([...j.rows.map((r) => r.date)].sort());
  });
});

describe('a wholesale invoice', () => {
  it('counts as «نسیه» among payment methods: it went onto the customer’s account', async () => {
    const day = { from: today, to: today };
    const credit = async () =>
      (await s.reports.breakdown({ by: 'payment', ...day })).find((p) => p.key === 'credit')?.amount ?? 0;
    const before = await credit();
    const invoice = await s.sales.createInvoice(s.admin, {
      customerId: customer,
      warehouseId,
      lines: [{ productId: milk, qty: 2_000 }],
    });
    expect(await credit()).toBe(before + invoice.total);
  });
});
