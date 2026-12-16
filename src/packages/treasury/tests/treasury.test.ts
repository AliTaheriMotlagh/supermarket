import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toErrorResponse } from '#platform/errors.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;
let cash: number;
let bank: number;
let customer: number;
let supplier: number;

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => toErrorResponse(e).body.error.message,
  );

/** Debit-positive balance of a subsidiary account, optionally of one detail. */
const balance = async (code: string, detailName?: string) => {
  const tb = await s.accounting.trialBalance({ level: detailName ? 4 : 3 });
  return tb
    .filter((r) => r.code.startsWith(code) && (!detailName || r.name.endsWith(`/ ${detailName}`)))
    .reduce((a, r) => a + r.closing, 0);
};

const cheque = (serialNo: string, amount: number) => ({
  serialNo,
  bankName: 'ملت',
  dueDate: '2026-12-30',
  amount,
  sayadId: `${serialNo}`.padStart(16, '1'),
});

const chequeId = async (serialNo: string) => (await s.treasury.listCheques({ q: serialNo })).rows[0]!;

beforeAll(async () => {
  s = await createTestSystem();
  cash = (await s.treasury.listCashBoxes())[0]!.id;
  ({ id: bank } = await s.treasury.createBankAccount(s.admin, {
    name: 'ملت جاری',
    bankName: 'ملت',
    iban: 'IR160120000000001234567890',
  }));
  ({ id: customer } = await s.parties.create(s.admin, { name: 'مشتری الف', isCustomer: true }));
  ({ id: supplier } = await s.parties.create(s.admin, { name: 'پخش البرز', isSupplier: true }));
  // The customer owes 10,000,000 and we owe the supplier 8,000,000.
  await s.db.transaction(async (tx) => {
    await s.accounting.post(tx, s.admin, {
      date: '2026-06-01',
      description: 'مانده اولیه',
      source: 'manual',
      entries: [
        { account: 'receivable', detail: { kind: 'party', refId: customer }, amount: 10_000_000 },
        { account: 'payable', detail: { kind: 'party', refId: supplier }, amount: -8_000_000 },
        { account: 'capital', amount: -2_000_000 },
      ],
    });
  });
});
afterAll(() => s.close());

describe('receipts', () => {
  it('take cash, card and cheques in one document and credit the customer', async () => {
    const doc = await s.treasury.createDoc(s.admin, {
      kind: 'receipt',
      date: '2026-07-01',
      partyId: customer,
      items: [
        { method: 'cash', cashBoxId: cash, amount: 1_000_000 },
        { method: 'bank', bankAccountId: bank, amount: 2_000_000, reference: '123456' },
        { method: 'cheque', cheque: cheque('100001', 3_000_000) },
        { method: 'cheque', cheque: cheque('100002', 4_000_000) },
      ],
    });
    expect((await s.treasury.getDoc(doc.id)).amount).toBe(10_000_000);
    expect(await balance('10201', 'مشتری الف')).toBe(0);
    expect(await balance('10202', 'مشتری الف')).toBe(7_000_000);
    expect((await s.treasury.listCashBoxes())[0]!.balance).toBe(1_000_000);
    expect((await s.treasury.listBankAccounts())[0]!.balance).toBe(2_000_000);
    expect((await chequeId('100001')).actions).toEqual(['deposit', 'clear', 'bounce', 'return']);
  });
});

