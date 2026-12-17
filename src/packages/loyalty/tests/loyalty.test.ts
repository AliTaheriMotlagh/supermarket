import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OPT_OUT } from '#contracts/loyalty.ts';
import { rows } from '#db/client.ts';
import { addDays, isoToJalali, todayIso } from '#iran/jalali.ts';
import type { Actor } from '#platform/actor.ts';
import { toErrorResponse } from '#platform/errors.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;
let cashier: Actor;
let shiftId: number;
let milk: number;
let uuid = 0;
let day = todayIso();
const monthDay = (iso: string) => {
  const j = isoToJalali(iso);
  return `${String(j.jm).padStart(2, '0')}-${String(j.jd).padStart(2, '0')}`;
};
const texts: { mobile: string; text: string }[] = [];

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => toErrorResponse(e).body.error.message,
  );

type Pay = { method: 'cash' | 'card' | 'points'; amount: number };
/** Milk is 500,000 Rial a unit, VAT included. */
const sell = (
  customerId: number | undefined,
  units: number,
  payments: Pay[],
  clientUuid = `club-sale-${++uuid}`,
) =>
  s.sales.posSale(cashier, {
    clientUuid,
    shiftId,
    customerId,
    lines: [{ productId: milk, qty: units * 1000 }],
    payments,
  });
const points = async (partyId: number) => (await s.loyalty.card(partyId))?.points ?? null;

beforeAll(async () => {
  s = await createTestSystem({
    clubSms: async (config, mobile, text) => {
      texts.push({ mobile, text });
      return config.provider === 'kavenegar';
    },
    clubToday: () => day,
  });
  const settings = await s.settings.get();
  await s.settings.update(s.admin, {
    ...settings,
    club: {
      ...settings.club,
      enabled: true,
      spendPerPoint: 100_000,
      pointValue: 1_000,
      minRedeem: 100,
      maxRedeemPercent: 50,
      expiryMonths: 12,
      welcomePoints: 50,
      birthdayPoints: 200,
      tiers: [
        { name: 'برنزی', minSpend: 0, earnPercent: 100 },
        { name: 'طلایی', minSpend: 10_000_000, earnPercent: 200 },
      ],
    },
  });
  const { id: userId } = await s.auth.createUser(s.admin, {
    username: 'cashier1',
    fullName: 'زهرا صندوقدار',
    roleId: await s.auth.roleIdByCode('cashier'),
    password: '123456',
  });
  cashier = (await s.auth.actorOf(userId))!;
  const register = (await s.sales.listRegisters())[0]!;
  const units = Object.fromEntries((await s.catalog.listUnits()).map((u) => [u.name, u.id]));
  ({ id: milk } = await s.catalog.create(s.admin, {
    name: 'شیر',
    unitId: units['عدد']!,
    salePrice: 500_000,
  }));
  await s.inventory.createDoc(s.admin, {
    kind: 'opening',
    warehouseId: register.warehouseId,
    lines: [{ productId: milk, qty: 1_000_000, unitCost: 400_000 }],
  });
  shiftId = (await s.sales.openShift(cashier, { registerId: register.id })).id;
});
afterAll(() => s.close());

describe('joining', () => {
  it('joins a new customer by mobile at the register, with the welcome gift', async () => {
    const card = await s.loyalty.join(cashier, {
      name: 'مریم احمدی',
      mobile: '۰۹۱۲ ۱۱۱ ۲۲۳۳',
      birthday: null,
    });
    expect([card.name, card.mobile, card.tier, card.points]).toEqual([
      'مریم احمدی',
      '09121112233',
      'برنزی',
      50,
    ]);
    expect((await s.loyalty.findByMobile('+989121112233'))?.partyId).toBe(card.partyId);
    expect(await failure(s.loyalty.join(cashier, { partyId: card.partyId, birthday: null }))).toMatch(
      /از پیش عضو/,
    );
    // A new club member is a cash customer: no credit until the store gives some.
    expect((await s.parties.get(card.partyId)).creditLimit).toBe(0);
  });

  it('joins an existing customer with that mobile instead of making another', async () => {
    const { id } = await s.parties.create(s.admin, {
      name: 'علی رضایی',
      mobile: '9351234567',
      isCustomer: true,
    });
    const card = await s.loyalty.join(cashier, { name: 'علی', mobile: '09351234567', birthday: '07-15' });
    expect(card.partyId).toBe(id);
  });

  it('refuses a mobile that is not one', async () => {
    expect(
      await failure(s.loyalty.join(cashier, { name: 'بی‌شماره', mobile: '12345678901', birthday: null })),
    ).toMatch(/موبایل/);
  });
});

