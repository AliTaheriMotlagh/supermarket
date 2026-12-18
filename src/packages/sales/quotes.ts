/**
 * Quotes (پیش‌فاکتور): wholesale prices offered to a customer, priced exactly as the invoice they
 * become (VAT added, the same discount rules) and kept with the figures as offered; nothing is posted.
 * When the customer accepts, one step issues the invoice at the quoted prices (stock, credit limit
 * and posting as for any invoice) and the quote keeps a link to it.
 */

import { eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { CatalogModule } from '#catalog/index.ts';
import type { Page } from '#contracts/common.ts';
import {
  type Quote,
  QuoteInput,
  QuoteInvoiceInput,
  type QuoteLine,
  QuoteQuery,
  type QuoteRow,
} from '#contracts/sales.ts';
import { type Db, nextNumber, numberOrWords, rows } from '#db/client.ts';
import { quoteLines, quotes } from '#db/schema.ts';
import { todayIso } from '#iran/jalali.ts';
import { toFaDigits } from '#iran/text.ts';
import type { PartiesModule } from '#parties/index.ts';
import { type Actor, requirePermission } from '#platform/actor.ts';
import { audit } from '#platform/audit.ts';
import { ensure, notFound } from '#platform/errors.ts';
import type { SettingsModule } from '#settings/index.ts';
import type { SalesModule } from './index.ts';
import { price, resolveLines } from './lib/lines.ts';

type Deps = {
  db: Db;
  settings: SettingsModule;
  catalog: CatalogModule;
  parties: PartiesModule;
  sales: SalesModule;
};

export function createQuotes({ db, settings, catalog, parties, sales }: Deps) {
  /** Prices and checks the lines as an invoice would; the figures to keep with the quote. */
  async function priceQuote(tx: Db, actor: Actor, q: QuoteInput) {
    // A supplier the store quotes becomes a customer too.
    await parties.asRole(tx, actor, q.customerId, 'customer');
    const s = await settings.get(tx);
    const products = await catalog.forDocument(
      tx,
      q.lines.map((l) => l.productId),
    );
    const lines = resolveLines(q.lines, products, { basis: 'wholesale', vatRateBp: s.tax.vatRateBp });
    const doc = price(lines, { vatInclusive: false, invoiceDiscount: q.invoiceDiscount });
    return { lines, doc };
  }

  async function writeLines(tx: Db, quoteId: number, priced: Awaited<ReturnType<typeof priceQuote>>) {
    await tx.delete(quoteLines).where(eq(quoteLines.quoteId, quoteId));
    await tx.insert(quoteLines).values(
      priced.lines.map((l, i) => ({
        quoteId,
        lineNo: i + 1,
        productId: l.productId,
        unitId: l.unitId,
        qty: l.qty,
        unitPrice: l.unitPrice,
        discount: l.discount,
        vat: priced.doc.lines[i]!.vat,
        total: priced.doc.lines[i]!.total,
      })),
    );
  }

  /** The quote, locked; only an open one may change. */
  async function openQuote(tx: Db, id: number) {
    const [q] = await tx.select().from(quotes).where(eq(quotes.id, id)).for('update');
    if (!q) throw notFound('پیش‌فاکتور');
    ensure(
      q.status === 'open',
      q.status === 'invoiced'
        ? `پیش‌فاکتور ${toFaDigits(q.number)} قبلاً فاکتور شده است`
        : `پیش‌فاکتور ${toFaDigits(q.number)} لغو شده است`,
    );
    return q;
  }

  const module = {
    async create(actor: Actor, input: z.input<typeof QuoteInput>): Promise<Quote> {
      requirePermission(actor, 'sales.write');
      const q = QuoteInput.parse(input);
      const id = await db.transaction(async (tx) => {
        const priced = await priceQuote(tx, actor, q);
        const number = await nextNumber(tx, 'quote');
        const [row] = await tx
          .insert(quotes)
          .values({
            number,
            date: q.date ?? todayIso(),
            validUntil: q.validUntil ?? null,
            customerId: q.customerId,
            invoiceDiscount: q.invoiceDiscount ?? 0,
            base: priced.doc.base,
            vat: priced.doc.vat,
            total: priced.doc.total,
            note: q.note ?? null,
            createdBy: actor.userId,
          })
          .returning({ id: quotes.id });
        await writeLines(tx, row!.id, priced);
        await audit(tx, actor, 'create', 'quote', row!.id, { number, total: priced.doc.total });
        return row!.id;
      });
      return module.get(id);
    },

    async update(actor: Actor, id: number, input: z.input<typeof QuoteInput>): Promise<Quote> {
      requirePermission(actor, 'sales.write');
      const q = QuoteInput.parse(input);
      await db.transaction(async (tx) => {
        const current = await openQuote(tx, id);
        const priced = await priceQuote(tx, actor, q);
        await tx
          .update(quotes)
          .set({
            date: q.date ?? current.date,
            validUntil: q.validUntil ?? null,
            customerId: q.customerId,
            invoiceDiscount: q.invoiceDiscount ?? 0,
            base: priced.doc.base,
            vat: priced.doc.vat,
            total: priced.doc.total,
            note: q.note ?? null,
          })
          .where(eq(quotes.id, id));
        await writeLines(tx, id, priced);
        await audit(tx, actor, 'update', 'quote', id, { number: current.number, total: priced.doc.total });
      });
      return module.get(id);
    },

    /** The customer accepted: the invoice at the quoted prices, from `warehouseId`. */
    async invoice(actor: Actor, id: number, input: z.input<typeof QuoteInvoiceInput>): Promise<Quote> {
      requirePermission(actor, 'sales.write');
      const { warehouseId, date } = QuoteInvoiceInput.parse(input);
      await db.transaction(async (tx) => {
        const q = await openQuote(tx, id);
        const lines = await tx
          .select()
          .from(quoteLines)
          .where(eq(quoteLines.quoteId, id))
          .orderBy(quoteLines.lineNo);
        const saleId = await sales.invoiceIn(tx, actor, {
          date,
          customerId: q.customerId,
          warehouseId,
          lines: lines.map((l) => ({
            productId: l.productId,
            unitId: l.unitId,
            qty: l.qty,
            unitPrice: l.unitPrice,
            discount: l.discount || undefined,
          })),
          invoiceDiscount: q.invoiceDiscount || undefined,
          note: [`پیش‌فاکتور شماره ${toFaDigits(q.number)}`, q.note].filter(Boolean).join(' - '),
        });
        await tx.update(quotes).set({ status: 'invoiced', saleId }).where(eq(quotes.id, id));
        await audit(tx, actor, 'invoice', 'quote', id, { number: q.number, saleId });
      });
      return module.get(id);
    },

    async cancel(actor: Actor, id: number): Promise<Quote> {
      requirePermission(actor, 'sales.write');
      await db.transaction(async (tx) => {
        const q = await openQuote(tx, id);
        await tx.update(quotes).set({ status: 'cancelled' }).where(eq(quotes.id, id));
        await audit(tx, actor, 'cancel', 'quote', id, { number: q.number });
      });
      return module.get(id);
    },

    async get(id: number): Promise<Quote> {
      const [q] = await rows<Omit<Quote, 'lines'>>(
        db,
        sql`select q.id, q.number, q.date, q.valid_until as "validUntil", q.customer_id as "customerId",
              c.name as "customerName", q.status, q.invoice_discount as "invoiceDiscount", q.base, q.vat,
              q.total, q.sale_id as "saleId", s.number as "saleNumber", q.note
            from quotes q join parties c on c.id = q.customer_id left join sales s on s.id = q.sale_id
            where q.id = ${id}`,
      );
      if (!q) throw notFound('پیش‌فاکتور');
      const lines = await rows<QuoteLine>(
        db,
        sql`select l.product_id as "productId", p.name as "productName", p.code as "productCode",
              l.unit_id as "unitId", coalesce(u.name, bu.name) as "unitName", l.qty, l.unit_price as "unitPrice",
              l.discount, l.vat, l.total
            from quote_lines l join products p on p.id = l.product_id
            left join units u on u.id = l.unit_id left join units bu on bu.id = p.unit_id
            where l.quote_id = ${id} order by l.line_no`,
      );
      return { ...q, lines };
    },

    async list(query: z.input<typeof QuoteQuery> = {}): Promise<Page<QuoteRow>> {
      const q = QuoteQuery.parse(query);
      const where = sql`true
        ${q.status ? sql`and q.status = ${q.status}` : sql``}
        ${q.customerId ? sql`and q.customer_id = ${q.customerId}` : sql``}
        ${q.from ? sql`and q.date >= ${q.from}` : sql``}
        ${q.to ? sql`and q.date <= ${q.to}` : sql``}
        and ${numberOrWords(q.q, sql`q.number`, sql`c.search_key`)}`;
      const from = sql`from quotes q join parties c on c.id = q.customer_id left join sales s on s.id = q.sale_id`;
      const [total] = await rows<{ n: number }>(db, sql`select count(*)::int as n ${from} where ${where}`);
      const list = await rows<QuoteRow>(
        db,
        sql`select q.id, q.number, q.date, q.valid_until as "validUntil", q.customer_id as "customerId",
              c.name as "customerName", q.status, q.total, q.sale_id as "saleId", s.number as "saleNumber",
              (select count(*)::int from quote_lines l where l.quote_id = q.id) as "itemCount"
            ${from} where ${where}
            order by q.date desc, q.id desc limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`,
      );
      return { rows: list, total: total?.n ?? 0, page: q.page, pageSize: q.pageSize };
    },
  };
  return module;
}

export type QuotesModule = ReturnType<typeof createQuotes>;
