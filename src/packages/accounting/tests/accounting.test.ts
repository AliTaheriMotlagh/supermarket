import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Entry } from '#accounting/index.ts';
import { toErrorResponse } from '#platform/errors.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;
let customer: { id: number; detailId: number };
let cashBox: number;

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => toErrorResponse(e).body.error.message,
  );

const post = (date: string, entries: Entry[], source = 'sale') =>
  s.db.transaction((tx) => s.accounting.post(tx, s.admin, { date, description: 'آزمون', source, entries }));

const accountId = async (code: string) =>
  (await s.accounting.listAccounts()).find((a) => a.code === code)!.id;

const total = (rows: { debit: number; credit: number }[]) => ({
  debit: rows.reduce((a, r) => a + r.debit, 0),
  credit: rows.reduce((a, r) => a + r.credit, 0),
});

beforeAll(async () => {
  s = await createTestSystem();
  const { id } = await s.parties.create(s.admin, { name: 'فروشگاه نمونه', isCustomer: true });
  customer = { id, detailId: (await s.parties.get(id)).detailId };
  cashBox = await s.accounting.ensureDetail(s.db, { kind: 'cash_box', refId: 1, name: 'صندوق اصلی' });
});
afterAll(() => s.close());

describe('posting by role', () => {
  it('nets entries per account and detail and keeps the books balanced', async () => {
    const v = await post('2026-05-01', [
      { account: 'receivable', detail: { kind: 'party', refId: customer.id }, amount: 1_100_000 },
      { account: 'sales', amount: -600_000 },
      { account: 'sales', amount: -400_000 },
      { account: 'vatOut', amount: -100_000 },
    ]);
    const voucher = await s.accounting.getVoucher(v!.id);
    expect(voucher.status).toBe('posted');
    expect(voucher.total).toBe(1_100_000);
    expect(voucher.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual([
      ['10201', 1_100_000, 0],
      ['60101', 0, 1_000_000],
      ['30201', 0, 100_000],
    ]);

    const tb = await s.accounting.trialBalance({ level: 3 });
    const sums = total(tb);
    expect(sums.debit).toBe(sums.credit);
    expect(tb.find((r) => r.code === '10201')?.closing).toBe(1_100_000);
  });

  it('returns null when every amount nets to zero', async () => {
    expect(
      await post('2026-05-01', [
        { account: 'sales', amount: 5 },
        { account: 'sales', amount: -5 },
      ]),
    ).toBeNull();
  });

  it('refuses entries that do not balance, miss a required detail or use a non-posting account', async () => {
    expect(await failure(post('2026-05-01', [{ account: 'cash', detail: cashBox, amount: 10 }]))).toMatch(
      /تراز نیست/,
    );
    expect(
      await failure(
        post('2026-05-01', [
          { account: 'receivable', amount: 10 },
          { account: 'sales', amount: -10 },
        ]),
      ),
    ).toMatch(/بدون حساب تفصیلی/);
    expect(
      await failure(
        post('2026-05-01', [
          { account: 'cash', detail: customer.detailId, amount: 10 },
          { account: 'sales', amount: -10 },
        ]),
      ),
    ).toMatch(/تفصیلی از نوع «صندوق»/);
    expect(
      await failure(
        post('2026-05-01', [
          { account: 'cash', detail: cashBox, amount: 10 },
          { account: 'sales', detail: customer.detailId, amount: -10 },
        ]),
      ),
    ).toMatch(/تفصیلی نمی‌پذیرد/);
    expect(
      await failure(
        post('2026-05-01', [
          { account: await accountId('101'), amount: 10 },
          { account: 'sales', amount: -10 },
        ]),
      ),
    ).toMatch(/معین نیست/);
  });

  it('reports party balances from the books', async () => {
    const balances = await s.accounting.balances([customer.detailId]);
    expect(balances.get(customer.detailId)).toBe(1_100_000);
    expect((await s.parties.get(customer.id)).balance).toBe(1_100_000);
  });
});

describe('manual vouchers', () => {
  const lines = async (amount: number) => [
    { accountId: await accountId('80103'), debit: amount, credit: 0, description: 'قبض برق' },
    { accountId: await accountId('10101'), detailId: cashBox, debit: 0, credit: amount },
  ];

  it('keep a draft editable, then become immutable once confirmed', async () => {
    const draft = await s.accounting.createVoucher(s.admin, {
      date: '2026-06-10',
      description: 'هزینه برق',
      lines: await lines(50_000),
    });
    await s.accounting.updateVoucher(s.admin, draft.id, {
      date: '2026-06-11',
      description: 'هزینه برق خرداد',
      lines: await lines(70_000),
    });
    let v = await s.accounting.getVoucher(draft.id);
    expect([v.status, v.date, v.total, v.number]).toEqual(['draft', '2026-06-11', 70_000, draft.number]);
    expect((await s.accounting.trialBalance({ level: 3 })).find((r) => r.code === '80103')).toBeUndefined();

    await s.accounting.confirmVoucher(s.admin, draft.id);
    v = await s.accounting.getVoucher(draft.id);
    expect(v.status).toBe('posted');
    expect((await s.accounting.trialBalance({ level: 3 })).find((r) => r.code === '80103')?.closing).toBe(
      70_000,
    );

    expect(await failure(s.accounting.deleteVoucher(s.admin, draft.id))).toMatch(/فقط سند موقت/);
    expect(
      await failure(
        s.accounting.updateVoucher(s.admin, draft.id, {
          date: '2026-06-11',
          description: 'x',
          lines: await lines(1),
        }),
      ),
    ).toMatch(/فقط سند موقت/);
  });

  it('are corrected by a mirror-image reversal', async () => {
    const v = await s.accounting.createVoucher(
      s.admin,
      { date: '2026-06-12', description: 'اشتباه', lines: await lines(9_000) },
      { post: true },
    );
    const before = (await s.accounting.trialBalance({ level: 3 })).find((r) => r.code === '80103')!.closing;
    const r = await s.accounting.reverseVoucher(s.admin, v.id, '2026-06-13');
    const reversal = await s.accounting.getVoucher(r.id);
    expect(reversal.source).toBe('reversal');
    expect(reversal.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual([
      ['80103', 0, 9_000],
      ['10101', 9_000, 0],
    ]);
    expect((await s.accounting.trialBalance({ level: 3 })).find((r) => r.code === '80103')!.closing).toBe(
      before - 9_000,
    );
  });

  it('refuse a line that is both debit and credit, and an unbalanced voucher', async () => {
    const acc = await accountId('80103');
    await expect(
      s.accounting.createVoucher(s.admin, {
        date: '2026-06-12',
        description: 'x',
        lines: [
          { accountId: acc, debit: 5, credit: 5 },
          { accountId: acc, debit: 5 },
        ],
      }),
    ).rejects.toThrow(/یا بدهکار است یا بستانکار/);
    await expect(
      s.accounting.createVoucher(s.admin, {
        date: '2026-06-12',
        description: 'x',
        lines: [
          { accountId: acc, debit: 5 },
          { accountId: acc, credit: 4 },
        ],
      }),
    ).rejects.toThrow(/برابر نیست/);
  });

  it('renumber by date', async () => {
    const fy = await s.accounting.fiscalYearFor('2026-07-01');
    const late = await s.accounting.createVoucher(
      s.admin,
      { date: '2026-08-01', description: 'دیرتر', lines: await lines(1_000) },
      { post: true },
    );
    const early = await s.accounting.createVoucher(
      s.admin,
      { date: '2026-04-01', description: 'زودتر', lines: await lines(1_000) },
      { post: true },
    );
    expect(early.number).toBeGreaterThan(late.number);
    await s.accounting.renumber(s.admin, fy.id);
    const list = await s.accounting.listVouchers({ fiscalYearId: fy.id, page: 1, pageSize: 500 });
    const byDate = [...list.rows].sort((a, b) => a.number - b.number).map((v) => v.date);
    expect(byDate).toEqual([...byDate].sort());
    expect(list.rows.map((v) => v.number).sort((a, b) => a - b)).toEqual(list.rows.map((_, i) => i + 1));
  });

  it('are found by number in Persian digits or by words, with LIKE wildcards taken literally', async () => {
    const v = await s.accounting.createVoucher(s.admin, {
      date: '2026-09-01',
      description: 'تخفیف ۵۰٪_ویژه',
      lines: await lines(2_000),
    });
    const find = async (q: string) =>
      (await s.accounting.listVouchers({ q, page: 1, pageSize: 500 })).rows.map((r) => r.id);
    const persian = String(v.number).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]!);
    expect(await find(persian)).toContain(v.id);
    expect(await find('٪_ویژه')).toEqual([v.id]);
    expect(await find('%')).toEqual([]);
  });
});