describe('earning and spending at the register', () => {
  let member: number;
  beforeAll(async () => {
    member = (await s.loyalty.join(cashier, { name: 'سارا کریمی', mobile: '09120000001', birthday: null }))
      .partyId;
  });

  it('earns a point per 100,000 Rial; a customer outside the club earns nothing', async () => {
    await sell(member, 3, [{ method: 'cash', amount: 1_500_000 }]);
    expect(await points(member)).toBe(50 + 15);
    const { id: other } = await s.parties.create(s.admin, { name: 'غیرعضو', isCustomer: true });
    await sell(other, 1, [{ method: 'cash', amount: 500_000 }]);
    expect(await s.loyalty.card(other)).toBeNull();
  });

  it('a resent receipt never earns twice', async () => {
    await sell(member, 1, [{ method: 'cash', amount: 500_000 }], 'club-resent');
    await sell(member, 1, [{ method: 'cash', amount: 500_000 }], 'club-resent');
    expect(await points(member)).toBe(65 + 5);
  });

  it('spends points within the balance, the share of the receipt and the minimum, in whole points', async () => {
    // 70 points, below the minimum of 100.
    expect(
      await failure(
        sell(member, 1, [
          { method: 'points', amount: 70_000 },
          { method: 'cash', amount: 430_000 },
        ]),
      ),
    ).toMatch(/کافی نیست/);
    await s.loyalty.adjust(s.admin, member, { points: 930, note: 'جبران تأخیر' });
    // 1000 points but at most half of a 500,000 receipt: 250 points.
    expect(
      await failure(
        sell(member, 1, [
          { method: 'points', amount: 300_000 },
          { method: 'cash', amount: 200_000 },
        ]),
      ),
    ).toMatch(/حداکثر ۲۵۰ امتیاز/);
    expect(
      await failure(
        sell(member, 1, [
          { method: 'points', amount: 100_500 },
          { method: 'cash', amount: 399_500 },
        ]),
      ),
    ).toMatch(/مضرب/);
    expect(await failure(sell(undefined, 1, [{ method: 'points', amount: 500_000 }]))).toMatch(/عضو باشگاه/);

    const sale = await sell(member, 1, [
      { method: 'points', amount: 250_000 },
      { method: 'cash', amount: 250_000 },
    ]);
    expect(sale.payments.map((p) => p.method)).toEqual(['points', 'cash']);
    // 1000 − 250 spent + 2 earned on the 250,000 paid in money.
    expect(await points(member)).toBe(752);
  });

  it('a return takes back the points earned and gives back the points spent, as points', async () => {
    const sale = await sell(member, 2, [
      { method: 'points', amount: 500_000 },
      { method: 'cash', amount: 500_000 },
    ]);
    expect(await points(member)).toBe(752 - 500 + 5);
    const ret = await s.sales.posReturn(cashier, {
      clientUuid: `club-ret-${++uuid}`,
      shiftId,
      originalSaleId: sale.id,
      lines: [{ saleLineId: sale.lines[0]!.id, qty: 1_000 }],
    });
    // Half returned: 250 of the 500 points back, 3 of the 5 earned off (rounded), 250,000 in cash.
    expect(ret.payments).toEqual([
      { method: 'points', amount: 250_000, reference: null },
      { method: 'cash', amount: 250_000, reference: null },
    ]);
    expect(await points(member)).toBe(257 + 250 - 3);
    const second = await s.sales.posReturn(cashier, {
      clientUuid: `club-ret-${++uuid}`,
      shiftId,
      originalSaleId: sale.id,
      lines: [{ saleLineId: sale.lines[0]!.id, qty: 1_000 }],
    });
    // The rest: never more than the receipt earned and spent, all together.
    expect(second.payments[0]).toEqual({ method: 'points', amount: 250_000, reference: null });
    expect(await points(member)).toBe(504 + 250 - 2);
  });

  it('points paid are the club cost in the shift voucher, and the voucher balances', async () => {
    const summary = await s.sales.closeShift(cashier, shiftId, {
      countedCash: (await s.sales.shiftSummary(shiftId)).expectedCash,
    });
    expect(summary.status).toBe('closed');
    const [cost] = await rows<{ amount: number }>(
      s.db,
      sql`select coalesce(sum(vl.debit - vl.credit), 0)::bigint as amount from voucher_lines vl
          join accounts a on a.id = vl.account_id where a.code = '80109'`,
    );
    // Spent 250,000 + 500,000, given back 250,000 + 250,000.
    expect(Number(cost!.amount)).toBe(250_000);
    shiftId = (await s.sales.openShift(cashier, { registerId: (await s.sales.listRegisters())[0]!.id })).id;
  });

  it('a better level earns more', async () => {
    const { partyId } = await s.loyalty.join(cashier, {
      name: 'مشتری طلایی',
      mobile: '09120000002',
      birthday: null,
    });
    await sell(partyId, 20, [{ method: 'cash', amount: 10_000_000 }]);
    // 10,000,000 spent (this receipt included) reaches the second level: 200% of 100 points.
    expect(await s.loyalty.card(partyId)).toMatchObject({ tier: 'طلایی', points: 50 + 200 });
  });

  it('the ledger is append-only', async () => {
    expect(await failure(s.db.execute(sql`update club_points set points = 1`))).toBeTruthy();
  });
});

