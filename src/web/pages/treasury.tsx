// Cash boxes and bank accounts, receipts and payments (cash, bank transfer, Sayad cheques, endorsing a
// customer's cheque), transfers between funds, and the cheque register with its state machine.

import { ArrowLeftRight, BookOpen, FilePlus2, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { Ledger } from '#contracts/accounting.ts';
import type { Page } from '#contracts/common.ts';
import {
  type BankAccount,
  type CashBox,
  CHEQUE_STATUS,
  type Cheque,
  type ChequeAction,
  type TreasuryDoc,
} from '#contracts/treasury.ts';
import { todayIso } from '#iran/jalali.ts';
import { bankOfCard, bankOfIban } from '#iran/validators.ts';
import { amountToWords } from '#iran/words.ts';
import {
  Amount,
  Badge,
  Button,
  Card,
  type Column,
  DataTable,
  DateInput,
  DateRange,
  DescriptionList,
  Dialog,
  Field,
  fa,
  IconButton,
  JDate,
  MoneyInput,
  PageHeader,
  Pagination,
  type PickerOption,
  SearchBox,
  Select,
  Tabs,
  TextInput,
  type Tone,
} from '#ui/index.ts';
import { EntityDialog } from '../components/crud.tsx';
import { BackLink, FormSection, PrintButton, Toolbar } from '../components/page.tsx';
import { AccountPicker, FundSelect, PartyPicker } from '../components/pickers.tsx';
import { api } from '../lib/api.ts';
import { useAction, useApi, useListState } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';

export function FundsPage() {
  const { can } = useSession();
  const [tab, setTab] = useState<'cash' | 'bank'>('cash');
  const cash = useApi<CashBox[]>('/cash-boxes');
  const banks = useApi<BankAccount[]>('/bank-accounts');
  const [editing, setEditing] = useState<{ kind: 'cash' | 'bank'; row: CashBox | BankAccount | null } | null>(
    null,
  );
  const [book, setBook] = useState<{ kind: 'cash' | 'bank'; id: number; name: string } | null>(null);
  const [transfer, setTransfer] = useState(false);
  const bookButton = (kind: 'cash' | 'bank', r: { id: number; name: string }) => (
    <Button
      size="sm"
      variant="ghost"
      icon={<BookOpen className="size-3.5" />}
      onClick={() => setBook({ kind, id: r.id, name: r.name })}
    >
      گردش
    </Button>
  );
  const editButton = (kind: 'cash' | 'bank', r: CashBox | BankAccount) =>
    can('treasury.write') && (
      <Button size="sm" variant="ghost" onClick={() => setEditing({ kind, row: r })}>
        ویرایش
      </Button>
    );
  return (
    <>
      <PageHeader
        title="صندوق‌ها و حساب‌های بانکی"
        actions={
          can('treasury.write') && (
            <>
              <Button
                variant="secondary"
                icon={<ArrowLeftRight className="size-4" />}
                onClick={() => setTransfer(true)}
              >
                انتقال وجه
              </Button>
              <Button
                icon={<Plus className="size-4.5" />}
                onClick={() => setEditing({ kind: tab, row: null })}
              >
                {tab === 'cash' ? 'صندوق جدید' : 'حساب بانکی جدید'}
              </Button>
            </>
          )
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'cash', label: 'صندوق‌ها' },
          { value: 'bank', label: 'حساب‌های بانکی' },
        ]}
      />
      <Card padded={false}>
        {tab === 'cash' ? (
          <DataTable
            rows={cash.data}
            rowKey={(r) => r.id}
            columns={[
              {
                key: 'n',
                header: 'صندوق',
                cell: (r) => <span className={r.isActive ? 'font-medium' : 'text-ink-3'}>{r.name}</span>,
              },
              { key: 'b', header: 'موجودی', align: 'end', cell: (r) => <Amount rial={r.balance} /> },
              {
                key: 'a',
                header: '',
                align: 'end',
                cell: (r) => (
                  <span className="flex justify-end gap-1">
                    {bookButton('cash', r)}
                    {editButton('cash', r)}
                  </span>
                ),
              },
            ]}
          />
        ) : (
          <DataTable
            rows={banks.data}
            rowKey={(r) => r.id}
            columns={[
              {
                key: 'n',
                header: 'عنوان',
                cell: (r) => <span className={r.isActive ? 'font-medium' : 'text-ink-3'}>{r.name}</span>,
              },
              { key: 'bank', header: 'بانک', cell: (r) => r.bankName },
              {
                key: 'iban',
                header: 'شبا',
                cell: (r) => (
                  <span className="num text-xs" dir="ltr">
                    {r.iban ?? '—'}
                  </span>
                ),
              },
              { key: 'b', header: 'مانده', align: 'end', cell: (r) => <Amount rial={r.balance} /> },
              {
                key: 'a',
                header: '',
                align: 'end',
                cell: (r) => (
                  <span className="flex justify-end gap-1">
                    {bookButton('bank', r)}
                    {editButton('bank', r)}
                  </span>
                ),
              },
            ]}
          />
        )}
      </Card>
      {editing && (
        <EntityDialog
          open
          onClose={() => setEditing(null)}
          editing={!!editing.row}
          title={editing.kind === 'cash' ? 'صندوق' : 'حساب بانکی'}
          initial={
            editing.row ??
            (editing.kind === 'cash'
              ? { name: '', isActive: true }
              : { name: '', bankName: '', accountNo: '', iban: '', cardNo: '', isActive: true })
          }
          derive={(v, changed) => {
            if (v.bankName || (changed !== 'iban' && changed !== 'cardNo')) return v;
            const bank =
              changed === 'iban' ? bankOfIban(String(v.iban ?? '')) : bankOfCard(String(v.cardNo ?? ''));
            return bank ? { ...v, bankName: bank } : v;
          }}
          fields={
            editing.kind === 'cash'
              ? [
                  { name: 'name', label: 'نام صندوق', required: true },
                  { name: 'isActive', label: 'فعال', type: 'checkbox' },
                ]
              : [
                  { name: 'name', label: 'عنوان حساب', required: true, hint: 'مثلاً «ملت جاری فروشگاه»' },
                  {
                    name: 'bankName',
                    label: 'نام بانک',
                    required: true,
                    hint: 'با وارد کردن شبا یا شماره کارت خودکار پر می‌شود',
                  },
                  { name: 'accountNo', label: 'شماره حساب', type: 'ltr' },
                  { name: 'iban', label: 'شماره شبا', type: 'ltr', hint: 'IR و ۲۴ رقم' },
                  { name: 'cardNo', label: 'شماره کارت', type: 'ltr' },
                  { name: 'isActive', label: 'فعال', type: 'checkbox' },
                ]
          }
          submit={(v) => {
            const path = editing.kind === 'cash' ? '/cash-boxes' : '/bank-accounts';
            return editing.row ? api.put(`${path}/${editing.row.id}`, v) : api.post(path, v);
          }}
        />
      )}
      {book && <FundBook {...book} onClose={() => setBook(null)} />}
      {transfer && <TransferDialog onClose={() => setTransfer(false)} />}
    </>
  );
}

