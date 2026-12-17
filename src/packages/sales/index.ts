/**
 * Selling: checkout registers (صندوق فروش) and cashier shifts, POS sales and returns, and back-office
 * sales invoices (فاکتور فروش) with their returns.
 *
 * POS receipts move stock immediately but reach the books as ONE voucher per shift, at close
 * (lib/shift.ts). Invoices post their own voucher at once. A POS request carries a terminal-generated
 * `clientUuid`: resending it (lost connection, double click) returns the first result, never a second sale.
 */

import { and, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { AccountingModule, Entry } from '#accounting/index.ts';
import type { CatalogModule } from '#catalog/index.ts';
import type { Page } from '#contracts/common.ts';
import {
  CloseShiftInput,
  InvoiceInput,
  InvoiceReturnInput,
  OpenShiftInput,
  PosReturnInput,
  PosSaleInput,
  type Register,
  RegisterInput,
  type SaleDetail,
  type SaleRow,
  SalesQuery,
  ShiftQuery,
  type ShiftSummary,
} from '#contracts/sales.ts';
import { type Db, isoTs, nextNumber, numberOrWords, pgErrorOf, rows } from '#db/client.ts';
import { registers, saleLines, salePayments, sales, shifts } from '#db/schema.ts';
import type { GatewayModule } from '#gateway/index.ts';
import type { InventoryModule } from '#inventory/index.ts';
import { todayIso } from '#iran/jalali.ts';
import { formatMoney, mulDiv, roundTo } from '#iran/money.ts';
import { formatQty } from '#iran/quantity.ts';
import { normalizeFa, toFaDigits } from '#iran/text.ts';
import type { LoyaltyModule } from '#loyalty/index.ts';
import type { PartiesModule } from '#parties/index.ts';
import { type Actor, requirePermission } from '#platform/actor.ts';
import { audit } from '#platform/audit.ts';
import { ensure, forbidden, notFound, rule } from '#platform/errors.ts';
import type { SettingsModule } from '#settings/index.ts';
import { price, type ResolvedLine, resolveLines, returnShare } from './lib/lines.ts';
import { byMethod, shiftEntries, shiftFigures, summary } from './lib/shift.ts';

type Deps = {
  db: Db;
  settings: SettingsModule;
  accounting: AccountingModule;
  catalog: CatalogModule;
  inventory: InventoryModule;
  parties: PartiesModule;
  gateway: GatewayModule;
  loyalty: LoyaltyModule;
};

export function createSales({
  db,
  settings,
  accounting,
  catalog,
  inventory,
  parties,
  gateway,
  loyalty,
}: Deps) {
  accounting.addClosingGuard(async (tx) => {
    const [open] = await rows<{ n: number }>(
      tx,
      sql`select count(*)::int as n from shifts where status = 'open'`,
    );
    ensure(!open?.n, 'شیفت باز وجود دارد؛ پیش از بستن سال همه شیفت‌های صندوق را ببندید');
  });

  async function saleIdByUuid(exec: Db, clientUuid: string): Promise<number | null> {
    const [s] = await exec.select({ id: sales.id }).from(sales).where(eq(sales.clientUuid, clientUuid));
    return s?.id ?? null;
  }

  /** Runs `create` once per clientUuid: a replay (even a concurrent one) returns the first sale. */
  async function idempotent(clientUuid: string, create: () => Promise<number>): Promise<SaleDetail> {
    const existing = await saleIdByUuid(db, clientUuid);
    if (existing) return module.getSale(existing);
    try {
      return module.getSale(await create());
    } catch (e) {
      // A concurrent replay won the race: its sale is committed, return it.
      if (pgErrorOf(e)?.code === '23505') {
        const id = await saleIdByUuid(db, clientUuid);
        if (id) return module.getSale(id);
      }
      throw e;
    }
  }

  async function openShiftFor(tx: Db, actor: Actor, shiftId: number) {
    const [s] = await tx.select().from(shifts).where(eq(shifts.id, shiftId)).for('update');
    if (!s) throw notFound('شیفت');
    ensure(s.status === 'open', 'شیفت بسته شده است؛ شیفت جدید باز کنید');
    if (s.userId !== actor.userId) throw forbidden('این شیفت متعلق به کاربر دیگری است');
    const [r] = await tx.select().from(registers).where(eq(registers.id, s.registerId));
    return { shift: s, register: r! };
  }

  /** A sale sent late from a register's offline outbox keeps its own time, held inside its shift. */
  function saleTime(soldAt: string | undefined, openedAt: Date): Date {
    const now = Date.now();
    if (!soldAt) return new Date(now);
    return new Date(Math.min(now, Math.max(openedAt.getTime(), new Date(soldAt).getTime())));
  }

  /** Credit sales of open shifts are not in the books yet; count them against the limit too. */
  async function pendingCredit(tx: Db, customerId: number): Promise<number> {
    const [r] = await rows<{ amount: number | null }>(
      tx,
      sql`select sum(case when s.kind = 'sale' then p.amount else -p.amount end) as amount
          from sale_payments p join sales s on s.id = p.sale_id join shifts sh on sh.id = s.shift_id
          where p.method = 'credit' and s.customer_id = ${customerId} and sh.status = 'open'`,
    );
    return r?.amount ?? 0;
  }

  async function insertSale(
    tx: Db,
    actor: Actor,
    head: {
      kind: 'sale' | 'return';
      channel: 'pos' | 'invoice';
      date: string;
      registerId?: number | null;
      shiftId?: number | null;
      warehouseId: number;
      customerId?: number | null;
      visitorId?: number | null;
      originalSaleId?: number | null;
      vatInclusive: boolean;
      clientUuid?: string | null;
      note?: string | null;
      change?: number;
      at?: Date;
    },
    totals: {
      gross: number;
      discount: number;
      grossEx: number;
      discountEx: number;
      vat: number;
      rounding: number;
      total: number;
      savings: number;
    },
  ) {
    const number = await nextNumber(tx, `sales:${head.kind}`);
    const [row] = await tx
      .insert(sales)
      .values({ ...head, ...totals, number, change: head.change ?? 0, cost: 0, createdBy: actor.userId })
      .returning({ id: sales.id });
    return { id: row!.id, number };
  }

  /** Moves the goods and stores the lines with their cost; returns the total cost. */
  async function insertLines(
    tx: Db,
    saleId: number,
    kind: 'sale' | 'return',
    warehouseId: number,
    date: string,
    lines: (Omit<ResolvedLine, 'catalogPrice' | 'discount'> & {
      gross: number;
      discount: number;
      grossEx: number;
      discountEx: number;
      vat: number;
      total: number;
      cost?: number;
      originalLineId?: number;
    })[],
  ): Promise<number> {
    const values = await inventory.applyMoves(tx, {
      docType: kind === 'sale' ? 'sale' : 'sale_return',
      docId: saleId,
      date,
      warehouseId,
      moves: lines.map((l) =>
        kind === 'sale'
          ? { productId: l.productId, qty: -l.baseQty }
          : { productId: l.productId, qty: l.baseQty, value: l.cost },
      ),
    });
    const costs = values.map((v) => Math.abs(v));
    await tx.insert(saleLines).values(
      lines.map((l, i) => ({
        saleId,
        lineNo: i + 1,
        productId: l.productId,
        unitId: l.unitId,
        unitFactor: l.unitFactor,
        qty: l.qty,
        unitPrice: l.unitPrice,
        consumerPrice: l.consumerPrice,
        vatRateBp: l.vatRateBp,
        gross: l.gross,
        discount: l.discount,
        grossEx: l.grossEx,
        discountEx: l.discountEx,
        vat: l.vat,
        total: l.total,
        cost: costs[i]!,
        originalLineId: l.originalLineId ?? null,
      })),
    );
    const cost = costs.reduce((a, c) => a + c, 0);
    await tx.update(sales).set({ cost }).where(eq(sales.id, saleId));
    return cost;
  }

  /** Loads original lines for a return and checks quantities still returnable. */
  async function returnLines(
    tx: Db,
    originalSaleId: number,
    channel: 'pos' | 'invoice',
    requested: { saleLineId: number; qty: number }[],
  ) {
    const [original] = await tx.select().from(sales).where(eq(sales.id, originalSaleId));
    if (!original) throw notFound('فاکتور اصلی');
    ensure(original.kind === 'sale', 'مرجوعی فقط از فاکتور فروش ممکن است');
    ensure(
      original.channel === channel,
      channel === 'pos'
        ? 'این فاکتور از صندوق فروخته نشده است'
        : 'این رسید صندوق است؛ مرجوعی را در صندوق ثبت کنید',
    );
    const lines = await tx.select().from(saleLines).where(eq(saleLines.saleId, originalSaleId)).for('update');
    const ids = requested.map((r) => r.saleLineId);
    ensure(new Set(ids).size === ids.length, 'هر ردیف فقط یک بار مرجوع می‌شود');
    const out = requested.map((r) => {
      const l = lines.find((x) => x.id === r.saleLineId);
      ensure(l, 'ردیف مرجوعی متعلق به این فاکتور نیست');
      ensure(
        r.qty <= l.qty - l.returnedQty,
        `حداکثر مقدار قابل مرجوع برای ردیف ${toFaDigits(String(l.lineNo))} برابر ${formatQty(l.qty - l.returnedQty)} است`,
      );
      const share = returnShare(l, r.qty);
      return {
        productId: l.productId,
        unitId: l.unitId,
        unitFactor: l.unitFactor,
        qty: r.qty,
        baseQty: mulDiv(r.qty, l.unitFactor, 1000),
        unitPrice: l.unitPrice,
        consumerPrice: l.consumerPrice,
        vatRateBp: l.vatRateBp,
        originalLineId: l.id,
        ...share,
      };
    });
    for (const r of requested)
      await tx
        .update(saleLines)
        .set({ returnedQty: sql`${saleLines.returnedQty} + ${r.qty}` })
        .where(eq(saleLines.id, r.saleLineId));
    return { original, lines: out };
  }

  const sumOf = <T extends Record<K, number>, K extends string>(list: T[], k: K) =>
    list.reduce((a, l) => a + l[k], 0);

  const module = {
    // ── Registers and shifts ─────────────────────────────────────────────────────────

    async listRegisters(): Promise<Register[]> {
      return rows<Register>(
        db,
        sql`select r.id, r.name, r.warehouse_id as "warehouseId", w.name as "warehouseName", r.cash_box_id as "cashBoxId",
              c.name as "cashBoxName", r.bank_account_id as "bankAccountId", b.name as "bankAccountName", r.is_active as "isActive", r.card_reader as "cardReader",
              (select id from shifts s where s.register_id = r.id and s.status = 'open') as "openShiftId"
            from registers r join warehouses w on w.id = r.warehouse_id join cash_boxes c on c.id = r.cash_box_id
            left join bank_accounts b on b.id = r.bank_account_id order by r.id`,
      );
    },

    async createRegister(actor: Actor | null, input: z.input<typeof RegisterInput>): Promise<{ id: number }> {
      const r = RegisterInput.parse(input);
      const [row] = await db
        .insert(registers)
        .values({ ...r, name: normalizeFa(r.name), bankAccountId: r.bankAccountId ?? null })
        .returning({ id: registers.id });
      await audit(db, actor, 'create', 'register', row!.id, r);
      return row!;
    },

    async updateRegister(actor: Actor, id: number, input: z.input<typeof RegisterInput>): Promise<void> {
      const r = RegisterInput.parse(input);
      await db
        .update(registers)
        .set({ ...r, name: normalizeFa(r.name), bankAccountId: r.bankAccountId ?? null })
        .where(eq(registers.id, id));
      await audit(db, actor, 'update', 'register', id, r);
    },

    async ensureDefaults(defaults: { warehouseId: number; cashBoxId: number }): Promise<void> {
      const [first] = await db.select({ id: registers.id }).from(registers).limit(1);
      if (!first) await module.createRegister(null, { name: 'صندوق ۱', ...defaults });
    },

    async openShift(actor: Actor, input: z.input<typeof OpenShiftInput>): Promise<ShiftSummary> {
      requirePermission(actor, 'pos.sell');
      const o = OpenShiftInput.parse(input);
      const id = await db.transaction(async (tx) => {
        const [r] = await tx.select().from(registers).where(eq(registers.id, o.registerId));
        ensure(r?.isActive, 'صندوق فروش فعال نیست');
        const [mine] = await tx
          .select({ id: shifts.id })
          .from(shifts)
          .where(and(eq(shifts.userId, actor.userId), eq(shifts.status, 'open')));
        ensure(!mine, 'شما یک شیفت باز دارید؛ ابتدا آن را ببندید');
        const [row] = await tx
          .insert(shifts)
          .values({ registerId: o.registerId, userId: actor.userId, openingCash: o.openingCash })
          .returning({ id: shifts.id });
        await audit(tx, actor, 'open', 'shift', row!.id, o);
        return row!.id;
      });
      return module.shiftSummary(id);
    },

    /** The actor's open shift, if any (the POS resumes it after a reload). */
    async myShift(actor: Actor): Promise<ShiftSummary | null> {
      const [s] = await db
        .select({ id: shifts.id })
        .from(shifts)
        .where(and(eq(shifts.userId, actor.userId), eq(shifts.status, 'open')));
      return s ? module.shiftSummary(s.id) : null;
    },

    async shiftSummary(id: number, exec: Db = db): Promise<ShiftSummary> {
      const [s] = await rows<
        Omit<
          ShiftSummary,
          | 'salesCount'
          | 'returnsCount'
          | 'salesTotal'
          | 'returnsTotal'
          | 'byMethod'
          | 'expectedCash'
          | 'variance'
        >
      >(
        exec,
        sql`select s.id, s.register_id as "registerId", r.name as "registerName", u.full_name as "userName", s.status,
              ${isoTs(sql`s.opened_at`)} as "openedAt", case when s.closed_at is null then null else ${isoTs(sql`s.closed_at`)} end as "closedAt",
              s.opening_cash as "openingCash", s.counted_cash as "countedCash", s.voucher_id as "voucherId"
            from shifts s join registers r on r.id = s.register_id join users u on u.id = s.user_id where s.id = ${id}`,
      );
      if (!s) throw notFound('شیفت');
      return summary(s, await shiftFigures(exec, id));
    },

    async listShifts(query: z.input<typeof ShiftQuery> = {}): Promise<Page<ShiftSummary>> {
      const q = ShiftQuery.parse(query);
      const where = sql`true
        ${q.status ? sql`and status = ${q.status}` : sql``}
        ${q.from ? sql`and opened_at >= ${q.from}::date` : sql``}
        ${q.to ? sql`and opened_at < ${q.to}::date + 1` : sql``}`;
      const [total] = await rows<{ n: number }>(
        db,
        sql`select count(*)::int as n from shifts where ${where}`,
      );
      const ids = await rows<{ id: number }>(
        db,
        sql`select id from shifts where ${where} order by opened_at desc limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`,
      );
      return {
        rows: await Promise.all(ids.map((r) => module.shiftSummary(r.id))),
        total: total?.n ?? 0,
        page: q.page,
        pageSize: q.pageSize,
      };
    },

    /**
     * Closes a shift: compares counted cash with what the drawer should hold and posts the whole
     * shift (sales, returns, VAT, money, cost, over/short) as one voucher.
     */
    async closeShift(
      actor: Actor,
      id: number,
      input: z.input<typeof CloseShiftInput>,
    ): Promise<ShiftSummary> {
      const c = CloseShiftInput.parse(input);
      await db.transaction(async (tx) => {
        const [s] = await tx.select().from(shifts).where(eq(shifts.id, id)).for('update');
        if (!s) throw notFound('شیفت');
        ensure(s.status === 'open', 'شیفت قبلاً بسته شده است');
        if (s.userId !== actor.userId) requirePermission(actor, 'pos.shifts');
        const [r] = await tx.select().from(registers).where(eq(registers.id, s.registerId));
        const figures = await shiftFigures(tx, id);
        const expectedCash = s.openingCash + byMethod(figures).cash;
        const variance = c.countedCash - expectedCash;
        const date = todayIso();
        const voucher = await accounting.post(tx, actor, {
          date,
          description: `فروش شیفت ${id} - ${r!.name}${variance ? ` (${variance > 0 ? 'اضافه' : 'کسر'} صندوق ${formatMoney(Math.abs(variance))})` : ''}`,
          source: 'pos_shift',
          sourceId: id,
          entries: shiftEntries(
            figures,
            { cashBoxId: r!.cashBoxId, bankAccountId: r!.bankAccountId },
            variance,
          ),
        });
        await tx
          .update(shifts)
          .set({
            status: 'closed',
            closedAt: new Date(),
            expectedCash,
            countedCash: c.countedCash,
            voucherId: voucher?.id ?? null,
            note: c.note ?? null,
          })
          .where(eq(shifts.id, id));
        if (voucher) await tx.update(sales).set({ voucherId: voucher.id }).where(eq(sales.shiftId, id));
        await audit(tx, actor, 'close', 'shift', id, { countedCash: c.countedCash, variance });
      });
      return module.shiftSummary(id);
    },

    // ── POS ──────────────────────────────────────────────────────────────────────────

    /** Rings up a receipt. Idempotent on `clientUuid`. */
    async posSale(actor: Actor, input: z.input<typeof PosSaleInput>): Promise<SaleDetail> {
      requirePermission(actor, 'pos.sell');
      const p = PosSaleInput.parse(input);
      let recorded = false;
      const detail = await idempotent(p.clientUuid, async () => {
        const id = await db.transaction(async (tx) => {
          const { shift, register } = await openShiftFor(tx, actor, p.shiftId);
          const s = await settings.get(tx);
          const products = await catalog.forDocument(
            tx,
            p.lines.map((l) => l.productId),
          );
          const lines = resolveLines(p.lines, products, { basis: 'retail', vatRateBp: s.tax.vatRateBp });
          if (lines.some((l) => l.unitPrice !== l.catalogPrice)) requirePermission(actor, 'pos.price');
          if (p.invoiceDiscount || lines.some((l) => l.discount)) requirePermission(actor, 'pos.discount');
          const priced = price(lines, {
            vatInclusive: true,
            invoiceDiscount: p.invoiceDiscount,
            rounding: { step: s.pos.roundingStep, mode: s.pos.roundingMode },
            maxDiscountBp: s.pos.maxDiscountBp,
          });

          const paid = p.payments.filter((x) => x.amount > 0);
          const paidSum = paid.reduce((a, x) => a + x.amount, 0);
          if (paidSum !== priced.total)
            throw rule(
              `جمع پرداخت‌ها (${formatMoney(paidSum)}) با مبلغ فاکتور (${formatMoney(priced.total)}) برابر نیست`,
            );
          const cash = paid.filter((x) => x.method === 'cash').reduce((a, x) => a + x.amount, 0);
          const tendered = p.cashTendered ?? cash;
          ensure(tendered >= cash, 'مبلغ دریافتی نقد کمتر از سهم نقدی است');
          const credit = paid.filter((x) => x.method === 'credit').reduce((a, x) => a + x.amount, 0);
          if (credit) {
            requirePermission(actor, 'pos.credit');
            ensure(p.customerId, 'برای فروش نسیه مشتری را انتخاب کنید');
            await parties.assertCredit(tx, p.customerId, credit + (await pendingCredit(tx, p.customerId)));
          }
          if (paid.some((x) => x.method === 'card' || x.method === 'transfer'))
            ensure(register.bankAccountId, 'کارتخوان این صندوق به حساب بانکی وصل نشده است');

          const at = saleTime(p.soldAt, shift.openedAt);
          const date = todayIso(at);
          const sale = await insertSale(
            tx,
            actor,
            {
              kind: 'sale',
              channel: 'pos',
              date,
              at,
              registerId: register.id,
              shiftId: shift.id,
              warehouseId: register.warehouseId,
              customerId: p.customerId ?? null,
              vatInclusive: true,
              clientUuid: p.clientUuid,
              note: p.note ?? null,
              change: tendered - cash,
            },
            priced,
          );
          await insertLines(
            tx,
            sale.id,
            'sale',
            register.warehouseId,
            date,
            lines.map((l, i) => ({ ...l, ...priced.lines[i]! })),
          );
          // A QR payment is taken by this receipt once; its gateway reference goes on the receipt.
          const references: (string | null)[] = [];
          for (const x of paid)
            references.push(
              x.method === 'online'
                ? (
                    await gateway.claim(tx, {
                      id: x.onlinePaymentId!,
                      shiftId: shift.id,
                      amount: x.amount,
                      saleId: sale.id,
                    })
                  ).refId
                : (x.reference ?? null),
            );
          // Points pay part of the receipt from the club; what was not paid with points earns new ones.
          const points = paid.filter((x) => x.method === 'points').reduce((a, x) => a + x.amount, 0);
          if (points)
            await loyalty.redeemIn(tx, actor, {
              customerId: p.customerId,
              amount: points,
              total: priced.total,
              saleId: sale.id,
            });
          await loyalty.earnIn(tx, actor, {
            customerId: p.customerId,
            base: priced.total - points,
            saleId: sale.id,
            date,
          });
          // A fully discounted receipt (total 0 after rounding) has nothing to pay.
          if (paid.length)
            await tx.insert(salePayments).values(
              paid.map((x, i) => ({
                saleId: sale.id,
                method: x.method,
                amount: x.amount,
                reference: references[i] ?? null,
              })),
            );
          return sale.id;
        });
        recorded = true;
        return id;
      });
      // The member hears of their points once, not again for a resent receipt; a text that fails never
      // touches the sale.
      if (recorded && p.customerId) void loyalty.afterSale(detail.id).catch(() => {});
      return detail;
    },

    /** Takes goods back at the register against an earlier receipt, refunding cash, card or account. */
    async posReturn(actor: Actor, input: z.input<typeof PosReturnInput>): Promise<SaleDetail> {
      requirePermission(actor, 'pos.return');
      const r = PosReturnInput.parse(input);
      return idempotent(r.clientUuid, () =>
        db.transaction(async (tx) => {
          const { shift, register } = await openShiftFor(tx, actor, r.shiftId);
          const s = await settings.get(tx);
          const { original, lines } = await returnLines(tx, r.originalSaleId, 'pos', r.lines);
          ensure(
            r.refundMethod !== 'credit' || original.customerId,
            'فاکتور اصلی مشتری ندارد؛ بازپرداخت نسیه ممکن نیست',
          );
          if (r.refundMethod === 'card')
            ensure(register.bankAccountId, 'کارتخوان این صندوق به حساب بانکی وصل نشده است');
          const raw = sumOf(lines, 'total');
          const total = roundTo(raw, s.pos.roundingStep, s.pos.roundingMode);
          const date = todayIso();
          const ret = await insertSale(
            tx,
            actor,
            {
              kind: 'return',
              channel: 'pos',
              date,
              registerId: register.id,
              shiftId: shift.id,
              warehouseId: register.warehouseId,
              customerId: original.customerId,
              originalSaleId: original.id,
              vatInclusive: true,
              clientUuid: r.clientUuid,
              note: r.note ?? null,
            },
            {
              gross: sumOf(lines, 'gross'),
              discount: sumOf(lines, 'discount'),
              grossEx: sumOf(lines, 'grossEx'),
              discountEx: sumOf(lines, 'discountEx'),
              vat: sumOf(lines, 'vat'),
              rounding: total - raw,
              total,
              savings: 0,
            },
          );
          await insertLines(tx, ret.id, 'return', register.warehouseId, date, lines);
          // Points the receipt was paid with come back as points; its earned points come off.
          const points = Math.min(
            total,
            await loyalty.returnIn(tx, actor, {
              originalSaleId: original.id,
              returnSaleId: ret.id,
              share: original.total ? raw / original.total : 1,
            }),
          );
          const refunds = [
            { method: 'points' as const, amount: points },
            { method: r.refundMethod, amount: total - points },
          ].filter((x) => x.amount > 0);
          if (refunds.length)
            await tx.insert(salePayments).values(refunds.map((x) => ({ saleId: ret.id, ...x })));
          await audit(tx, actor, 'create', 'sale_return', ret.id, { original: original.id, total });
          return ret.id;
        }),
      );
    },

    // ── Back-office invoices ─────────────────────────────────────────────────────────

    /** Wholesale invoice on the customer's account (VAT on top), posted at once. */
    async createInvoice(actor: Actor, input: z.input<typeof InvoiceInput>): Promise<SaleDetail> {
      requirePermission(actor, 'sales.write');
      const inv = InvoiceInput.parse(input);
      const id = await db.transaction((tx) => module.invoiceIn(tx, actor, inv));
      return module.getSale(id);
    },

    /** Same as createInvoice, inside the caller's transaction (visitor orders become invoices this way). */
    async invoiceIn(tx: Db, actor: Actor, input: z.input<typeof InvoiceInput>): Promise<number> {
      const inv = InvoiceInput.parse(input);
      const s = await settings.get(tx);
      const date = inv.date ?? todayIso();
      const products = await catalog.forDocument(
        tx,
        inv.lines.map((l) => l.productId),
      );
      const retail = inv.retail === true;
      const lines = resolveLines(inv.lines, products, {
        basis: retail ? 'retail' : 'wholesale',
        vatRateBp: s.tax.vatRateBp,
      });
      const priced = price(lines, { vatInclusive: retail, invoiceDiscount: inv.invoiceDiscount });
      const customer = await parties.brief(tx, inv.customerId);
      ensure(customer.isCustomer && customer.isActive, 'مشتری انتخاب‌شده معتبر نیست');
      await parties.assertCredit(
        tx,
        inv.customerId,
        priced.total + (await pendingCredit(tx, inv.customerId)),
      );
      const sale = await insertSale(
        tx,
        actor,
        {
          kind: 'sale',
          channel: 'invoice',
          date,
          warehouseId: inv.warehouseId,
          customerId: inv.customerId,
          visitorId: inv.visitorId ?? customer.visitorId,
          vatInclusive: retail,
          note: inv.note ?? null,
        },
        priced,
      );
      const cost = await insertLines(
        tx,
        sale.id,
        'sale',
        inv.warehouseId,
        date,
        lines.map((l, i) => ({ ...l, ...priced.lines[i]! })),
      );
      const entries: Entry[] = [
        { account: 'receivable', detail: { kind: 'party', refId: inv.customerId }, amount: priced.total },
        { account: 'sales', amount: -priced.grossEx },
        { account: 'salesDiscounts', amount: priced.discountEx },
        { account: 'vatOut', amount: -priced.vat },
        { account: 'cogs', amount: cost },
        { account: 'inventory', amount: -cost },
      ];
      const v = await accounting.post(tx, actor, {
        date,
        description: `فاکتور فروش ${sale.number} - ${customer.name}`,
        source: 'sale',
        sourceId: sale.id,
        entries,
      });
      await tx
        .update(sales)
        .set({ voucherId: v?.id ?? null })
        .where(eq(sales.id, sale.id));
      await audit(tx, actor, 'create', 'invoice', sale.id, { number: sale.number, total: priced.total });
      return sale.id;
    },

    /** Return against an invoice: goods back at original cost, amount credited to the customer. */
    async createInvoiceReturn(actor: Actor, input: z.input<typeof InvoiceReturnInput>): Promise<SaleDetail> {
      requirePermission(actor, 'sales.write');
      const r = InvoiceReturnInput.parse(input);
      const id = await db.transaction(async (tx) => {
        const { original, lines } = await returnLines(tx, r.originalSaleId, 'invoice', r.lines);
        ensure(original.customerId, 'فاکتور اصلی مشتری ندارد');
        const date = r.date ?? todayIso();
        const total = sumOf(lines, 'total');
        const ret = await insertSale(
          tx,
          actor,
          {
            kind: 'return',
            channel: original.channel,
            date,
            warehouseId: original.warehouseId,
            customerId: original.customerId,
            visitorId: original.visitorId,
            originalSaleId: original.id,
            vatInclusive: original.vatInclusive,
            note: r.note ?? null,
          },
          {
            gross: sumOf(lines, 'gross'),
            discount: sumOf(lines, 'discount'),
            grossEx: sumOf(lines, 'grossEx'),
            discountEx: sumOf(lines, 'discountEx'),
            vat: sumOf(lines, 'vat'),
            rounding: 0,
            total,
            savings: 0,
          },
        );
        const cost = await insertLines(tx, ret.id, 'return', original.warehouseId, date, lines);
        const v = await accounting.post(tx, actor, {
          date,
          description: `برگشت از فروش ${ret.number} (فاکتور ${original.number})`,
          source: 'sale_return',
          sourceId: ret.id,
          entries: [
            { account: 'salesReturns', amount: sumOf(lines, 'grossEx') },
            { account: 'salesDiscounts', amount: -sumOf(lines, 'discountEx') },
            { account: 'vatOut', amount: sumOf(lines, 'vat') },
            { account: 'receivable', detail: { kind: 'party', refId: original.customerId }, amount: -total },
            { account: 'inventory', amount: cost },
            { account: 'cogs', amount: -cost },
          ],
        });
        await tx
          .update(sales)
          .set({ voucherId: v?.id ?? null })
          .where(eq(sales.id, ret.id));
        await audit(tx, actor, 'create', 'invoice_return', ret.id, { original: original.id, total });
        return ret.id;
      });
      return module.getSale(id);
    },

    // ── Queries ──────────────────────────────────────────────────────────────────────

    /** A checkout receipt by its printed number, for returns at the register. */
    async findReceipt(number: number): Promise<SaleDetail> {
      const [s] = await db
        .select({ id: sales.id })
        .from(sales)
        .where(and(eq(sales.kind, 'sale'), eq(sales.channel, 'pos'), eq(sales.number, number)));
      if (!s) throw notFound('رسید');
      return module.getSale(s.id);
    },

    async getSale(id: number): Promise<SaleDetail> {
      const [s] = await rows<Omit<SaleDetail, 'lines' | 'payments'>>(
        db,
        sql`select s.id, s.number, s.kind, s.channel, s.date, ${isoTs(sql`s.at`)} as at, r.name as "registerName",
              u.full_name as "cashierName", s.customer_id as "customerId", c.name as "customerName", v.name as "visitorName",
              s.original_sale_id as "originalSaleId", s.gross, s.discount, s.vat, s.rounding, s.total, s.savings, s.change,
              s.vat_inclusive as "vatInclusive", s.voucher_id as "voucherId", s.note
            from sales s left join registers r on r.id = s.register_id join users u on u.id = s.created_by
            left join parties c on c.id = s.customer_id left join parties v on v.id = s.visitor_id
            where s.id = ${id}`,
      );
      if (!s) throw notFound('فاکتور');
      const [lines, payments] = await Promise.all([
        rows<SaleDetail['lines'][number]>(
          db,
          sql`select l.id, l.line_no as "lineNo", l.product_id as "productId", p.code, p.name, u.name as "unitName", l.qty,
                l.unit_price as "unitPrice", l.gross, l.discount, l.vat, l.total, l.consumer_price as "consumerPrice",
                l.returned_qty as "returnedQty"
              from sale_lines l join products p on p.id = l.product_id join units u on u.id = l.unit_id
              where l.sale_id = ${id} order by l.line_no`,
        ),
        rows<SaleDetail['payments'][number]>(
          db,
          sql`select method, amount, reference from sale_payments where sale_id = ${id} order by id`,
        ),
      ]);
      return { ...s, lines, payments };
    },

    async listSales(query: z.input<typeof SalesQuery> = {}): Promise<Page<SaleRow> & { sum: number }> {
      const q = SalesQuery.parse(query);
      const where = sql`true
        ${q.kind ? sql`and s.kind = ${q.kind}` : sql``}
        ${q.channel ? sql`and s.channel = ${q.channel}` : sql``}
        ${q.customerId ? sql`and s.customer_id = ${q.customerId}` : sql``}
        ${q.shiftId ? sql`and s.shift_id = ${q.shiftId}` : sql``}
        ${q.from ? sql`and s.date >= ${q.from}` : sql``}
        ${q.to ? sql`and s.date <= ${q.to}` : sql``}
        and ${numberOrWords(q.q, sql`s.number`, sql`c.search_key`)}`;
      const from = sql`from sales s left join parties c on c.id = s.customer_id join users u on u.id = s.created_by`;
      const [total] = await rows<{ n: number; sum: number }>(
        db,
        sql`select count(*)::int as n, coalesce(sum(case when s.kind = 'sale' then s.total else -s.total end), 0) as sum ${from} where ${where}`,
      );
      const list = await rows<SaleRow>(
        db,
        sql`select s.id, s.number, s.kind, s.channel, s.date, ${isoTs(sql`s.at`)} as at, c.name as "customerName",
              u.full_name as "cashierName", (select count(*)::int from sale_lines l where l.sale_id = s.id) as "itemCount",
              s.total, (s.total - s.vat - s.cost) * case when s.kind = 'sale' then 1 else -1 end as profit
            ${from} where ${where}
            order by s.at desc, s.id desc limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`,
      );
      return { rows: list, total: total?.n ?? 0, page: q.page, pageSize: q.pageSize, sum: total?.sum ?? 0 };
    },
  };
  return module;
}

export type SalesModule = ReturnType<typeof createSales>;