describe('expiry and birthdays', () => {
  it('expires granted points not spent, first in first out', async () => {
    const start = day;
    const { partyId } = await s.loyalty.join(cashier, {
      name: 'منقضی',
      mobile: '09120000003',
      birthday: null,
    });
    await sell(partyId, 10, [{ method: 'cash', amount: 5_000_000 }]); // +50, so 100
    await s.loyalty.adjust(s.admin, partyId, { points: -30, note: 'اصلاح' }); // 70 left
    day = addDays(start, 400);
    await s.loyalty.daily();
    // The 100 granted lapsed; the 30 used came out of them first: 70 expire.
    expect(await points(partyId)).toBe(0);
    await s.loyalty.daily();
    expect(await points(partyId)).toBe(0);
    day = start;
  });

  it('gives the birthday gift once a year', async () => {
    const j = isoToJalali(day);
    const md = `${String(j.jm).padStart(2, '0')}-${String(j.jd).padStart(2, '0')}`;
    const { partyId } = await s.loyalty.join(cashier, { name: 'تولد', mobile: '09120000004', birthday: md });
    expect((await s.loyalty.daily()).birthdays).toBe(1);
    expect((await s.loyalty.daily()).birthdays).toBe(0);
    expect(await points(partyId)).toBe(250);
  });

  it('gives those born on 30 Esfand their gift on the last day of a year without one', async () => {
    const start = day;
    const { partyId } = await s.loyalty.join(cashier, {
      name: 'اسفندی',
      mobile: '09129990001',
      birthday: '12-30',
    });
    try {
      day = '2027-03-20'; // 29 Esfand 1405; 1405 is not a leap year
      expect((await s.loyalty.daily()).birthdays).toBe(1);
      expect(await points(partyId)).toBe(50 + 200);
    } finally {
      day = start;
    }
  });

  it('gives a birthday gift missed while the store was closed, up to a week late', async () => {
    const start = day;
    const birthday = addDays(start, 30);
    const { partyId } = await s.loyalty.join(cashier, {
      name: 'تعطیلی',
      mobile: '09129990002',
      birthday: monthDay(birthday),
    });
    try {
      day = addDays(birthday, -1);
      expect((await s.loyalty.daily()).birthdays).toBe(0);
      day = addDays(birthday, 3); // closed on the day itself and the two after
      expect((await s.loyalty.daily()).birthdays).toBe(1);
      day = addDays(birthday, 4);
      expect((await s.loyalty.daily()).birthdays).toBe(0);
      expect(await points(partyId)).toBe(50 + 200);
    } finally {
      day = start;
    }
  });

  it('gives no gift for a birthday that passed before joining', async () => {
    await s.loyalty.join(cashier, {
      name: 'تازه‌وارد',
      mobile: '09129990003',
      birthday: monthDay(addDays(day, -3)),
    });
    expect((await s.loyalty.daily()).birthdays).toBe(0);
  });
});

