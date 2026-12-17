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
  type BankBookLine,
  type BankReconciliation,
  type BankReconciliationState,
  type CashBox,
  CashBoxInput,
  type Cheque,
  ChequeActionInput,
  ChequeQuery,
  OpeningBalancesInput,
  ReconcileInput,
  ReconcileQuery,
  ReconciliationListQuery,
  RecordRecurringInput,
  type RecurringExpense,
  RecurringExpenseInput,
  TransferInput,
  type TreasuryDoc,
  TreasuryDocInput,
  TreasuryDocQuery,
} from '#contracts/treasury.ts';
import { containing, type Db, nextNumber, numberOrWords, rows } from '#db/client.ts';
import {
  accounts,
  bankAccounts,
  bankClearedLines,
  bankReconciliations,
  cashBoxes,
  chequeEvents,
  cheques,
  parties,
  recurringExpenses,
  treasuryDocs,
  treasuryItems,
} from '#db/schema.ts';
import { addJalaliMonths, formatJalali, monthKey, monthLabel, todayIso } from '#iran/jalali.ts';
import { formatMoney } from '#iran/money.ts';
import { normalizeFa, toEnDigits, toFaDigits } from '#iran/text.ts';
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

  /** A receipt or payment inside the caller's transaction (recurring expenses record theirs here). */
  async function docIn(tx: Db, actor: Actor, d: TreasuryDocInput) {
    const date = d.date ?? todayIso();
    const sign = d.kind === 'receipt' ? 1 : -1;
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
        ensure(
          c.direction === 'received' && c.status === 'in_hand',
          `چک ${toFaDigits(c.serialNo)} نزد صندوق نیست`,
        );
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
  }

  /** The expense's account takes a payment without a detail account; its fund is active. */
  async function checkRecurring(tx: Db, r: RecurringExpenseInput) {
    const [a] = await tx
      .select({
        name: accounts.name,
        level: accounts.level,
        isActive: accounts.isActive,
        detailRequired: accounts.detailRequired,
      })
      .from(accounts)
      .where(eq(accounts.id, r.accountId));
    if (!a) throw notFound('حساب هزینه');
    ensure(a.level === 3 && a.isActive, `حساب «${a.name}» حساب معین فعال نیست`);
    ensure(!a.detailRequired, `حساب «${a.name}» بدون حساب تفصیلی سند نمی‌خورد؛ حساب هزینه دیگری انتخاب کنید`);
    await activeFund(tx, r.method, r.method === 'cash' ? r.cashBoxId! : r.bankAccountId!);
  }

  const recurringValues = (r: RecurringExpenseInput) => ({
    name: normalizeFa(r.name),
    accountId: r.accountId,
    amount: r.amount,
    method: r.method,
    cashBoxId: r.method === 'cash' ? r.cashBoxId! : null,
    bankAccountId: r.method === 'bank' ? r.bankAccountId! : null,
    everyMonths: r.everyMonths,
    nextDate: r.nextDate,
    isActive: r.isActive,
    note: r.note || null,
  });

  async function recurringRow(tx: Db, id: number) {
    const [r] = await tx.select().from(recurringExpenses).where(eq(recurringExpenses.id, id)).for('update');
    if (!r) throw notFound('هزینه تکراری');
    ensure(r.isActive, `هزینه «${r.name}» غیرفعال است`);
    return r;
  }

  /** Posted lines (`l`, of voucher `v`) on a bank account's ledger: account «بانک», the bank's detail. */
  const onBank = (accountId: number, detailId: number) =>
    sql`v.status = 'posted' and l.account_id = ${accountId} and l.detail_id = ${detailId}`;
  const LINES = sql`voucher_lines l join vouchers v on v.id = l.voucher_id`;

  async function bankOf(exec: Db, id: number, lock = false) {
    const q = exec
      .select({ id: bankAccounts.id, name: bankAccounts.name, detailId: bankAccounts.detailId })
      .from(bankAccounts)
      .where(eq(bankAccounts.id, id));
    const [b] = lock ? await q.for('update') : await q;
    if (!b?.detailId) throw notFound('حساب بانکی');
    return { ...b, detailId: b.detailId };
  }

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
      return db.transaction((tx) => docIn(tx, actor, d));
    },

    /** Same as createDoc, inside the caller's transaction (a delivered online order is paid this way). */
    async receiveIn(tx: Db, actor: Actor, input: z.input<typeof TreasuryDocInput>) {
      return docIn(tx, actor, TreasuryDocInput.parse(input));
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

    // ── Recurring expenses ──────────────────────────────────────────────────────────

    /** Every recurring expense, the active ones by their next due day. */
    async listRecurring(today = todayIso()): Promise<RecurringExpense[]> {
      return rows<RecurringExpense>(
        db,
        sql`select r.id, r.name, r.account_id as "accountId", a.name as "accountName", r.amount, r.method,
              r.cash_box_id as "cashBoxId", r.bank_account_id as "bankAccountId",
              coalesce(c.name, b.name) as "fundName", r.every_months as "everyMonths", r.next_date as "nextDate",
              r.is_active as "isActive", r.last_doc_id as "lastDocId", d.number as "lastDocNumber", r.note,
              (r.is_active and r.next_date <= ${today}) as due
            from recurring_expenses r join accounts a on a.id = r.account_id
            left join cash_boxes c on c.id = r.cash_box_id left join bank_accounts b on b.id = r.bank_account_id
            left join treasury_docs d on d.id = r.last_doc_id
            order by r.is_active desc, r.next_date, r.id`,
      );
    },

    async createRecurring(
      actor: Actor,
      input: z.input<typeof RecurringExpenseInput>,
    ): Promise<{ id: number }> {
      const r = RecurringExpenseInput.parse(input);
      return db.transaction(async (tx) => {
        await checkRecurring(tx, r);
        const [row] = await tx
          .insert(recurringExpenses)
          .values({ ...recurringValues(r), createdBy: actor.userId })
          .returning({ id: recurringExpenses.id });
        await audit(tx, actor, 'create', 'recurring_expense', row!.id, r);
        return row!;
      });
    },

    async updateRecurring(
      actor: Actor,
      id: number,
      input: z.input<typeof RecurringExpenseInput>,
    ): Promise<void> {
      const r = RecurringExpenseInput.parse(input);
      await db.transaction(async (tx) => {
        const [row] = await tx
          .select({ id: recurringExpenses.id })
          .from(recurringExpenses)
          .where(eq(recurringExpenses.id, id))
          .for('update');
        if (!row) throw notFound('هزینه تکراری');
        await checkRecurring(tx, r);
        await tx.update(recurringExpenses).set(recurringValues(r)).where(eq(recurringExpenses.id, id));
        await audit(tx, actor, 'update', 'recurring_expense', id, r);
      });
    },

    /** The template only; payments already made stay. */
    async deleteRecurring(actor: Actor, id: number): Promise<void> {
      await db.transaction(async (tx) => {
        const [row] = await tx
          .delete(recurringExpenses)
          .where(eq(recurringExpenses.id, id))
          .returning({ name: recurringExpenses.name });
        if (!row) throw notFound('هزینه تکراری');
        await audit(tx, actor, 'delete', 'recurring_expense', id, row);
      });
    },

    /**
     * Pays the period that is due: a payment from its fund to its account (this period's amount when
     * a bill varies), then the due day moves on by its period, kept on the same day of the month.
     */
    async recordRecurring(
      actor: Actor,
      id: number,
      input: z.input<typeof RecordRecurringInput> = {},
    ): Promise<{ docId: number; number: number; nextDate: string }> {
      const { date, amount } = RecordRecurringInput.parse(input);
      return db.transaction(async (tx) => {
        const r = await recurringRow(tx, id);
        const paid = amount ?? r.amount;
        const doc = await docIn(
          tx,
          actor,
          TreasuryDocInput.parse({
            kind: 'payment',
            date: date ?? todayIso(),
            accountId: r.accountId,
            description: `${r.name} - ${monthLabel(monthKey(r.nextDate))}`,
            items: [
              r.method === 'cash'
                ? { method: 'cash', cashBoxId: r.cashBoxId, amount: paid }
                : { method: 'bank', bankAccountId: r.bankAccountId, amount: paid },
            ],
          }),
        );
        const nextDate = addJalaliMonths(r.nextDate, r.everyMonths);
        await tx
          .update(recurringExpenses)
          .set({ nextDate, lastDocId: doc.id })
          .where(eq(recurringExpenses.id, id));
        await audit(tx, actor, 'record', 'recurring_expense', id, {
          docId: doc.id,
          amount: paid,
          period: r.nextDate,
        });
        return { docId: doc.id, number: doc.number, nextDate };
      });
    },

    /** This period is not paid here (waived, or paid some other way): only the due day moves on. */
    async skipRecurring(actor: Actor, id: number): Promise<{ nextDate: string }> {
      return db.transaction(async (tx) => {
        const r = await recurringRow(tx, id);
        const nextDate = addJalaliMonths(r.nextDate, r.everyMonths);
        await tx.update(recurringExpenses).set({ nextDate }).where(eq(recurringExpenses.id, id));
        await audit(tx, actor, 'skip', 'recurring_expense', id, { period: r.nextDate });
        return { nextDate };
      });
    },

    // ── Bank reconciliation ─────────────────────────────────────────────────────────

    /** Where a bank account stands against its statements: book balance, agreed balance, open lines. */
    async reconciliationState(query: z.input<typeof ReconcileQuery>): Promise<BankReconciliationState> {
      const q = ReconcileQuery.parse(query);
      const date = q.date ?? todayIso();
      const bank = await bankOf(db, q.bankAccountId);
      const accountId = await accounting.accountId('bank');
      const [sums] = await rows<{ book: number; cleared: number }>(
        db,
        sql`select coalesce(sum(l.debit - l.credit) filter (where v.date <= ${date}), 0)::bigint as book,
              coalesce(sum(l.debit - l.credit) filter (where c.voucher_line_id is not null), 0)::bigint as cleared
            from ${LINES} left join bank_cleared_lines c on c.voucher_line_id = l.id
            where ${onBank(accountId, bank.detailId)}`,
      );
      const open = await rows<BankBookLine>(
        db,
        sql`select l.id, v.date, v.id as "voucherId", v.number as "voucherNumber",
              coalesce(nullif(l.description, ''), v.description) as description, l.debit - l.credit as amount
            from ${LINES} where ${onBank(accountId, bank.detailId)} and v.date <= ${date}
              and not exists (select 1 from bank_cleared_lines c where c.voucher_line_id = l.id)
            order by v.date, v.number, l.id limit 5000`,
      );
      const [last] = await rows<NonNullable<BankReconciliationState['last']>>(
        db,
        sql`select id, statement_date as "statementDate", statement_balance as "statementBalance"
            from bank_reconciliations where bank_account_id = ${bank.id}
            order by statement_date desc, id desc limit 1`,
      );
      return {
        bankAccountId: bank.id,
        bankAccountName: bank.name,
        date,
        bookBalance: sums?.book ?? 0,
        clearedBalance: sums?.cleared ?? 0,
        open,
        last: last ?? null,
      };
    },

    /**
     * Saves a statement: what earlier statements showed plus the lines ticked now must come to the
     * statement's balance, to the Rial. Each book line is shown by one statement only.
     */
    async reconcile(actor: Actor, input: z.input<typeof ReconcileInput>): Promise<{ id: number }> {
      const r = ReconcileInput.parse(input);
      const accountId = await accounting.accountId('bank');
      return db.transaction(async (tx) => {
        const bank = await bankOf(tx, r.bankAccountId, true);
        const [last] = await rows<{ statementDate: string }>(
          tx,
          sql`select statement_date as "statementDate" from bank_reconciliations
              where bank_account_id = ${bank.id} order by statement_date desc limit 1`,
        );
        ensure(
          !last || r.statementDate >= last.statementDate,
          `تاریخ صورت‌حساب پیش از آخرین مغایرت‌گیری این حساب (${last ? formatJalali(last.statementDate) : ''}) است`,
        );
        const ids = [...new Set(r.lineIds)];
        const lines = ids.length
          ? await rows<{ id: number; amount: number; date: string; cleared: boolean }>(
              tx,
              sql`select l.id, l.debit - l.credit as amount, v.date,
                    exists (select 1 from bank_cleared_lines c where c.voucher_line_id = l.id) as cleared
                  from ${LINES} where ${onBank(accountId, bank.detailId)} and l.id in ${ids}`,
            )
          : [];
        ensure(lines.length === ids.length, 'ردیفی انتخاب شده که در دفتر این حساب بانکی نیست');
        ensure(
          lines.every((l) => !l.cleared),
          'ردیفی انتخاب شده که در مغایرت‌گیری دیگری آمده است؛ صفحه را تازه کنید',
        );
        ensure(
          lines.every((l) => l.date <= r.statementDate),
          'ردیفی انتخاب شده که تاریخش پس از تاریخ صورت‌حساب است',
        );
        const [before] = await rows<{ cleared: number }>(
          tx,
          sql`select coalesce(sum(l.debit - l.credit), 0)::bigint as cleared
              from ${LINES} join bank_cleared_lines c on c.voucher_line_id = l.id
              where ${onBank(accountId, bank.detailId)}`,
        );
        const agreed = (before?.cleared ?? 0) + lines.reduce((a, l) => a + l.amount, 0);
        const diff = r.statementBalance - agreed;
        if (diff !== 0)
          throw rule(
            `مانده صورت‌حساب با ردیف‌های علامت‌خورده نمی‌خواند؛ اختلاف ${formatMoney(Math.abs(diff))} است`,
          );
        const [row] = await tx
          .insert(bankReconciliations)
          .values({
            bankAccountId: bank.id,
            statementDate: r.statementDate,
            statementBalance: r.statementBalance,
            note: r.note || null,
            createdBy: actor.userId,
          })
          .returning({ id: bankReconciliations.id });
        if (ids.length)
          await tx
            .insert(bankClearedLines)
            .values(ids.map((voucherLineId) => ({ voucherLineId, reconciliationId: row!.id })));
        await audit(tx, actor, 'reconcile', 'bank_account', bank.id, {
          reconciliationId: row!.id,
          statementDate: r.statementDate,
          statementBalance: r.statementBalance,
          lines: ids.length,
        });
        return row!;
      });
    },

    /** Earlier statements of a bank account (or all), newest first. */
    async listReconciliations(
      query: z.input<typeof ReconciliationListQuery> = {},
    ): Promise<BankReconciliation[]> {
      const { bankAccountId } = ReconciliationListQuery.parse(query);
      return rows<BankReconciliation>(
        db,
        sql`select r.id, r.bank_account_id as "bankAccountId", b.name as "bankAccountName",
              r.statement_date as "statementDate", r.statement_balance as "statementBalance",
              (select count(*)::int from bank_cleared_lines c where c.reconciliation_id = r.id) as "lineCount",
              r.note, u.full_name as "createdByName", r.created_at as "createdAt"
            from bank_reconciliations r join bank_accounts b on b.id = r.bank_account_id
            left join users u on u.id = r.created_by
            ${bankAccountId ? sql`where r.bank_account_id = ${bankAccountId}` : sql``}
            order by r.statement_date desc, r.id desc limit 200`,
      );
    },

    /** Takes back the latest statement of its account (entered wrong); its lines are open again. */
    async undoReconciliation(actor: Actor, id: number): Promise<void> {
      await db.transaction(async (tx) => {
        const [r] = await tx.select().from(bankReconciliations).where(eq(bankReconciliations.id, id));
        if (!r) throw notFound('مغایرت‌گیری');
        await bankOf(tx, r.bankAccountId, true);
        const [latest] = await rows<{ id: number }>(
          tx,
          sql`select id from bank_reconciliations where bank_account_id = ${r.bankAccountId}
              order by statement_date desc, id desc limit 1`,
        );
        ensure(latest?.id === id, 'فقط آخرین مغایرت‌گیری هر حساب برگشت‌پذیر است');
        await tx.delete(bankReconciliations).where(eq(bankReconciliations.id, id));
        await audit(tx, actor, 'undo_reconcile', 'bank_account', r.bankAccountId, {
          reconciliationId: id,
          statementDate: r.statementDate,
        });
      });
    },
  };
  return module;
}

export type TreasuryModule = ReturnType<typeof createTreasury>;
