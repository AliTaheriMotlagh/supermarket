/**
 * Stock (انبار): warehouses, the append-only movement ledger (کاردکس) with moving weighted average cost,
 * stock documents (opening stock, surplus, shortage/waste, transfers) and stocktakes (انبارگردانی).
 *
 * Other modules move goods by calling `applyMoves(tx, …)` inside their own transaction; it returns the
 * cost of each move, which they post as cost of goods sold or inventory.
 */

import { and, asc, count, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { AccountingModule, Entry } from '#accounting/index.ts';
import type { Page } from '#contracts/common.ts';
import {
  KardexQuery,
  type KardexRow,
  type StockDoc,
  StockDocInput,
  type StockDocKind,
  StockDocQuery,
  StockQuery,
  type StockRow,
  StocktakeCountInput,
  StocktakeStartInput,
  type Warehouse,
  WarehouseInput,
} from '#contracts/inventory.ts';
import { type Db, isoTs, nextNumber, rows, searchWords } from '#db/client.ts';
import { stockDocLines, stockDocs, stockLevels, warehouses } from '#db/schema.ts';
import { isoToJalali, jalaliMonthBounds, todayIso } from '#iran/jalali.ts';
import { lineAmount } from '#iran/money.ts';
import { normalizeFa, toEnDigits, toFaDigits } from '#iran/text.ts';
import type { Actor } from '#platform/actor.ts';
import { audit } from '#platform/audit.ts';
import { ensure, notFound } from '#platform/errors.ts';
import type { SettingsModule } from '#settings/index.ts';
import { applyMoves, type Move, type MoveRequest } from './lib/moves.ts';

export type { Move };

const KIND_LABEL: Record<StockDocKind, string> = {
  opening: 'موجودی اول دوره',
  adjust_in: 'اضافی انبار',
  adjust_out: 'ضایعات / کسری انبار',
  transfer: 'انتقال بین انبارها',
  stocktake: 'انبارگردانی',
};

export type StockDocRow = Omit<StockDoc, 'lines'> & { lineCount: number; totalValue: number };

export function createInventory({
  db,
  settings,
  accounting,
}: {
  db: Db;
  settings: SettingsModule;
  accounting: AccountingModule;
}) {
  async function forbidNegative(tx: Db) {
    return !(await settings.get(tx)).pos.allowNegativeStock;
  }

  async function postVoucher(
    tx: Db,
    actor: Actor,
    docId: number,
    date: string,
    description: string,
    entries: Entry[],
  ) {
    const v = await accounting.post(tx, actor, {
      date,
      description,
      source: 'inventory',
      sourceId: docId,
      entries,
    });
    if (v) await tx.update(stockDocs).set({ voucherId: v.id }).where(eq(stockDocs.id, docId));
    return v;
  }

  async function header(
    tx: Db,
    kind: StockDocKind,
    d: { date: string; warehouseId: number; toWarehouseId?: number | null; note: string },
    actor: Actor,
    status: 'draft' | 'posted',
  ) {
    const [w] = await tx.select().from(warehouses).where(eq(warehouses.id, d.warehouseId));
    ensure(w?.isActive, 'انبار انتخاب‌شده فعال نیست');
    const number = await nextNumber(tx, 'stock_doc');
    const [doc] = await tx
      .insert(stockDocs)
      .values({
        number,
        kind,
        date: d.date,
        warehouseId: d.warehouseId,
        toWarehouseId: d.toWarehouseId ?? null,
        status,
        note: d.note,
        createdBy: actor.userId,
      })
      .returning({ id: stockDocs.id });
    return { id: doc!.id, number };
  }

  const module = {
    // ── Warehouses ───────────────────────────────────────────────────────────────────

    listWarehouses: (): Promise<Warehouse[]> => db.select().from(warehouses).orderBy(asc(warehouses.code)),

    async createWarehouse(actor: Actor, input: z.input<typeof WarehouseInput>): Promise<{ id: number }> {
      const w = WarehouseInput.parse(input);
      const [row] = await db
        .insert(warehouses)
        .values({ ...w, name: normalizeFa(w.name) })
        .returning({ id: warehouses.id });
      await audit(db, actor, 'create', 'warehouse', row!.id, w);
      return row!;
    },

    async updateWarehouse(actor: Actor, id: number, input: z.input<typeof WarehouseInput>): Promise<void> {
      const w = WarehouseInput.parse(input);
      await db
        .update(warehouses)
        .set({ ...w, name: normalizeFa(w.name) })
        .where(eq(warehouses.id, id));
      await audit(db, actor, 'update', 'warehouse', id, w);
    },

    /** The first warehouse; created on first run. */
    async ensureDefaults(): Promise<number> {
      const [first] = await db
        .select({ id: warehouses.id })
        .from(warehouses)
        .orderBy(asc(warehouses.id))
        .limit(1);
      if (first) return first.id;
      const [row] = await db
        .insert(warehouses)
        .values({ code: '1', name: 'انبار مرکزی' })
        .returning({ id: warehouses.id });
      return row!.id;
    },

    // ── Movement ─────────────────────────────────────────────────────────────────────

    /**
     * Records stock moves inside the caller's transaction and returns each move's signed cost.
     * Negative stock follows the store setting unless `forbidNegative` is given.
     */
    async applyMoves(
      tx: Db,
      req: Omit<MoveRequest, 'forbidNegative'> & { forbidNegative?: boolean },
    ): Promise<number[]> {
      return applyMoves(tx, { ...req, forbidNegative: req.forbidNegative ?? (await forbidNegative(tx)) });
    },

    // ── Queries ──────────────────────────────────────────────────────────────────────

    /** On-hand quantity, value and average cost per product, in one warehouse or all. */
    async stock(query: z.input<typeof StockQuery> = {}): Promise<Page<StockRow> & { totalValue: number }> {
      const q = StockQuery.parse(query);
      const levels = sql`(select coalesce(sum(qty), 0) as qty, coalesce(sum(value), 0) as value from stock_levels
        where product_id = p.id ${q.warehouseId ? sql`and warehouse_id = ${q.warehouseId}` : sql``})`;
      const where = sql`p.is_active
        ${q.categoryId ? sql`and p.category_id in (select id from categories where code like (select code from categories where id = ${q.categoryId}) || '%')` : sql``}
        ${q.q ? sql`and (p.code = ${q.q} or ${searchWords(sql`p.search_key`, q.q) ?? sql`true`})` : sql``}
        ${q.belowMin === 'true' ? sql`and l.qty < p.min_stock` : sql``}`;
      const [total] = await rows<{ n: number; value: number }>(
        db,
        sql`select count(*)::int as n, coalesce(sum(l.value), 0) as value from products p cross join lateral ${levels} l where ${where}`,
      );
      const list = await rows<StockRow>(
        db,
        sql`select p.id as "productId", p.code, p.name, u.name as "unitName", c.name as "categoryName",
              l.qty, l.value, case when l.qty > 0 then round(l.value * 1000.0 / l.qty) else p.last_cost end as "avgCost",
              p.min_stock as "minStock"
            from products p cross join lateral ${levels} l
            join units u on u.id = p.unit_id left join categories c on c.id = p.category_id
            where ${where}
            order by p.code limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`,
      );
      return {
        rows: list,
        total: total?.n ?? 0,
        page: q.page,
        pageSize: q.pageSize,
        totalValue: total?.value ?? 0,
      };
    },

    /** Kardex (کاردکس کالا): every move of a product with running quantity and value. */
    async kardex(
      query: z.input<typeof KardexQuery>,
    ): Promise<{ opening: { qty: number; value: number }; rows: KardexRow[] }> {
      const q = KardexQuery.parse(query);
      const month = isoToJalali(todayIso());
      const from = q.from ?? jalaliMonthBounds(month.jy, month.jm).start;
      const to = q.to ?? todayIso();
      const scope = sql`m.product_id = ${q.productId} ${q.warehouseId ? sql`and m.warehouse_id = ${q.warehouseId}` : sql``}`;
      const [opening] = await rows<{ qty: number; value: number }>(
        db,
        sql`select coalesce(sum(qty), 0) as qty, coalesce(sum(value), 0) as value from stock_moves m where ${scope} and m.date < ${from}`,
      );
      const list = await rows<KardexRow>(
        db,
        sql`select m.id, ${isoTs(sql`m.at`)} as at, m.date, w.name as "warehouseName", m.doc_type as "docType", m.doc_id as "docId",
              m.qty, m.value,
              ${opening!.qty} + sum(m.qty) over w_run as "balanceQty",
              ${opening!.value} + sum(m.value) over w_run as "balanceValue"
            from stock_moves m join warehouses w on w.id = m.warehouse_id
            where ${scope} and m.date between ${from} and ${to}
            window w_run as (order by m.date, m.id)
            order by m.date, m.id
            limit 5000`,
      );
      return { opening: opening!, rows: list };
    },

    // ── Stock documents ──────────────────────────────────────────────────────────────

    /** Posts an opening, surplus, shortage or transfer document with its voucher. */
    async createDoc(
      actor: Actor,
      input: z.input<typeof StockDocInput>,
    ): Promise<{ id: number; number: number }> {
      const d = StockDocInput.parse(input);
      const date = d.date ?? todayIso();
      const productIds = d.lines.map((l) => l.productId);
      ensure(new Set(productIds).size === productIds.length, 'هر کالا فقط یک بار در سند می‌آید');
      if (d.kind === 'opening')
        ensure(
          d.lines.every((l) => l.unitCost != null),
          'برای موجودی اول دوره بهای واحد را وارد کنید',
        );
      return db.transaction(async (tx) => {
        if (d.toWarehouseId) {
          const [to] = await tx
            .select({ isActive: warehouses.isActive })
            .from(warehouses)
            .where(eq(warehouses.id, d.toWarehouseId));
          ensure(to?.isActive, 'انبار مقصد فعال نیست');
        }
        const doc = await header(tx, d.kind, { ...d, date }, actor, 'posted');
        const incoming = d.kind === 'opening' || d.kind === 'adjust_in';
        const moveRef = { docType: 'stock_doc', docId: doc.id, date };
        let values: number[];
        if (d.kind === 'transfer') {
          const out = await module.applyMoves(tx, {
            ...moveRef,
            warehouseId: d.warehouseId,
            moves: d.lines.map((l) => ({ productId: l.productId, qty: -l.qty })),
          });
          await module.applyMoves(tx, {
            ...moveRef,
            warehouseId: d.toWarehouseId!,
            moves: d.lines.map((l, i) => ({ productId: l.productId, qty: l.qty, value: -out[i]! })),
          });
          values = out.map((v) => -v);
        } else {
          const signed = await module.applyMoves(tx, {
            ...moveRef,
            warehouseId: d.warehouseId,
            moves: d.lines.map((l) => ({
              productId: l.productId,
              qty: incoming ? l.qty : -l.qty,
              value: incoming && l.unitCost != null ? lineAmount(l.unitCost, l.qty) : undefined,
            })),
          });
          values = signed.map(Math.abs);
        }
        await tx.insert(stockDocLines).values(
          d.lines.map((l, i) => ({
            docId: doc.id,
            productId: l.productId,
            qty: l.qty,
            unitCost: l.unitCost ?? null,
            value: values[i]!,
          })),
        );
        const total = values.reduce((a, v) => a + v, 0);
        const description = `${KIND_LABEL[d.kind]} شماره ${doc.number}${d.note ? ` - ${d.note}` : ''}`;
        if (d.kind === 'opening')
          await postVoucher(tx, actor, doc.id, date, description, [
            { account: 'inventory', amount: total },
            { account: 'capital', amount: -total },
          ]);
        else if (d.kind !== 'transfer')
          await postVoucher(tx, actor, doc.id, date, description, [
            { account: 'inventory', amount: incoming ? total : -total },
            { account: 'shrinkage', amount: incoming ? -total : total },
          ]);
        await audit(tx, actor, 'create', 'stock_doc', doc.id, { kind: d.kind, number: doc.number });
        return doc;
      });
    },

    async listDocs(query: z.input<typeof StockDocQuery> = {}): Promise<Page<StockDocRow>> {
      const q = StockDocQuery.parse(query);
      const where = and(
        q.kind ? eq(stockDocs.kind, q.kind as StockDocKind) : undefined,
        q.from ? gte(stockDocs.date, q.from) : undefined,
        q.to ? lte(stockDocs.date, q.to) : undefined,
        q.q && /^\d+$/.test(q.q) ? eq(stockDocs.number, Number(q.q)) : undefined,
      );
      const [total] = await db.select({ n: count() }).from(stockDocs).where(where);
      const list = await rows<StockDocRow>(
        db,
        sql`select d.id, d.number, d.kind, d.date, d.warehouse_id as "warehouseId", w.name as "warehouseName",
              d.to_warehouse_id as "toWarehouseId", tw.name as "toWarehouseName", d.status, d.note, d.voucher_id as "voucherId",
              (select count(*)::int from stock_doc_lines l where l.doc_id = d.id) as "lineCount",
              (select coalesce(sum(abs(l.value)), 0) from stock_doc_lines l where l.doc_id = d.id) as "totalValue"
            from stock_docs d join warehouses w on w.id = d.warehouse_id left join warehouses tw on tw.id = d.to_warehouse_id
            where d.id in (select id from stock_docs ${where ? sql`where ${where}` : sql``})
            order by d.date desc, d.number desc limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`,
      );
      return { rows: list, total: total?.n ?? 0, page: q.page, pageSize: q.pageSize };
    },

    async getDoc(id: number): Promise<StockDoc> {
      const [d] = await rows<Omit<StockDoc, 'lines'>>(
        db,
        sql`select d.id, d.number, d.kind, d.date, d.warehouse_id as "warehouseId", w.name as "warehouseName",
              d.to_warehouse_id as "toWarehouseId", tw.name as "toWarehouseName", d.status, d.note, d.voucher_id as "voucherId"
            from stock_docs d join warehouses w on w.id = d.warehouse_id left join warehouses tw on tw.id = d.to_warehouse_id
            where d.id = ${id}`,
      );
      if (!d) throw notFound('سند انبار');
      const lines = await rows<StockDoc['lines'][number]>(
        db,
        sql`select l.product_id as "productId", p.code, p.name, u.name as "unitName", l.qty, l.system_qty as "systemQty",
              l.unit_cost as "unitCost", l.value
            from stock_doc_lines l join products p on p.id = l.product_id join units u on u.id = p.unit_id
            where l.doc_id = ${id} order by p.code`,
      );
      return { ...d, lines };
    },

    // ── Stocktake (انبارگردانی) ───────────────────────────────────────────────────────

    /** Opens a count. Counts can be entered in batches (several counters); nothing moves until finish. */
    async startStocktake(
      actor: Actor,
      input: z.input<typeof StocktakeStartInput>,
    ): Promise<{ id: number; number: number }> {
      const t = StocktakeStartInput.parse(input);
      return db.transaction(async (tx) => {
        const [open] = await tx
          .select({ number: stockDocs.number })
          .from(stockDocs)
          .where(
            and(
              eq(stockDocs.kind, 'stocktake'),
              eq(stockDocs.status, 'draft'),
              eq(stockDocs.warehouseId, t.warehouseId),
            ),
          );
        ensure(!open, `انبارگردانی شماره ${toFaDigits(String(open?.number ?? ''))} برای این انبار باز است`);
        const doc = await header(tx, 'stocktake', { ...t, date: t.date ?? todayIso() }, actor, 'draft');
        await audit(tx, actor, 'create', 'stocktake', doc.id);
        return doc;
      });
    },

    /** Records counted quantities (a later count of the same product replaces the earlier one). */
    async countStocktake(
      actor: Actor,
      docId: number,
      input: z.input<typeof StocktakeCountInput>,
    ): Promise<void> {
      const c = StocktakeCountInput.parse(input);
      await db.transaction(async (tx) => {
        const [doc] = await tx.select().from(stockDocs).where(eq(stockDocs.id, docId)).for('update');
        ensure(doc?.kind === 'stocktake' && doc.status === 'draft', 'انبارگردانی باز پیدا نشد');
        for (const line of c.counts)
          await tx
            .insert(stockDocLines)
            .values({ docId, productId: line.productId, qty: line.counted })
            .onConflictDoUpdate({
              target: [stockDocLines.docId, stockDocLines.productId],
              set: { qty: line.counted },
            });
        await audit(tx, actor, 'count', 'stocktake', docId, { lines: c.counts.length });
      });
    },

    /**
     * Closes a count: each counted product is adjusted from its CURRENT book quantity to the counted
     * one (so sales made while counting are respected), and the net difference is posted.
     */
    async finishStocktake(actor: Actor, docId: number): Promise<{ surplus: number; shortage: number }> {
      return db.transaction(async (tx) => {
        const [doc] = await tx.select().from(stockDocs).where(eq(stockDocs.id, docId)).for('update');
        ensure(doc?.kind === 'stocktake' && doc.status === 'draft', 'انبارگردانی باز پیدا نشد');
        const counted = await tx.select().from(stockDocLines).where(eq(stockDocLines.docId, docId));
        ensure(counted.length > 0, 'هنوز کالایی شمارش نشده است');
        const book = await tx
          .select({ productId: stockLevels.productId, qty: stockLevels.qty })
          .from(stockLevels)
          .where(
            and(
              eq(stockLevels.warehouseId, doc.warehouseId),
              inArray(
                stockLevels.productId,
                counted.map((l) => l.productId),
              ),
            ),
          );
        const bookQty = new Map(book.map((b) => [b.productId, b.qty]));
        const moves = counted.map((l) => ({
          productId: l.productId,
          qty: l.qty - (bookQty.get(l.productId) ?? 0),
        }));
        const values = await applyMoves(tx, {
          docType: 'stock_doc',
          docId,
          date: doc.date,
          warehouseId: doc.warehouseId,
          moves,
          forbidNegative: false,
        });
        for (const [i, l] of counted.entries())
          await tx
            .update(stockDocLines)
            .set({ systemQty: bookQty.get(l.productId) ?? 0, value: values[i]! })
            .where(eq(stockDocLines.id, l.id));
        const surplus = values.filter((v) => v > 0).reduce((a, v) => a + v, 0);
        const shortage = -values.filter((v) => v < 0).reduce((a, v) => a + v, 0);
        await tx.update(stockDocs).set({ status: 'posted' }).where(eq(stockDocs.id, docId));
        await postVoucher(tx, actor, docId, doc.date, `انبارگردانی شماره ${doc.number}`, [
          { account: 'inventory', amount: surplus - shortage },
          { account: 'shrinkage', amount: shortage - surplus },
        ]);
        await audit(tx, actor, 'finish', 'stocktake', docId, { surplus, shortage });
        return { surplus, shortage };
      });
    },

    async cancelStocktake(actor: Actor, docId: number): Promise<void> {
      await db.transaction(async (tx) => {
        const [doc] = await tx.select().from(stockDocs).where(eq(stockDocs.id, docId)).for('update');
        ensure(doc?.kind === 'stocktake' && doc.status === 'draft', 'انبارگردانی باز پیدا نشد');
        await tx.delete(stockDocs).where(eq(stockDocs.id, docId));
        await audit(tx, actor, 'cancel', 'stocktake', docId);
      });
    },

    /** Count sheet: products of the warehouse (optionally one category) with book and counted quantities. */
    async stocktakeSheet(docId: number, opts: { categoryId?: number; q?: string } = {}) {
      const [doc] = await db.select().from(stockDocs).where(eq(stockDocs.id, docId));
      if (doc?.kind !== 'stocktake') throw notFound('انبارگردانی');
      return rows<{
        productId: number;
        code: string;
        name: string;
        unitName: string;
        bookQty: number;
        counted: number | null;
      }>(
        db,
        sql`select p.id as "productId", p.code, p.name, u.name as "unitName",
              coalesce((select qty from stock_levels s where s.product_id = p.id and s.warehouse_id = ${doc.warehouseId}), 0) as "bookQty",
              l.qty as counted
            from products p join units u on u.id = p.unit_id
            left join stock_doc_lines l on l.doc_id = ${docId} and l.product_id = p.id
            where (p.is_active or l.id is not null)
              ${opts.categoryId ? sql`and p.category_id in (select id from categories where code like (select code from categories where id = ${opts.categoryId}) || '%')` : sql``}
              ${opts.q ? sql`and (p.code = ${toEnDigits(opts.q.trim())} or exists (select 1 from barcodes b where b.product_id = p.id and b.code = ${toEnDigits(opts.q.trim())}) or ${searchWords(sql`p.search_key`, opts.q) ?? sql`true`})` : sql``}
            order by p.code limit 2000`,
      );
    },
  };
  return module;
}

export type InventoryModule = ReturnType<typeof createInventory>;