describe('managing the club', () => {
  it('lists members by segment and finds them by mobile or name', async () => {
    const all = await s.loyalty.listMembers(s.admin, {});
    expect(all.total).toBeGreaterThanOrEqual(6);
    const found = await s.loyalty.listMembers(s.admin, { q: '۱۱۱۲۲۳۳' });
    expect(found.rows.map((m) => m.name)).toEqual(['مریم احمدی']);
    expect((await s.loyalty.listMembers(s.admin, { q: 'سارا' })).rows[0]?.purchases12m).toBeGreaterThan(0);
    expect((await s.loyalty.listMembers(s.admin, { segment: 'birthday' })).rows.map((m) => m.name)).toContain(
      'تولد',
    );
    const summary = await s.loyalty.summary(s.admin);
    expect(summary.members).toBe(all.total);
    expect(summary.byTier.reduce((a, t) => a + t.members, 0)).toBe(all.total);
    expect(summary.pointsValue).toBe(summary.points * 1_000);
    const detail = await s.loyalty.getMember(s.admin, found.rows[0]!.partyId);
    // Newest first; the expiry run a year on took her welcome gift.
    expect(detail.history.map((h) => h.kind)).toEqual(['expire', 'welcome']);
    expect(detail.nextTier).toEqual({ name: 'طلایی', left: 10_000_000 });
  });

  it('keeps the club screens to those allowed', async () => {
    expect(await failure(s.loyalty.listMembers(cashier, {}))).toMatch(/مجوز/);
    expect(await failure(s.loyalty.adjust(cashier, 1, { points: 5, note: 'تست' }))).toMatch(/مجوز/);
  });

  it('refuses taking more points than the member has', async () => {
    const { partyId } = await s.loyalty.join(cashier, {
      name: 'کم‌امتیاز',
      mobile: '09120000005',
      birthday: null,
    });
    expect(await failure(s.loyalty.adjust(s.admin, partyId, { points: -51, note: 'اصلاح' }))).toMatch(
      /موجودی/,
    );
  });

  it('saves the rules, refusing a first level above zero', async () => {
    const rules = (await s.settings.get()).club;
    expect(
      await failure(
        s.loyalty.saveRules(s.admin, { ...rules, tiers: [{ name: 'الف', minSpend: 5, earnPercent: 100 }] }),
      ),
    ).toMatch(/صفر/);
    expect((await s.loyalty.saveRules(s.admin, { ...rules, minRedeem: 10 })).minRedeem).toBe(10);
    await s.loyalty.saveRules(s.admin, rules);
  });
});

