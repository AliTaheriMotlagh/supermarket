/**
 * Payment by QR code (پرداخت با QR): the register asks for a payment, the customer scans its QR code
 * and pays on their phone through the store's internet gateway, and the receipt takes the payment.
 *
 * Money is kept only by verifying, and a payment is verified only while the register still waits for
 * it: one the register cancelled, or that expired, is never verified and the gateway returns it to the
 * payer. A verified payment no receipt took is flagged at shift close, like an approved card charge.
 */

import { and, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { ONLINE_PAYMENT_MINUTES, type OnlinePayment, StartOnlinePaymentInput } from '#contracts/gateway.ts';
import type { Settings } from '#contracts/settings.ts';
import { type Db, rows } from '#db/client.ts';
import { onlinePayments } from '#db/schema.ts';
import type { Actor } from '#platform/actor.ts';
import { ensure, notFound, rule } from '#platform/errors.ts';
import type { SettingsModule } from '#settings/index.ts';
import { type GatewayDriver, GatewayError, simulatorDriver, zarinpalDriver } from './drivers.ts';

export type { GatewayDriver, GatewayRequest, GatewayStart, GatewayState, GatewayVerify } from './drivers.ts';
export { GatewayError, simulator, simulatorDriver, zarinpalDriver } from './drivers.ts';

type Config = Settings['gateway'];
/** The driver for the store's gateway; `base` is where a payer's phone reaches this server. */
export type DriverFor = (config: Config, base: string) => GatewayDriver;

/** The gateway is asked about a waiting payment at most this often, however many screens poll. */
const CHECK_EVERY_MS = 1500;

const defaultDriver: DriverFor = (config, base) =>
  config.provider === 'zarinpal'
    ? zarinpalDriver({ merchantId: config.merchantId, sandbox: config.sandbox })
    : simulatorDriver({ base });

export function createGateway({
  db,
  settings,
  driverFor = defaultDriver,
  now = () => new Date(),
}: {
  db: Db;
  settings: SettingsModule;
  driverFor?: DriverFor;
  now?: () => Date;
}) {
  const columns = sql`id, client_uuid as "clientUuid", amount, status, provider, pay_url as "payUrl",
    ref_id as "refId", card_pan as "cardPan", message, created_at as "createdAt", expires_at as "expiresAt",
    paid_at as "paidAt", sale_id as "saleId"`;
  const one = async (id: number) => {
    const [p] = await rows<OnlinePayment>(db, sql`select ${columns} from online_payments where id = ${id}`);
    if (!p) throw notFound('پرداخت');
    return p;
  };
  /** One check at a time per payment: screens polling together share it. */
  const checking = new Map<number, Promise<OnlinePayment>>();
  /** The driver each payment started with, by provider (settings may change while it waits). */
  const driverOf = async (provider: string, base: string) => {
    const config = (await settings.get()).gateway;
    return driverFor({ ...config, provider: provider as Config['provider'] }, base);
  };

  async function check(
    id: number,
    base: string,
    { force = false }: { force?: boolean } = {},
  ): Promise<OnlinePayment> {
    const [row] = await db.select().from(onlinePayments).where(eq(onlinePayments.id, id));
    if (!row) throw notFound('پرداخت');
    if (row.status !== 'pending' || !row.authority) return one(id);
    const at = now();
    if (!force && row.checkedAt && at.getTime() - row.checkedAt.getTime() < CHECK_EVERY_MS) return one(id);
    await db.update(onlinePayments).set({ checkedAt: at }).where(eq(onlinePayments.id, id));
    const driver = await driverOf(row.provider, base);
    let state: Awaited<ReturnType<GatewayDriver['inquiry']>>;
    try {
      state = await driver.inquiry(row.authority);
    } catch {
      return one(id); // The gateway did not answer: ask again on the next check.
    }
    const expired = at > row.expiresAt;
    if (state === 'paid') {
      const v = await driver
        .verify(row.authority, row.amount)
        .catch((e: Error) => ({ ok: false, message: e.message, final: false }) as const);
      if (v.ok)
        await db
          .update(onlinePayments)
          .set({ status: 'paid', refId: v.refId, cardPan: v.cardPan, paidAt: at, message: null })
          .where(and(eq(onlinePayments.id, id), eq(onlinePayments.status, 'pending')));
      else if (v.final)
        await db
          .update(onlinePayments)
          .set({ status: 'failed', message: v.message })
          .where(eq(onlinePayments.id, id));
    } else if (state === 'failed')
      await db
        .update(onlinePayments)
        .set({ status: 'failed', message: 'مشتری پرداخت را لغو کرد یا پرداخت ناموفق بود' })
        .where(and(eq(onlinePayments.id, id), eq(onlinePayments.status, 'pending')));
    else if (expired)
      await db
        .update(onlinePayments)
        .set({ status: 'expired', message: 'زمان پرداخت تمام شد' })
        .where(and(eq(onlinePayments.id, id), eq(onlinePayments.status, 'pending')));
    return one(id);
  }

  const module = {
    /** Whether the store takes QR payments, and why not. */
    async ready(): Promise<{ ok: boolean; message: string | null }> {
      const g = (await settings.get()).gateway;
      if (g.provider === 'none') return { ok: false, message: 'پرداخت با QR در تنظیمات روشن نشده است' };
      if (g.provider === 'zarinpal' && !g.merchantId)
        return { ok: false, message: 'مرچنت کد زرین‌پال در تنظیمات وارد نشده است' };
      if (!g.bankAccountId)
        return { ok: false, message: 'حساب بانکی درگاه پرداخت در تنظیمات انتخاب نشده است' };
      return { ok: true, message: null };
    },

    /** Asks the gateway for a payment of the amount; its pay page is the QR code's link. */
    async start(
      actor: Actor,
      input: z.input<typeof StartOnlinePaymentInput>,
      base: string,
    ): Promise<OnlinePayment> {
      const req = StartOnlinePaymentInput.parse(input);
      const [previous] = await db
        .select({ id: onlinePayments.id, authority: onlinePayments.authority })
        .from(onlinePayments)
        .where(eq(onlinePayments.clientUuid, req.clientUuid));
      if (previous?.authority) return one(previous.id);

      const ready = await module.ready();
      ensure(ready.ok, ready.message ?? '');
      const s = await settings.get();
      const g = s.gateway;
      const [shift] = await rows<{ registerId: number; status: string; userId: number }>(
        db,
        sql`select register_id as "registerId", status, user_id as "userId" from shifts where id = ${req.shiftId}`,
      );
      if (!shift) throw notFound('شیفت');
      ensure(shift.status === 'open', 'این شیفت بسته شده است');
      ensure(shift.userId === actor.userId, 'این شیفت متعلق به کاربر دیگری است');

      const provider = g.provider as 'zarinpal' | 'simulator';
      const [row] = previous
        ? [{ id: previous.id }]
        : await db
            .insert(onlinePayments)
            .values({
              clientUuid: req.clientUuid,
              provider,
              sandbox: g.sandbox,
              registerId: shift.registerId,
              shiftId: req.shiftId,
              bankAccountId: g.bankAccountId!,
              amount: req.amount,
              createdBy: actor.userId,
              expiresAt: new Date(now().getTime() + ONLINE_PAYMENT_MINUTES * 60_000),
            })
            .returning({ id: onlinePayments.id });
      try {
        const started = await driverFor(g, base).start({
          amount: req.amount,
          description: `خرید از ${s.store.name}`,
          callbackUrl: g.returnUrl || `${base.replace(/\/$/, '')}/pay/return`,
          orderId: `POS-${row!.id}`,
        });
        await db
          .update(onlinePayments)
          .set({ authority: started.authority, payUrl: started.payUrl, message: null })
          .where(eq(onlinePayments.id, row!.id));
      } catch (e) {
        const message = e instanceof GatewayError ? e.message : 'درگاه پرداخت پاسخ نداد';
        await db
          .update(onlinePayments)
          .set({ status: 'failed', message })
          .where(eq(onlinePayments.id, row!.id));
        throw rule(message);
      }
      return one(row!.id);
    },

    /** The payment as it stands, after asking the gateway (at most every 1.5 s); verifies a paid one. */
    status(id: number, base: string): Promise<OnlinePayment> {
      const running = checking.get(id);
      if (running) return running;
      const p = check(id, base).finally(() => checking.delete(id));
      checking.set(id, p);
      return p;
    },

    /**
     * The register no longer waits. A payment the customer already made is kept (verified and returned
     * as paid, for the receipt to take); otherwise it is never verified and the gateway returns it.
     */
    async cancel(id: number, base: string): Promise<OnlinePayment> {
      await checking.get(id)?.catch(() => null);
      const p = await check(id, base, { force: true });
      if (p.status === 'paid') return p;
      await db
        .update(onlinePayments)
        .set({ status: 'cancelled', message: 'صندوقدار پرداخت را لغو کرد' })
        .where(and(eq(onlinePayments.id, id), eq(onlinePayments.status, 'pending')));
      return one(id);
    },

    /**
     * A receipt takes a verified payment, inside its transaction: the same amount, the same shift,
     * once. Returns the account the money is in and the reference to print.
     */
    async claim(
      tx: Db,
      c: { id: number; shiftId: number; amount: number; saleId: number },
    ): Promise<{ refId: string; bankAccountId: number }> {
      const [p] = await tx.select().from(onlinePayments).where(eq(onlinePayments.id, c.id)).for('update');
      if (!p) throw notFound('پرداخت با QR');
      ensure(p.status === 'paid', 'پرداخت با QR هنوز انجام نشده است');
      ensure(p.shiftId === c.shiftId, 'این پرداخت با QR مال شیفت دیگری است');
      ensure(p.amount === c.amount, 'مبلغ پرداخت با QR با سهم آن در فاکتور برابر نیست');
      ensure(p.saleId === null, 'این پرداخت با QR قبلاً در رسید دیگری ثبت شده است');
      await tx.update(onlinePayments).set({ saleId: c.saleId }).where(eq(onlinePayments.id, c.id));
      return { refId: p.refId!, bankAccountId: p.bankAccountId };
    },

    /** The shift's QR payments; a verified one no receipt took is `unmatched`. */
    forShift(shiftId: number): Promise<OnlinePayment[]> {
      return rows<OnlinePayment>(
        db,
        sql`select ${columns}, (status = 'paid' and sale_id is null) as unmatched
            from online_payments where shift_id = ${shiftId} order by id`,
      );
    },
  };
  return module;
}

export type GatewayModule = ReturnType<typeof createGateway>;
