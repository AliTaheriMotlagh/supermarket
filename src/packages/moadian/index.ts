/**
 * سامانه مؤدیان: every sale and return from the start date becomes an electronic invoice, sent in the
 * background and followed until the tax administration accepts or rejects it. Nothing here blocks a
 * sale: invoices wait in `tax_invoices` while the network or the configuration is not ready.
 *
 * A return is sent as a "return from sale" (ins 4) carrying what remains of the original after all
 * returns so far, referring to the latest accepted invoice of that sale; a return of everything is
 * a cancellation (ins 3). Each waits until the invoice it refers to is accepted.
 */

import { and, eq, inArray, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Page } from '#contracts/common.ts';
import {
  type MoadianStatus,
  type SaleTaxInfo,
  TaxInvoiceQuery,
  type TaxInvoiceRow,
  type TaxStatus,
} from '#contracts/moadian.ts';
import { containing, type Db, nextNumber, pgErrorOf, rows } from '#db/client.ts';
import { taxInvoices } from '#db/schema.ts';
import { toEnDigits } from '#iran/text.ts';
import type { Actor } from '#platform/actor.ts';
import { audit } from '#platform/audit.ts';
import { ensure, notFound } from '#platform/errors.ts';
import type { SettingsModule } from '#settings/index.ts';
import {
  createMoadianClient,
  type MoadianClient,
  MoadianError,
  MoadianUnreachable,
  newRequestId,
} from './client.ts';
import {
  type BuyerType,
  buildInvoice,
  type InvoiceSubject,
  type InvoiceType,
  type TaxDocument,
  TaxInvoiceError,
  type TaxLine,
} from './invoice.ts';

export type { Credentials, MoadianClient } from './client.ts';

export type MoadianConnection = {
  privateKey: string;
  certificate: string;
  baseUrl?: string;
  fetch?: typeof fetch;
};

type SaleHead = {
  id: number;
  kind: 'sale' | 'return';
  channel: 'pos' | 'invoice';
  at: string;
  originalSaleId: number | null;
  customerKind: 'person' | 'company' | null;
  nationalId: string | null;
  economicCode: string | null;
  postalCode: string | null;
};
type SaleLineRow = TaxLine & { lineId: number; returnedBefore: number };

const BATCH = 100;

