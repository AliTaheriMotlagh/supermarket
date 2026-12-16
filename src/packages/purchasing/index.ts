/**
 * Buying (خرید): supplier invoices and returns to suppliers. A purchase brings goods in at their net
 * cost (excluding the recoverable VAT), records VAT paid, and credits the supplier; a return does the
 * reverse at the warehouse's average cost, booking any price difference to cost of goods sold.
 */

import { eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { AccountingModule } from '#accounting/index.ts';
import { type CatalogModule, unitFactor } from '#catalog/index.ts';
import type { Page } from '#contracts/common.ts';
import { type Purchase, PurchaseInput, PurchaseQuery, type PurchaseRow } from '#contracts/purchasing.ts';
import { type Db, nextNumber, numberOrWords, rows } from '#db/client.ts';
import { purchaseLines, purchases } from '#db/schema.ts';
import type { InventoryModule } from '#inventory/index.ts';
import { todayIso } from '#iran/jalali.ts';
import { mulDiv } from '#iran/money.ts';
import type { PartiesModule } from '#parties/index.ts';
import type { Actor } from '#platform/actor.ts';
import { audit } from '#platform/audit.ts';
import { ensure, notFound } from '#platform/errors.ts';
import { documentProblem, type PriceDocInput, priceDocument } from '#pricing/index.ts';
import type { SettingsModule } from '#settings/index.ts';

type Deps = {
  db: Db;
  settings: SettingsModule;
  accounting: AccountingModule;
  catalog: CatalogModule;
  inventory: InventoryModule;
  parties: PartiesModule;
};

export function createPurchasing({ db, settings, accounting, catalog, inventory, parties }: Deps) {
  const module = {
    async create(actor: Actor, input: z.input<typeof PurchaseInput>): Promise<Purchase> {
      const p = PurchaseInput.parse(input);
      const id = await db.transaction(async (tx) => {
        const supplier = await parties.brief(tx, p.supplierId);
        ensure(supplier.isSupplier && supplier.isActive, 'تأمین‌کننده انتخاب‌شده معتبر نیست');
        const s = await settings.get(tx);
        const products = await catalog.forDocument(
          tx,
          p.lines.map((l) => l.productId),
        );
        const lines = p.lines.map((l) => {
          const product = products.get(l.productId)!;
          const unitId = l.unitId ?? product.unitId;
          const factor = unitFactor(product, unitId, l.qty);
          return {
            ...l,
            unitId,
            factor,
            baseQty: mulDiv(l.qty, factor, 1000),
            vatRateBp: l.vatRateBp ?? (product.vatExempt ? 0 : s.tax.vatRateBp),
          };
        });
        const doc: PriceDocInput = {
          lines: lines.map((l) => ({
            unitPrice: l.unitCost,
            qtyMilli: l.qty,
            discount: l.discount,
            vatRateBp: l.vatRateBp,
          })),
          vatInclusive: false,
          invoiceDiscount: p.invoiceDiscount,
        };
        const problem = documentProblem(doc);
        ensure(!problem, problem ?? '');
        const priced = priceDocument(doc);
        const date = p.date ?? todayIso();
        const number = await nextNumber(tx, `purchases:${p.kind}`);
        const [row] = await tx
          .insert(purchases)
          .values({
            number,
            kind: p.kind,
            date,
            supplierId: p.supplierId,
            warehouseId: p.warehouseId,
            supplierRef: p.supplierRef ?? null,
            originalId: p.originalId ?? null,
            gross: priced.gross,
            discount: priced.discount,
            vat: priced.vat,
            total: priced.total,
            note: p.note ?? null,
            createdBy: actor.userId,
          })
          .returning({ id: purchases.id });
        const purchaseId = row!.id;
        await tx.insert(purchaseLines).values(
          lines.map((l, i) => ({
            purchaseId,
            lineNo: i + 1,
            productId: l.productId,
            unitId: l.unitId,
            unitFactor: l.factor,
            qty: l.qty,
            unitCost: l.unitCost,
            vatRateBp: l.vatRateBp,
            gross: priced.lines[i]!.gross,
            discount: priced.lines[i]!.discount,
            vat: priced.lines[i]!.vat,
            total: priced.lines[i]!.total,
          })),
        );

        const incoming = p.kind === 'purchase';
        const values = await inventory.applyMoves(tx, {
          docType: incoming ? 'purchase' : 'purchase_return',
          docId: purchaseId,
          date,
          warehouseId: p.warehouseId,
          moves: lines.map((l, i) =>
            incoming
              ? { productId: l.productId, qty: l.baseQty, value: priced.lines[i]!.base }
              : { productId: l.productId, qty: -l.baseQty },
          ),
        });
        const supplierDetail = { kind: 'party', refId: p.supplierId } as const;
        const description = `${incoming ? 'فاکتور خرید' : 'برگشت از خرید'} ${number} - ${supplier.name}${p.supplierRef ? ` (فاکتور ${p.supplierRef})` : ''}`;
        let voucher: { id: number } | null;
        if (incoming) {
          await catalog.setLastCosts(
            tx,
            lines.map((l, i) => ({
              productId: l.productId,
              unitCost: mulDiv(priced.lines[i]!.base, 1000, l.baseQty),
            })),
          );
          voucher = await accounting.post(tx, actor, {
            date,
            description,
            source: 'purchase',
            sourceId: purchaseId,
            entries: [
              { account: 'inventory', amount: priced.base },
              { account: 'vatIn', amount: priced.vat },
              { account: 'payable', detail: supplierDetail, amount: -priced.total },
            ],
          });
        } else {
          const cost = -values.reduce((a, v) => a + v, 0);
          voucher = await accounting.post(tx, actor, {
            date,
            description,
            source: 'purchase_return',
            sourceId: purchaseId,
            entries: [
              { account: 'payable', detail: supplierDetail, amount: priced.total },
              { account: 'vatIn', amount: -priced.vat },
              { account: 'inventory', amount: -cost },
              {
                account: 'cogs',
                amount: cost - priced.base,
                description: 'اختلاف بهای برگشتی با بهای میانگین',
              },
            ],
          });
        }
        await tx
          .update(purchases)
          .set({ voucherId: voucher?.id ?? null })
          .where(eq(purchases.id, purchaseId));
        await audit(tx, actor, 'create', p.kind === 'purchase' ? 'purchase' : 'purchase_return', purchaseId, {
          number,
          total: priced.total,
        });
        return purchaseId;
      });
      return module.get(id);
    },

    async get(id: number): Promise<Purchase> {
      const [p] = await rows<Omit<Purchase, 'lines'>>(
        db,
        sql`select p.id, p.number, p.kind, p.date, p.supplier_id as "supplierId", s.name as "supplierName", p.warehouse_id as "warehouseId",
              w.name as "warehouseName", p.supplier_ref as "supplierRef", p.gross, p.discount, p.vat, p.total,
              p.voucher_id as "voucherId", p.note
            from purchases p join parties s on s.id = p.supplier_id join warehouses w on w.id = p.warehouse_id where p.id = ${id}`,
      );
      if (!p) throw notFound('فاکتور خرید');
      const lines = await rows<Purchase['lines'][number]>(
        db,
        sql`select l.line_no as "lineNo", l.product_id as "productId", pr.code, pr.name, u.name as "unitName", l.qty,
              l.unit_cost as "unitCost", l.gross, l.discount, l.vat, l.total
            from purchase_lines l join products pr on pr.id = l.product_id join units u on u.id = l.unit_id
            where l.purchase_id = ${id} order by l.line_no`,
      );
      return { ...p, lines };
    },

    async list(query: z.input<typeof PurchaseQuery> = {}): Promise<Page<PurchaseRow> & { sum: number }> {
      const q = PurchaseQuery.parse(query);
      const where = sql`true
        ${q.kind ? sql`and p.kind = ${q.kind}` : sql``}
        ${q.supplierId ? sql`and p.supplier_id = ${q.supplierId}` : sql``}
        ${q.from ? sql`and p.date >= ${q.from}` : sql``}
        ${q.to ? sql`and p.date <= ${q.to}` : sql``}
        and ${numberOrWords(q.q, sql`p.number`, sql`s.search_key`, q.q ? [sql`p.supplier_ref = ${q.q.trim()}`] : [])}`;
      const from = sql`from purchases p join parties s on s.id = p.supplier_id join warehouses w on w.id = p.warehouse_id`;
      const [total] = await rows<{ n: number; sum: number }>(
        db,
        sql`select count(*)::int as n, coalesce(sum(case when p.kind = 'purchase' then p.total else -p.total end), 0) as sum ${from} where ${where}`,
      );
      const list = await rows<PurchaseRow>(
        db,
        sql`select p.id, p.number, p.kind, p.date, s.name as "supplierName", w.name as "warehouseName", p.supplier_ref as "supplierRef",
              p.gross, p.discount, p.vat, p.total, p.voucher_id as "voucherId", p.note,
              (select count(*)::int from purchase_lines l where l.purchase_id = p.id) as "itemCount"
            ${from} where ${where}
            order by p.date desc, p.id desc limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`,
      );
      return { rows: list, total: total?.n ?? 0, page: q.page, pageSize: q.pageSize, sum: total?.sum ?? 0 };
    },
  };
  return module;
}

export type PurchasingModule = ReturnType<typeof createPurchasing>;
