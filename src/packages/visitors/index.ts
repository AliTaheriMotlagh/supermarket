/**
 * Field sales (ویزیتوری): visitors take orders from their customers on a phone; the office approves
 * them and turns them into sales invoices at the agreed prices; visitors earn a commission on their net
 * invoiced sales, posted per period (never twice for the same days).
 */

import { eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { AccountingModule } from '#accounting/index.ts';
import { type CatalogModule, unitFactor } from '#catalog/index.ts';
import type { Page } from '#contracts/common.ts';
import {
  CommissionPostInput,
  CommissionQuery,
  type CommissionRow,
  type Order,
  OrderDecisionInput,
  OrderInput,
  OrderQuery,
  type OrderRow,
} from '#contracts/visitors.ts';
import { type Db, nextNumber, numberOrWords, rows } from '#db/client.ts';
import { commissionRuns, salesOrderLines, salesOrders } from '#db/schema.ts';
import { formatJalali, isoToJalali, jalaliMonthBounds, todayIso } from '#iran/jalali.ts';
import { formatMoney, lineAmount, percentOf } from '#iran/money.ts';
import { toFaDigits } from '#iran/text.ts';
import type { PartiesModule } from '#parties/index.ts';
import { type Actor, can, requirePermission } from '#platform/actor.ts';
import { audit } from '#platform/audit.ts';
import { ensure, forbidden, notFound } from '#platform/errors.ts';
import type { SalesModule } from '#sales/index.ts';

type Deps = {
  db: Db;
  accounting: AccountingModule;
  catalog: CatalogModule;
  parties: PartiesModule;
  sales: SalesModule;
};

export function createVisitors({ db, accounting, catalog, parties, sales }: Deps) {
  const isManager = (actor: Actor) => can(actor, 'visitor.manage');

  /** The visitor an actor acts as: their own party, or (managers) any visitor they name. */
  function visitorOf(actor: Actor, requested?: number | null): number {
    if (requested && isManager(actor)) return requested;
    ensure(actor.partyId, 'حساب کاربری شما به ویزیتوری وصل نیست');
    return actor.partyId;
  }

  async function orderRow(tx: Db, id: number) {
    const [o] = await tx.select().from(salesOrders).where(eq(salesOrders.id, id)).for('update');
    if (!o) throw notFound('سفارش');
    return o;
  }

  async function invoiceOrder(
    tx: Db,
    actor: Actor,
    order: typeof salesOrders.$inferSelect,
    warehouseId: number,
  ) {
    const lines = await tx
      .select()
      .from(salesOrderLines)
      .where(eq(salesOrderLines.orderId, order.id))
      .orderBy(salesOrderLines.lineNo);
    const saleId = await sales.invoiceIn(tx, actor, {
      date: todayIso(),
      customerId: order.customerId,
      warehouseId,
      visitorId: order.visitorId,
      lines: lines.map((l) => ({
        productId: l.productId,
        unitId: l.unitId,
        qty: l.qty,
        unitPrice: l.unitPrice,
        discount: l.discount,
      })),
      note: `سفارش ویزیتور شماره ${toFaDigits(order.number)}`,
    });
    await tx.update(salesOrders).set({ status: 'invoiced', saleId }).where(eq(salesOrders.id, order.id));
    return saleId;
  }

  const module = {
    async createOrder(actor: Actor, input: z.input<typeof OrderInput>): Promise<Order> {
      requirePermission(actor, 'visitor.orders');
      const o = OrderInput.parse(input);
      const visitorId = visitorOf(actor, o.visitorId);
      if (o.lines.some((l) => l.discount)) ensure(isManager(actor), 'تخفیف سفارش را فقط مدیر فروش ثبت می‌کند');
      const id = await db.transaction(async (tx) => {
        const visitor = await parties.brief(tx, visitorId);
        ensure(visitor.isVisitor && visitor.isActive, 'ویزیتور معتبر نیست');
        const customer = await parties.brief(tx, o.customerId);
        ensure(customer.isCustomer && customer.isActive, 'مشتری معتبر نیست');
        if (!isManager(actor))
          ensure(
            customer.visitorId == null || customer.visitorId === visitorId,
            'این مشتری متعلق به ویزیتور دیگری است',
          );
        const products = await catalog.forDocument(
          tx,
          o.lines.map((l) => l.productId),
        );
        const lines = o.lines.map((l, i) => {
          const p = products.get(l.productId)!;
          ensure(p.isActive, `کالای «${p.name}» غیرفعال است`);
          const unitId = l.unitId ?? p.unitId;
          const factor = unitFactor(p, unitId, l.qty);
          const unitPrice = unitId === p.unitId ? p.wholesalePrice : lineAmount(p.wholesalePrice, factor);
          const gross = lineAmount(unitPrice, l.qty);
          const discount = l.discount ?? 0;
          ensure(
            discount <= gross,
            `تخفیف ردیف ${toFaDigits(String(i + 1))} (${formatMoney(discount)}) از مبلغ آن (${formatMoney(gross)}) بیشتر است`,
          );
          return {
            lineNo: i + 1,
            productId: p.id,
            unitId,
            qty: l.qty,
            unitPrice,
            discount,
            total: gross - discount,
          };
        });
        const number = await nextNumber(tx, 'order');
        const [row] = await tx
          .insert(salesOrders)
          .values({
            number,
            date: o.date ?? todayIso(),
            visitorId,
            customerId: o.customerId,
            total: lines.reduce((a, l) => a + l.total, 0),
            note: o.note ?? null,
            createdBy: actor.userId,
          })
          .returning({ id: salesOrders.id });
        await tx.insert(salesOrderLines).values(lines.map((l) => ({ ...l, orderId: row!.id })));
        await audit(tx, actor, 'create', 'order', row!.id, { number });
        return row!.id;
      });
      return module.getOrder(actor, id);
    },

    /**
     * Approves or rejects a submitted order. Approval with a warehouse invoices it at once; without,
     * it waits as «approved» for `invoice`.
     */
    async decide(actor: Actor, id: number, input: z.input<typeof OrderDecisionInput>): Promise<Order> {
      requirePermission(actor, 'visitor.manage');
      const d = OrderDecisionInput.parse(input);
      await db.transaction(async (tx) => {
        const order = await orderRow(tx, id);
        ensure(order.status === 'submitted', 'این سفارش قبلاً بررسی شده است');
        await tx
          .update(salesOrders)
          .set({
            status: d.approve ? 'approved' : 'rejected',
            decisionNote: d.note ?? null,
            decidedBy: actor.userId,
            decidedAt: new Date(),
          })
          .where(eq(salesOrders.id, id));
        if (d.approve && d.warehouseId) await invoiceOrder(tx, actor, order, d.warehouseId);
        await audit(tx, actor, d.approve ? 'approve' : 'reject', 'order', id);
      });
      return module.getOrder(actor, id);
    },

    async invoice(actor: Actor, id: number, warehouseId: number): Promise<Order> {
      requirePermission(actor, 'visitor.manage');
      await db.transaction(async (tx) => {
        const order = await orderRow(tx, id);
        ensure(order.status === 'approved', 'فقط سفارش تأییدشده فاکتور می‌شود');
        await invoiceOrder(tx, actor, order, warehouseId);
        await audit(tx, actor, 'invoice', 'order', id);
      });
      return module.getOrder(actor, id);
    },

    /** A visitor withdraws their own order while it is still waiting. */
    async cancel(actor: Actor, id: number): Promise<void> {
      await db.transaction(async (tx) => {
        const order = await orderRow(tx, id);
        if (!isManager(actor) && order.visitorId !== actor.partyId) throw forbidden();
        ensure(
          order.status === 'submitted' || order.status === 'approved',
          'سفارش فاکتورشده یا بررسی‌شده لغو نمی‌شود',
        );
        await tx.update(salesOrders).set({ status: 'cancelled' }).where(eq(salesOrders.id, id));
        await audit(tx, actor, 'cancel', 'order', id);
      });
    },

    async getOrder(actor: Actor, id: number): Promise<Order> {
      const [o] = await rows<Omit<Order, 'lines'>>(
        db,
        sql`select o.id, o.number, o.date, o.visitor_id as "visitorId", v.name as "visitorName", o.customer_id as "customerId",
              c.name as "customerName", o.status, o.total, o.sale_id as "saleId", o.note, o.decision_note as "decisionNote"
            from sales_orders o join parties v on v.id = o.visitor_id join parties c on c.id = o.customer_id where o.id = ${id}`,
      );
      if (!o) throw notFound('سفارش');
      if (!isManager(actor) && o.visitorId !== actor.partyId) throw forbidden();
      const lines = await rows<Order['lines'][number]>(
        db,
        sql`select l.product_id as "productId", p.code, p.name, coalesce(u.name, pu.name) as "unitName", l.qty,
              l.unit_price as "unitPrice", l.discount, l.total
            from sales_order_lines l join products p on p.id = l.product_id join units pu on pu.id = p.unit_id
            left join units u on u.id = l.unit_id
            where l.order_id = ${id} order by l.line_no`,
      );
      return { ...o, lines };
    },

    /** Orders; a visitor only ever sees their own. */
    async listOrders(actor: Actor, query: z.input<typeof OrderQuery> = {}): Promise<Page<OrderRow>> {
      const q = OrderQuery.parse(query);
      const visitorId = isManager(actor) ? q.visitorId : (actor.partyId ?? -1);
      const where = sql`true
        ${q.status ? sql`and o.status = ${q.status}` : sql``}
        ${visitorId ? sql`and o.visitor_id = ${visitorId}` : sql``}
        ${q.customerId ? sql`and o.customer_id = ${q.customerId}` : sql``}
        ${q.from ? sql`and o.date >= ${q.from}` : sql``}
        ${q.to ? sql`and o.date <= ${q.to}` : sql``}
        and ${numberOrWords(q.q, sql`o.number`, sql`c.search_key`)}`;
      const from = sql`from sales_orders o join parties v on v.id = o.visitor_id join parties c on c.id = o.customer_id`;
      const [total] = await rows<{ n: number }>(db, sql`select count(*)::int as n ${from} where ${where}`);
      const list = await rows<OrderRow>(
        db,
        sql`select o.id, o.number, o.date, o.visitor_id as "visitorId", v.name as "visitorName", o.customer_id as "customerId",
              c.name as "customerName", o.status, o.total, o.sale_id as "saleId", o.note, o.decision_note as "decisionNote",
              (select count(*)::int from sales_order_lines l where l.order_id = o.id) as "itemCount"
            ${from} where ${where}
            order by o.id desc limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`,
      );
      return { rows: list, total: total?.n ?? 0, page: q.page, pageSize: q.pageSize };
    },

    /**
     * The visitor's customers with their balances (the visitor's route list). A search also finds the
     * customers no visitor has yet, for whom the visitor may take an order too.
     */
    async myCustomers(actor: Actor, q = '') {
      const visitorId = visitorOf(actor);
      const search = q.trim() || undefined;
      return parties.list(
        { role: 'customer', visitorId, q: search, pageSize: search ? 100 : 500 },
        { orUnassigned: Boolean(search) },
      );
    },

    // ── Commission ───────────────────────────────────────────────────────────────────

    /** Net invoiced sales (excluding VAT, after returns) and commission per visitor for a period. */
    async commissionReport(query: z.input<typeof CommissionQuery>): Promise<CommissionRow[]> {
      const q = CommissionQuery.parse(query);
      const today = isoToJalali(todayIso());
      const from = q.from ?? jalaliMonthBounds(today.jy, today.jm).start;
      const to = q.to ?? todayIso();
      const list = await rows<Omit<CommissionRow, 'commission'>>(
        db,
        sql`select v.id as "visitorId", v.name as "visitorName", v.commission_bp as "rateBp",
              count(s.id) filter (where s.kind = 'sale')::int as "invoiceCount",
              coalesce(sum(case when s.kind = 'sale' then 1 else -1 end * (s.gross_ex - s.discount_ex)), 0) as "netSales",
              coalesce((select sum(r.amount) from commission_runs r where r.visitor_id = v.id
                 and r.from_date <= ${to} and r.to_date >= ${from}), 0) as posted
            from parties v left join sales s on s.visitor_id = v.id and s.date between ${from} and ${to}
            where v.is_visitor ${q.visitorId ? sql`and v.id = ${q.visitorId}` : sql``}
            group by v.id order by v.name`,
      );
      return list.map((r) => ({ ...r, commission: percentOf(Math.max(r.netSales, 0), r.rateBp) }));
    },

    async postCommission(
      actor: Actor,
      input: z.input<typeof CommissionPostInput>,
    ): Promise<{ amount: number; voucherId: number | null }> {
      requirePermission(actor, 'visitor.manage');
      const c = CommissionPostInput.parse(input);
      ensure(c.from <= c.to, 'بازه تاریخ نادرست است');
      const [row] = await module.commissionReport({ visitorId: c.visitorId, from: c.from, to: c.to });
      ensure(row, 'ویزیتور پیدا نشد');
      ensure(row.posted === 0, 'کمیسیون بخشی از این بازه قبلاً ثبت شده است');
      ensure(row.commission > 0, 'کمیسیونی برای این بازه وجود ندارد');
      return db.transaction(async (tx) => {
        const v = await accounting.post(tx, actor, {
          date: c.to,
          description: `کمیسیون ${row.visitorName} از ${formatJalali(c.from)} تا ${formatJalali(c.to)}`,
          source: 'commission',
          entries: [
            { account: 'commissionExpense', amount: row.commission },
            {
              account: 'commissionPayable',
              detail: { kind: 'party', refId: c.visitorId },
              amount: -row.commission,
            },
          ],
        });
        await tx.insert(commissionRuns).values({
          visitorId: c.visitorId,
          fromDate: c.from,
          toDate: c.to,
          netSales: row.netSales,
          rateBp: row.rateBp,
          amount: row.commission,
          voucherId: v?.id ?? null,
          createdBy: actor.userId,
        });
        await audit(tx, actor, 'post', 'commission', c.visitorId, { ...c, amount: row.commission });
        return { amount: row.commission, voucherId: v?.id ?? null };
      });
    },
  };
  return module;
}

export type VisitorsModule = ReturnType<typeof createVisitors>;