function FundBook({
  kind,
  id,
  name,
  onClose,
}: {
  kind: 'cash' | 'bank';
  id: number;
  name: string;
  onClose: () => void;
}) {
  const [range, setRange] = useState<{ from: string | null; to: string | null }>({ from: null, to: null });
  const data = useApi<Ledger>(`/${kind === 'cash' ? 'cash-boxes' : 'bank-accounts'}/${id}/book`, range);
  const l = data.data;
  return (
    <Dialog open onClose={onClose} size="xl" title={`گردش ${name}`}>
      <div className="mb-3 flex items-center justify-between">
        <DateRange from={range.from} to={range.to} onChange={setRange} />
        {l && (
          <span className="text-sm text-ink-2">
            مانده ابتدای دوره: <Amount rial={l.opening} />
          </span>
        )}
      </div>
      <DataTable
        rows={l?.rows}
        rowKey={(_, i) => i}
        loading={data.isFetching}
        dense
        columns={[
          { key: 'd', header: 'تاریخ', cell: (r) => <JDate iso={r.date} /> },
          {
            key: 'v',
            header: 'سند',
            cell: (r) => (
              <Link className="num text-primary" to={`/vouchers/${r.voucherId}`}>
                {fa(r.voucherNumber)}
              </Link>
            ),
          },
          { key: 's', header: 'شرح', cell: (r) => r.description },
          {
            key: 'dr',
            header: 'ورود',
            align: 'end',
            cell: (r) => (r.debit ? <Amount rial={r.debit} /> : ''),
          },
          {
            key: 'cr',
            header: 'خروج',
            align: 'end',
            cell: (r) => (r.credit ? <Amount rial={r.credit} /> : ''),
          },
          { key: 'b', header: 'مانده', align: 'end', cell: (r) => <Amount rial={r.balance} /> },
        ]}
      />
    </Dialog>
  );
}