describe('chart of accounts', () => {
  it('enforces the 1-2-2 code structure under the parent', async () => {
    const parent = await accountId('801');
    expect(
      await failure(s.accounting.createAccount(s.admin, { code: '8019', name: 'x', parentId: parent })),
    ).toMatch(/۵|5/);
    expect(
      await failure(s.accounting.createAccount(s.admin, { code: '70109', name: 'x', parentId: parent })),
    ).toMatch(/801/);
    const { id } = await s.accounting.createAccount(s.admin, {
      code: '80110',
      name: 'هزینه تبلیغات',
      parentId: parent,
    });
    const created = (await s.accounting.listAccounts()).find((a) => a.id === id)!;
    expect([created.level, created.type]).toEqual([3, 'expense']);
  });

  it('protects accounts the automatic postings rely on', async () => {
    const cash = (await s.accounting.listAccounts()).find((a) => a.code === '10101')!;
    expect(await failure(s.accounting.updateAccount(s.admin, cash.id, { code: '10109' }))).toMatch(/سیستمی/);
    expect(await failure(s.accounting.updateAccount(s.admin, cash.id, { isActive: false }))).toMatch(
      /ثبت خودکار/,
    );
    await s.accounting.updateAccount(s.admin, cash.id, { name: 'صندوق فروشگاه' });
    const renamed = (await s.accounting.listAccounts()).find((a) => a.id === cash.id)!;
    expect([renamed.name, renamed.detailKind, renamed.detailRequired]).toEqual([
      'صندوق فروشگاه',
      'cash_box',
      true,
    ]);
  });
});