describe('received cheques', () => {
  it('go to the bank, then clear into it', async () => {
    const c = await chequeId('100001');
    await s.treasury.chequeAction(s.admin, c.id, {
      action: 'deposit',
      bankAccountId: bank,
      date: '2026-12-20',
    });
    expect(await balance('10203')).toBe(3_000_000);
    await s.treasury.chequeAction(s.admin, c.id, { action: 'clear', date: '2026-12-30' });
    expect(await balance('10203')).toBe(0);
    expect((await s.treasury.listBankAccounts())[0]!.balance).toBe(5_000_000);
    expect((await s.treasury.chequeHistory(c.id)).map((e) => e.toStatus)).toEqual([
      'in_hand',
      'deposited',
      'cleared',
    ]);
    expect(await failure(s.treasury.chequeAction(s.admin, c.id, { action: 'bounce' }))).toMatch(/مجاز نیست/);
  });

  it('can be endorsed to a supplier, and a bounce puts both debts back', async () => {
    const c = await chequeId('100002');
    await s.treasury.createDoc(s.admin, {
      kind: 'payment',
      date: '2026-07-05',
      partyId: supplier,
      items: [{ method: 'endorse', chequeId: c.id }],
    });
    expect((await chequeId('100002')).status).toBe('endorsed');
    expect(await balance('30101', 'پخش البرز')).toBe(-4_000_000);
    expect(await balance('10202', 'مشتری الف')).toBe(0);

    await s.treasury.chequeAction(s.admin, c.id, { action: 'bounce', date: '2026-12-31' });
    expect(await balance('10201', 'مشتری الف')).toBe(4_000_000);
    expect(await balance('30101', 'پخش البرز')).toBe(-8_000_000);
  });

  it('cannot be endorsed twice', async () => {
    const c = await chequeId('100002');
    expect(
      await failure(
        s.treasury.createDoc(s.admin, {
          kind: 'payment',
          partyId: supplier,
          items: [{ method: 'endorse', chequeId: c.id }],
        }),
      ),
    ).toMatch(/نزد صندوق نیست/);
  });
});

describe('payments', () => {
  it('issue our cheques against the supplier and clear them from the bank', async () => {
    await s.treasury.createDoc(s.admin, {
      kind: 'payment',
      date: '2026-07-10',
      partyId: supplier,
      items: [{ method: 'cheque', bankAccountId: bank, cheque: cheque('200001', 3_000_000) }],
    });
    expect(await balance('30102', 'پخش البرز')).toBe(-3_000_000);
    expect(await balance('30101', 'پخش البرز')).toBe(-5_000_000);
    const c = await chequeId('200001');
    expect(c.actions).toEqual(['clear', 'bounce', 'cancel']);
    await s.treasury.chequeAction(s.admin, c.id, { action: 'clear', date: '2026-12-30' });
    expect(await balance('30102', 'پخش البرز')).toBe(0);
    expect((await s.treasury.listBankAccounts())[0]!.balance).toBe(2_000_000);
  });

  it('pay expenses straight to an account', async () => {
    const rent = (await s.accounting.listAccounts()).find((a) => a.code === '80103')!;
    await s.treasury.createDoc(s.admin, {
      kind: 'payment',
      accountId: rent.id,
      items: [{ method: 'cash', cashBoxId: cash, amount: 400_000 }],
    });
    expect(await balance('80103')).toBe(400_000);
    expect((await s.treasury.listCashBoxes())[0]!.balance).toBe(600_000);
  });

  it('refuse a document with both or neither of party and account', async () => {
    await expect(
      s.treasury.createDoc(s.admin, {
        kind: 'payment',
        items: [{ method: 'cash', cashBoxId: cash, amount: 1 }],
      }),
    ).rejects.toThrow(/یا طرف حساب یا حساب مقابل/);
  });
});

describe('transfers', () => {
  it('move money between funds', async () => {
    await s.treasury.transfer(s.admin, {
      from: { cashBoxId: cash },
      to: { bankAccountId: bank },
      amount: 500_000,
    });
    expect((await s.treasury.listCashBoxes())[0]!.balance).toBe(100_000);
    expect((await s.treasury.listBankAccounts())[0]!.balance).toBe(2_500_000);
    const book = await s.treasury.fundBook('cash', cash);
    expect(book.closing).toBe(100_000);
    expect(
      await failure(
        s.treasury.transfer(s.admin, { from: { cashBoxId: cash }, to: { cashBoxId: cash }, amount: 1 }),
      ),
    ).toMatch(/یکی است/);
  });
});