function TransferDialog({ onClose }: { onClose: () => void }) {
  const [from, setFrom] = useState<{ kind: 'cash' | 'bank'; id: number | null }>({ kind: 'cash', id: null });
  const [to, setTo] = useState<{ kind: 'cash' | 'bank'; id: number | null }>({ kind: 'bank', id: null });
  const [amount, setAmount] = useState<number | null>(null);
  const [description, setDescription] = useState('');
  const fund = (f: typeof from) => (f.kind === 'cash' ? { cashBoxId: f.id } : { bankAccountId: f.id });
  const save = useAction(
    () => api.post('/transfers', { from: fund(from), to: fund(to), amount, description, date: todayIso() }),
    { success: 'انتقال ثبت شد', onSuccess: onClose },
  );
  const side = (label: string, v: typeof from, set: (x: typeof from) => void) => (
    <Field label={label}>
      {() => (
        <div className="flex gap-2">
          <Select
            className="w-28"
            value={v.kind}
            onChange={(e) => set({ kind: e.target.value as 'cash' | 'bank', id: null })}
          >
            <option value="cash">صندوق</option>
            <option value="bank">بانک</option>
          </Select>
          <FundSelect kind={v.kind} value={v.id} onChange={(id) => set({ ...v, id })} />
        </div>
      )}
    </Field>
  );
  return (
    <Dialog
      open
      onClose={onClose}
      title="انتقال وجه"
      footer={
        <Button loading={save.isPending} onClick={() => save.mutate(undefined)}>
          ثبت انتقال
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {side('از', from, setFrom)}
        {side('به', to, setTo)}
        <Field label="مبلغ">{(id) => <MoneyInput id={id} words value={amount} onChange={setAmount} />}</Field>
        <Field label="شرح">
          {(id) => <TextInput id={id} value={description} onChange={(e) => setDescription(e.target.value)} />}
        </Field>
      </div>
    </Dialog>
  );
}

type DocRow = Omit<TreasuryDoc, 'items'>;
const KIND_LABEL = { receipt: 'دریافت', payment: 'پرداخت', transfer: 'انتقال' } as const;

export function TreasuryPage() {
  const nav = useNavigate();
  const { can } = useSession();
  const s = useListState({ kind: '', from: null as string | null, to: null as string | null });
  const list = useApi<Page<DocRow>>('/treasury-docs', s.query);
  return (
    <>
      <PageHeader
        title="دریافت و پرداخت"
        actions={
          can('treasury.write') && (
            <>
              <Button
                variant="secondary"
                icon={<FilePlus2 className="size-4.5" />}
                onClick={() => nav('/treasury/new?kind=payment')}
              >
                پرداخت جدید
              </Button>
              <Button
                icon={<FilePlus2 className="size-4.5" />}
                onClick={() => nav('/treasury/new?kind=receipt')}
              >
                دریافت جدید
              </Button>
            </>
          )
        }
      />
      <Card padded={false}>
        <Toolbar>
          <SearchBox
            className="w-full sm:w-64"
            value={s.q}
            onChange={s.setQ}
            placeholder="شماره، شخص یا شرح…"
          />
          <Select
            className="w-auto"
            value={s.filters.kind}
            onChange={(e) => s.setFilter('kind', e.target.value)}
          >
            <option value="">همه</option>
            <option value="receipt">دریافت</option>
            <option value="payment">پرداخت</option>
            <option value="transfer">انتقال</option>
          </Select>
          <DateRange
            from={s.filters.from}
            to={s.filters.to}
            onChange={(r) => {
              s.setFilter('from', r.from);
              s.setFilter('to', r.to);
            }}
          />
        </Toolbar>
        <DataTable
          rows={list.data?.rows}
          rowKey={(r) => r.id}
          loading={list.isFetching}
          onRowClick={(r) => nav(`/treasury/${r.id}`)}
          columns={[
            {
              key: 'n',
              header: 'شماره',
              cell: (r) => <span className="num font-medium">{fa(r.number)}</span>,
            },
            { key: 'd', header: 'تاریخ', cell: (r) => <JDate iso={r.date} /> },
            {
              key: 'k',
              header: 'نوع',
              cell: (r) => (
                <Badge tone={r.kind === 'receipt' ? 'good' : r.kind === 'payment' ? 'warn' : 'neutral'}>
                  {KIND_LABEL[r.kind]}
                </Badge>
              ),
            },
            { key: 'p', header: 'طرف حساب', cell: (r) => r.partyName ?? r.accountName ?? '—' },
            { key: 's', header: 'شرح', cell: (r) => <span className="text-ink-2">{r.description}</span> },
            { key: 'a', header: 'مبلغ', align: 'end', cell: (r) => <Amount rial={r.amount} /> },
          ]}
        />
        {list.data && <Pagination page={s.page} pageSize={50} total={list.data.total} onPage={s.setPage} />}
      </Card>
    </>
  );
}

export function TreasuryDocPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  if (id === 'new')
    return (
      <TreasuryForm
        key={params.get('kind')}
        kind={params.get('kind') === 'payment' ? 'payment' : 'receipt'}
      />
    );
  return <TreasuryDocView id={Number(id)} />;
}