describe('posting accounts', () => {
  it('point automatic vouchers at another account of the same kind, and back', async () => {
    const services = await s.accounting.createAccount(s.admin, {
      code: '60104',
      name: 'فروش خدمات',
      parentId: await accountId('601'),
    });
    const set = (map: Record<string, string>) => failure(s.accounting.setPostingAccounts(s.admin, map));
    expect(await set({ sales: '601' })).toMatch(/پنج رقمی/);
    expect(await set({ sales: '60999' })).toMatch(/پیدا نشد/);
    expect(await set({ sales: '70101' })).toMatch(/درآمد/);
    expect(await set({ receivable: '10301' })).toMatch(/تفصیلی اشخاص/);
    expect(await set({ vatIn: '10201' })).toMatch(/بدون تفصیلی/);
    expect(await set({ nothing: '60101' })).not.toBeNull();

    const list = await s.accounting.setPostingAccounts(s.admin, { sales: '60104', cash: '10101' });
    expect(list.find((p) => p.role === 'sales')).toEqual({
      role: 'sales',
      code: '60104',
      defaultCode: '60101',
      account: { id: services.id, name: 'فروش خدمات' },
    });
    // A role set to its own default is not stored as a change.
    expect((await s.settings.get()).accounts).toEqual({ sales: '60104' });

    const v = await post('2026-05-02', [
      { account: 'cash', detail: { kind: 'cash_box', refId: 1 }, amount: 50_000 },
      { account: 'sales', amount: -50_000 },
    ]);
    expect((await s.accounting.getVoucher(v!.id)).lines.map((l) => l.accountCode)).toEqual([
      '10101',
      '60104',
    ]);
    expect(await failure(s.accounting.updateAccount(s.admin, services.id, { isActive: false }))).toMatch(
      /ثبت خودکار/,
    );

    await s.accounting.setPostingAccounts(s.admin, {});
    expect((await s.settings.get()).accounts).toEqual({});
    const back = await post('2026-05-02', [
      { account: 'cash', detail: { kind: 'cash_box', refId: 1 }, amount: 10_000 },
      { account: 'sales', amount: -10_000 },
    ]);
    expect((await s.accounting.getVoucher(back!.id)).lines.map((l) => l.accountCode)).toEqual([
      '10101',
      '60101',
    ]);
    // Leave the books as the statements below expect them.
    for (const id of [v!.id, back!.id]) await s.accounting.reverseVoucher(s.admin, id);
  });
});

