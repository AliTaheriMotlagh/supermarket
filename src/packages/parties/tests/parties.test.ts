// Customers and suppliers brought in from another program's file, with their opening balances.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;
beforeAll(async () => {
  s = await createTestSystem();
});
afterAll(() => s.close());

describe('import from a file', () => {
  it('creates customers with their balances, updates known ones, and skips bad rows', async () => {
    const { id: known } = await s.parties.create(s.admin, {
      name: 'سوپر ستاره',
      isCustomer: true,
      mobile: '09121112233',
    });
    const rows = [
      {
        row: 2,
        name: 'بقالي علي',
        code: 'C-100',
        mobile: '۰۹۱۲۳۴۵۶۷۸۹',
        balance: 5_000_000,
        creditLimit: 20_000_000,
      },
      { row: 3, name: 'فروشگاه زنجیره‌ای امید', balance: -1_200_000 },
      // Found by mobile: only the address changes; its balance is already in the books.
      { row: 4, name: 'نام دیگر', mobile: '09121112233', address: 'خیابان آزادی', balance: 9_999_000 },
      { row: 5, name: 'کد ملی بد', nationalId: '1234567890' },
      { row: 6, mobile: '09120000000' },
    ];
    const check = await s.parties.importParties(s.admin, { rows, isCustomer: true, dryRun: true });
    expect([check.created, check.updated, check.balances, check.errors.map((e) => e.row)]).toEqual([
      2,
      1,
      2,
      [5, 6],
    ]);
    expect(check.errors.map((e) => e.message)).toEqual(['کد ملی نامعتبر است', 'نام خالی است']);
    expect((await s.parties.list({ q: 'امید' })).total).toBe(0);

    const done = await s.parties.importParties(s.admin, { rows, isCustomer: true });
    expect([done.created, done.updated, done.balances]).toEqual([2, 1, 2]);
    const ali = (await s.parties.list({ q: 'بقالی علی' })).rows[0]!;
    expect([ali.code, ali.mobile, ali.creditLimit, ali.balance, ali.kind]).toEqual([
      'C-100',
      '09123456789',
      20_000_000,
      5_000_000,
      'person',
    ]);
    const omid = (await s.parties.list({ q: 'امید' })).rows[0]!;
    expect([omid.balance, omid.kind]).toEqual([-1_200_000, 'company']);
    const star = await s.parties.get(known);
    expect([star.name, star.address, star.balance]).toEqual(['نام دیگر', 'خیابان آزادی', 0]);

    // The opening voucher balances against capital.
    const voucher = await s.accounting.getVoucher(done.voucherId!);
    const debit = voucher.lines.reduce((a, l) => a + l.debit, 0);
    expect(debit).toBe(voucher.lines.reduce((a, l) => a + l.credit, 0));
    expect(voucher.lines.find((l) => l.accountName === 'سرمایه')?.credit).toBe(3_800_000);

    // The same file again: nothing is duplicated and no balance is posted twice.
    const again = await s.parties.importParties(s.admin, { rows, isCustomer: true });
    expect([again.created, again.updated, again.balances, again.voucherId]).toEqual([0, 3, 0, null]);
  });

  it('suppliers owed money sit on payables', async () => {
    const done = await s.parties.importParties(s.admin, {
      rows: [{ row: 2, name: 'پخش البرز', balance: -40_000_000 }],
      isSupplier: true,
    });
    const alborz = (await s.parties.list({ q: 'پخش البرز' })).rows[0]!;
    expect([alborz.isSupplier, alborz.isCustomer, alborz.balance]).toEqual([true, false, -40_000_000]);
    const voucher = await s.accounting.getVoucher(done.voucherId!);
    expect(voucher.lines.find((l) => l.credit === 40_000_000)?.accountCode).toBe('30101');
  });

  it('needs to know whether the file holds customers or suppliers', async () => {
    await expect(s.parties.importParties(s.admin, { rows: [{ row: 1, name: 'x' }] })).rejects.toThrow(
      /مشتری‌اند یا تأمین‌کننده/,
    );
  });
});

describe('picking a party', () => {
  it('finds parties of one role, or of any role with the roles each has', async () => {
    const { id: both } = await s.parties.create(s.admin, {
      name: 'پخش لبنیات کوثر',
      isCustomer: true,
      isSupplier: true,
    });
    const { id: supplier } = await s.parties.create(s.admin, { name: 'پخش کوثر جنوب', isSupplier: true });
    const customers = await s.parties.options('customer', 'کوثر');
    expect(customers.map((p) => p.id)).toEqual([both]);
    const anyone = await s.parties.options('all', 'کوثر');
    expect(anyone.map((p) => [p.id, p.isCustomer, p.isSupplier]).sort()).toEqual(
      [
        [both, true, true],
        [supplier, false, true],
      ].sort(),
    );
  });
});