function TreasuryDocView({ id }: { id: number }) {
  const d = useApi<TreasuryDoc>(`/treasury-docs/${id}`).data;
  if (!d) return <div className="py-20 text-center text-ink-3">در حال بارگذاری…</div>;
  return (
    <>
      <PageHeader
        back={<BackLink to="/treasury">دریافت و پرداخت</BackLink>}
        title={`${KIND_LABEL[d.kind]} شماره ${fa(d.number)}`}
        actions={d.voucherId && <PrintButton href={`/print/voucher/${d.voucherId}`}>چاپ سند</PrintButton>}
      />
      <Card className="mb-4">
        <DescriptionList
          columns={4}
          items={[
            { label: 'تاریخ', value: <JDate iso={d.date} /> },
            {
              label: 'طرف حساب',
              value: d.partyId ? (
                <Link className="text-primary" to={`/parties/${d.partyId}`}>
                  {d.partyName}
                </Link>
              ) : (
                d.accountName
              ),
            },
            { label: 'مبلغ', value: <Amount rial={d.amount} label /> },
            {
              label: 'سند حسابداری',
              value: d.voucherId ? (
                <Link className="text-primary" to={`/vouchers/${d.voucherId}`}>
                  مشاهده
                </Link>
              ) : (
                '—'
              ),
            },
            { label: 'شرح', value: d.description || null },
          ]}
        />
        <p className="mt-3 text-xs text-ink-3">{amountToWords(d.amount)}</p>
      </Card>
      <Card padded={false}>
        <DataTable
          rows={d.items}
          rowKey={(_, i) => i}
          columns={[
            { key: 'm', header: 'روش', cell: (i) => i.title },
            {
              key: 'r',
              header: 'مرجع',
              cell: (i) => <span className="num">{i.reference ? fa(i.reference) : '—'}</span>,
            },
            { key: 'a', header: 'مبلغ', align: 'end', cell: (i) => <Amount rial={i.amount} /> },
          ]}
        />
      </Card>
    </>
  );
}

type Item =
  | { key: number; method: 'cash'; cashBoxId: number | null; amount: number | null }
  | { key: number; method: 'bank'; bankAccountId: number | null; amount: number | null; reference: string }
  | {
      key: number;
      method: 'cheque';
      bankAccountId: number | null;
      sayadId: string;
      serialNo: string;
      bankName: string;
      dueDate: string | null;
      amount: number | null;
      drawer: string;
    }
  | { key: number; method: 'endorse'; chequeId: number | null; amount: number | null };

let itemSeq = 0;
const blankItem = (method: Item['method']): Item =>
  method === 'cash'
    ? { key: ++itemSeq, method, cashBoxId: null, amount: null }
    : method === 'bank'
      ? { key: ++itemSeq, method, bankAccountId: null, amount: null, reference: '' }
      : method === 'cheque'
        ? {
            key: ++itemSeq,
            method,
            bankAccountId: null,
            sayadId: '',
            serialNo: '',
            bankName: '',
            dueDate: null,
            amount: null,
            drawer: '',
          }
        : { key: ++itemSeq, method, chequeId: null, amount: null };

