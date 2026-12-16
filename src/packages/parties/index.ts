/**
 * Customers, suppliers and visitors (اشخاص). One party can hold several roles. Each party owns a detail
 * account (حساب تفصیلی) that every receivable, payable, cheque and commission posts against, so its balance
 * and statement (صورت‌حساب) come straight from the books, never from a cached column.
 */

import { and, asc, count, eq, isNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { z } from 'zod';
import type { AccountingModule } from '#accounting/index.ts';
import type { Ledger } from '#contracts/accounting.ts';
import type { Option, Page } from '#contracts/common.ts';
import { type Party, PartyInput, PartyQuery, StatementQuery } from '#contracts/parties.ts';
import { type Db, nextNumber, searchWords } from '#db/client.ts';
import { parties } from '#db/schema.ts';
import { formatMoney } from '#iran/money.ts';
import { normalizeFa, searchKey, toEnDigits } from '#iran/text.ts';
import { normalizeMobile } from '#iran/validators.ts';
import type { Actor } from '#platform/actor.ts';
import { audit } from '#platform/audit.ts';
import { ensure, notFound, rule } from '#platform/errors.ts';

const RECEIVABLE_ROLES = ['receivable', 'notesReceivable'] as const;

export function createParties({ db, accounting }: { db: Db; accounting: AccountingModule }) {
  const visitor = alias(parties, 'visitor');
  const columns = {
    id: parties.id,
    code: parties.code,
    kind: parties.kind,
    name: parties.name,
    isCustomer: parties.isCustomer,
    isSupplier: parties.isSupplier,
    isVisitor: parties.isVisitor,
    nationalId: parties.nationalId,
    economicCode: parties.economicCode,
    mobile: parties.mobile,
    phone: parties.phone,
    address: parties.address,
    postalCode: parties.postalCode,
    creditLimit: parties.creditLimit,
    visitorId: parties.visitorId,
    visitorName: visitor.name,
    commissionBp: parties.commissionBp,
    note: parties.note,
    isActive: parties.isActive,
    detailId: parties.detailId,
  };

  async function withBalances(
    list: (Omit<Party, 'balance' | 'detailId'> & { detailId: number | null })[],
  ): Promise<Party[]> {
    const balances = await accounting.balances(list.map((p) => p.detailId!));
    return list.map((p) => ({ ...p, detailId: p.detailId!, balance: balances.get(p.detailId!) ?? 0 }));
  }

  async function values(tx: Db, p: PartyInput, selfId?: number) {
    if (p.visitorId) {
      ensure(p.visitorId !== selfId, 'شخص نمی‌تواند ویزیتور خودش باشد');
      const [v] = await tx
        .select({ isVisitor: parties.isVisitor })
        .from(parties)
        .where(eq(parties.id, p.visitorId));
      ensure(v?.isVisitor, 'ویزیتور انتخاب‌شده معتبر نیست');
    }
    const name = normalizeFa(p.name);
    const mobile = p.mobile ? normalizeMobile(p.mobile) : null;
    const nationalId = p.nationalId ? toEnDigits(p.nationalId) : null;
    return {
      kind: p.kind,
      name,
      searchKey: searchKey([name, mobile, nationalId, p.phone].filter(Boolean).join(' ')),
      isCustomer: p.isCustomer,
      isSupplier: p.isSupplier,
      isVisitor: p.isVisitor,
      nationalId,
      economicCode: p.economicCode ? toEnDigits(p.economicCode).replace(/[\s-]/g, '') : null,
      mobile,
      phone: p.phone ? toEnDigits(p.phone) : null,
      address: p.address ? normalizeFa(p.address) : null,
      postalCode: p.postalCode ? toEnDigits(p.postalCode) : null,
      creditLimit: p.creditLimit ?? null,
      visitorId: p.visitorId ?? null,
      commissionBp: p.commissionBp,
      note: p.note ?? null,
      isActive: p.isActive,
    };
  }

  const module = {
    /**
     * `orUnassigned`: with `visitorId`, also the parties no visitor has yet (a visitor's search), the
     * visitor's own listed first.
     */
    async list(
      query: z.input<typeof PartyQuery> = {},
      { orUnassigned = false } = {},
    ): Promise<Page<Party>> {
      const q = PartyQuery.parse(query);
      const where = and(
        q.role === 'customer' ? eq(parties.isCustomer, true) : undefined,
        q.role === 'supplier' ? eq(parties.isSupplier, true) : undefined,
        q.role === 'visitor' ? eq(parties.isVisitor, true) : undefined,
        q.visitorId
          ? orUnassigned
            ? or(eq(parties.visitorId, q.visitorId), isNull(parties.visitorId))
            : eq(parties.visitorId, q.visitorId)
          : undefined,
        q.status === 'all' ? undefined : eq(parties.isActive, q.status === 'active'),
        q.q ? or(eq(parties.code, toEnDigits(q.q)), searchWords(parties.searchKey, q.q)) : undefined,
      );
      const [total] = await db.select({ n: count() }).from(parties).where(where);
      const list = await db
        .select(columns)
        .from(parties)
        .leftJoin(visitor, eq(visitor.id, parties.visitorId))
        .where(where)
        .orderBy(
          ...(orUnassigned && q.visitorId ? [sql`${parties.visitorId} is null`] : []),
          asc(parties.name),
        )
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize);
      return { rows: await withBalances(list), total: total?.n ?? 0, page: q.page, pageSize: q.pageSize };
    },

    async get(id: number): Promise<Party> {
      const [p] = await db
        .select(columns)
        .from(parties)
        .leftJoin(visitor, eq(visitor.id, parties.visitorId))
        .where(eq(parties.id, id));
      if (!p) throw notFound('شخص');
      return (await withBalances([p]))[0]!;
    },

    /** Small list for pickers (autocomplete): active parties of a role matching the text. */
    async options(
      role: 'customer' | 'supplier' | 'visitor',
      q = '',
    ): Promise<(Option & { code: string; mobile: string | null })[]> {
      const roleCol =
        role === 'customer'
          ? parties.isCustomer
          : role === 'supplier'
            ? parties.isSupplier
            : parties.isVisitor;
      return db
        .select({ id: parties.id, name: parties.name, code: parties.code, mobile: parties.mobile })
        .from(parties)
        .where(
          and(
            eq(roleCol, true),
            eq(parties.isActive, true),
            q ? or(eq(parties.code, toEnDigits(q)), searchWords(parties.searchKey, q)) : undefined,
          ),
        )
        .orderBy(asc(parties.name))
        .limit(20);
    },

    async create(actor: Actor, input: z.input<typeof PartyInput>): Promise<{ id: number; code: string }> {
      const p = PartyInput.parse(input);
      return db.transaction(async (tx) => {
        const code = p.code ? toEnDigits(p.code) : String(1000 + (await nextNumber(tx, 'party')));
        const [row] = await tx
          .insert(parties)
          .values({ ...(await values(tx, p)), code })
          .returning({ id: parties.id });
        const detailId = await accounting.ensureDetail(tx, {
          kind: 'party',
          refId: row!.id,
          name: normalizeFa(p.name),
        });
        await tx.update(parties).set({ detailId }).where(eq(parties.id, row!.id));
        await audit(tx, actor, 'create', 'party', row!.id, { name: p.name });
        return { id: row!.id, code };
      });
    },

    async update(actor: Actor, id: number, input: z.input<typeof PartyInput>): Promise<void> {
      const p = PartyInput.parse(input);
      await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(parties)
          .set({ ...(await values(tx, p, id)), ...(p.code ? { code: toEnDigits(p.code) } : {}) })
          .where(eq(parties.id, id))
          .returning({ id: parties.id });
        if (!updated) throw notFound('شخص');
        await accounting.ensureDetail(tx, { kind: 'party', refId: id, name: normalizeFa(p.name) });
        await audit(tx, actor, 'update', 'party', id, p);
      });
    },

    /** Statement (صورت‌حساب): every posted line on the party's detail account, with running balance. */
    async statement(
      id: number,
      query: z.input<typeof StatementQuery> = {},
    ): Promise<{ party: Party } & Ledger> {
      const q = StatementQuery.parse(query);
      const party = await module.get(id);
      return { party, ...(await accounting.ledger({ ...q, detailId: party.detailId })) };
    },

    /** The essentials of a party, read inside the caller's transaction. */
    async brief(tx: Db, id: number) {
      const [p] = await tx
        .select({
          id: parties.id,
          name: parties.name,
          isCustomer: parties.isCustomer,
          isSupplier: parties.isSupplier,
          isVisitor: parties.isVisitor,
          isActive: parties.isActive,
          visitorId: parties.visitorId,
          commissionBp: parties.commissionBp,
          detailId: parties.detailId,
        })
        .from(parties)
        .where(eq(parties.id, id));
      if (!p) throw notFound('شخص');
      return p;
    },

    detailIdOf: async (tx: Db, id: number): Promise<number> => {
      const [p] = await tx.select({ detailId: parties.detailId }).from(parties).where(eq(parties.id, id));
      if (!p?.detailId) throw notFound('شخص');
      return p.detailId;
    },

    /**
     * Refuses credit (نسیه) beyond the customer's limit: the current receivable balance (including
     * cheques not yet cashed) plus `amount` must stay within `creditLimit`. Null limit = unlimited.
     */
    async assertCredit(tx: Db, id: number, amount: number): Promise<void> {
      const [p] = await tx
        .select({
          name: parties.name,
          creditLimit: parties.creditLimit,
          detailId: parties.detailId,
          isActive: parties.isActive,
        })
        .from(parties)
        .where(eq(parties.id, id));
      if (!p) throw notFound('مشتری');
      ensure(p.isActive, `حساب «${p.name}» غیرفعال است`);
      if (p.creditLimit == null || amount <= 0) return;
      const balance =
        (await accounting.balances([p.detailId!], [...RECEIVABLE_ROLES], tx)).get(p.detailId!) ?? 0;
      if (balance + amount > p.creditLimit)
        throw rule(
          `سقف اعتبار «${p.name}» ${formatMoney(p.creditLimit)} است؛ مانده فعلی ${formatMoney(balance)} و این فروش ${formatMoney(amount)}`,
        );
    },
  };
  return module;
}

export type PartiesModule = ReturnType<typeof createParties>;