describe('statements', () => {
  it('balance sheet agrees with the income statement', async () => {
    await post('2026-05-02', [
      { account: 'cogs', amount: 700_000 },
      { account: 'inventory', amount: -700_000 },
    ]);
    const income = await s.accounting.incomeStatement({});
    const sheet = await s.accounting.balanceSheet({ to: '2027-03-20' });
    expect(sheet.difference).toBe(0);
    expect(sheet.currentProfit).toBe(income.netProfit);
    expect(income.grossProfit).toBe(1_000_000 - 700_000);
  });
});

describe('year-end closing', () => {
  it('moves profit to retained earnings and reopens permanent balances in the next year', async () => {
    const date = '2025-06-01'; // Jalali 1404
    await post(date, [
      { account: 'cash', detail: cashBox, amount: 2_000_000 },
      { account: 'capital', amount: -2_000_000 },
    ]);
    await post(date, [
      { account: 'cash', detail: cashBox, amount: 550_000 },
      { account: 'sales', amount: -500_000 },
      { account: 'vatOut', amount: -50_000 },
    ]);
    const fy = await s.accounting.fiscalYearFor(date);
    const result = await s.accounting.closeFiscalYear(s.admin, fy.id);
    const next = (await s.accounting.listFiscalYears()).find((y) => y.id === result.nextYearId)!;
    expect(next.startDate).toBe('2026-03-21');
    expect((await s.accounting.listFiscalYears()).find((y) => y.id === fy.id)?.status).toBe('closed');

    const opening = await s.accounting.getVoucher(result.openingVoucherId!);
    const amount = (code: string) =>
      opening.lines.filter((l) => l.accountCode === code).reduce((a, l) => a + l.debit - l.credit, 0);
    expect(amount('10101')).toBe(2_550_000);
    expect(amount('50101')).toBe(-2_000_000);
    expect(amount('50201')).toBe(-500_000);
    expect(amount('30201')).toBe(-50_000);
    expect(opening.lines.some((l) => l.accountCode.startsWith('6'))).toBe(false);

    // The closed year still reports its operating figures, and accepts nothing new.
    expect((await s.accounting.incomeStatement({ fiscalYearId: fy.id })).netProfit).toBe(500_000);
    expect(
      await failure(
        post(date, [
          { account: 'cash', detail: cashBox, amount: 1 },
          { account: 'sales', amount: -1 },
        ]),
      ),
    ).toMatch(/بسته شده/);
    expect(await failure(s.accounting.closeFiscalYear(s.admin, fy.id))).toMatch(/قبلاً بسته/);
  });

  it('refuses while drafts exist or a registered guard objects', async () => {
    const date = '2024-06-01'; // Jalali 1403
    const draft = await s.accounting.createVoucher(s.admin, {
      date,
      description: 'موقت',
      lines: [
        { accountId: await accountId('80103'), debit: 10, credit: 0 },
        { accountId: await accountId('10101'), detailId: cashBox, debit: 0, credit: 10 },
      ],
    });
    const fy = await s.accounting.fiscalYearFor(date);
    expect(await failure(s.accounting.closeFiscalYear(s.admin, fy.id))).toMatch(/سند موقت/);
    await s.accounting.deleteVoucher(s.admin, draft.id);
    s.accounting.addClosingGuard(async () => {
      throw new Error('guard');
    });
    await expect(s.accounting.closeFiscalYear(s.admin, fy.id)).rejects.toThrow('guard');
    expect((await s.accounting.listFiscalYears()).find((y) => y.id === fy.id)?.status).toBe('open');
  });
});