const toInput = (i: Item) =>
  i.method === 'cash'
    ? { method: 'cash', cashBoxId: i.cashBoxId, amount: i.amount }
    : i.method === 'bank'
      ? {
          method: 'bank',
          bankAccountId: i.bankAccountId,
          amount: i.amount,
          reference: i.reference || undefined,
        }
      : i.method === 'cheque'
        ? {
            method: 'cheque',
            bankAccountId: i.bankAccountId,
            cheque: {
              sayadId: i.sayadId || null,
              serialNo: i.serialNo,
              bankName: i.bankName,
              dueDate: i.dueDate,
              amount: i.amount,
              drawer: i.drawer || null,
            },
          }
        : { method: 'endorse', chequeId: i.chequeId };

function TreasuryForm({ kind }: { kind: 'receipt' | 'payment' }) {
  const nav = useNavigate();
  const [target, setTarget] = useState<'party' | 'account'>('party');
  const [role, setRole] = useState<'customer' | 'supplier' | 'visitor'>(
    kind === 'receipt' ? 'customer' : 'supplier',
  );
  const [party, setParty] = useState<PickerOption | null>(null);
  const [accountId, setAccountId] = useState<number | null>(null);
  const [date, setDate] = useState<string | null>(todayIso());
  const [description, setDescription] = useState('');
  const [items, setItems] = useState<Item[]>([blankItem('cash')]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const inHand =
    useApi<Page<Cheque>>(kind === 'payment' ? '/cheques' : null, {
      direction: 'received',
      status: 'in_hand',
      pageSize: 200,
    }).data?.rows ?? [];
  const update = (key: number, patch: Partial<Item>) =>
    setItems(items.map((i) => (i.key === key ? ({ ...i, ...patch } as Item) : i)));
  const amountOf = (i: Item) =>
    i.method === 'endorse' ? (inHand.find((c) => c.id === i.chequeId)?.amount ?? 0) : (i.amount ?? 0);
  const total = items.reduce((a, i) => a + amountOf(i), 0);
  const save = useAction(
    () =>
      api.post<{ id: number }>('/treasury-docs', {
        kind,
        date,
        description,
        partyId: target === 'party' ? party?.id : undefined,
        accountId: target === 'account' ? accountId : undefined,
        items: items.map(toInput),
      }),
    {
      success: `${kind === 'receipt' ? 'دریافت' : 'پرداخت'} ثبت شد`,
      onSuccess: (r) => nav(`/treasury/${r.id}`, { replace: true }),
      onError: (e) => setErrors(e.fields),
    },
  );
  const methods: { value: Item['method']; label: string }[] = [
    { value: 'cash', label: 'نقد (صندوق)' },
    { value: 'bank', label: 'واریز / انتقال بانکی' },
    { value: 'cheque', label: kind === 'receipt' ? 'چک دریافتی' : 'صدور چک' },
    ...(kind === 'payment' ? [{ value: 'endorse' as const, label: 'خرج چک مشتری' }] : []),
  ];
  return (
    <>
      <PageHeader
        back={<BackLink to="/treasury">دریافت و پرداخت</BackLink>}
        title={kind === 'receipt' ? 'دریافت وجه' : 'پرداخت وجه'}
      />
      <div className="flex flex-col gap-4">
        <FormSection title="طرف حساب">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <Field label="نوع طرف حساب">
              {(id) => (
                <Select id={id} value={target} onChange={(e) => setTarget(e.target.value as typeof target)}>
                  <option value="party">شخص</option>
                  <option value="account">حساب (هزینه، درآمد…)</option>
                </Select>
              )}
            </Field>
            {target === 'party' ? (
              <>
                <Field label="نقش">
                  {(id) => (
                    <Select id={id} value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
                      <option value="customer">مشتری</option>
                      <option value="supplier">تأمین‌کننده</option>
                      <option value="visitor">ویزیتور</option>
                    </Select>
                  )}
                </Field>
                <Field label="شخص" required error={errors.partyId ?? errors['']}>
                  {() => <PartyPicker partyRole={role} value={party} onPick={setParty} autoFocus />}
                </Field>
              </>
            ) : (
              <Field label="حساب" required error={errors.accountId ?? errors['']} className="md:col-span-2">
                {(id) => (
                  <AccountPicker id={id} value={accountId} onPick={(a) => setAccountId(a?.id ?? null)} />
                )}
              </Field>
            )}
            <Field label="تاریخ">{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field>
            <Field label="شرح" className="md:col-span-4">
              {(id) => (
                <TextInput id={id} value={description} onChange={(e) => setDescription(e.target.value)} />
              )}
            </Field>
          </div>
        </FormSection>
        <FormSection
          title="اقلام"
          actions={
            <Select
              className="w-auto"
              value=""
              onChange={(e) =>
                e.target.value && setItems([...items, blankItem(e.target.value as Item['method'])])
              }
            >
              <option value="">+ افزودن ردیف…</option>
              {methods.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          }
        >
          <div className="flex flex-col gap-3">
            {items.map((i, n) => (
              <div
                key={i.key}
                className="grid grid-cols-1 items-end gap-3 rounded-lg border border-line p-3 md:grid-cols-6"
              >
                <Field label="روش">
                  {(id) => (
                    <Select
                      id={id}
                      value={i.method}
                      onChange={(e) =>
                        setItems(
                          items.map((x) =>
                            x.key === i.key
                              ? { ...blankItem(e.target.value as Item['method']), key: i.key }
                              : x,
                          ),
                        )
                      }
                    >
                      {methods.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                {i.method === 'cash' && (
                  <Field label="صندوق" error={errors[`items.${n}.cashBoxId`]}>
                    {(id) => (
                      <FundSelect
                        id={id}
                        kind="cash"
                        value={i.cashBoxId}
                        onChange={(v) => update(i.key, { cashBoxId: v })}
                      />
                    )}
                  </Field>
                )}
                {i.method === 'bank' && (
                  <>
                    <Field label="حساب بانکی" error={errors[`items.${n}.bankAccountId`]}>
                      {(id) => (
                        <FundSelect
                          id={id}
                          kind="bank"
                          value={i.bankAccountId}
                          onChange={(v) => update(i.key, { bankAccountId: v })}
                        />
                      )}
                    </Field>
                    <Field label="شماره پیگیری">
                      {(id) => (
                        <TextInput
                          id={id}
                          dir="ltr"
                          value={i.reference}
                          onChange={(e) => update(i.key, { reference: e.target.value })}
                        />
                      )}
                    </Field>
                  </>
                )}
                {i.method === 'cheque' && (
                  <>
                    <Field label="شناسه صیادی (۱۶ رقم)" error={errors[`items.${n}.cheque.sayadId`]}>
                      {(id) => (
                        <TextInput
                          id={id}
                          dir="ltr"
                          maxLength={16}
                          value={i.sayadId}
                          onChange={(e) => update(i.key, { sayadId: e.target.value.replace(/\D/g, '') })}
                        />
                      )}
                    </Field>
                    <Field label="سریال" error={errors[`items.${n}.cheque.serialNo`]}>
                      {(id) => (
                        <TextInput
                          id={id}
                          dir="ltr"
                          value={i.serialNo}
                          onChange={(e) => update(i.key, { serialNo: e.target.value })}
                        />
                      )}
                    </Field>
                    <Field label="بانک" error={errors[`items.${n}.cheque.bankName`]}>
                      {(id) => (
                        <TextInput
                          id={id}
                          value={i.bankName}
                          onChange={(e) => update(i.key, { bankName: e.target.value })}
                        />
                      )}
                    </Field>
                    <Field label="سررسید" error={errors[`items.${n}.cheque.dueDate`]}>
                      {(id) => (
                        <DateInput
                          id={id}
                          value={i.dueDate}
                          onChange={(v) => update(i.key, { dueDate: v })}
                        />
                      )}
                    </Field>
                    {kind === 'payment' && (
                      <Field label="از حساب بانکی" error={errors[`items.${n}.bankAccountId`]}>
                        {(id) => (
                          <FundSelect
                            id={id}
                            kind="bank"
                            value={i.bankAccountId}
                            onChange={(v) => update(i.key, { bankAccountId: v })}
                          />
                        )}
                      </Field>
                    )}
                  </>
                )}
                {i.method === 'endorse' && (
                  <Field label="چک نزد صندوق" className="md:col-span-3" error={errors[`items.${n}.chequeId`]}>
                    {(id) => (
                      <Select
                        id={id}
                        value={i.chequeId ?? ''}
                        onChange={(e) => update(i.key, { chequeId: Number(e.target.value) })}
                      >
                        <option value="">انتخاب چک</option>
                        {inHand.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.bankName} {c.serialNo} — {c.partyName} — سررسید{' '}
                            {new Intl.DateTimeFormat('fa-IR').format(new Date(c.dueDate))}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                )}
                {i.method !== 'endorse' && (
                  <Field
                    label="مبلغ"
                    error={errors[`items.${n}.amount`] ?? errors[`items.${n}.cheque.amount`]}
                  >
                    {(id) => (
                      <MoneyInput id={id} value={i.amount} onChange={(v) => update(i.key, { amount: v })} />
                    )}
                  </Field>
                )}
                <div className="flex justify-end">
                  <IconButton
                    label="حذف ردیف"
                    disabled={items.length === 1}
                    onClick={() => setItems(items.filter((x) => x.key !== i.key))}
                  >
                    <Trash2 className="size-4" />
                  </IconButton>
                </div>
              </div>
            ))}
          </div>
          {errors.items && <p className="mt-2 text-sm text-bad-ink">{errors.items}</p>}
        </FormSection>
        <Card className="self-end md:w-96">
          <div className="flex items-center justify-between text-base font-bold">
            <span>جمع</span>
            <Amount rial={total} label />
          </div>
          {total > 0 && <p className="mt-1 text-xs text-ink-3">{amountToWords(total)}</p>}
          <Button
            className="mt-4 w-full"
            size="lg"
            loading={save.isPending}
            disabled={total <= 0}
            onClick={() => save.mutate(undefined)}
          >
            ثبت {kind === 'receipt' ? 'دریافت' : 'پرداخت'}
          </Button>
        </Card>
      </div>
    </>
  );
}

const STATUS_TONE: Record<string, Tone> = {
  in_hand: 'info',
  deposited: 'primary',
  cleared: 'good',
  bounced: 'bad',
  returned: 'neutral',
  endorsed: 'neutral',
  issued: 'warn',
  cancelled: 'neutral',
};
const ACTION_LABEL: Record<ChequeAction, string> = {
  deposit: 'خواباندن به حساب',
  clear: 'وصول',
  bounce: 'برگشت خوردن',
  return: 'عودت به صاحب چک',
  cancel: 'ابطال',
};

export function ChequesPage() {
  const { can } = useSession();
  const s = useListState({
    direction: 'received',
    status: '',
    from: null as string | null,
    to: null as string | null,
  });
  const list = useApi<Page<Cheque> & { totalAmount: number }>('/cheques', s.query);
  const [act, setAct] = useState<{ cheque: Cheque; action: ChequeAction } | null>(null);
  const [history, setHistory] = useState<Cheque | null>(null);
  const columns: Column<Cheque>[] = [
    { key: 'due', header: 'سررسید', cell: (c) => <JDate iso={c.dueDate} /> },
    { key: 'p', header: s.filters.direction === 'received' ? 'از' : 'در وجه', cell: (c) => c.partyName },
    {
      key: 'b',
      header: 'بانک / سریال',
      cell: (c) => (
        <span>
          {c.bankName} <span className="num text-xs text-ink-3">{fa(c.serialNo)}</span>
        </span>
      ),
    },
    {
      key: 'sayad',
      header: 'صیادی',
      cell: (c) => <span className="num text-xs">{c.sayadId ? fa(c.sayadId) : '—'}</span>,
    },
    {
      key: 'st',
      header: 'وضعیت',
      cell: (c) => <Badge tone={STATUS_TONE[c.status]}>{CHEQUE_STATUS[c.status]}</Badge>,
    },
    {
      key: 'a',
      header: 'مبلغ',
      align: 'end',
      cell: (c) => <Amount rial={c.amount} />,
      footer: list.data && <Amount rial={list.data.totalAmount} />,
    },
    {
      key: 'x',
      header: '',
      cell: (c) => (
        <span className="flex flex-wrap justify-end gap-1">
          {can('treasury.write') &&
            c.actions.map((a) => (
              <Button
                key={a}
                size="sm"
                variant={a === 'clear' ? 'primary' : 'secondary'}
                onClick={() => setAct({ cheque: c, action: a })}
              >
                {ACTION_LABEL[a]}
              </Button>
            ))}
          <Button size="sm" variant="ghost" onClick={() => setHistory(c)}>
            سابقه
          </Button>
        </span>
      ),
    },
  ];
  return (
    <>
      <PageHeader title="چک‌ها" subtitle="چک‌های صیادی دریافتی و پرداختی، با سررسید و وضعیت" />
      <Tabs
        value={s.filters.direction}
        onChange={(v) => s.setFilter('direction', v)}
        items={[
          { value: 'received', label: 'چک‌های دریافتی' },
          { value: 'issued', label: 'چک‌های پرداختی' },
        ]}
      />
      <Card padded={false}>
        <Toolbar>
          <Select
            className="w-auto"
            value={s.filters.status}
            onChange={(e) => s.setFilter('status', e.target.value)}
          >
            <option value="">همه وضعیت‌ها</option>
            {Object.entries(CHEQUE_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <span className="text-sm text-ink-2">سررسید:</span>
          <DateRange
            from={s.filters.from}
            to={s.filters.to}
            onChange={(r) => {
              s.setFilter('from', r.from);
              s.setFilter('to', r.to);
            }}
          />
        </Toolbar>
        <DataTable columns={columns} rows={list.data?.rows} rowKey={(c) => c.id} loading={list.isFetching} />
        {list.data && <Pagination page={s.page} pageSize={50} total={list.data.total} onPage={s.setPage} />}
      </Card>
      {act && <ChequeActionDialog {...act} onClose={() => setAct(null)} />}
      {history && <ChequeHistory cheque={history} onClose={() => setHistory(null)} />}
    </>
  );
}

function ChequeActionDialog({
  cheque,
  action,
  onClose,
}: {
  cheque: Cheque;
  action: ChequeAction;
  onClose: () => void;
}) {
  const [date, setDate] = useState<string | null>(todayIso());
  const [bankAccountId, setBankAccountId] = useState<number | null>(cheque.bankAccountId);
  const [note, setNote] = useState('');
  const run = useAction(
    () => api.post(`/cheques/${cheque.id}/action`, { action, date, bankAccountId, note: note || undefined }),
    { success: 'وضعیت چک به‌روز شد', onSuccess: onClose },
  );
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={`${ACTION_LABEL[action]} — چک ${cheque.serialNo}`}
      footer={
        <Button loading={run.isPending} onClick={() => run.mutate(undefined)}>
          ثبت
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink-2">
          {cheque.partyName} · <Amount rial={cheque.amount} label />
        </p>
        <Field label="تاریخ">{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field>
        {(action === 'deposit' || (action === 'clear' && cheque.status === 'in_hand')) && (
          <Field label="حساب بانکی">
            {(id) => <FundSelect id={id} kind="bank" value={bankAccountId} onChange={setBankAccountId} />}
          </Field>
        )}
        <Field label="توضیحات">
          {(id) => <TextInput id={id} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </div>
    </Dialog>
  );
}

function ChequeHistory({ cheque, onClose }: { cheque: Cheque; onClose: () => void }) {
  const rows = useApi<
    {
      date: string;
      fromStatus: string | null;
      toStatus: string;
      note: string | null;
      userName: string | null;
      voucherId: number | null;
    }[]
  >(`/cheques/${cheque.id}/history`).data;
  return (
    <Dialog open onClose={onClose} title={`سابقه چک ${cheque.serialNo}`}>
      <ol className="relative flex flex-col gap-3 border-r-2 border-line pr-4">
        {rows?.map((r, i) => (
          <li key={i} className="text-sm">
            <Badge tone={STATUS_TONE[r.toStatus]}>
              {CHEQUE_STATUS[r.toStatus as keyof typeof CHEQUE_STATUS] ?? r.toStatus}
            </Badge>{' '}
            <JDate iso={r.date} /> <span className="text-ink-3">{r.userName}</span>
            {r.note && <p className="text-ink-2">{r.note}</p>}
            {r.voucherId && (
              <Link className="text-xs text-primary" to={`/vouchers/${r.voucherId}`}>
                سند حسابداری
              </Link>
            )}
          </li>
        ))}
      </ol>
    </Dialog>
  );
}
