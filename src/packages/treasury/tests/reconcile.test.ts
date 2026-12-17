// Bank reconciliation: tick the book lines a statement shows until the statement's balance agrees, to
// the Rial; what is left open is money in transit, and the book balance is explained line by line.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatMoney } from '#iran/money.ts';
import { toErrorResponse } from '#platform/errors.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;
let bank: number;
let other: number;
let fees: number;
let customer: number;

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => toErrorResponse(e).body.error.message,
  );

const state = (date: string, bankAccountId = bank) => s.treasury.reconciliationState({ bankAccountId, date });

beforeAll(async () => {
  s = await createTestSystem();
  ({ id: bank } = await s.treasury.createBankAccount(s.admin, { name: 'ملت جاری', bankName: 'ملت' }));
  ({ id: other } = await s.treasury.createBankAccount(s.admin, { name: 'صادرات', bankName: 'صادرات' }));
  ({ id: customer } = await s.parties.create(s.admin, { name: 'مشتری الف', isCustomer: true }));
  fees = (await s.accounting.listAccounts()).find((a) => a.code === '80103')!.id;
  // Opening 10,000,000 on 1 Mehr; 4,000,000 in from the customer on the 5th; 1,500,000 out on the 9th.
  await s.treasury.openingBalances(s.admin, {
    date: '2026-09-23',
    funds: [
      { kind: 'bank', id: bank, amount: 10_000_000 },
      { kind: 'bank', id: other, amount: 3_000_000 },
    ],
  });
  await s.treasury.createDoc(s.admin, {
    kind: 'receipt',
    date: '2026-09-27',
    partyId: customer,
    items: [{ method: 'bank', bankAccountId: bank, amount: 4_000_000, reference: '123456' }],
  });
  await s.treasury.createDoc(s.admin, {
    kind: 'payment',
    date: '2026-10-01',
    accountId: fees,
    items: [{ method: 'bank', bankAccountId: bank, amount: 1_500_000 }],
  });
});
afterAll(() => s.close());

describe('bank reconciliation', () => {
  it('lists the book lines no statement has shown, with the book balance at the day', async () => {
    const st = await state('2026-10-22');
    expect(st).toMatchObject({
      bankAccountName: 'ملت جاری',
      bookBalance: 12_500_000,
      clearedBalance: 0,
      last: null,
    });
    expect(st.open.map((l) => l.amount)).toEqual([10_000_000, 4_000_000, -1_500_000]);
    // Up to an earlier day only what was in the books by then.
    const early = await state('2026-09-30');
    expect(early.bookBalance).toBe(14_000_000);
    expect(early.open).toHaveLength(2);
  });

  it('saves a statement only when the ticked lines come to its balance', async () => {
    const st = await state('2026-10-22');
    const [opening, receipt] = st.open;
    // The statement shows the opening and the deposit; our payment has not reached the bank yet.
    expect(
      await failure(
        s.treasury.reconcile(s.admin, {
          bankAccountId: bank,
          statementDate: '2026-10-22',
          statementBalance: 14_000_000,
          lineIds: [opening!.id],
        }),
      ),
    ).toBe(`مانده صورت‌حساب با ردیف‌های علامت‌خورده نمی‌خواند؛ اختلاف ${formatMoney(4_000_000)} است`);
    await s.treasury.reconcile(s.admin, {
      bankAccountId: bank,
      statementDate: '2026-10-22',
      statementBalance: 14_000_000,
      lineIds: [opening!.id, receipt!.id],
      note: 'صورت‌حساب مهر',
    });
    const after = await state('2026-10-22');
    expect(after.clearedBalance).toBe(14_000_000);
    expect(after.last).toMatchObject({ statementDate: '2026-10-22', statementBalance: 14_000_000 });
    // What is left explains the difference: book 12,500,000 = statement 14,000,000 − the payment in transit.
    expect(after.open.map((l) => l.amount)).toEqual([-1_500_000]);
    expect(after.bookBalance).toBe(after.clearedBalance + after.open.reduce((a, l) => a + l.amount, 0));
    const [history] = await s.treasury.listReconciliations({ bankAccountId: bank });
    expect(history).toMatchObject({ lineCount: 2, statementBalance: 14_000_000, note: 'صورت‌حساب مهر' });
  });

  it('refuses a line already shown, one of another account, one after the statement, an older statement', async () => {
    const shown = (await s.treasury.listReconciliations({ bankAccountId: bank }))[0]!;
    const st = await state('2026-11-21');
    const payment = st.open[0]!;
    const otherLine = (await state('2026-11-21', other)).open[0]!;
    const base = { bankAccountId: bank, statementDate: '2026-11-21', statementBalance: 12_500_000 };
    const { open: earlier } = await s.treasury.reconciliationState({
      bankAccountId: bank,
      date: '2026-10-22',
    });
    expect(earlier.some((l) => l.id === payment.id)).toBe(true);
    const clearedId = (await s.db.query.bankClearedLines.findFirst())!.voucherLineId;
    expect(await failure(s.treasury.reconcile(s.admin, { ...base, lineIds: [payment.id, clearedId] }))).toBe(
      'ردیفی انتخاب شده که در مغایرت‌گیری دیگری آمده است؛ صفحه را تازه کنید',
    );
    expect(await failure(s.treasury.reconcile(s.admin, { ...base, lineIds: [otherLine.id] }))).toBe(
      'ردیفی انتخاب شده که در دفتر این حساب بانکی نیست',
    );
    expect(
      await failure(
        s.treasury.reconcile(s.admin, { ...base, statementDate: '2026-09-30', lineIds: [payment.id] }),
      ),
    ).toMatch(/^تاریخ صورت‌حساب پیش از آخرین مغایرت‌گیری این حساب/);
    expect(shown.statementDate).toBe('2026-10-22');
  });

  it('takes back only the latest statement, and its lines are open again', async () => {
    const payment = (await state('2026-11-21')).open[0]!;
    await s.treasury.reconcile(s.admin, {
      bankAccountId: bank,
      statementDate: '2026-11-21',
      statementBalance: 12_500_000,
      lineIds: [payment.id],
    });
    const [latest, first] = await s.treasury.listReconciliations({ bankAccountId: bank });
    expect(await failure(s.treasury.undoReconciliation(s.admin, first!.id))).toBe(
      'فقط آخرین مغایرت‌گیری هر حساب برگشت‌پذیر است',
    );
    await s.treasury.undoReconciliation(s.admin, latest!.id);
    const st = await state('2026-11-21');
    expect(st.open.map((l) => l.id)).toEqual([payment.id]);
    expect(st.clearedBalance).toBe(14_000_000);
  });

  it('a month without movement agrees with nothing ticked', async () => {
    const payment = (await state('2026-11-21')).open[0]!;
    await s.treasury.reconcile(s.admin, {
      bankAccountId: bank,
      statementDate: '2026-11-21',
      statementBalance: 12_500_000,
      lineIds: [payment.id],
    });
    await s.treasury.reconcile(s.admin, {
      bankAccountId: bank,
      statementDate: '2026-12-21',
      statementBalance: 12_500_000,
      lineIds: [],
    });
    expect((await s.treasury.listReconciliations({ bankAccountId: bank })).map((r) => r.lineCount)).toEqual([
      0, 1, 2,
    ]);
  });
});
