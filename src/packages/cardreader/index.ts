/**
 * Card payments at the register: the server asks the register's card reader to charge an amount and
 * keeps every request in `card_transactions`, approved or not. The approval's reference number (RRN)
 * goes on the receipt's card payment; an approved charge no receipt refers to is flagged at shift
 * close, so money taken without a recorded sale is never silent.
 */

import { eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { type CardPayment, CardPaymentInput, type CardReaderConfig } from '#contracts/sales.ts';
import { type Db, rows } from '#db/client.ts';
import { cardTransactions } from '#db/schema.ts';
import type { Actor } from '#platform/actor.ts';
import { ensure, notFound } from '#platform/errors.ts';
import { bridgeDriver, type CardDriver, type CardProbe, simulatorDriver } from './drivers.ts';

export type { CardDriver, CardProbe, CardRequest, CardResult } from './drivers.ts';
export { bridgeDriver, simulatorDriver } from './drivers.ts';

type Input = z.input<typeof CardPaymentInput>;

export function createCardReader({
  db,
  driverFor = defaultDriver,
}: {
  db: Db;
  driverFor?: (config: CardReaderConfig) => CardDriver;
}) {
  const columns = sql`id, client_uuid as "clientUuid", amount, status, rrn, trace, masked_pan as "maskedPan",
    terminal_id as "terminalId", message, at`;

  return {
    /** Charges the amount on the shift's register card reader and waits for the customer. */
    async pay(actor: Actor, input: Input): Promise<CardPayment> {
      const req = CardPaymentInput.parse(input);
      const [previous] = await rows<CardPayment>(
        db,
        sql`select ${columns} from card_transactions where client_uuid = ${req.clientUuid}`,
      );
      if (previous && previous.status !== 'error') return previous;

      const [shift] = await rows<{
        registerId: number;
        status: string;
        userId: number;
        cardReader: CardReaderConfig | null;
      }>(
        db,
        sql`select s.register_id as "registerId", s.status, s.user_id as "userId", r.card_reader as "cardReader"
            from shifts s join registers r on r.id = s.register_id where s.id = ${req.shiftId}`,
      );
      if (!shift) throw notFound('شیفت');
      ensure(shift.status === 'open', 'این شیفت بسته شده است');
      ensure(shift.userId === actor.userId, 'این شیفت متعلق به کاربر دیگری است');
      ensure(shift.cardReader, 'برای این صندوق کارتخوان متصل تعریف نشده است؛ مبلغ را دستی ثبت کنید');

      const config = shift.cardReader;
      const [row] = previous
        ? [{ id: previous.id }]
        : await db
            .insert(cardTransactions)
            .values({
              clientUuid: req.clientUuid,
              registerId: shift.registerId,
              shiftId: req.shiftId,
              amount: req.amount,
              createdBy: actor.userId,
              terminalId: config.terminalId ?? null,
            })
            .returning({ id: cardTransactions.id });
      const result = await driverFor(config)(
        { amount: req.amount, reference: req.clientUuid, terminalId: config.terminalId },
        AbortSignal.timeout(config.timeoutSec * 1000),
      ).catch(
        (e: Error): Awaited<ReturnType<CardDriver>> => ({
          status: 'error',
          message: `خطای کارتخوان: ${e.message}`,
        }),
      );
      await db
        .update(cardTransactions)
        .set({
          status: result.status,
          rrn: result.rrn ?? null,
          trace: result.trace ?? null,
          maskedPan: result.maskedPan ?? null,
          terminalId: result.terminalId ?? config.terminalId ?? null,
          message: result.message,
        })
        .where(eq(cardTransactions.id, row!.id));
      const [done] = await rows<CardPayment>(
        db,
        sql`select ${columns} from card_transactions where id = ${row!.id}`,
      );
      return done!;
    },

    /** Whether the register's card reader answers, for the device check; charges nothing. */
    async check(registerId: number): Promise<CardProbe> {
      const [register] = await rows<{ cardReader: CardReaderConfig | null }>(
        db,
        sql`select card_reader as "cardReader" from registers where id = ${registerId}`,
      );
      if (!register) throw notFound('صندوق');
      if (!register.cardReader)
        return {
          ok: false,
          message: 'برای این صندوق کارتخوان متصل تعریف نشده است؛ از «صندوق‌ها» تعریفش کنید',
        };
      const driver = driverFor(register.cardReader);
      if (!driver.probe) return { ok: true, message: 'کارتخوان تعریف شده است' };
      return driver.probe(AbortSignal.timeout(5000));
    },

    /** The shift's card requests, each approved one marked when no receipt of the shift carries its RRN. */
    async forShift(shiftId: number): Promise<CardPayment[]> {
      return rows<CardPayment>(
        db,
        sql`select ${columns},
              (t.status = 'approved' and not exists (
                 select 1 from sale_payments p join sales s on s.id = p.sale_id
                 where s.shift_id = t.shift_id and p.method = 'card' and p.reference = t.rrn)) as unmatched
            from card_transactions t where t.shift_id = ${shiftId} order by t.id`,
      );
    },
  };
}

function defaultDriver(config: CardReaderConfig): CardDriver {
  return config.driver === 'bridge' ? bridgeDriver({ url: config.url! }) : simulatorDriver();
}

export type CardReaderModule = ReturnType<typeof createCardReader>;