export function createMoadian({
  db,
  settings,
  connection,
}: {
  db: Db;
  settings: SettingsModule;
  connection?: MoadianConnection | null;
}) {
  let client: { memoryId: string; value: MoadianClient } | null = null;
  let running: Promise<unknown> | null = null;
  let lastSyncAt: Date | null = null;
  let lastError: string | null = null;

  async function config() {
    const s = await settings.get();
    return { ...s.moadian, tins: s.store.economicCode.trim() };
  }

  function clientFor(memoryId: string): MoadianClient | null {
    if (!connection || !memoryId) return null;
    if (client?.memoryId !== memoryId)
      client = {
        memoryId,
        value: createMoadianClient({
          credentials: { memoryId, privateKey: connection.privateKey, certificate: connection.certificate },
          baseUrl: connection.baseUrl,
          fetch: connection.fetch,
        }),
      };
    return client.value;
  }

  // ———————————————————————————————— Building invoices from sales

  async function head(exec: Db, saleId: number): Promise<SaleHead> {
    const [h] = await rows<SaleHead>(
      exec,
      sql`select s.id, s.kind, s.channel, s.at::text as at, s.original_sale_id as "originalSaleId", p.kind as "customerKind",
            p.national_id as "nationalId", p.economic_code as "economicCode", p.postal_code as "postalCode"
          from sales s left join parties p on p.id = s.customer_id where s.id = ${saleId}`,
    );
    if (!h) throw notFound('فروش');
    return h;
  }

  /** Lines of an original sale, with how much of each was returned by returns up to `throughReturnId`. */
  async function lines(exec: Db, saleId: number, throughReturnId = 0): Promise<SaleLineRow[]> {
    return rows<SaleLineRow>(
      exec,
      sql`select l.id as "lineId", p.tax_id as sstid, p.name, u.tax_code as mu, l.qty, l.gross_ex as "grossEx",
            l.discount_ex as "discountEx", l.vat_rate_bp as "vatRateBp",
            coalesce((select sum(r.qty) from sale_lines r join sales rs on rs.id = r.sale_id
                      where r.original_line_id = l.id and rs.id <= ${throughReturnId}), 0)::bigint as "returnedBefore"
          from sale_lines l join products p on p.id = l.product_id join units u on u.id = l.unit_id
          where l.sale_id = ${saleId} order by l.line_no`,
    );
  }

  /** Type 1 when the buyer is identified well enough to claim the VAT credit, else type 2. */
  function buyerOf(h: SaleHead): { type: InvoiceType; buyer?: TaxDocument['buyer']; settlement?: 1 | 2 } {
    if (h.channel === 'invoice' && h.customerKind) {
      if (h.customerKind === 'company' && (h.economicCode || h.nationalId))
        return {
          type: 1,
          buyer: { tob: 2 as BuyerType, tinb: (h.economicCode || h.nationalId)! },
          settlement: 2,
        };
      if (h.customerKind === 'person' && (h.economicCode || (h.nationalId && h.postalCode)))
        return {
          type: 1,
          buyer: {
            tob: 1,
            tinb: h.economicCode ?? undefined,
            bid: h.nationalId ?? undefined,
            bpc: h.postalCode ?? undefined,
          },
          settlement: 2,
        };
    }
    return { type: 2, buyer: h.nationalId ? { bid: h.nationalId } : undefined };
  }

  type Plan = {
    saleId: number;
    subject: InvoiceSubject;
    type: InvoiceType;
    irtaxid?: string;
    doc: Omit<TaxDocument, 'memoryId' | 'tins' | 'serial'>;
  };

  async function planOriginal(exec: Db, saleId: number): Promise<Plan> {
    const h = await head(exec, saleId);
    const b = buyerOf(h);
    const ls = await lines(exec, saleId);
    return {
      saleId,
      subject: 1,
      type: b.type,
      doc: {
        at: Date.parse(h.at),
        type: b.type,
        subject: 1,
        buyer: b.buyer,
        settlement: b.settlement,
        lines: ls,
      },
    };
  }

  /** A return: what remains of the original after every return up to this one. */
  async function planReturn(
    exec: Db,
    returnId: number,
    reference: { taxid: string; invoiceType: InvoiceType },
  ): Promise<Plan> {
    const r = await head(exec, returnId);
    const original = await head(exec, r.originalSaleId!);
    const remaining = (await lines(exec, original.id, returnId))
      .map((l) => {
        const left = l.qty - l.returnedBefore;
        return {
          ...l,
          qty: left,
          grossEx: Math.floor((l.grossEx * left) / l.qty),
          discountEx: Math.floor((l.discountEx * left) / l.qty),
        };
      })
      .filter((l) => l.qty > 0);
    const subject: InvoiceSubject = remaining.length ? 4 : 3;
    const b = buyerOf(original);
    return {
      saleId: returnId,
      subject,
      type: reference.invoiceType,
      irtaxid: reference.taxid,
      doc: {
        at: Date.parse(r.at),
        type: reference.invoiceType,
        subject,
        irtaxid: reference.taxid,
        buyer: b.buyer,
        settlement: b.settlement,
        lines: remaining,
      },
    };
  }

  function render(plan: Plan, cfg: { memoryId: string; tins: string }, serial: number) {
    try {
      const built = buildInvoice({ ...plan.doc, memoryId: cfg.memoryId, tins: cfg.tins, serial });
      return { taxid: built.taxid, payload: built.json, errors: [] as string[] };
    } catch (e) {
      if (!(e instanceof TaxInvoiceError)) throw e;
      return { taxid: null, payload: null, errors: e.problems };
    }
  }

  async function insertPlan(plan: Plan, cfg: { memoryId: string; tins: string }) {
    await db.transaction(async (tx) => {
      const serial = await nextNumber(tx, 'tax_invoice');
      const out = render(plan, cfg, serial);
      await tx.insert(taxInvoices).values({
        saleId: plan.saleId,
        subject: plan.subject,
        invoiceType: plan.type,
        serial,
        // A placeholder id keeps the row unique until the problems are fixed and it is rebuilt.
        taxid: out.taxid ?? `LOCAL-${serial}`,
        irtaxid: plan.irtaxid ?? null,
        indatim: plan.doc.at,
        status: out.payload ? 'queued' : 'failed',
        uid: newRequestId(),
        payload: out.payload,
        errors: out.errors,
      });
    });
  }

  /** Creates the invoices that are due: new sales, then returns whose reference has been accepted. */
  async function enqueue(cfg: { memoryId: string; tins: string; startDate: string | null }): Promise<number> {
    let n = 0;
    const fresh = await rows<{ id: number }>(
      db,
      sql`select s.id from sales s where s.kind = 'sale' and s.date >= ${cfg.startDate ?? '9999-12-31'}
            and not exists (select 1 from tax_invoices t where t.sale_id = s.id) order by s.id limit 500`,
    );
    for (const { id } of fresh) {
      await insertPlan(await planOriginal(db, id), cfg);
      n++;
    }
    // Returns of sales that were sent; one link of each sale's chain at a time.
    const returns = await rows<{ id: number; originalSaleId: number }>(
      db,
      sql`select r.id, r.original_sale_id as "originalSaleId" from sales r
          where r.kind = 'return' and not exists (select 1 from tax_invoices t where t.sale_id = r.id)
            and exists (select 1 from tax_invoices o where o.sale_id = r.original_sale_id)
          order by r.id limit 500`,
    );
    const busy = new Set<number>();
    for (const r of returns) {
      if (busy.has(r.originalSaleId)) continue;
      busy.add(r.originalSaleId);
      const chain = await rows<{ taxid: string; status: TaxStatus; invoiceType: InvoiceType }>(
        db,
        sql`select t.taxid, t.status, t.invoice_type as "invoiceType" from tax_invoices t join sales s on s.id = t.sale_id
            where s.id = ${r.originalSaleId} or s.original_sale_id = ${r.originalSaleId} order by t.id`,
      );
      if (chain.some((c) => c.status === 'queued' || c.status === 'sent')) continue;
      const reference = chain.filter((c) => c.status === 'success').at(-1);
      if (!reference) continue;
      await insertPlan(await planReturn(db, r.id, reference), cfg);
      n++;
    }
    return n;
  }

  // ———————————————————————————————— Sending and following up

  async function send(api: MoadianClient): Promise<number> {
    const queued = await db
      .select({ id: taxInvoices.id, uid: taxInvoices.uid, payload: taxInvoices.payload })
      .from(taxInvoices)
      .where(eq(taxInvoices.status, 'queued'))
      .orderBy(taxInvoices.id)
      .limit(BATCH);
    if (queued.length === 0) return 0;
    const ids = queued.map((q) => q.id);
    await db
      .update(taxInvoices)
      .set({ attempts: sql`${taxInvoices.attempts} + 1` })
      .where(inArray(taxInvoices.id, ids));
    const results = await api.send(queued.map((q) => ({ uid: q.uid, json: q.payload! })));
    const byUid = new Map(results.map((r) => [r.uid, r]));
    for (const q of queued) {
      const r = byUid.get(q.uid);
      if (r)
        await db
          .update(taxInvoices)
          .set({ status: 'sent', referenceNumber: r.referenceNumber, sentAt: new Date() })
          .where(eq(taxInvoices.id, q.id));
    }
    return results.length;
  }

  async function inquire(api: MoadianClient): Promise<number> {
    const sent = await db
      .select({ id: taxInvoices.id, uid: taxInvoices.uid })
      .from(taxInvoices)
      .where(eq(taxInvoices.status, 'sent'))
      .orderBy(taxInvoices.id)
      .limit(BATCH);
    if (sent.length === 0) return 0;
    const results = new Map((await api.inquire(sent.map((s) => s.uid))).map((r) => [r.uid, r]));
    const text = (m: { code: string; message: string }) => `${m.code} — ${m.message}`;
    let decided = 0;
    for (const s of sent) {
      const r = results.get(s.uid);
      if (!r || (r.status !== 'SUCCESS' && r.status !== 'FAILED')) continue;
      await db
        .update(taxInvoices)
        .set({
          status: r.status === 'SUCCESS' ? 'success' : 'failed',
          errors: r.errors.map(text),
          warnings: r.warnings.map(text),
          decidedAt: new Date(),
        })
        .where(eq(taxInvoices.id, s.id));
      decided++;
    }
    return decided;
  }

  async function runSync() {
    const cfg = await config();
    if (!cfg.enabled) return { created: 0, sent: 0, decided: 0 };
    const created = await enqueue(cfg);
    const api = clientFor(cfg.memoryId);
    if (!api) {
      lastError = 'کلید خصوصی و گواهی امضای مؤدیان روی سرور تنظیم نشده است';
      return { created, sent: 0, decided: 0 };
    }
    try {
      const sent = await send(api);
      const decided = await inquire(api);
      lastError = null;
      return { created, sent, decided };
    } catch (e) {
      if (e instanceof MoadianUnreachable || e instanceof MoadianError) {
        lastError = e.message;
        return { created, sent: 0, decided: 0 };
      }
      throw e;
    } finally {
      lastSyncAt = new Date();
    }
  }

  async function read(saleId: number): Promise<SaleTaxInfo | null> {
    const [t] = await db
      .select({
        taxid: taxInvoices.taxid,
        status: taxInvoices.status,
        referenceNumber: taxInvoices.referenceNumber,
        errors: taxInvoices.errors,
      })
      .from(taxInvoices)
      .where(eq(taxInvoices.saleId, saleId));
    return t ?? null;
  }

  return {
    /**
     * One round: create due invoices, send queued ones, ask about sent ones. Safe to call often;
     * overlapping calls share one round. A network failure leaves everything queued for the next.
     */
    sync(): Promise<{ created: number; sent: number; decided: number }> {
      running ??= runSync().finally(() => {
        running = null;
      });
      return running as Promise<{ created: number; sent: number; decided: number }>;
    },

    async status(): Promise<MoadianStatus> {
      const cfg = await config();
      const counts = { queued: 0, sent: 0, success: 0, failed: 0 } as Record<TaxStatus, number>;
      for (const r of await rows<{ status: TaxStatus; n: number }>(
        db,
        sql`select status, count(*)::int as n from tax_invoices group by status`,
      ))
        counts[r.status] = r.n;
      return {
        enabled: cfg.enabled,
        memoryId: cfg.memoryId,
        credentials: !!connection,
        startDate: cfg.startDate,
        counts,
        lastSyncAt: lastSyncAt?.toISOString() ?? null,
        lastError,
      };
    },

    async list(query: z.input<typeof TaxInvoiceQuery> = {}): Promise<Page<TaxInvoiceRow>> {
      const q = TaxInvoiceQuery.parse(query);
      const term = q.q?.trim() ? toEnDigits(q.q.trim()) : null;
      const where = sql`true ${q.status ? sql`and t.status = ${q.status}` : sql``}
        ${term ? sql`and (t.taxid ilike ${containing(term.toUpperCase())} or s.number::text = ${term})` : sql``}`;
      const [total] = await rows<{ n: number }>(
        db,
        sql`select count(*)::int as n from tax_invoices t join sales s on s.id = t.sale_id where ${where}`,
      );
      const list = await rows<TaxInvoiceRow>(
        db,
        sql`select t.id, t.sale_id as "saleId", s.number as "saleNumber", s.kind as "saleKind", s.channel, s.date::text as date, s.total,
              t.subject, t.invoice_type as "invoiceType", t.taxid, t.irtaxid, t.status, t.reference_number as "referenceNumber",
              t.errors, t.warnings, t.attempts, t.sent_at as "sentAt"
            from tax_invoices t join sales s on s.id = t.sale_id where ${where}
            order by t.id desc limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`,
      );
      return { rows: list, total: total?.n ?? 0, page: q.page, pageSize: q.pageSize };
    },

    /**
     * Tax status of a sale. When sending is on and a new sale has no invoice yet, it is created now,
     * so the receipt printed right after the sale already carries its tax id.
     */
    async forSale(saleId: number): Promise<SaleTaxInfo | null> {
      const existing = await read(saleId);
      if (existing) return existing;
      const cfg = await config();
      const [sale] = await rows<{ kind: string; date: string }>(
        db,
        sql`select kind, date::text as date from sales where id = ${saleId}`,
      );
      if (!cfg.enabled || !cfg.startDate || !sale || sale.kind !== 'sale' || sale.date < cfg.startDate)
        return null;
      try {
        await insertPlan(await planOriginal(db, saleId), cfg);
      } catch (e) {
        if (pgErrorOf(e)?.code !== '23505') throw e; // created meanwhile by the background round
      }
      return read(saleId);
    },

    /** Rebuilds a rejected invoice from the current data (e.g. after fixing a product's tax id) and queues it again. */
    async retry(actor: Actor, id: number): Promise<void> {
      const [t] = await db.select().from(taxInvoices).where(eq(taxInvoices.id, id));
      if (!t) throw notFound('صورتحساب الکترونیکی');
      ensure(t.status === 'failed', 'فقط صورتحساب ردشده دوباره ارسال می‌شود');
      const cfg = await config();
      const plan =
        t.subject === 1
          ? await planOriginal(db, t.saleId)
          : await planReturn(db, t.saleId, { taxid: t.irtaxid!, invoiceType: t.invoiceType as InvoiceType });
      const out = render(plan, cfg, t.serial);
      await db
        .update(taxInvoices)
        .set({
          taxid: out.taxid ?? t.taxid,
          invoiceType: plan.type,
          status: out.payload ? 'queued' : 'failed',
          payload: out.payload,
          errors: out.errors,
          warnings: [],
          uid: newRequestId(),
          referenceNumber: null,
          decidedAt: null,
        })
        .where(and(eq(taxInvoices.id, id), eq(taxInvoices.status, 'failed')));
      await audit(db, actor, 'retry', 'tax_invoice', id);
    },

    /** Asks the tax administration about the configured memory: proves the key, certificate and memory id work. */
    async check(): Promise<{ nameTrade?: string; fiscalStatus?: string; economicCode?: string }> {
      const cfg = await config();
      ensure(cfg.memoryId, 'شناسه یکتای حافظه مالیاتی را در تنظیمات وارد کنید');
      const api = clientFor(cfg.memoryId);
      ensure(
        api,
        'کلید خصوصی و گواهی امضای مؤدیان روی سرور تنظیم نشده است (MOADIAN_PRIVATE_KEY_FILE و MOADIAN_CERTIFICATE_FILE)',
      );
      try {
        return await api.fiscalInformation();
      } catch (e) {
        if (e instanceof MoadianUnreachable || e instanceof MoadianError) ensure(false, e.message);
        throw e;
      }
    },
  };
}

export type MoadianModule = ReturnType<typeof createMoadian>;
