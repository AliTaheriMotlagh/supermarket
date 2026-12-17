// What a new store starts with: the cash in its boxes and the money in its banks, put on the books
// against the owner's capital in one opening voucher, once per fund.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toErrorResponse } from '#platform/errors.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;
let cash: number;
let bank: number;

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => toErrorResponse(e).body.error.message,
  );

beforeAll(async () => {
  s = await createTestSystem();
  cash = (await s.treasury.listCashBoxes())[0]!.id;
  ({ id: bank } = await s.treasury.createBankAccount(s.admin, { name: 'ملی جاری', bankName: 'ملی' }));
});
afterAll(() => s.close());

describe('opening balances', () => {
  it('puts the money of each fund against capital, in one opening voucher', async () => {
    const { voucherId } = await s.treasury.openingBalances(s.admin, {
      funds: [
        { kind: 'cash', id: cash, amount: 5_000_000 },
        { kind: 'bank', id: bank, amount: 120_000_000 },
      ],
    });
    expect((await s.treasury.listCashBoxes()).find((c) => c.id === cash)?.balance).toBe(5_000_000);
    expect((await s.treasury.listBankAccounts()).find((b) => b.id === bank)?.balance).toBe(120_000_000);
    const v = await s.accounting.getVoucher(voucherId);
    expect(v.source).toBe('opening');
    expect(v.lines.reduce((a, l) => a + l.debit, 0)).toBe(125_000_000);
    expect(v.lines.reduce((a, l) => a + l.credit, 0)).toBe(125_000_000);
  });

  it('is said once: a fund with money already moving through it is refused', async () => {
    expect(
      await failure(
        s.treasury.openingBalances(s.admin, { funds: [{ kind: 'cash', id: cash, amount: 1_000 }] }),
      ),
    ).toMatch(/گردش دارد/);
  });

  it('asks for at least one amount', async () => {
    expect(await failure(s.treasury.openingBalances(s.admin, { funds: [] }))).toMatch(/مبلغ/);
  });
});
