/**
 * Treasury (خزانه‌داری): cash boxes, bank accounts, receipts and payments (cash, bank transfer/card,
 * cheque, endorsing a received cheque) and transfers between our funds. Cheques follow the state
 * machine in lib/cheques.ts; every state change posts its voucher in the same transaction.
 */

import { eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { AccountingModule, AccountRole, Entry } from '#accounting/index.ts';
import type { Ledger } from '#contracts/accounting.ts';
import type { Page } from '#contracts/common.ts';
import {
  type BankAccount,
  BankAccountInput,
  type CashBox,
  CashBoxInput,
  type Cheque,
  ChequeActionInput,
  ChequeQuery,
  OpeningBalancesInput,
  TransferInput,
  type TreasuryDoc,
  TreasuryDocInput,
  TreasuryDocQuery,
} from '#contracts/treasury.ts';
import { containing, type Db, nextNumber, numberOrWords, rows } from '#db/client.ts';
import {
  bankAccounts,
  cashBoxes,
  chequeEvents,
  cheques,
  parties,
  treasuryDocs,
  treasuryItems,
} from '#db/schema.ts';
import { formatJalali, todayIso } from '#iran/jalali.ts';
import { normalizeFa, toEnDigits } from '#iran/text.ts';
import { bankOfIban } from '#iran/validators.ts';
import type { Actor } from '#platform/actor.ts';
import { audit } from '#platform/audit.ts';
import { ensure, notFound, rule } from '#platform/errors.ts';
import { allowedActions, type ChequeState, nextStatus, transitionEntries } from './lib/cheques.ts';

type Party = { id: number; name: string; isCustomer: boolean; isSupplier: boolean; isVisitor: boolean };

/** Which of the party's accounts a receipt credits or a payment debits. */
function partyRole(p: Party, kind: 'receipt' | 'payment'): AccountRole {
  if (kind === 'receipt') return p.isCustomer ? 'receivable' : p.isSupplier ? 'payable' : 'commissionPayable';
  return p.isSupplier ? 'payable' : p.isVisitor && !p.isCustomer ? 'commissionPayable' : 'receivable';
}

const chequeLabel = (c: { serialNo: string; dueDate: string }) =>
  `چک ${c.serialNo} سررسید ${formatJalali(c.dueDate)}`;

export function createTreasury({ db, accounting }: { db: Db; accounting: AccountingModule }) {
  async function partyOf(tx: Db, id: number): Promise<Party> {
    const [p] = await tx
      .select({
        id: parties.id,
        name: parties.name,
        isCustomer: parties.isCustomer,
        isSupplier: parties.isSupplier,
        isVisitor: parties.isVisitor,
      })
      .from(parties)
      .where(eq(parties.id, id));
    if (!p) throw notFound('طرف حساب');
    return p;
  }

  async function activeFund(tx: Db, kind: 'cash' | 'bank', id: number) {
    const table = kind === 'cash' ? cashBoxes : bankAccounts;
    const [f] = await tx
      .select({ name: table.name, isActive: table.isActive })
      .from(table)
      .where(eq(table.id, id));
    ensure(f?.isActive, kind === 'cash' ? 'صندوق انتخاب‌شده فعال نیست' : 'حساب بانکی انتخاب‌شده فعال نیست');
    return f;
  }

  async function chequeRow(tx: Db, id: number) {
    const [c] = await tx.select().from(cheques).where(eq(cheques.id, id)).for('update');
    if (!c) throw notFound('چک');
    return c;
  }

  async function newDoc(
    tx: Db,
    actor: Actor,
    kind: 'receipt' | 'payment' | 'transfer',
    d: {
      date: string;
      partyId?: number | null;
      accountId?: number | null;
      amount: number;
      description: string;
    },
  ) {
    const number = await nextNumber(tx, `treasury:${kind}`);
    const [doc] = await tx
      .insert(treasuryDocs)
      .values({
        number,
        kind,
        date: d.date,
        partyId: d.partyId ?? null,
        accountId: d.accountId ?? null,
        amount: d.amount,
        description: d.description,
        createdBy: actor.userId,
      })
      .returning({ id: treasuryDocs.id });
    return { id: doc!.id, number };
  }

  const balancesOf = async (list: { detailId: number | null }[], role: AccountRole) =>
    accounting.balances(
      list.map((x) => x.detailId!),
      [role],
    );

  const module = {
    // ── Funds ────────────────────────────────────────────────────────────────────────

    async listCashBoxes(): Promise<CashBox[]> {
      const list = await db.select().from(cashBoxes).orderBy(cashBoxes.id);
      const balances = await balancesOf(list, 'cash');
      return list.map((c) => ({ ...c, detailId: c.detailId!, balance: balances.get(c.detailId!) ?? 0 }));
    },

    async createCashBox(actor: Actor | null, input: z.input<typeof CashBoxInput>): Promise<{ id: number }> {
      const c = CashBoxInput.parse(input);
      return db.transaction(async (tx) => {
        const [row] = await tx
          .insert(cashBoxes)
          .values({ ...c, name: normalizeFa(c.name) })
          .returning({ id: cashBoxes.id });
        const detailId = await accounting.ensureDetail(tx, {
          kind: 'cash_box',
          refId: row!.id,
          name: normalizeFa(c.name),
        });
        await tx.update(cashBoxes).set({ detailId }).where(eq(cashBoxes.id, row!.id));
        await audit(tx, actor, 'create', 'cash_box', row!.id, c);
        return row!;
      });
    },

    async updateCashBox(actor: Actor, id: number, input: z.input<typeof CashBoxInput>): Promise<void> {
      const c = CashBoxInput.parse(input);
      await db.transaction(async (tx) => {
        await tx
          .update(cashBoxes)
          .set({ ...c, name: normalizeFa(c.name) })
          .where(eq(cashBoxes.id, id));
        await accounting.ensureDetail(tx, { kind: 'cash_box', refId: id, name: normalizeFa(c.name) });
        await audit(tx, actor, 'update', 'cash_box', id, c);
      });
    },

    /**
     * What a new store starts with: the money in its cash boxes and bank accounts, against the owner's
     * capital in one opening voucher. Said once per fund: one with money already moving through it is
     * refused, so going through the setup again cannot count the money twice.
     */
    async openingBalances(
      actor: Actor,
      input: z.input<typeof OpeningBalancesInput>,
    ): Promise<{ voucherId: number }> {
      const o = OpeningBalancesInput.parse(input);
      return db.transaction(async (tx) => {
        const entries: Entry[] = [];
        for (const f of o.funds) {
          const { name } = await activeFund(tx, f.kind, f.id);
          const table = f.kind === 'cash' ? cashBoxes : bankAccounts;
          const [{ detailId } = { detailId: null }] = await tx
            .select({ detailId: table.detailId })
            .from(table)
            .where(eq(table.id, f.id));
          const [moved] = await rows<{ n: number }>(
            tx,
            sql`select count(*)::int as n from voucher_lines where detail_id = ${detailId}`,
          );
          ensure(
            !moved?.n,
            `«${name}» از قبل گردش دارد؛ موجودی اول دوره فقط برای صندوق یا حساب بدون گردش ثبت می‌شود`,
          );
          entries.push(
            f.kind === 'cash'
              ? { account: 'cash', detail: { kind: 'cash_box', refId: f.id }, amount: f.amount }
              : { account: 'bank', detail: { kind: 'bank', refId: f.id }, amount: f.amount },
          );
        }
        const total = o.funds.reduce((a, f) => a + f.amount, 0);
        const v = await accounting.post(tx, actor, {
          date: o.date ?? todayIso(),
          description: 'موجودی اول دوره صندوق‌ها و حساب‌های بانکی',
          source: 'opening',
          entries: [...entries, { account: 'capital', amount: -total, description: 'آورده اول دوره' }],
        });
        await audit(tx, actor, 'create', 'voucher', v!.id, o);
        return { voucherId: v!.id };
      });
    },

    async listBankAccounts(): Promise<BankAccount[]> {
      const list = await db.select().from(bankAccounts).orderBy(bankAccounts.id);
      const balances = await balancesOf(list, 'bank');
      return list.map((b) => ({ ...b, detailId: b.detailId!, balance: balances.get(b.detailId!) ?? 0 }));
    },

    async createBankAccount(actor: Actor, input: z.input<typeof BankAccountInput>): Promise<{ id: number }> {
      const b = BankAccountInput.parse(input);
      const values = {
        ...b,
        name: normalizeFa(b.name),
        iban: b.iban ? toEnDigits(b.iban).replace(/\s/g, '').toUpperCase() : null,
        cardNo: b.cardNo ? toEnDigits(b.cardNo).replace(/\D/g, '') : null,
        bankName: normalizeFa(b.bankName || (b.iban ? (bankOfIban(b.iban) ?? '') : '')),
      };
      return db.transaction(async (tx) => {
        const [row] = await tx.insert(bankAccounts).values(values).returning({ id: bankAccounts.id });
        const detailId = await accounting.ensureDetail(tx, {
          kind: 'bank',
          refId: row!.id,
          name: values.name,
        });
        await tx.update(bankAccounts).set({ detailId }).where(eq(bankAccounts.id, row!.id));
        await audit(tx, actor, 'create', 'bank_account', row!.id, values);
        return row!;
      });
    },

    async updateBankAccount(
      actor: Actor,
      id: number,
      input: z.input<typeof BankAccountInput>,
    ): Promise<void> {
      const b = BankAccountInput.parse(input);
      await db.transaction(async (tx) => {
        await tx
          .update(bankAccounts)
          .set({
            ...b,
            name: normalizeFa(b.name),
            iban: b.iban ? toEnDigits(b.iban).replace(/\s/g, '').toUpperCase() : null,
            cardNo: b.cardNo ? toEnDigits(b.cardNo).replace(/\D/g, '') : null,
          })
          .where(eq(bankAccounts.id, id));
        await accounting.ensureDetail(tx, { kind: 'bank', refId: id, name: normalizeFa(b.name) });
        await audit(tx, actor, 'update', 'bank_account', id, b);
      });
    },

    /** Cash book or bank book (دفتر صندوق / بانک): the fund's ledger card. */
    async fundBook(
      kind: 'cash' | 'bank',
      id: number,
      q: { fiscalYearId?: number; from?: string; to?: string } = {},
    ): Promise<Ledger> {
      const table = kind === 'cash' ? cashBoxes : bankAccounts;
      const [f] = await db.select({ detailId: table.detailId }).from(table).where(eq(table.id, id));
      if (!f?.detailId) throw notFound(kind === 'cash' ? 'صندوق' : 'حساب بانکی');
      return accounting.ledger({ ...q, detailId: f.detailId, accountId: await accounting.accountId(kind) });
    },

    /** First cash box; created on first run. */
    async ensureDefaults(): Promise<number> {
      const [first] = await db.select({ id: cashBoxes.id }).from(cashBoxes).orderBy(cashBoxes.id).limit(1);
      if (first) return first.id;
      return (await module.createCashBox(null, { name: 'صندوق مرکزی' })).id;
    },

    // ── Receipts and payments ────────────────────────────────────────────────────────

    async createDoc(
      actor: Actor,
      input: z.input<typeof TreasuryDocInput>,
    ): Promise<{ id: number; number: number }> {
      const d = TreasuryDocInput.parse(input);
      const date = d.date ?? todayIso();
      const sign = d.kind === 'receipt' ? 1 : -1;
      return db.transaction(async (tx) => {
        const party = d.partyId ? await partyOf(tx, d.partyId) : null;
        const amount = d.items.reduce(
          (a, i) => a + ('amount' in i ? i.amount : i.method === 'cheque' ? i.cheque.amount : 0),
          0,
        );
        const endorsed = new Map<number, Awaited<ReturnType<typeof chequeRow>>>();
        for (const i of d.items)
          if (i.method === 'endorse') {
            ensure(d.kind === 'payment', 'خرج چک فقط در پرداخت ممکن است');
            ensure(party, 'برای خرج چک طرف حساب را انتخاب کنید');
            const c = await chequeRow(tx, i.chequeId);
            ensure(c.direction === 'received' && c.status === 'in_hand', `چک ${c.serialNo} نزد صندوق نیست`);
            endorsed.set(i.chequeId, c);
          }
        const total = amount + [...endorsed.values()].reduce((a, c) => a + c.amount, 0);
        const doc = await newDoc(tx, actor, d.kind, { ...d, date, amount: total });

        const entries: Entry[] = [];
        for (const item of d.items) {
          if (item.method === 'cash') {
            await activeFund(tx, 'cash', item.cashBoxId);
            entries.push({
              account: 'cash',
              detail: { kind: 'cash_box', refId: item.cashBoxId },
              amount: sign * item.amount,
              description: d.kind === 'receipt' ? 'دریافت نقد' : 'پرداخت نقد',
            });
            await tx.insert(treasuryItems).values({
              docId: doc.id,
              method: 'cash',
              direction: sign > 0 ? 'in' : 'out',
              cashBoxId: item.cashBoxId,
              amount: item.amount,
            });
          } else if (item.method === 'bank') {
            await activeFund(tx, 'bank', item.bankAccountId);
            entries.push({
              account: 'bank',
              detail: { kind: 'bank', refId: item.bankAccountId },
              amount: sign * item.amount,
              description: item.reference ? `پیگیری ${item.reference}` : '',
            });
            await tx.insert(treasuryItems).values({
              docId: doc.id,
              method: 'bank',
              direction: sign > 0 ? 'in' : 'out',
              bankAccountId: item.bankAccountId,
              amount: item.amount,
              reference: item.reference ?? null,
            });
          } else if (item.method === 'cheque') {
            ensure(party, 'چک فقط با طرف حساب ثبت می‌شود');
            if (d.kind === 'payment') {
              ensure(item.bankAccountId, 'حساب بانکی چک پرداختی را انتخاب کنید');
              await activeFund(tx, 'bank', item.bankAccountId);
            }
            const ch = item.cheque;
            const [c] = await tx
              .insert(cheques)
              .values({
                direction: d.kind === 'receipt' ? 'received' : 'issued',
                sayadId: ch.sayadId ?? null,
                serialNo: toEnDigits(ch.serialNo),
                bankName: normalizeFa(ch.bankName),
                dueDate: ch.dueDate,
                amount: ch.amount,
                partyId: party.id,
                bankAccountId: d.kind === 'payment' ? item.bankAccountId! : null,
                status: d.kind === 'receipt' ? 'in_hand' : 'issued',
                drawer: ch.drawer ?? null,
                note: ch.note ?? null,
              })
              .returning({ id: cheques.id });
            await tx.insert(chequeEvents).values({
              chequeId: c!.id,
              date,
              toStatus: d.kind === 'receipt' ? 'in_hand' : 'issued',
              userId: actor.userId,
            });
            entries.push({
              account: d.kind === 'receipt' ? 'notesReceivable' : 'notesPayable',
              detail: { kind: 'party', refId: party.id },
              amount: sign * ch.amount,
              description: chequeLabel(ch),
            });
            await tx.insert(treasuryItems).values({
              docId: doc.id,
              method: 'cheque',
              direction: sign > 0 ? 'in' : 'out',
              chequeId: c!.id,
              amount: ch.amount,
            });
          } else {
            const c = endorsed.get(item.chequeId)!;
            await tx
              .update(cheques)
              .set({ status: 'endorsed', endorsedToId: party!.id })
              .where(eq(cheques.id, c.id));
            await tx.insert(chequeEvents).values({
              chequeId: c.id,
              date,
              fromStatus: 'in_hand',
              toStatus: 'endorsed',
              userId: actor.userId,
              note: `خرج به ${party!.name}`,
            });
            entries.push({
              account: 'notesReceivable',
              detail: { kind: 'party', refId: c.partyId },
              amount: -c.amount,
              description: `خرج ${chequeLabel(c)}`,
            });
            await tx.insert(treasuryItems).values({
              docId: doc.id,
              method: 'endorse',
              direction: 'out',
              chequeId: c.id,
              amount: c.amount,
            });
          }
        }
        entries.push(
          party
            ? {
                account: partyRole(party, d.kind),
                detail: { kind: 'party', refId: party.id },
                amount: -sign * total,
              }
            : { account: d.accountId!, amount: -sign * total },
        );
        const title = d.kind === 'receipt' ? 'دریافت' : 'پرداخت';
        const v = await accounting.post(tx, actor, {
          date,
          description: `${title} شماره ${doc.number}${party ? ` ${d.kind === 'receipt' ? 'از' : 'به'} ${party.name}` : ''}${d.description ? ` - ${d.description}` : ''}`,
          source: d.kind,
          sourceId: doc.id,
          entries,
        });
        await tx
          .update(treasuryDocs)
          .set({ voucherId: v?.id ?? null })
          .where(eq(treasuryDocs.id, doc.id));
        await audit(tx, actor, 'create', d.kind, doc.id, { number: doc.number, amount: total });
        return doc;
      });
    },

    /** Moves money between our cash boxes and bank accounts (e.g. depositing the day's cash). */
    async transfer(
      actor: Actor,
      input: z.input<typeof TransferInput>,
    ): Promise<{ id: number; number: number }> {
      const t = TransferInput.parse(input);
      const date = t.date ?? todayIso();
      const same = t.from.cashBoxId
        ? t.from.cashBoxId === t.to.cashBoxId
        : t.from.bankAccountId === t.to.bankAccountId;
      ensure(!same, 'مبدأ و مقصد انتقال یکی است');
      return db.transaction(async (tx) => {
        const side = async (
          f: { cashBoxId?: number | null; bankAccountId?: number | null },
          amount: number,
        ): Promise<Entry> => {
          if (f.cashBoxId) {
            await activeFund(tx, 'cash', f.cashBoxId);
            return { account: 'cash', detail: { kind: 'cash_box', refId: f.cashBoxId }, amount };
          }
          await activeFund(tx, 'bank', f.bankAccountId!);
          return { account: 'bank', detail: { kind: 'bank', refId: f.bankAccountId! }, amount };
        };
        const doc = await newDoc(tx, actor, 'transfer', {
          date,
          amount: t.amount,
          description: t.description,
        });
        const entries = [await side(t.to, t.amount), await side(t.from, -t.amount)];
        const item = (f: typeof t.from, direction: 'in' | 'out') => ({
          docId: doc.id,
          method: f.cashBoxId ? ('cash' as const) : ('bank' as const),
          direction,
          cashBoxId: f.cashBoxId ?? null,
          bankAccountId: f.bankAccountId ?? null,
          amount: t.amount,
        });
        await tx.insert(treasuryItems).values([item(t.from, 'out'), item(t.to, 'in')]);
        const v = await accounting.post(tx, actor, {
          date,
          description: `انتقال وجه شماره ${doc.number}${t.description ? ` - ${t.description}` : ''}`,
          source: 'transfer',
          sourceId: doc.id,
          entries,
        });
        await tx
          .update(treasuryDocs)
          .set({ voucherId: v?.id ?? null })
          .where(eq(treasuryDocs.id, doc.id));
        await audit(tx, actor, 'create', 'transfer', doc.id, t);
        return doc;
      });
    },

    async listDocs(query: z.input<typeof TreasuryDocQuery> = {}): Promise<Page<Omit<TreasuryDoc, 'items'>>> {
      const q = TreasuryDocQuery.parse(query);
      const where = sql`true
        ${q.kind ? sql`and d.kind = ${q.kind}` : sql``}
        ${q.partyId ? sql`and d.party_id = ${q.partyId}` : sql``}
        ${q.from ? sql`and d.date >= ${q.from}` : sql``}
        ${q.to ? sql`and d.date <= ${q.to}` : sql``}
        and ${numberOrWords(q.q, sql`d.number`, sql`p.search_key`, q.q ? [sql`d.description ilike ${containing(q.q)}`] : [])}`;
      const from = sql`from treasury_docs d left join parties p on p.id = d.party_id left join accounts a on a.id = d.account_id`;
      const [total] = await rows<{ n: number }>(db, sql`select count(*)::int as n ${from} where ${where}`);
      const list = await rows<Omit<TreasuryDoc, 'items'>>(
        db,
        sql`select d.id, d.number, d.kind, d.date, d.party_id as "partyId", p.name as "partyName", d.account_id as "accountId",
              a.name as "accountName", d.amount, d.description, d.voucher_id as "voucherId"
            ${from} where ${where}
            order by d.date desc, d.id desc limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`,
      );
      return { rows: list, total: total?.n ?? 0, page: q.page, pageSize: q.pageSize };
    },

    async getDoc(id: number): Promise<TreasuryDoc> {
      const [d] = await rows<Omit<TreasuryDoc, 'items'>>(
        db,
        sql`select d.id, d.number, d.kind, d.date, d.party_id as "partyId", p.name as "partyName", d.account_id as "accountId",
              a.name as "accountName", d.amount, d.description, d.voucher_id as "voucherId"
            from treasury_docs d left join parties p on p.id = d.party_id left join accounts a on a.id = d.account_id
            where d.id = ${id}`,
      );
      if (!d) throw notFound('سند خزانه');
      const items = await rows<TreasuryDoc['items'][number]>(
        db,
        sql`select i.method,
              coalesce(cb.name, ba.name, 'چک ' || c.serial_no || ' - ' || c.bank_name) as title,
              i.amount, coalesce(i.reference, c.sayad_id) as reference
            from treasury_items i left join cash_boxes cb on cb.id = i.cash_box_id left join bank_accounts ba on ba.id = i.bank_account_id
            left join cheques c on c.id = i.cheque_id
            where i.doc_id = ${id} order by i.id`,
      );
      return { ...d, items };
    },

    // ── Cheques ──────────────────────────────────────────────────────────────────────

    async listCheques(
      query: z.input<typeof ChequeQuery> = {},
    ): Promise<Page<Cheque> & { totalAmount: number }> {
      const q = ChequeQuery.parse(query);
      const where = sql`true
        ${q.direction ? sql`and c.direction = ${q.direction}` : sql``}
        ${q.status ? sql`and c.status = ${q.status}` : sql``}
        ${q.partyId ? sql`and c.party_id = ${q.partyId}` : sql``}
        ${q.from ? sql`and c.due_date >= ${q.from}` : sql``}
        ${q.to ? sql`and c.due_date <= ${q.to}` : sql``}
        ${q.q ? sql`and (c.serial_no = ${toEnDigits(q.q)} or c.sayad_id = ${toEnDigits(q.q)} or p.name ilike ${`%${q.q}%`})` : sql``}`;
      const from = sql`from cheques c join parties p on p.id = c.party_id left join bank_accounts b on b.id = c.bank_account_id`;
      const [total] = await rows<{ n: number; amount: number }>(
        db,
        sql`select count(*)::int as n, coalesce(sum(c.amount), 0) as amount ${from} where ${where}`,
      );
      const list = await rows<Omit<Cheque, 'actions'>>(
        db,
        sql`select c.id, c.direction, c.sayad_id as "sayadId", c.serial_no as "serialNo", c.bank_name as "bankName",
              c.due_date as "dueDate", c.amount, c.party_id as "partyId", p.name as "partyName",
              c.bank_account_id as "bankAccountId", b.name as "bankAccountName", c.status, c.drawer, c.note
            ${from} where ${where}
            order by c.due_date, c.id limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`,
      );
      return {
        rows: list.map((c) => ({ ...c, actions: allowedActions(c) })),
        total: total?.n ?? 0,
        totalAmount: total?.amount ?? 0,
        page: q.page,
        pageSize: q.pageSize,
      };
    },

    async chequeHistory(id: number) {
      return rows<{
        date: string;
        fromStatus: string | null;
        toStatus: string;
        note: string | null;
        userName: string | null;
        voucherId: number | null;
      }>(
        db,
        sql`select e.date, e.from_status as "fromStatus", e.to_status as "toStatus", e.note, u.full_name as "userName", e.voucher_id as "voucherId"
            from cheque_events e left join users u on u.id = e.user_id where e.cheque_id = ${id} order by e.id`,
      );
    },

    /** Deposit, clear, bounce, return or cancel a cheque, with its voucher. */
    async chequeAction(
      actor: Actor,
      id: number,
      input: z.input<typeof ChequeActionInput>,
    ): Promise<{ status: string }> {
      const a = ChequeActionInput.parse(input);
      const date = a.date ?? todayIso();
      return db.transaction(async (tx) => {
        const c = await chequeRow(tx, id);
        const state: ChequeState = {
          ...c,
          direction: c.direction,
          status: c.status as ChequeState['status'],
        };
        const to = nextStatus(state, a.action);
        if (!to) throw rule(`این عملیات برای چک در وضعیت فعلی مجاز نیست`);
        const needsBank =
          c.direction === 'received' &&
          (a.action === 'deposit' || (a.action === 'clear' && c.status === 'in_hand'));
        if (needsBank) {
          ensure(a.bankAccountId, 'حساب بانکی را انتخاب کنید');
          await activeFund(tx, 'bank', a.bankAccountId);
        }
        const entries = transitionEntries(state, a.action, a.bankAccountId ?? null);
        const v = await accounting.post(tx, actor, {
          date,
          description: `${{ deposit: 'واگذاری به بانک', clear: 'وصول', bounce: 'برگشت', return: 'عودت', cancel: 'ابطال' }[a.action]} ${chequeLabel(c)}`,
          source: 'cheque',
          sourceId: c.id,
          entries,
        });
        await tx
          .update(cheques)
          .set({ status: to, ...(needsBank ? { bankAccountId: a.bankAccountId! } : {}) })
          .where(eq(cheques.id, id));
        await tx.insert(chequeEvents).values({
          chequeId: id,
          date,
          fromStatus: c.status,
          toStatus: to,
          voucherId: v?.id ?? null,
          userId: actor.userId,
          note: a.note ?? null,
        });
        await audit(tx, actor, a.action, 'cheque', id);
        return { status: to };
      });
    },
  };
  return module;
}

export type TreasuryModule = ReturnType<typeof createTreasury>;
