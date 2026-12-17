// Recurring expenses (rent, bills): each due period becomes a payment from its fund to its account,
// and the due day moves on by whole Jalali months.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { jalaliToIso } from '#iran/jalali.ts';
import { toErrorResponse } from '#platform/errors.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;
let cash: number;
let bank: number;
let rent: number;
let bills: number;

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => toErrorResponse(e).body.error.message,
  );

const accountBalance = async (code: string) =>
  (await s.accounting.trialBalance({ level: 3 }))
    .filter((r) => r.code === code)
    .reduce((a, r) => a + r.closing, 0);

beforeAll(async () => {
  s = await createTestSystem();
  cash = (await s.treasury.listCashBoxes())[0]!.id;
  ({ id: bank } = await s.treasury.createBankAccount(s.admin, { name: 'ملت جاری', bankName: 'ملت' }));
  await s.treasury.openingBalances(s.admin, {
    date: '2026-04-01',
    funds: [
      { kind: 'cash', id: cash, amount: 50_000_000 },
      { kind: 'bank', id: bank, amount: 200_000_000 },
    ],
  });
  const chart = await s.accounting.listAccounts();
  rent = chart.find((a) => a.code === '80102')!.id;
  bills = chart.find((a) => a.code === '80103')!.id;
});
afterAll(() => s.close());

const AZAR_1 = jalaliToIso(1405, 9, 1);

describe('recurring expenses', () => {
  it('pays the rent when due and moves to the same day of the next Jalali month', async () => {
    const { id } = await s.treasury.createRecurring(s.admin, {
      name: 'اجاره مغازه',
      accountId: rent,
      amount: 30_000_000,
      method: 'bank',
      bankAccountId: bank,
      nextDate: AZAR_1,
    });
    const before = (await s.treasury.listRecurring(AZAR_1)).find((r) => r.id === id)!;
    expect(before).toMatchObject({ due: true, fundName: 'ملت جاری', accountName: 'اجاره', everyMonths: 1 });

    const paid = await s.treasury.recordRecurring(s.admin, id, { date: AZAR_1 });
    expect(paid.nextDate).toBe(jalaliToIso(1405, 10, 1));
    expect(await accountBalance('80102')).toBe(30_000_000);
    expect((await s.treasury.listBankAccounts())[0]!.balance).toBe(170_000_000);
    const doc = await s.treasury.getDoc(paid.docId);
    expect(doc).toMatchObject({ kind: 'payment', amount: 30_000_000, accountName: 'اجاره' });
    expect(doc.description).toBe('اجاره مغازه - آذر ۱۴۰۵');

    const after = (await s.treasury.listRecurring(AZAR_1)).find((r) => r.id === id)!;
    expect(after).toMatchObject({ due: false, lastDocId: paid.docId, lastDocNumber: doc.number });
  });

  it('records the amount of this period for a bill that varies, from cash, every two months', async () => {
    const { id } = await s.treasury.createRecurring(s.admin, {
      name: 'قبض برق',
      accountId: bills,
      amount: 2_000_000,
      method: 'cash',
      cashBoxId: cash,
      everyMonths: 2,
      nextDate: AZAR_1,
    });
    const paid = await s.treasury.recordRecurring(s.admin, id, { date: AZAR_1, amount: 2_450_000 });
    expect(paid.nextDate).toBe(jalaliToIso(1405, 11, 1));
    expect(await accountBalance('80103')).toBe(2_450_000);
    expect((await s.treasury.listCashBoxes())[0]!.balance).toBe(47_550_000);
    // The template keeps its usual amount.
    expect((await s.treasury.listRecurring()).find((r) => r.id === id)!.amount).toBe(2_000_000);
  });

  it('skips a period without paying', async () => {
    const { id } = await s.treasury.createRecurring(s.admin, {
      name: 'شارژ ساختمان',
      accountId: bills,
      amount: 1_000_000,
      method: 'cash',
      cashBoxId: cash,
      everyMonths: 12,
      nextDate: jalaliToIso(1405, 6, 31),
    });
    const before = await accountBalance('80103');
    expect((await s.treasury.skipRecurring(s.admin, id)).nextDate).toBe(jalaliToIso(1406, 6, 31));
    expect(await accountBalance('80103')).toBe(before);
  });

  it('changes, pauses and removes a template; a paused one is not paid', async () => {
    const { id } = await s.treasury.createRecurring(s.admin, {
      name: 'اینترنت',
      accountId: bills,
      amount: 900_000,
      method: 'cash',
      cashBoxId: cash,
      nextDate: AZAR_1,
    });
    await s.treasury.updateRecurring(s.admin, id, {
      name: 'اینترنت',
      accountId: bills,
      amount: 1_100_000,
      method: 'bank',
      bankAccountId: bank,
      nextDate: AZAR_1,
      isActive: false,
    });
    const r = (await s.treasury.listRecurring(AZAR_1)).find((x) => x.id === id)!;
    expect(r).toMatchObject({
      amount: 1_100_000,
      method: 'bank',
      cashBoxId: null,
      isActive: false,
      due: false,
    });
    expect(await failure(s.treasury.recordRecurring(s.admin, id))).toBe('هزینه «اینترنت» غیرفعال است');
    expect(await failure(s.treasury.skipRecurring(s.admin, id))).toBe('هزینه «اینترنت» غیرفعال است');
    await s.treasury.deleteRecurring(s.admin, id);
    expect((await s.treasury.listRecurring()).some((x) => x.id === id)).toBe(false);
    expect(await failure(s.treasury.deleteRecurring(s.admin, id))).toMatch(/یافت نشد|پیدا نشد/);
  });

  it('refuses an account that takes no payment, and a missing fund', async () => {
    const chart = await s.accounting.listAccounts();
    const group = chart.find((a) => a.code === '801')!.id;
    const receivable = chart.find((a) => a.code === '10201')!.id;
    const base = {
      name: 'هزینه',
      amount: 1_000,
      method: 'cash' as const,
      cashBoxId: cash,
      nextDate: AZAR_1,
    };
    expect(await failure(s.treasury.createRecurring(s.admin, { ...base, accountId: group }))).toMatch(
      /حساب معین فعال نیست/,
    );
    expect(await failure(s.treasury.createRecurring(s.admin, { ...base, accountId: receivable }))).toMatch(
      /بدون حساب تفصیلی سند نمی‌خورد/,
    );
    expect(
      await failure(s.treasury.createRecurring(s.admin, { ...base, accountId: bills, cashBoxId: null })),
    ).toBe('صندوق یا حساب بانکی پرداخت را انتخاب کنید');
    expect(
      await failure(s.treasury.createRecurring(s.admin, { ...base, accountId: bills, everyMonths: 13 })),
    ).toBe('دوره تکرار نامعتبر است');
  });
});
