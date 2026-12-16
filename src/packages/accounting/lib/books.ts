// Resolution of accounts, detail accounts and fiscal years, with in-memory caches.

import { and, eq, gte, lte } from 'drizzle-orm';
import type { AccountType, DetailKind, FiscalYear } from '#contracts/accounting.ts';
import { type Db, nextNumber } from '#db/client.ts';
import { accounts, detailAccounts, fiscalYears } from '#db/schema.ts';
import { formatJalali, isoToJalali, jalaliYearBounds } from '#iran/jalali.ts';
import { notFound, rule } from '#platform/errors.ts';
import type { SettingsModule } from '#settings/index.ts';
import { ACCOUNT_ROLES, type AccountRole } from './chart.ts';

export type AccountInfo = {
  id: number;
  code: string;
  name: string;
  level: number;
  type: AccountType;
  nature: 'debit' | 'credit' | 'none';
  detailKind: DetailKind | null;
  detailRequired: boolean;
  isActive: boolean;
  isSystem: boolean;
  parentId: number | null;
};

export type DetailRef = { kind: DetailKind; refId: number };
export type AccountRef = AccountRole | number;

const DETAIL_PREFIX: Record<DetailKind, string> = { party: '1', cash_box: '2', bank: '3', cost_center: '4' };

export type Books = ReturnType<typeof createBooks>;

export function createBooks(db: Db, settings: SettingsModule) {
  let chart: Promise<{ byId: Map<number, AccountInfo>; byCode: Map<string, AccountInfo> }> | null = null;
  const detailIds = new Map<string, number>();
  const detailKinds = new Map<number, DetailKind>();

  /** Loads through `exec` so a call from inside a transaction uses that transaction's connection. */
  function loadChart(exec: Db = db) {
    chart ??= exec
      .select()
      .from(accounts)
      .then((all) => {
        const byId = new Map<number, AccountInfo>();
        const byCode = new Map<string, AccountInfo>();
        for (const a of all) {
          byId.set(a.id, a);
          byCode.set(a.code, a);
        }
        return { byId, byCode };
      })
      .catch((e) => {
        chart = null;
        throw e;
      });
    return chart;
  }

  return {
    chart: loadChart,

    async account(ref: AccountRef, exec: Db = db): Promise<AccountInfo> {
      const { byId, byCode } = await loadChart(exec);
      if (typeof ref === 'number') {
        const a = byId.get(ref);
        if (!a) throw notFound(`حساب ${ref}`);
        return a;
      }
      const code = (await settings.get(exec)).accounts[ref] ?? ACCOUNT_ROLES[ref];
      const a = byCode.get(code);
      if (!a) throw rule(`حساب «${code}» برای نقش ${ref} در سرفصل حساب‌ها وجود ندارد`);
      return a;
    },

    async detailId(tx: Db, ref: DetailRef): Promise<number> {
      const key = `${ref.kind}:${ref.refId}`;
      const cached = detailIds.get(key);
      if (cached) return cached;
      const [d] = await tx
        .select({ id: detailAccounts.id })
        .from(detailAccounts)
        .where(and(eq(detailAccounts.kind, ref.kind), eq(detailAccounts.refId, ref.refId)));
      if (!d) throw notFound(`حساب تفصیلی ${key}`);
      detailIds.set(key, d.id);
      detailKinds.set(d.id, ref.kind);
      return d.id;
    },

    async detailKind(tx: Db, id: number): Promise<DetailKind> {
      const cached = detailKinds.get(id);
      if (cached) return cached;
      const [d] = await tx
        .select({ kind: detailAccounts.kind })
        .from(detailAccounts)
        .where(eq(detailAccounts.id, id));
      if (!d) throw notFound('حساب تفصیلی');
      detailKinds.set(id, d.kind);
      return d.kind;
    },

    /** Creates or renames the detail account of a party, cash box, bank account or cost center. */
    async ensureDetail(tx: Db, ref: DetailRef & { name: string }): Promise<number> {
      const [existing] = await tx
        .select({ id: detailAccounts.id })
        .from(detailAccounts)
        .where(and(eq(detailAccounts.kind, ref.kind), eq(detailAccounts.refId, ref.refId)));
      if (existing) {
        await tx.update(detailAccounts).set({ name: ref.name }).where(eq(detailAccounts.id, existing.id));
        return existing.id;
      }
      const n = await nextNumber(tx, `detail:${ref.kind}`);
      const [row] = await tx
        .insert(detailAccounts)
        .values({
          code: DETAIL_PREFIX[ref.kind] + String(n).padStart(5, '0'),
          name: ref.name,
          kind: ref.kind,
          refId: ref.refId,
        })
        .returning({ id: detailAccounts.id });
      return row!.id;
    },

    async newCostCenter(tx: Db, name: string): Promise<number> {
      const n = await nextNumber(tx, 'detail:cost_center');
      const [row] = await tx
        .insert(detailAccounts)
        .values({ code: DETAIL_PREFIX.cost_center + String(n).padStart(5, '0'), name, kind: 'cost_center' })
        .returning({ id: detailAccounts.id });
      return row!.id;
    },

    /** The fiscal year containing `date`; the Jalali year is opened automatically on first use. */
    async fiscalYearFor(tx: Db, date: string): Promise<FiscalYear> {
      const find = () =>
        tx
          .select()
          .from(fiscalYears)
          .where(and(lte(fiscalYears.startDate, date), gte(fiscalYears.endDate, date)));
      let [fy] = await find();
      if (!fy) {
        const jy = isoToJalali(date).jy;
        const { start, end } = jalaliYearBounds(jy);
        await tx
          .insert(fiscalYears)
          .values({ title: String(jy), startDate: start, endDate: end })
          .onConflictDoNothing();
        [fy] = await find();
        if (!fy)
          throw rule(
            `سال مالی برای تاریخ ${formatJalali(date)} تعریف نشده است؛ آن را در «سال‌های مالی» تعریف کنید`,
          );
      }
      return { id: fy.id, title: fy.title, startDate: fy.startDate, endDate: fy.endDate, status: fy.status };
    },

    invalidate(): void {
      chart = null;
    },
  };
}