describe('texts to members', () => {
  it('needs the SMS panel, and never shows its key', async () => {
    expect(
      await failure(s.loyalty.sendCampaign(s.admin, { segment: 'all', text: 'تخفیف ویژه آخر هفته' })),
    ).toMatch(/پنل پیامک/);
    const panel = await s.loyalty.setSmsPanel(s.admin, {
      provider: 'kavenegar',
      apiKey: 'SECRET-KEY-1234',
      sender: '10004346',
    });
    expect(panel).toEqual({ provider: 'kavenegar', apiKeyHint: '…1234', sender: '10004346' });
    // Saving again without a key keeps the key.
    expect((await s.loyalty.setSmsPanel(s.admin, { provider: 'kavenegar', sender: '1000' })).apiKeyHint).toBe(
      '…1234',
    );
  });

  it('texts a segment by first name with the opt-out word, skipping those who opted out', async () => {
    const maryam = (await s.loyalty.findByMobile('09121112233'))!;
    await s.loyalty.updateMember(s.admin, maryam.partyId, { birthday: null, smsOptOut: true });
    texts.length = 0;
    const audience = await s.loyalty.audience(s.admin, 'all');
    const campaign = await s.loyalty.sendCampaign(s.admin, {
      segment: 'all',
      text: '{نام} عزیز، جشنواره میوه شروع شد',
    });
    expect(campaign).toMatchObject({ recipients: audience, sent: audience, failed: 0 });
    expect(texts.some((t) => t.mobile === '09121112233')).toBe(false);
    const sara = texts.find((t) => t.mobile === '09120000001')!;
    expect(sara.text).toBe(`سارا عزیز، جشنواره میوه شروع شد\n${OPT_OUT}`);
    expect((await s.loyalty.campaigns(s.admin)).rows[0]).toMatchObject({ segment: 'all', sent: audience });
  });

  it('a test text goes to one mobile and is not recorded', async () => {
    texts.length = 0;
    expect(
      await s.loyalty.sendCampaign(s.admin, { segment: 'all', text: 'آزمایش متن', testTo: '09129999999' }),
    ).toEqual({ test: true, sent: true });
    expect(texts.map((t) => t.mobile)).toEqual(['09129999999']);
    expect((await s.loyalty.campaigns(s.admin)).total).toBe(1);
  });

  it('texts the points after a purchase when the store wants it', async () => {
    const rules = (await s.settings.get()).club;
    await s.loyalty.saveRules(s.admin, { ...rules, smsAfterPurchase: true });
    texts.length = 0;
    const sara = (await s.loyalty.findByMobile('09120000001'))!;
    await sell(sara.partyId, 2, [{ method: 'cash', amount: 1_000_000 }]);
    await expect.poll(() => texts.length).toBe(1);
    expect(texts[0]!.text).toMatch(/۱۰ امتیاز گرفتید/);
  });

  it('texts a resent receipt once', async () => {
    texts.length = 0;
    const sara = (await s.loyalty.findByMobile('09120000001'))!;
    await sell(sara.partyId, 1, [{ method: 'cash', amount: 500_000 }], 'club-texted-once');
    await sell(sara.partyId, 1, [{ method: 'cash', amount: 500_000 }], 'club-texted-once');
    await expect.poll(() => texts.length).toBe(1);
    await new Promise((r) => setTimeout(r, 200));
    expect(texts).toHaveLength(1);
  });
});

describe('switched off', () => {
  it('neither earns nor spends, and the register finds no card', async () => {
    const settings = await s.settings.get();
    await s.settings.update(s.admin, { ...settings, features: { ...settings.features, club: false } });
    const sara = await s.loyalty.findByMobile('09120000001');
    expect(sara).toBeNull();
    expect(
      await failure(
        sell(undefined, 1, [
          { method: 'points', amount: 100_000 },
          { method: 'cash', amount: 400_000 },
        ]),
      ),
    ).toMatch(/خاموش/);
  });
});

describe('a store made by an earlier version', () => {
  it('gets the club cost account when it starts', async () => {
    const t = await createTestSystem();
    await t.db.execute(sql`delete from accounts where code = '80109'`);
    await t.accounting.seedChart();
    expect((await t.accounting.listAccounts()).find((a) => a.code === '80109')?.name).toBe(
      'هزینه باشگاه مشتریان',
    );
    await t.close();
  });
});
