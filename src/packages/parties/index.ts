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
import type { Page } from '#contracts/common.ts';
import {
  type Party,
  PartyImportInput,
  type PartyImportResult,
  PartyImportRow,
  PartyInput,
  type PartyOption,
  PartyQuery,
  type PartySides,
  StatementQuery,
} from '#contracts/parties.ts';
import { type Db, nextNumber, searchWords } from '#db/client.ts';
import { parties } from '#db/schema.ts';
import { todayIso } from '#iran/jalali.ts';
import { formatMoney } from '#iran/money.ts';
import { normalizeFa, searchKey, toEnDigits } from '#iran/text.ts';
import { normalizeMobile } from '#iran/validators.ts';
import type { Actor } from '#platform/actor.ts';
import { audit } from '#platform/audit.ts';
import { ensure, notFound, rule, toErrorResponse } from '#platform/errors.ts';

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

  async function createIn(tx: Db, actor: Actor, p: PartyInput): Promise<{ id: number; code: string }> {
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
  }

  async function updateIn(tx: Db, actor: Actor, id: number, p: PartyInput): Promise<void> {
    const [updated] = await tx
      .update(parties)
      .set({ ...(await values(tx, p, id)), ...(p.code ? { code: toEnDigits(p.code) } : {}) })
      .where(eq(parties.id, id))
      .returning({ id: parties.id });
    if (!updated) throw notFound('شخص');
    await accounting.ensureDetail(tx, { kind: 'party', refId: id, name: normalizeFa(p.name) });
    await audit(tx, actor, 'update', 'party', id, p);
  }

  /** The party a file row means: by code, national id, mobile, or a name only one party has. */
  async function findForImport(tx: Db, r: PartyImportRow) {
    const tries = [
      r.code ? eq(parties.code, toEnDigits(r.code)) : null,
      r.nationalId ? eq(parties.nationalId, toEnDigits(r.nationalId)) : null,
      r.mobile && normalizeMobile(r.mobile) ? eq(parties.mobile, normalizeMobile(r.mobile)!) : null,
      r.name ? eq(parties.name, normalizeFa(r.name)) : null,
    ];
    for (const where of tries) {
      if (!where) continue;
      const found = await tx.select().from(parties).where(where).limit(2);
      if (found.length === 1) return found[0]!;
    }
    return null;
  }

  const module = {
    /**
     * `orUnassigned`: with `visitorId`, also the parties no visitor has yet (a visitor's search), the
     * visitor's own listed first.
     */
    async list(query: z.input<typeof PartyQuery> = {}, { orUnassigned = false } = {}): Promise<Page<Party>> {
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

    /**
     * Small list for pickers (autocomplete): active parties matching the text, of one role or of any
     * (`all`, for a receipt or payment that may be with anyone). Each says which roles it has.
     */
    async options(role: 'customer' | 'supplier' | 'visitor' | 'all', q = ''): Promise<PartyOption[]> {
      const roleCol =
        role === 'customer'
          ? parties.isCustomer
          : role === 'supplier'
            ? parties.isSupplier
            : role === 'visitor'
              ? parties.isVisitor
              : null;
      return db
        .select({
          id: parties.id,
          name: parties.name,
          code: parties.code,
          mobile: parties.mobile,
          isCustomer: parties.isCustomer,
          isSupplier: parties.isSupplier,
          isVisitor: parties.isVisitor,
        })
        .from(parties)
        .where(
          and(
            roleCol ? eq(roleCol, true) : undefined,
            eq(parties.isActive, true),
            q ? or(eq(parties.code, toEnDigits(q)), searchWords(parties.searchKey, q)) : undefined,
          ),
        )
        .orderBy(asc(parties.name))
        .limit(20);
    },

    /** Same as create, inside the caller's transaction. */
    async createIn(
      tx: Db,
      actor: Actor,
      input: z.input<typeof PartyInput>,
    ): Promise<{ id: number; code: string }> {
      return createIn(tx, actor, PartyInput.parse(input));
    },

    async create(actor: Actor, input: z.input<typeof PartyInput>): Promise<{ id: number; code: string }> {
      const p = PartyInput.parse(input);
      return db.transaction((tx) => createIn(tx, actor, p));
    },

    async update(actor: Actor, id: number, input: z.input<typeof PartyInput>): Promise<void> {
      const p = PartyInput.parse(input);
      await db.transaction((tx) => updateIn(tx, actor, id, p));
    },

    /**
     * Customers or suppliers from a file, row by row under the form's rules: new ones are created and
     * known ones updated with the file's fields. Opening balances of new parties go into one opening
     * voucher against capital (an updated party's balance is already in the books). A bad row is
     * reported and skipped; `dryRun` writes nothing.
     */
    async importParties(actor: Actor, input: z.input<typeof PartyImportInput>): Promise<PartyImportResult> {
      const { rows: raw, isCustomer, isSupplier, dryRun } = PartyImportInput.parse(input);
      const result: PartyImportResult = { created: 0, updated: 0, errors: [], balances: 0, voucherId: null };
      const run = async (tx: Db) => {
        const opening: { detailId: number; amount: number; supplierOnly: boolean }[] = [];
        for (const [i, item] of raw.entries()) {
          const parsed = PartyImportRow.safeParse(item);
          if (!parsed.success) {
            result.errors.push({
              row: i + 1,
              message: parsed.error.issues[0]?.message ?? 'ردیف نامعتبر است',
            });
            continue;
          }
          const r = parsed.data;
          try {
            await tx.transaction(async (sp) => {
              const found = await findForImport(sp, r);
              const merged = {
                kind:
                  r.kind ??
                  found?.kind ??
                  (/شرکت|موسسه|مؤسسه|فروشگاه|هایپر|تعاونی|گروه/.test(r.name ?? '') ? 'company' : 'person'),
                name: r.name || found?.name,
                code: found ? found.code : r.code,
                isCustomer: isCustomer || (found?.isCustomer ?? false),
                isSupplier: isSupplier || (found?.isSupplier ?? false),
                isVisitor: found?.isVisitor ?? false,
                nationalId: r.nationalId ?? found?.nationalId,
                economicCode: r.economicCode ?? found?.economicCode,
                mobile: r.mobile ?? found?.mobile,
                phone: r.phone ?? found?.phone,
                address: r.address ?? found?.address,
                postalCode: r.postalCode ?? found?.postalCode,
                creditLimit: r.creditLimit ?? found?.creditLimit,
                visitorId: found?.visitorId,
                commissionBp: found?.commissionBp ?? 0,
                note: r.note ?? found?.note,
                isActive: found?.isActive ?? true,
              };
              ensure(merged.name, 'نام خالی است');
              const p = PartyInput.parse(merged);
              if (found) {
                await updateIn(sp, actor, found.id, p);
                result.updated++;
              } else {
                const { id } = await createIn(sp, actor, p);
                result.created++;
                if (r.balance) {
                  const [row] = await sp
                    .select({ detailId: parties.detailId })
                    .from(parties)
                    .where(eq(parties.id, id));
                  opening.push({
                    detailId: row!.detailId!,
                    amount: r.balance,
                    supplierOnly: p.isSupplier && !p.isCustomer,
                  });
                }
              }
            });
          } catch (e) {
            result.errors.push({ row: r.row, message: toErrorResponse(e).body.error.message });
          }
        }
        if (opening.length) {
          const total = opening.reduce((a, o) => a + o.amount, 0);
          const v = await accounting.post(tx, actor, {
            date: todayIso(),
            description: 'مانده اول دوره اشخاص (ورود از فایل)',
            source: 'opening',
            net: false,
            entries: [
              ...opening.map((o) => ({
                account: o.supplierOnly ? ('payable' as const) : ('receivable' as const),
                detail: o.detailId,
                amount: o.amount,
                description: 'مانده اول دوره',
              })),
              { account: 'capital' as const, amount: -total, description: 'مانده اول دوره اشخاص' },
            ],
          });
          result.balances = opening.length;
          result.voucherId = v?.id ?? null;
        }
      };
      if (!dryRun) {
        await db.transaction(run);
        return result;
      }
      const ROLLBACK = new Error('dry run');
      await db
        .transaction(async (tx) => {
          await run(tx);
          throw ROLLBACK;
        })
        .catch((e) => {
          if (e !== ROLLBACK) throw e;
        });
      return { ...result, voucherId: null };
    },

    /**
     * What a party owes the store and what the store owes them, apart: one person who both buys and
     * sells has both. Cheques (notes) stay out; they settle on their own.
     */
    async sides(id: number, exec: Db = db): Promise<PartySides> {
      const p = await this.brief(exec, id);
      const [owes, owed] = await Promise.all([
        accounting.balances([p.detailId!], ['receivable'], exec),
        accounting.balances([p.detailId!], ['payable'], exec),
      ]);
      const receivable = owes.get(p.detailId!) ?? 0;
      const payable = -(owed.get(p.detailId!) ?? 0);
      return { receivable, payable, offsettable: Math.max(0, Math.min(receivable, payable)) };
    },

    /** تهاتر: what the party owes the store is set against what the store owes them, in one voucher. */
    async offset(actor: Actor, id: number): Promise<{ voucherId: number; amount: number }> {
      return db.transaction(async (tx) => {
        const p = await this.brief(tx, id);
        const { offsettable: amount } = await this.sides(id, tx);
        ensure(amount > 0, 'این شخص هم‌زمان طلب و بدهی ندارد؛ چیزی برای تهاتر نیست');
        const description = `تهاتر طلب و بدهی ${p.name}`;
        const v = await accounting.post(tx, actor, {
          date: todayIso(),
          description,
          source: 'offset',
          sourceId: id,
          net: false,
          entries: [
            { account: 'payable', detail: p.detailId, amount, description },
            { account: 'receivable', detail: p.detailId, amount: -amount, description },
          ],
        });
        await audit(tx, actor, 'offset', 'party', id, { amount, voucherId: v!.id });
        return { voucherId: v!.id, amount };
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

    /**
     * The party of a sale or a purchase, who takes on that role if they lack it: a supplier who buys
     * from the store becomes a customer too, and the other way round (one account, both sides).
     */
    async asRole(tx: Db, actor: Actor, id: number, role: 'customer' | 'supplier') {
      const p = await this.brief(tx, id);
      ensure(
        p.isActive,
        role === 'customer' ? 'مشتری انتخاب‌شده فعال نیست' : 'تأمین‌کننده انتخاب‌شده فعال نیست',
      );
      const has = role === 'customer' ? p.isCustomer : p.isSupplier;
      if (has) return p;
      const set = role === 'customer' ? { isCustomer: true } : { isSupplier: true };
      await tx.update(parties).set(set).where(eq(parties.id, id));
      await audit(tx, actor, 'update', 'party', id, {
        ...set,
        why: role === 'customer' ? 'خرید از فروشگاه' : 'فروش به فروشگاه',
      });
      return { ...p, ...set };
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
