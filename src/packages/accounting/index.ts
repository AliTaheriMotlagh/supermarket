/**
 * Double-entry books (دفاتر حسابداری): chart of accounts, detail accounts, vouchers, fiscal years,
 * financial reports and year-end closing.
 *
 * Other modules post through `post(tx, actor, { entries })`, naming accounts by ROLE ('cash',
 * 'receivable', 'sales'…) and details by owner ({ kind: 'party', refId }). This module maps roles to the
 * store's chart, enforces detail rules, nets and numbers the voucher, and the database guarantees it
 * balances and stays immutable. Amounts: positive = debit, negative = credit.
 */

import { and, asc, count, desc, eq, gte, ilike, lte, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import {
  ACCOUNT_LEVELS,
  ACCOUNT_TYPES,
  type Account,
  AccountInput,
  type AccountType,
  AccountUpdate,
  DETAIL_KINDS,
  type DetailAccount,
  DetailInput,
  type DetailKind,
  type FiscalYear,
  POSTING_ROLES,
  type PostingAccount,
  PostingAccountsInput,
  type PostingRole,
  type Voucher,
  VoucherInput,
  type VoucherRow,
} from '#contracts/accounting.ts';
import type { ListQuery, Page } from '#contracts/common.ts';
import { containing, type Db, rows } from '#db/client.ts';
import { accounts, detailAccounts, fiscalYears, users, voucherLines, vouchers } from '#db/schema.ts';
import { jalaliYearBounds, todayIso } from '#iran/jalali.ts';
import { toEnDigits } from '#iran/text.ts';
import type { Actor } from '#platform/actor.ts';
import { audit } from '#platform/audit.ts';
import { ensure, notFound, rule } from '#platform/errors.ts';
import type { SettingsModule } from '#settings/index.ts';
import { type AccountRef, createBooks, type DetailRef } from './lib/books.ts';
import { ACCOUNT_ROLES, type AccountRole, DEFAULT_CHART, levelOf, parentCode } from './lib/chart.ts';
import { type ClosingGuard, closeFiscalYear } from './lib/closing.ts';
import {
  type Entry,
  insertLines,
  type PostRequest,
  prepareLines,
  totalOf,
  writeVoucher,
} from './lib/posting.ts';
import { balanceSheet, incomeStatement, ledger, trialBalance } from './lib/reports.ts';

export type { AccountRef, AccountRole, ClosingGuard, DetailRef, Entry, PostRequest };
export { ACCOUNT_ROLES };

/** Code length per level: group 1 digit, general (کل) +2, subsidiary (معین) +2, e.g. 1 → 101 → 10101. */
const CODE_LENGTH = { 1: 1, 2: 3, 3: 5 } as const;

// Every posting job the program has carries a label for the settings page, and no label is left over.
const POSTING_LABELS: Record<AccountRole, unknown> & Record<PostingRole, unknown> = POSTING_ROLES;
void POSTING_LABELS;
const ROLES = Object.keys(ACCOUNT_ROLES) as AccountRole[];

export function createAccounting({ db, settings }: { db: Db; settings: SettingsModule }) {
  const books = createBooks(db, settings);
  settings.onChange(() => books.invalidate());
  const closingGuards: ClosingGuard[] = [];

  /** Which account each automatic voucher uses, for the accounting settings. */
  async function postingAccounts(): Promise<PostingAccount[]> {
    const custom = (await settings.get()).accounts;
    const all = new Map(
      (await db.select({ id: accounts.id, code: accounts.code, name: accounts.name }).from(accounts)).map(
        (a) => [a.code, a],
      ),
    );
    return ROLES.map((role) => {
      const code = custom[role] ?? ACCOUNT_ROLES[role];
      const a = all.get(code);
      return { role, code, defaultCode: ACCOUNT_ROLES[role], account: a ? { id: a.id, name: a.name } : null };
    });
  }

  async function voucherDetail(id: number, exec: Db = db): Promise<Voucher> {
    const [v] = await exec
      .select({
        id: vouchers.id,
        fiscalYearId: vouchers.fiscalYearId,
        number: vouchers.number,
        date: vouchers.date,
        description: vouchers.description,
        status: vouchers.status,
        source: vouchers.source,
        sourceId: vouchers.sourceId,
        total: vouchers.total,
        createdByName: users.fullName,
      })
      .from(vouchers)
      .leftJoin(users, eq(users.id, vouchers.createdBy))
      .where(eq(vouchers.id, id));
    if (!v) throw notFound('سند');
    const lines = await exec
      .select({
        lineNo: voucherLines.lineNo,
        accountId: voucherLines.accountId,
        accountCode: accounts.code,
        accountName: accounts.name,
        detailId: voucherLines.detailId,
        detailName: detailAccounts.name,
        debit: voucherLines.debit,
        credit: voucherLines.credit,
        description: voucherLines.description,
      })
      .from(voucherLines)
      .innerJoin(accounts, eq(accounts.id, voucherLines.accountId))
      .leftJoin(detailAccounts, eq(detailAccounts.id, voucherLines.detailId))
      .where(eq(voucherLines.voucherId, id))
      .orderBy(asc(voucherLines.lineNo));
    return { ...v, lines };
  }

  const manualEntries = (input: VoucherInput): Entry[] =>
    input.lines.map((l) => ({
      account: l.accountId,
      detail: l.detailId ?? null,
      amount: l.debit - l.credit,
      description: l.description,
    }));

  async function draftOnly(tx: Db, id: number) {
    const [v] = await tx.select().from(vouchers).where(eq(vouchers.id, id));
    if (!v) throw notFound('سند');
    ensure(v.status === 'draft', 'فقط سند موقت قابل ویرایش یا حذف است');
    ensure(v.source === 'manual', 'سندهای خودکار از طریق سند مبدأ اصلاح می‌شوند');
    return v;
  }

  return {
    /** Posts a voucher inside the caller's transaction. Returns null when every amount nets to zero. */
    post: (tx: Db, actor: Pick<Actor, 'userId'>, req: PostRequest) => writeVoucher(books, tx, actor, req),

    /** Creates (or renames) the detail account (تفصیلی) of a party, cash box or bank account. */
    ensureDetail: (tx: Db, ref: DetailRef & { name: string }) => books.ensureDetail(tx, ref),

    /** Current balance (debit − credit, all posted vouchers) per detail, optionally on some roles only. */
    async balances(detailIds: number[], roles?: AccountRole[], exec: Db = db): Promise<Map<number, number>> {
      if (detailIds.length === 0) return new Map();
      const accountIds = roles
        ? await Promise.all(roles.map(async (r) => (await books.account(r, exec)).id))
        : null;
      const list = await rows<{ detail_id: number; bal: number }>(
        exec,
        sql`select l.detail_id, sum(l.debit - l.credit) as bal from voucher_lines l join vouchers v on v.id = l.voucher_id
            where v.status = 'posted' and l.detail_id in ${detailIds}
            ${accountIds ? sql`and l.account_id in ${accountIds}` : sql``}
            group by l.detail_id`,
      );
      return new Map(list.map((r) => [r.detail_id, r.bal]));
    },

    /** Total balance (debit − credit) of accounts playing the given roles. */
    async roleBalance(roles: AccountRole[]): Promise<number> {
      const ids = await Promise.all(roles.map(async (r) => (await books.account(r)).id));
      const [r] = await rows<{ bal: number | null }>(
        db,
        sql`select sum(l.debit - l.credit) as bal from voucher_lines l join vouchers v on v.id = l.voucher_id
            where v.status = 'posted' and l.account_id in ${ids}`,
      );
      return r?.bal ?? 0;
    },

    // ── Manual vouchers ────────────────────────────────────────────────────────────────

    async createVoucher(
      actor: Actor,
      input: z.input<typeof VoucherInput>,
      opts: { post?: boolean } = {},
    ): Promise<{ id: number; number: number }> {
      const v = VoucherInput.parse(input);
      const created = await db.transaction(async (tx) => {
        const r = await writeVoucher(books, tx, actor, {
          date: v.date,
          description: v.description,
          source: 'manual',
          entries: manualEntries(v),
          net: false,
          status: opts.post ? 'posted' : 'draft',
        });
        if (!r) throw rule('سند بدون مبلغ قابل ثبت نیست');
        await audit(tx, actor, opts.post ? 'post' : 'create', 'voucher', r.id);
        return r;
      });
      return created;
    },

    async updateVoucher(actor: Actor, id: number, input: z.input<typeof VoucherInput>): Promise<void> {
      const v = VoucherInput.parse(input);
      await db.transaction(async (tx) => {
        const existing = await draftOnly(tx, id);
        const fy = await books.fiscalYearFor(tx, v.date);
        ensure(fy.id === existing.fiscalYearId, 'تاریخ سند باید در همان سال مالی بماند');
        const lines = await prepareLines(books, tx, manualEntries(v), false);
        await tx.delete(voucherLines).where(eq(voucherLines.voucherId, id));
        await insertLines(tx, id, lines);
        await tx
          .update(vouchers)
          .set({ date: v.date, description: v.description, total: totalOf(lines) })
          .where(eq(vouchers.id, id));
        await audit(tx, actor, 'update', 'voucher', id);
      });
    },

    /** Finalises a draft (قطعی کردن): from now on it is immutable. */
    async confirmVoucher(actor: Actor, id: number): Promise<void> {
      await db.transaction(async (tx) => {
        const [v] = await tx.select().from(vouchers).where(eq(vouchers.id, id));
        if (!v) throw notFound('سند');
        ensure(v.status === 'draft', 'سند قبلاً قطعی شده است');
        await tx.update(vouchers).set({ status: 'posted', postedAt: new Date() }).where(eq(vouchers.id, id));
        await audit(tx, actor, 'post', 'voucher', id);
      });
    },

    async deleteVoucher(actor: Actor, id: number): Promise<void> {
      await db.transaction(async (tx) => {
        await draftOnly(tx, id);
        await tx.delete(vouchers).where(eq(vouchers.id, id));
        await audit(tx, actor, 'delete', 'voucher', id);
      });
    },

    /** A posted voucher is corrected by its mirror image (سند معکوس), never by editing. */
    async reverseVoucher(
      actor: Actor,
      id: number,
      date = todayIso(),
    ): Promise<{ id: number; number: number }> {
      return db.transaction(async (tx) => {
        const original = await voucherDetail(id, tx);
        ensure(original.status === 'posted', 'فقط سند قطعی معکوس می‌شود');
        const r = await writeVoucher(books, tx, actor, {
          date,
          description: `معکوس سند ${original.number}: ${original.description}`,
          source: 'reversal',
          sourceId: original.id,
          reversalOf: original.id,
          net: false,
          entries: original.lines.map((l) => ({
            account: l.accountId,
            detail: l.detailId,
            amount: l.credit - l.debit,
            description: l.description,
          })),
        });
        await audit(tx, actor, 'reverse', 'voucher', id, { reversal: r?.id });
        return r!;
      });
    },

    getVoucher: voucherDetail,

    async listVouchers(
      q: ListQuery & { fiscalYearId?: number; status?: string; source?: string; from?: string; to?: string },
    ): Promise<Page<VoucherRow>> {
      const where = and(
        q.fiscalYearId ? eq(vouchers.fiscalYearId, q.fiscalYearId) : undefined,
        q.status ? eq(vouchers.status, q.status as 'draft' | 'posted') : undefined,
        q.source ? eq(vouchers.source, q.source) : undefined,
        q.from ? gte(vouchers.date, q.from) : undefined,
        q.to ? lte(vouchers.date, q.to) : undefined,
        voucherSearch(q.q),
      );
      const [total] = await db.select({ n: count() }).from(vouchers).where(where);
      const list = await db
        .select({
          id: vouchers.id,
          fiscalYearId: vouchers.fiscalYearId,
          number: vouchers.number,
          date: vouchers.date,
          description: vouchers.description,
          status: vouchers.status,
          source: vouchers.source,
          sourceId: vouchers.sourceId,
          total: vouchers.total,
          createdByName: users.fullName,
        })
        .from(vouchers)
        .leftJoin(users, eq(users.id, vouchers.createdBy))
        .where(where)
        .orderBy(desc(vouchers.date), desc(vouchers.number))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize);
      return { rows: list, total: total?.n ?? 0, page: q.page, pageSize: q.pageSize };
    },

    /** Renumbers a year's vouchers in date order (مرتب‌سازی شماره اسناد), as the law expects. */
    async renumber(actor: Actor, fiscalYearId: number): Promise<void> {
      await db.transaction(async (tx) => {
        await tx.execute(sql`update vouchers set number = -number where fiscal_year_id = ${fiscalYearId}`);
        await tx.execute(sql`update vouchers v set number = s.n from (
            select id, row_number() over (order by date, case source when 'opening' then 0 else 1 end, id) as n
            from vouchers where fiscal_year_id = ${fiscalYearId}) s
          where v.id = s.id`);
        await tx.execute(
          sql`update doc_sequences set last_value = (select coalesce(max(number), 0) from vouchers where fiscal_year_id = ${fiscalYearId})
              where key = ${`voucher:${fiscalYearId}`}`,
        );
        await audit(tx, actor, 'renumber', 'fiscal_year', fiscalYearId);
      });
    },

    // ── Chart of accounts and details ──────────────────────────────────────────────────

    postingAccounts,

    /**
     * Points automatic vouchers at other accounts. Each must be an active level-3 account of the
     * same kind as the default (asset, revenue…), taking the same detail (party, bank…).
     */
    async setPostingAccounts(actor: Actor, input: unknown): Promise<PostingAccount[]> {
      const next = PostingAccountsInput.parse(input);
      const chart = new Map(DEFAULT_CHART.map((e) => [e.code, e]));
      const rows = await db.select().from(accounts);
      const byCode = new Map(rows.map((a) => [a.code, a]));
      const accountsSetting: Record<string, string> = {};
      for (const role of ROLES) {
        const code = next[role];
        if (!code || code === ACCOUNT_ROLES[role]) continue;
        const label = POSTING_ROLES[role].label;
        const a = byCode.get(code);
        ensure(a, `حساب ${code} برای «${label}» پیدا نشد`);
        ensure(a.level === 3, `برای «${label}» یک حساب معین (سطح سوم) انتخاب کنید`);
        ensure(a.isActive, `حساب «${a.name}» غیرفعال است`);
        const want = chart.get(ACCOUNT_ROLES[role]);
        if (want) {
          ensure(
            a.type === want.type,
            `«${label}» باید از نوع ${ACCOUNT_TYPES[want.type]} باشد؛ «${a.name}» ${ACCOUNT_TYPES[a.type as AccountType]} است`,
          );
          const kind = want.detail ?? null;
          ensure(
            (a.detailKind ?? null) === kind,
            kind
              ? `«${label}» حسابی می‌خواهد که تفصیلی ${DETAIL_KINDS[kind]} دارد`
              : `«${label}» حسابی بدون تفصیلی می‌خواهد`,
          );
        }
        accountsSetting[role] = code;
      }
      const current = await settings.get();
      await settings.update(actor, { ...current, accounts: accountsSetting });
      books.invalidate();
      return postingAccounts();
    },

    async listAccounts(): Promise<Account[]> {
      return (await db.select().from(accounts).orderBy(asc(accounts.code))) as Account[];
    },

    async createAccount(actor: Actor, input: z.input<typeof AccountInput>): Promise<{ id: number }> {
      const a = AccountInput.parse(input);
      const parent = a.parentId ? await books.account(a.parentId) : null;
      ensure(!parent || parent.level < 3, 'زیر حساب معین نمی‌توان حساب تعریف کرد');
      const level = (parent ? parent.level + 1 : 1) as 1 | 2 | 3;
      ensure(
        a.code.length === CODE_LENGTH[level] && a.code.startsWith(parent?.code ?? ''),
        `کد حساب ${ACCOUNT_LEVELS[level]} ${CODE_LENGTH[level]} رقمی است${parent ? ` و با ${parent.code} شروع می‌شود` : ''}`,
      );
      const type = a.type ?? parent?.type;
      ensure(type, 'نوع حساب گروه را مشخص کنید');
      const [row] = await db
        .insert(accounts)
        .values({
          code: a.code,
          name: a.name,
          level,
          parentId: parent?.id ?? null,
          type,
          nature: a.nature ?? parent?.nature ?? 'debit',
          detailKind: level === 3 ? (a.detailKind ?? null) : null,
          detailRequired: level === 3 && a.detailRequired && Boolean(a.detailKind),
          isActive: a.isActive,
        })
        .returning({ id: accounts.id });
      books.invalidate();
      await audit(db, actor, 'create', 'account', row!.id, a);
      return row!;
    },

    async updateAccount(actor: Actor, id: number, input: z.input<typeof AccountUpdate>): Promise<void> {
      const patch = AccountUpdate.parse(input);
      const current = await books.account(id);
      const next = {
        code: patch.code ?? current.code,
        name: patch.name ?? current.name,
        nature: patch.nature ?? current.nature,
        detailKind:
          current.level === 3 && patch.detailKind !== undefined ? patch.detailKind : current.detailKind,
        detailRequired: patch.detailRequired ?? current.detailRequired,
        isActive: patch.isActive ?? current.isActive,
      };
      next.detailRequired &&= Boolean(next.detailKind);
      const [used] = await db.select({ n: count() }).from(voucherLines).where(eq(voucherLines.accountId, id));
      if (next.code !== current.code) {
        const [children] = await db.select({ n: count() }).from(accounts).where(eq(accounts.parentId, id));
        ensure(!current.isSystem, 'کد حساب‌های سیستمی قابل تغییر نیست');
        ensure(!used?.n && !children?.n, 'کد حسابی که گردش یا زیرحساب دارد قابل تغییر نیست');
        ensure(
          next.code.length === current.code.length && next.code.startsWith(parentCode(current.code) ?? ''),
          'ساختار کد حساب باید حفظ شود',
        );
      }
      if (next.detailKind !== current.detailKind)
        ensure(!used?.n, 'نوع تفصیلی حسابی که گردش دارد قابل تغییر نیست');
      if (!next.isActive && current.isActive) {
        const roleCodes = Object.values({ ...ACCOUNT_ROLES, ...(await settings.get()).accounts });
        ensure(
          !roleCodes.some((c) => c.startsWith(current.code)),
          'این حساب در ثبت خودکار اسناد استفاده می‌شود و غیرفعال نمی‌شود',
        );
      }
      await db.update(accounts).set(next).where(eq(accounts.id, id));
      books.invalidate();
      await audit(db, actor, 'update', 'account', id, patch);
    },

    async listDetails(q: { kind?: DetailKind; q?: string } = {}): Promise<DetailAccount[]> {
      return db
        .select({
          id: detailAccounts.id,
          code: detailAccounts.code,
          name: detailAccounts.name,
          kind: detailAccounts.kind,
          refId: detailAccounts.refId,
          isActive: detailAccounts.isActive,
        })
        .from(detailAccounts)
        .where(
          and(
            q.kind ? eq(detailAccounts.kind, q.kind) : undefined,
            q.q
              ? or(ilike(detailAccounts.name, `%${q.q}%`), ilike(detailAccounts.code, `${q.q}%`))
              : undefined,
          ),
        )
        .orderBy(asc(detailAccounts.code))
        .limit(200);
    },

    /** Cost centers are the only detail accounts created by hand; the rest follow their owners. */
    async createCostCenter(actor: Actor, input: z.input<typeof DetailInput>): Promise<{ id: number }> {
      const d = DetailInput.parse(input);
      const id = await db.transaction((tx) => books.newCostCenter(tx, d.name));
      await audit(db, actor, 'create', 'detail', id, d);
      return { id };
    },

    async updateDetail(actor: Actor, id: number, input: z.input<typeof DetailInput>): Promise<void> {
      const d = DetailInput.parse(input);
      await db.update(detailAccounts).set(d).where(eq(detailAccounts.id, id));
      await audit(db, actor, 'update', 'detail', id, d);
    },

    /** Loads the default chart when the store has none (first run). */
    async seedChart(): Promise<void> {
      const [existing] = await db.select({ n: count() }).from(accounts);
      if (existing?.n) {
        // A store made by an older version gets the posting accounts added since (its own codes win).
        const have = new Map(
          (await db.select({ id: accounts.id, code: accounts.code }).from(accounts)).map((a) => [
            a.code,
            a.id,
          ]),
        );
        const posting = new Set<string>(Object.values(ACCOUNT_ROLES));
        const missing = DEFAULT_CHART.filter((e) => posting.has(e.code) && !have.has(e.code));
        if (!missing.length) return;
        await db.transaction(async (tx) => {
          for (const e of missing) {
            const parent = parentCode(e.code);
            if (parent && !have.has(parent)) continue;
            const [row] = await tx
              .insert(accounts)
              .values({
                code: e.code,
                name: e.name,
                level: levelOf(e.code),
                parentId: parent ? have.get(parent)! : null,
                type: e.type,
                nature: e.nature,
                detailKind: e.detail ?? null,
                detailRequired: e.required ?? false,
                isSystem: true,
              })
              .returning({ id: accounts.id });
            have.set(e.code, row!.id);
          }
        });
        books.invalidate();
        return;
      }
      await db.transaction(async (tx) => {
        const ids = new Map<string, number>();
        for (const e of DEFAULT_CHART) {
          const parent = parentCode(e.code);
          const [row] = await tx
            .insert(accounts)
            .values({
              code: e.code,
              name: e.name,
              level: levelOf(e.code),
              parentId: parent ? ids.get(parent)! : null,
              type: e.type,
              nature: e.nature,
              detailKind: e.detail ?? null,
              detailRequired: e.required ?? false,
              isSystem: true,
            })
            .returning({ id: accounts.id });
          ids.set(e.code, row!.id);
        }
      });
      books.invalidate();
    },

    // ── Fiscal years ──────────────────────────────────────────────────────────────────

    async listFiscalYears(): Promise<FiscalYear[]> {
      return db
        .select({
          id: fiscalYears.id,
          title: fiscalYears.title,
          startDate: fiscalYears.startDate,
          endDate: fiscalYears.endDate,
          status: fiscalYears.status,
        })
        .from(fiscalYears)
        .orderBy(desc(fiscalYears.startDate));
    },

    fiscalYearFor: (date: string) => books.fiscalYearFor(db, date),

    async ensureFiscalYear(jalaliYear: number): Promise<FiscalYear> {
      return books.fiscalYearFor(db, jalaliYearBounds(jalaliYear).start);
    },

    /** Registers a check that must pass before any year closes (e.g. "no open POS shifts"). */
    addClosingGuard(guard: ClosingGuard): void {
      closingGuards.push(guard);
    },

    async closeFiscalYear(actor: Actor, fiscalYearId: number) {
      const result = await closeFiscalYear(db, books, actor, fiscalYearId, closingGuards);
      await audit(db, actor, 'close', 'fiscal_year', fiscalYearId, result);
      return result;
    },

    // ── Reports ───────────────────────────────────────────────────────────────────────

    trialBalance: (q: { fiscalYearId?: number; from?: string; to?: string; level: number }) =>
      trialBalance(db, books, q),
    ledger: (q: {
      fiscalYearId?: number;
      from?: string;
      to?: string;
      accountId?: number;
      detailId?: number;
    }) => ledger(db, books, q),
    incomeStatement: (q: { fiscalYearId?: number; from?: string; to?: string }) =>
      incomeStatement(db, books, q),
    balanceSheet: (q: { fiscalYearId?: number; to?: string }) => balanceSheet(db, books, q),

    /** Account ids by role, for modules that query the ledger directly (reports). */
    accountId: async (role: AccountRole) => (await books.account(role)).id,
  };
}

export type AccountingModule = ReturnType<typeof createAccounting>;

/** A voucher by its number (Persian or Latin digits) or by words in its description. */
function voucherSearch(query: string | undefined) {
  const q = query?.trim();
  if (!q) return undefined;
  const digits = toEnDigits(q);
  return or(
    ilike(vouchers.description, containing(q)),
    /^\d{1,9}$/.test(digits) ? eq(vouchers.number, Number(digits)) : undefined,
  );
}
