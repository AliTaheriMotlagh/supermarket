/**
 * باشگاه مشتریان (docs/adr/0013): customers join with their mobile, earn points on what they buy at
 * the register, and spend them there as a payment method. Points live in an append-only ledger
 * (`club_points`): a member's balance is its sum. A receipt earns and spends at most once (unique per
 * sale and kind), so a resent receipt never doubles them.
 *
 * Money: spending points pays part of a receipt from the store's club cost (account role `loyalty`);
 * prices, VAT and the receipt total stay as they are. The sales module calls in (`redeemIn`,
 * `earnIn`, `returnIn`); this module never calls sales.
 *
 * Expiry is first in, first out, in the member's favour: points granted up to a date expire only by
 * what was not spent since. `daily` writes the expiries and birthday gifts that are due.
 */
import { eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Page } from '#contracts/common.ts';
import {
  AdjustInput,
  type Campaign,
  CampaignInput,
  CampaignQuery,
  type ClubCard,
  type ClubMember,
  type ClubMemberDetail,
  ClubMemberQuery,
  ClubRules,
  type ClubSegment,
  type ClubSummary,
  JoinInput,
  MemberUpdate,
  NAME_TOKEN,
  OPT_OUT,
  type PointKind,
  type PointsEntry,
  pointsFor,
  redeemable,
  type SmsPanel,
  SmsPanelInput,
  tierOf,
} from '#contracts/loyalty.ts';
import { type Db, isoTs, rows, searchWords } from '#db/client.ts';
import { clubCampaigns, clubMembers, clubPoints, clubSms } from '#db/schema.ts';
import { addDays, addJalaliMonths, isLeapJalaliYear, isoToJalali, TEHRAN, todayIso } from '#iran/jalali.ts';
import { formatMoney } from '#iran/money.ts';
import { toEnDigits, toFaDigits } from '#iran/text.ts';
import { normalizeMobile } from '#iran/validators.ts';
import type { PartiesModule } from '#parties/index.ts';
import { type Actor, can, requirePermission } from '#platform/actor.ts';
import { audit } from '#platform/audit.ts';
import { ensure, notFound, rule } from '#platform/errors.ts';
import type { SettingsModule } from '#settings/index.ts';
import { kavenegarSend, type SmsConfig, type SmsSend } from './lib/sms.ts';

export type { SmsConfig, SmsSend } from './lib/sms.ts';
export { kavenegarSend } from './lib/sms.ts';

type Deps = {
  db: Db;
  settings: SettingsModule;
  parties: PartiesModule;
  /** Sends a text (tests pass a fake). */
  sms?: SmsSend;
  /** Today's date (tests move it). */
  today?: () => string;
};

/** How many days late a birthday gift may still come, for days the daily job did not run. */
const BIRTHDAY_LATE_DAYS = 7;
/** Kinds that grant points (they may expire) and kinds that use them up. */
const GRANTS = sql`(kind in ('earn', 'welcome', 'birthday') or (kind = 'adjust' and points > 0))`;
const USES = sql`(kind in ('redeem', 'refund', 'reverse') or (kind = 'adjust' and points < 0))`;

/** Digits of a stored mobile, Persian digits read as Latin, for matching however it was typed. */
const mobileDigits = (column: ReturnType<typeof sql>) =>
  sql`right(regexp_replace(translate(coalesce(${column}, ''), '۰۱۲۳۴۵۶۷۸۹', '0123456789'), '\\D', '', 'g'), 10)`;

export function createLoyalty({ db, settings, parties, sms = kavenegarSend(), today = todayIso }: Deps) {
  /** The rules, and whether the club runs at all (switched on in features and in its own rules). */
  async function rulesOf(exec: Db = db): Promise<{ rules: ClubRules; on: boolean }> {
    const s = await settings.get(exec);
    return { rules: s.club, on: s.features.club && s.club.enabled };
  }

  const isMember = async (exec: Db, partyId: number) =>
    (await exec.select({ id: clubMembers.partyId }).from(clubMembers).where(eq(clubMembers.partyId, partyId)))
      .length > 0;

  async function balanceOf(exec: Db, partyId: number): Promise<number> {
    const [r] = await rows<{ n: number }>(
      exec,
      sql`select coalesce(sum(points), 0)::int as n from club_points where party_id = ${partyId}`,
    );
    return r?.n ?? 0;
  }

  /** What a customer spent in the 12 months up to `day` (Rial, returns taken off). */
  async function spendOf(exec: Db, partyId: number, day: string): Promise<number> {
    const [r] = await rows<{ n: number }>(
      exec,
      sql`select coalesce(sum(case when kind = 'sale' then total else -total end), 0)::bigint as n
          from sales where customer_id = ${partyId} and date > ${addDays(day, -365)} and date <= ${day}`,
    );
    return Number(r?.n ?? 0);
  }

  const expiryFor = (rules: ClubRules, day: string) =>
    rules.expiryMonths ? addJalaliMonths(day, rules.expiryMonths) : null;

  /**
   * A member's points are written by one transaction at a time (registers, returns, corrections and
   * the daily run), so a balance checked or an expiry computed is still true when written.
   */
  const lockMember = (tx: Db, partyId: number) =>
    rows(tx, sql`select pg_advisory_xact_lock(7311, ${partyId}::int)`);

  /** Over a member's ledger rows: points due to expire by `day` and not written yet. */
  const dueExpiry = (day: string) =>
    sql`greatest(0, sum(points) filter (where ${GRANTS} and expires_on <= ${day})
          + coalesce(sum(points) filter (where ${USES}), 0))
        + coalesce(sum(points) filter (where kind = 'expire'), 0)`;

  /** Writes the expiry due by `day` for one member, or for every member with some due. Returns the points expired. */
  async function expireIn(tx: Db, day: string, partyId?: number): Promise<number> {
    if (partyId === undefined) {
      const due = await rows<{ partyId: number }>(
        tx,
        sql`select party_id as "partyId" from club_points group by party_id
            having ${dueExpiry(day)} > 0 order by party_id`,
      );
      let total = 0;
      for (const d of due) total += await expireIn(tx, day, Number(d.partyId));
      return total;
    }
    await lockMember(tx, partyId);
    const [d] = await rows<{ expire: number | string | null }>(
      tx,
      sql`select ${dueExpiry(day)} as expire from club_points where party_id = ${partyId}`,
    );
    const n = Number(d?.expire ?? 0);
    if (n <= 0) return 0;
    await tx.insert(clubPoints).values({ partyId, kind: 'expire', points: -n });
    return n;
  }

  async function grant(
    tx: Db,
    actor: Actor | null,
    partyId: number,
    kind: PointKind,
    points: number,
    extra: { saleId?: number; amount?: number; note?: string; expiresOn?: string | null } = {},
  ) {
    if (!points) return;
    await tx.insert(clubPoints).values({
      partyId,
      kind,
      points,
      amount: extra.amount ?? 0,
      saleId: extra.saleId ?? null,
      expiresOn: extra.expiresOn ?? null,
      note: extra.note ?? null,
      createdBy: actor?.userId ?? null,
    });
  }

  async function smsConfig(exec: Db = db): Promise<SmsConfig> {
    const [row] = await exec.select().from(clubSms).where(eq(clubSms.id, 1));
    return { provider: row?.provider ?? 'none', apiKey: row?.apiKey ?? null, sender: row?.sender ?? '' };
  }

  /** Card of a member at the register, after writing their due expiry. */
  async function cardIn(tx: Db, partyId: number): Promise<ClubCard | null> {
    if (!(await isMember(tx, partyId))) return null;
    const { rules } = await rulesOf(tx);
    const day = today();
    await expireIn(tx, day, partyId);
    const party = await parties.brief(tx, partyId);
    const tier = tierOf(rules, await spendOf(tx, partyId, day));
    const [p] = await rows<{ mobile: string | null }>(
      tx,
      sql`select mobile from parties where id = ${partyId}`,
    );
    return {
      partyId,
      name: party.name,
      mobile: p?.mobile ?? null,
      tier: tier.name,
      earnPercent: tier.earnPercent,
      points: await balanceOf(tx, partyId),
    };
  }

  /** Members with their figures; one query for the list, the segments and the summary. */
  function memberRows(day: string, rules: ClubRules) {
    const topSpend = Math.max(...rules.tiers.map((t) => t.minSpend));
    const jm = String(isoToJalali(day).jm).padStart(2, '0');
    const base = sql`
      with st as (
        select m.party_id,
          coalesce(sum(case when s.kind = 'sale' then s.total else -s.total end) filter (where s.date > ${addDays(day, -365)}), 0)::bigint as spend12m,
          (count(*) filter (where s.kind = 'sale' and s.date > ${addDays(day, -365)}))::int as purchases12m,
          (count(*) filter (where s.kind = 'sale' and s.date > ${addDays(day, -90)}))::int as purchases90,
          max(s.date) filter (where s.kind = 'sale') as last_date,
          max(s.at) filter (where s.kind = 'sale') as last_at
        from club_members m left join sales s on s.customer_id = m.party_id
        group by m.party_id
      ), pt as (select party_id, sum(points)::int as points from club_points group by party_id)
      select m.party_id as "partyId", p.code, p.name, p.mobile, coalesce(pt.points, 0) as points,
        st.spend12m as "spend12m", st.purchases12m as "purchases12m", ${isoTs(sql`st.last_at`)} as "lastPurchaseAt",
        ${isoTs(sql`m.joined_at`)} as "joinedAt", m.joined_at, m.birthday, m.sms_opt_out as "smsOptOut", p.search_key as search_key,
        st.purchases90, st.last_date
      from club_members m join parties p on p.id = m.party_id join st on st.party_id = m.party_id
      left join pt on pt.party_id = m.party_id`;
    const segment: Record<ClubSegment, ReturnType<typeof sql>> = {
      all: sql`true`,
      new: sql`joined_at >= ${addDays(day, -30)}::date`,
      loyal: sql`purchases90 >= 4`,
      slipping: sql`last_date is not null and last_date <= ${addDays(day, -45)} and last_date > ${addDays(day, -120)}`,
      asleep: sql`((last_date is null and joined_at < ${addDays(day, -120)}::date) or last_date <= ${addDays(day, -120)})`,
      birthday: sql`left(birthday, 2) = ${jm}`,
      top: sql`spend12m >= ${topSpend} and ${topSpend} > 0`,
    };
    return { base, segment };
  }

  const toMember = (rules: ClubRules, r: ClubMember & { spend12m: number | string }): ClubMember => {
    const spend12m = Number(r.spend12m);
    return {
      partyId: Number(r.partyId),
      code: r.code,
      name: r.name,
      mobile: r.mobile,
      tier: tierOf(rules, spend12m).name,
      points: Number(r.points),
      spend12m,
      purchases12m: Number(r.purchases12m),
      lastPurchaseAt: r.lastPurchaseAt,
      joinedAt: r.joinedAt,
      birthday: r.birthday,
      smsOptOut: r.smsOptOut,
    };
  };

  /** Members of a segment who may be texted (a mobile, not opted out). */
  async function audienceOf(seg: ClubSegment, rules: ClubRules) {
    const { base, segment } = memberRows(today(), rules);
    return rows<{ partyId: number; name: string; mobile: string | null }>(
      db,
      sql`select "partyId", name, mobile from (${base}) x
          where ${segment[seg]} and not "smsOptOut" and mobile is not null and mobile <> ''`,
    );
  }

  const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';

  const module = {
    // ── At the register (called by sales, inside its transaction) ───────────────────────

    /** The card of a customer at the register, or null when they are not a member or the club is off. */
    async card(partyId: number): Promise<ClubCard | null> {
      if (!(await rulesOf()).on) return null;
      return db.transaction((tx) => cardIn(tx, partyId));
    },

    /** A member by mobile number, as typed at the register. */
    async findByMobile(mobile: string): Promise<ClubCard | null> {
      const m = normalizeMobile(toEnDigits(mobile));
      if (!m) return null;
      const [p] = await rows<{ id: number }>(
        db,
        sql`select p.id from parties p join club_members cm on cm.party_id = p.id
            where ${mobileDigits(sql`p.mobile`)} = ${m.slice(1)} order by p.id limit 1`,
      );
      return p ? module.card(Number(p.id)) : null;
    },

    /**
     * Spends points on a receipt: `amount` Rial must be whole points, within the member's balance and
     * the share of the receipt the rules allow.
     */
    async redeemIn(
      tx: Db,
      actor: Actor,
      x: { customerId: number | null | undefined; amount: number; total: number; saleId: number },
    ): Promise<void> {
      const { rules, on } = await rulesOf(tx);
      ensure(on, 'باشگاه مشتریان خاموش است؛ با امتیاز نمی‌شود پرداخت کرد');
      ensure(x.customerId, 'برای پرداخت با امتیاز، عضو باشگاه را انتخاب کنید');
      ensure(await isMember(tx, x.customerId), 'این مشتری عضو باشگاه نیست');
      ensure(
        x.amount % rules.pointValue === 0,
        `مبلغ پرداخت با امتیاز باید مضربی از ارزش هر امتیاز (${formatMoney(rules.pointValue)}) باشد`,
      );
      // Two registers may spend one member's points at once: one waits for the other here.
      await lockMember(tx, x.customerId);
      await expireIn(tx, today(), x.customerId);
      const points = x.amount / rules.pointValue;
      const can = redeemable(rules, await balanceOf(tx, x.customerId), x.total);
      if (points > can.points)
        throw rule(
          can.points
            ? `حداکثر ${toFaDigits(can.points)} امتیاز (${formatMoney(can.amount)}) از این خرید با امتیاز پرداخت می‌شود`
            : `امتیاز این مشتری برای پرداخت کافی نیست (دست‌کم ${toFaDigits(rules.minRedeem)} امتیاز)`,
        );
      await grant(tx, actor, x.customerId, 'redeem', -points, { saleId: x.saleId, amount: x.amount });
    },

    /** Points a receipt earns, on what was not paid with points. Nothing for a non-member. */
    async earnIn(
      tx: Db,
      actor: Actor,
      x: { customerId: number | null | undefined; base: number; saleId: number; date: string },
    ): Promise<number> {
      if (!x.customerId || x.base <= 0) return 0;
      const { rules, on } = await rulesOf(tx);
      if (!on || !(await isMember(tx, x.customerId))) return 0;
      const tier = tierOf(rules, await spendOf(tx, x.customerId, x.date));
      const points = pointsFor(rules, tier, x.base);
      await grant(tx, actor, x.customerId, 'earn', points, {
        saleId: x.saleId,
        expiresOn: expiryFor(rules, x.date),
      });
      return points;
    },

    /**
     * A return against a receipt: the points it earned come off and the points it was paid with come
     * back, in the share of the receipt returned. Returns the Rial the points refund, which the return
     * pays back as points instead of money.
     */
    async returnIn(
      tx: Db,
      actor: Actor,
      x: { originalSaleId: number; returnSaleId: number; share: number },
    ): Promise<number> {
      const lines = await rows<{ partyId: number; kind: string; points: number; amount: number }>(
        tx,
        sql`select party_id as "partyId", kind, points, amount from club_points where sale_id = ${x.originalSaleId}`,
      );
      if (!lines.length) return 0;
      const partyId = Number(lines[0]!.partyId);
      await lockMember(tx, partyId);
      // Earlier returns against the same receipt already took their share.
      const [done] = await rows<{ reversed: number; refunded: number }>(
        tx,
        sql`select coalesce(sum(cp.points) filter (where cp.kind = 'reverse'), 0)::int as reversed,
              coalesce(sum(cp.points) filter (where cp.kind = 'refund'), 0)::int as refunded
            from club_points cp join sales s on s.id = cp.sale_id where s.original_sale_id = ${x.originalSaleId}`,
      );
      const share = Math.min(1, Math.max(0, x.share));
      const earned = lines.filter((l) => l.kind === 'earn').reduce((a, l) => a + l.points, 0);
      const spent = lines.filter((l) => l.kind === 'redeem');
      const spentPoints = -spent.reduce((a, l) => a + l.points, 0);
      const spentAmount = spent.reduce((a, l) => a + Number(l.amount), 0);
      const reverse = Math.min(earned + (done?.reversed ?? 0), Math.round(earned * share));
      const refund = Math.min(spentPoints - (done?.refunded ?? 0), Math.round(spentPoints * share));
      const refundAmount = spentPoints ? (refund * spentAmount) / spentPoints : 0;
      if (reverse > 0) await grant(tx, actor, partyId, 'reverse', -reverse, { saleId: x.returnSaleId });
      if (refund > 0)
        await grant(tx, actor, partyId, 'refund', refund, { saleId: x.returnSaleId, amount: refundAmount });
      return refundAmount;
    },

    /** After a receipt is saved: texts the member what they earned, when the store wants it. */
    async afterSale(saleId: number): Promise<void> {
      const { rules, on } = await rulesOf();
      if (!on || !rules.smsAfterPurchase) return;
      const [e] = await rows<{ partyId: number; points: number; mobile: string | null; optOut: boolean }>(
        db,
        sql`select cp.party_id as "partyId", cp.points, p.mobile, m.sms_opt_out as "optOut"
            from club_points cp join parties p on p.id = cp.party_id join club_members m on m.party_id = cp.party_id
            where cp.sale_id = ${saleId} and cp.kind = 'earn'`,
      );
      if (!e?.mobile) return;
      const mobile = normalizeMobile(toEnDigits(e.mobile));
      if (!mobile) return;
      const store = (await settings.get()).store.name;
      const balance = await balanceOf(db, Number(e.partyId));
      await sms(
        await smsConfig(),
        mobile,
        `${store}\n${toFaDigits(e.points)} امتیاز گرفتید. موجودی امتیاز: ${toFaDigits(balance)}`,
      );
    },

    // ── Members ──────────────────────────────────────────────────────────────────────

    /** Joins a customer, or a new one by name and mobile (an existing customer with that mobile joins instead). */
    async join(actor: Actor, input: z.input<typeof JoinInput>): Promise<ClubCard> {
      if (!can(actor, 'pos.sell')) requirePermission(actor, 'club.manage');
      const j = JoinInput.parse(input);
      const { rules, on } = await rulesOf();
      ensure(on, 'باشگاه مشتریان خاموش است؛ از تنظیمات باشگاه روشنش کنید');
      const partyId = await db.transaction(async (tx) => {
        let id: number;
        if ('partyId' in j) {
          const p = await parties.brief(tx, j.partyId);
          ensure(p.isCustomer && p.isActive, 'فقط مشتریان فعال عضو باشگاه می‌شوند');
          id = j.partyId;
        } else {
          const mobile = normalizeMobile(toEnDigits(j.mobile));
          ensure(mobile, 'شماره موبایل را درست وارد کنید (مثل ۰۹۱۲۳۴۵۶۷۸۹)');
          const [existing] = await rows<{ id: number }>(
            tx,
            sql`select id from parties where is_customer and is_active and ${mobileDigits(sql`mobile`)} = ${mobile.slice(1)}
                order by id limit 1`,
          );
          id = existing
            ? Number(existing.id)
            : (await parties.createIn(tx, actor, { name: j.name, mobile, isCustomer: true, creditLimit: 0 }))
                .id;
        }
        ensure(!(await isMember(tx, id)), 'این مشتری از پیش عضو باشگاه است');
        await tx.insert(clubMembers).values({ partyId: id, birthday: j.birthday, joinedBy: actor.userId });
        await grant(tx, actor, id, 'welcome', rules.welcomePoints, {
          expiresOn: expiryFor(rules, today()),
          note: 'هدیه عضویت',
        });
        await audit(tx, actor, 'create', 'club_member', id);
        return id;
      });
      return (await module.card(partyId))!;
    },

    async updateMember(actor: Actor, partyId: number, input: z.input<typeof MemberUpdate>): Promise<void> {
      requirePermission(actor, 'club.manage');
      const u = MemberUpdate.parse(input);
      await db.transaction(async (tx) => {
        ensure(await isMember(tx, partyId), 'این مشتری عضو باشگاه نیست');
        await tx
          .update(clubMembers)
          .set({ birthday: u.birthday, smsOptOut: u.smsOptOut })
          .where(eq(clubMembers.partyId, partyId));
        await audit(tx, actor, 'update', 'club_member', partyId, u);
      });
    },

    /** A hand correction of a member's points, with its reason. */
    async adjust(actor: Actor, partyId: number, input: z.input<typeof AdjustInput>): Promise<void> {
      requirePermission(actor, 'club.manage');
      const a = AdjustInput.parse(input);
      const { rules } = await rulesOf();
      await db.transaction(async (tx) => {
        ensure(await isMember(tx, partyId), 'این مشتری عضو باشگاه نیست');
        await lockMember(tx, partyId);
        if (a.points < 0)
          ensure((await balanceOf(tx, partyId)) + a.points >= 0, 'بیش از موجودی امتیاز مشتری نمی‌شود کم کرد');
        await grant(tx, actor, partyId, 'adjust', a.points, {
          note: a.note,
          expiresOn: a.points > 0 ? expiryFor(rules, today()) : null,
        });
        await audit(tx, actor, 'adjust', 'club_points', partyId, a);
      });
    },

    async listMembers(actor: Actor, query: z.input<typeof ClubMemberQuery> = {}): Promise<Page<ClubMember>> {
      requirePermission(actor, 'club.read');
      const q = ClubMemberQuery.parse(query);
      const { rules } = await rulesOf();
      const { base, segment } = memberRows(today(), rules);
      const digits = toEnDigits(q.q ?? '').replace(/\D/g, '');
      const search = q.q
        ? sql`(${searchWords(sql`search_key`, q.q) ?? sql`false`} or code = ${toEnDigits(q.q)}
            ${digits.length >= 4 ? sql`or ${mobileDigits(sql`mobile`)} like ${`%${digits.replace(/^0/, '')}%`}` : sql``})`
        : sql`true`;
      const where = sql`${segment[q.segment]} and ${search}`;
      const [count] = await rows<{ n: number }>(
        db,
        sql`select count(*)::int as n from (${base}) x where ${where}`,
      );
      const list = await rows<ClubMember & { spend12m: number }>(
        db,
        sql`select * from (${base}) x where ${where}
            order by "lastPurchaseAt" desc nulls last, "partyId" desc
            limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`,
      );
      return {
        rows: list.map((r) => toMember(rules, r)),
        total: count?.n ?? 0,
        page: q.page,
        pageSize: q.pageSize,
      };
    },

    async getMember(actor: Actor, partyId: number): Promise<ClubMemberDetail> {
      requirePermission(actor, 'club.read');
      const { rules } = await rulesOf();
      const { base } = memberRows(today(), rules);
      const [r] = await rows<ClubMember & { spend12m: number }>(
        db,
        sql`select * from (${base}) x where "partyId" = ${partyId}`,
      );
      if (!r) throw notFound('عضو باشگاه');
      const member = toMember(rules, r);
      const history = await rows<PointsEntry>(
        db,
        sql`select cp.id, cp.kind, cp.points, cp.amount, cp.sale_id as "saleId", s.number as "saleNumber", cp.note,
              ${isoTs(sql`cp.created_at`)} as at, cp.expires_on as "expiresOn"
            from club_points cp left join sales s on s.id = cp.sale_id
            where cp.party_id = ${partyId} order by cp.id desc limit 200`,
      );
      const next = [...rules.tiers]
        .sort((a, b) => a.minSpend - b.minSpend)
        .find((t) => t.minSpend > member.spend12m);
      return {
        ...member,
        history: history.map((h) => ({ ...h, id: Number(h.id), amount: Number(h.amount) })),
        nextTier: next ? { name: next.name, left: next.minSpend - member.spend12m } : null,
      };
    },

    async summary(actor: Actor): Promise<ClubSummary> {
      requirePermission(actor, 'club.read');
      const { rules } = await rulesOf();
      const day = today();
      const { base, segment } = memberRows(day, rules);
      const all = await rows<ClubMember & { spend12m: number; last_date: string | null }>(
        db,
        sql`select *, ${sql.join(
          (Object.keys(segment) as ClubSegment[]).map(
            (k) => sql`(${segment[k]}) as ${sql.identifier(`seg_${k}`)}`,
          ),
          sql`, `,
        )} from (${base}) x`,
      );
      const since = addDays(day, -30);
      const [moves] = await rows<{ earned: number; redeemed: number; redeemedValue: number }>(
        db,
        sql`select coalesce(sum(points) filter (where kind = 'earn'), 0)::int as earned,
              coalesce(-sum(points) filter (where kind = 'redeem'), 0)::int as redeemed,
              coalesce(sum(amount) filter (where kind = 'redeem'), 0)::bigint as "redeemedValue"
            from club_points where created_at >= ${since}::date`,
      );
      const [share] = await rows<{ members: number; total: number }>(
        db,
        sql`select coalesce(sum(case when s.kind = 'sale' then s.total else -s.total end)
                filter (where s.customer_id in (select party_id from club_members)), 0)::bigint as members,
              coalesce(sum(case when s.kind = 'sale' then s.total else -s.total end), 0)::bigint as total
            from sales s where s.date > ${since}`,
      );
      const segments = Object.fromEntries(
        (Object.keys(segment) as ClubSegment[]).map((k) => [
          k,
          all.filter((r) => (r as unknown as Record<string, boolean>)[`seg_${k}`]).length,
        ]),
      ) as Record<ClubSegment, number>;
      const members = all.map((r) => toMember(rules, r));
      const points = members.reduce((a, m) => a + Math.max(0, m.points), 0);
      return {
        members: members.length,
        active30: all.filter((r) => r.last_date && r.last_date > since).length,
        joined30: segments.new,
        points,
        pointsValue: points * rules.pointValue,
        earned30: Number(moves?.earned ?? 0),
        redeemed30: Number(moves?.redeemed ?? 0),
        redeemedValue30: Number(moves?.redeemedValue ?? 0),
        memberShare30: Number(share?.total)
          ? Math.round((Number(share?.members) * 100) / Number(share?.total))
          : 0,
        byTier: rules.tiers.map((t) => ({
          name: t.name,
          members: members.filter((m) => m.tier === t.name).length,
        })),
        segments,
      };
    },

    /** The club's rules, saved by whoever manages the club (the rest of the settings stay as they are). */
    async saveRules(actor: Actor, input: z.input<typeof ClubRules>): Promise<ClubRules> {
      requirePermission(actor, 'club.manage');
      const club = ClubRules.parse(input);
      const names = club.tiers.map((t) => t.name);
      ensure(new Set(names).size === names.length, 'نام سطح‌ها باید متفاوت باشد');
      const current = await settings.get();
      return (await settings.update(actor, { ...current, club })).club;
    },

    // ── Daily: expiry and birthday gifts ─────────────────────────────────────────────

    /** Writes the expiries due and gives today's birthday gifts. Safe to run any number of times a day. */
    async daily(): Promise<{ expired: number; birthdays: number }> {
      const { rules, on } = await rulesOf();
      const day = today();
      return db.transaction(async (tx) => {
        const expired = await expireIn(tx, day);
        let birthdays = 0;
        // A birthday on a day this job did not run (the store was closed) gets its gift up to a week late,
        // when it came while they were a member.
        for (let late = BIRTHDAY_LATE_DAYS; on && rules.birthdayPoints > 0 && late >= 0; late--) {
          const date = addDays(day, -late);
          const j = isoToJalali(date);
          const mds = [`${String(j.jm).padStart(2, '0')}-${String(j.jd).padStart(2, '0')}`];
          // Born on 30 Esfand: in a year without one, the gift comes on the 29th.
          if (j.jm === 12 && j.jd === 29 && !isLeapJalaliYear(j.jy)) mds.push('12-30');
          const due = await rows<{ partyId: number }>(
            tx,
            sql`select party_id as "partyId" from club_members
                where birthday in (${sql.join(
                  mds.map((m) => sql`${m}`),
                  sql`, `,
                )}) and coalesce(birthday_year, 0) < ${j.jy}
                  and (joined_at at time zone ${TEHRAN})::date <= ${date}::date`,
          );
          for (const m of due) {
            await grant(tx, null, Number(m.partyId), 'birthday', rules.birthdayPoints, {
              expiresOn: expiryFor(rules, day),
              note: 'هدیه تولد',
            });
            await tx
              .update(clubMembers)
              .set({ birthdayYear: j.jy })
              .where(eq(clubMembers.partyId, Number(m.partyId)));
            birthdays++;
          }
        }
        return { expired, birthdays };
      });
    },

    // ── SMS ──────────────────────────────────────────────────────────────────────────

    async smsPanel(actor: Actor): Promise<SmsPanel> {
      requirePermission(actor, 'club.manage');
      const c = await smsConfig();
      return {
        provider: c.provider,
        apiKeyHint: c.apiKey ? `…${c.apiKey.slice(-4)}` : null,
        sender: c.sender,
      };
    },

    async setSmsPanel(actor: Actor, input: z.input<typeof SmsPanelInput>): Promise<SmsPanel> {
      requirePermission(actor, 'club.manage');
      const p = SmsPanelInput.parse(input);
      const current = await smsConfig();
      const apiKey = p.provider === 'none' ? null : p.apiKey || current.apiKey;
      ensure(p.provider === 'none' || apiKey, 'کلید API پنل پیامک را وارد کنید');
      await db.transaction(async (tx) => {
        await tx
          .insert(clubSms)
          .values({ id: 1, provider: p.provider, apiKey, sender: p.sender })
          .onConflictDoUpdate({
            target: clubSms.id,
            set: { provider: p.provider, apiKey, sender: p.sender, updatedAt: new Date() },
          });
        await audit(tx, actor, 'update', 'club_sms', 1, { provider: p.provider, sender: p.sender });
      });
      return module.smsPanel(actor);
    },

    /** How many members a campaign to a segment reaches. */
    async audience(actor: Actor, seg: ClubSegment): Promise<number> {
      requirePermission(actor, 'club.read');
      return (await audienceOf(seg, (await rulesOf()).rules)).length;
    },

    /**
     * Texts a segment, «{نام}» replaced by each first name and the opt-out word added. With `testTo`,
     * texts that one mobile only and records nothing.
     */
    async sendCampaign(
      actor: Actor,
      input: z.input<typeof CampaignInput>,
    ): Promise<Campaign | { test: boolean; sent: boolean }> {
      requirePermission(actor, 'club.manage');
      const c = CampaignInput.parse(input);
      const config = await smsConfig();
      ensure(config.provider !== 'none', 'اول پنل پیامک را در تنظیمات باشگاه وصل کنید');
      const body = (name: string) => `${c.text.replaceAll(NAME_TOKEN, name)}\n${OPT_OUT}`;
      if (c.testTo) {
        const mobile = normalizeMobile(toEnDigits(c.testTo));
        ensure(mobile, 'شماره موبایل آزمایشی را درست وارد کنید');
        return { test: true, sent: await sms(config, mobile, body(actor.fullName.split(' ')[0] ?? '')) };
      }
      const { rules, on } = await rulesOf();
      ensure(on, 'باشگاه مشتریان خاموش است');
      const audience = await audienceOf(c.segment, rules);
      ensure(audience.length, 'در این گروه عضوی با موبایل نیست');
      const [row] = await db
        .insert(clubCampaigns)
        .values({ segment: c.segment, text: c.text, recipients: audience.length, createdBy: actor.userId })
        .returning({ id: clubCampaigns.id });
      const id = row!.id;
      await audit(db, actor, 'create', 'club_campaign', id, {
        segment: c.segment,
        recipients: audience.length,
      });
      let sent = 0;
      let failed = 0;
      for (const m of audience) {
        const mobile = normalizeMobile(toEnDigits(m.mobile ?? ''));
        if (mobile && (await sms(config, mobile, body(firstName(m.name))))) sent++;
        else failed++;
      }
      await db.update(clubCampaigns).set({ sent, failed }).where(eq(clubCampaigns.id, id));
      return (await module.campaigns(actor, { page: 1 })).rows.find((x) => x.id === id)!;
    },

    async campaigns(actor: Actor, query: z.input<typeof CampaignQuery> = {}): Promise<Page<Campaign>> {
      requirePermission(actor, 'club.read');
      const q = CampaignQuery.parse(query);
      const pageSize = 30;
      const [count] = await rows<{ n: number }>(db, sql`select count(*)::int as n from club_campaigns`);
      const list = await rows<Campaign>(
        db,
        sql`select c.id, c.segment, c.text, c.recipients, c.sent, c.failed, ${isoTs(sql`c.created_at`)} as at,
              u.full_name as by
            from club_campaigns c left join users u on u.id = c.created_by
            order by c.id desc limit ${pageSize} offset ${(q.page - 1) * pageSize}`,
      );
      return {
        rows: list.map((c) => ({ ...c, id: Number(c.id) })),
        total: count?.n ?? 0,
        page: q.page,
        pageSize,
      };
    },
  };
  return module;
}

export type LoyaltyModule = ReturnType<typeof createLoyalty>;
