// Cash boxes and bank accounts, receipts and payments (cash, bank transfer, Sayad cheques, endorsing a
// customer's cheque), transfers between funds, and the cheque register with its state machine.

import { ArrowLeftRight, BookOpen, FilePlus2, Plus, Printer } from 'lucide-react';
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
  JDate,
  MoneyInput,
  PageHeader,
  PageSkeleton,
  Pagination,
  SearchBox,
  Select,
  Tabs,
  TextInput,
  type Tone,
} from '#ui/index.ts';
import { EntityDialog } from '../components/crud.tsx';
import { allPages, ExportButton } from '../components/export.tsx';
import { BackLink, PrintButton, Toolbar } from '../components/page.tsx';
import { FundSelect } from '../components/pickers.tsx';
import { useFreshKey } from '../lib/after-create.ts';
import { api } from '../lib/api.ts';
import { printDocument } from '../lib/desktop.ts';
import { useAction, useApi, useListState } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';
import { TreasuryForm } from './treasury-form.tsx';

export function FundsPage() {
  const nav = useNavigate();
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
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => nav(`/bank-reconciliation?bank=${r.id}`)}
                    >
                      مغایرت‌گیری
                    </Button>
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
          { key: 's', header: 'شرح', cell: (r) => fa(r.description) },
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
          <>
            <ExportButton<DocRow>
              name="دریافت و پرداخت"
              rows={() => allPages<DocRow>('/treasury-docs', s.query)}
              columns={[
                { key: 'number', header: 'شماره', kind: 'number', sum: false, value: (r) => r.number },
                { key: 'date', header: 'تاریخ', kind: 'date', value: (r) => r.date },
                { key: 'kind', header: 'نوع', value: (r) => KIND_LABEL[r.kind] },
                { key: 'party', header: 'طرف حساب', value: (r) => r.partyName ?? r.accountName },
                { key: 'description', header: 'شرح', value: (r) => r.description },
                {
                  key: 'in',
                  header: 'دریافت',
                  kind: 'money',
                  value: (r) => (r.kind === 'receipt' ? r.amount : null),
                },
                {
                  key: 'out',
                  header: 'پرداخت',
                  kind: 'money',
                  value: (r) => (r.kind === 'payment' ? r.amount : null),
                },
                {
                  key: 'moved',
                  header: 'انتقال',
                  kind: 'money',
                  optional: true,
                  value: (r) => (r.kind === 'transfer' ? r.amount : null),
                },
                {
                  key: 'voucher',
                  header: 'سند',
                  kind: 'number',
                  sum: false,
                  optional: true,
                  value: (r) => r.voucherId,
                },
              ]}
            />
            {can('treasury.write') && (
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
            )}
          </>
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
            { key: 's', header: 'شرح', cell: (r) => <span className="text-ink-2">{fa(r.description)}</span> },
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
  const fresh = useFreshKey();
  if (id === 'new')
    return (
      <TreasuryForm
        key={`${params.get('kind')}-${fresh}`}
        kind={params.get('kind') === 'payment' ? 'payment' : 'receipt'}
      />
    );
  return <TreasuryDocView id={Number(id)} />;
}

function TreasuryDocView({ id }: { id: number }) {
  const nav = useNavigate();
  const d = useApi<TreasuryDoc>(`/treasury-docs/${id}`).data;
  if (!d) return <PageSkeleton />;
  const title = d.kind === 'transfer' ? 'انتقال وجه' : `رسید ${KIND_LABEL[d.kind]} وجه`;
  return (
    <>
      <PageHeader
        back={<BackLink to="/treasury">دریافت و پرداخت</BackLink>}
        title={`${title} شماره ${fa(d.number)}`}
        actions={
          <>
            {d.kind !== 'transfer' && <PrintButton href={`/print/treasury/${d.id}`}>چاپ رسید</PrintButton>}
            {d.voucherId && (
              <Button
                variant="ghost"
                icon={<Printer className="size-4" />}
                onClick={() => printDocument(`/print/voucher/${d.voucherId}`)}
              >
                چاپ سند حسابداری
              </Button>
            )}
            {d.kind !== 'transfer' && (
              <Button
                variant="soft"
                icon={<Plus className="size-4" />}
                onClick={() => nav(`/treasury/new?kind=${d.kind}`)}
              >
                {KIND_LABEL[d.kind]} جدید
              </Button>
            )}
          </>
        }
      />
      <div className="mb-4 grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_18rem]">
        <Card>
          <DescriptionList
            columns={3}
            items={[
              { label: 'تاریخ', value: <JDate iso={d.date} /> },
              {
                label: d.kind === 'receipt' ? 'دریافت از' : d.kind === 'payment' ? 'پرداخت به' : 'طرف حساب',
                value: d.partyId ? (
                  <Link className="text-primary" to={`/parties/${d.partyId}`}>
                    {d.partyName}
                  </Link>
                ) : (
                  d.accountName
                ),
              },
              {
                label: 'سند حسابداری',
                value: d.voucherId ? (
                  <Link className="text-primary" to={`/vouchers/${d.voucherId}`}>
                    مشاهده سند
                  </Link>
                ) : (
                  '—'
                ),
              },
              { label: 'شرح', value: d.description ? fa(d.description) : null },
            ]}
          />
        </Card>
        <div className="rounded-2xl bg-hero p-4 text-primary-ink shadow-card">
          <p className="text-sm opacity-85">مبلغ</p>
          <p className="mt-1 text-3xl font-extrabold">
            <Amount rial={d.amount} label />
          </p>
          <p className="mt-2 text-xs opacity-85">{amountToWords(d.amount)}</p>
        </div>
      </div>
      <Card padded={false} title="اقلام" className="overflow-hidden">
        <DataTable
          rows={d.items}
          rowKey={(_, i) => i}
          columns={[
            { key: 'm', header: 'روش', cell: (i) => METHOD_TITLE[i.method] ?? i.method },
            { key: 't', header: 'صندوق / بانک / چک', cell: (i) => i.title },
            {
              key: 'r',
              header: 'پیگیری یا شناسه صیادی',
              cell: (i) => <span className="num">{i.reference ? fa(i.reference) : '—'}</span>,
            },
            { key: 'a', header: 'مبلغ', align: 'end', cell: (i) => <Amount rial={i.amount} /> },
          ]}
        />
      </Card>
    </>
  );
}

const METHOD_TITLE: Record<string, string> = {
  cash: 'نقد',
  bank: 'بانکی',
  cheque: 'چک',
  endorse: 'خرج چک',
};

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
      <PageHeader
        title="چک‌ها"
        subtitle="چک‌های صیادی دریافتی و پرداختی، با سررسید و وضعیت"
        actions={
          <ExportButton<Cheque>
            name={s.filters.direction === 'received' ? 'چک‌های دریافتی' : 'چک‌های پرداختی'}
            rows={() => allPages<Cheque>('/cheques', s.query)}
            columns={[
              { key: 'due', header: 'سررسید', kind: 'date', value: (c) => c.dueDate },
              {
                key: 'party',
                header: s.filters.direction === 'received' ? 'از' : 'در وجه',
                value: (c) => c.partyName,
              },
              { key: 'bank', header: 'بانک', value: (c) => c.bankName },
              { key: 'serial', header: 'سریال', value: (c) => c.serialNo },
              { key: 'sayad', header: 'شناسه صیادی', value: (c) => c.sayadId },
              { key: 'drawer', header: 'صادرکننده', optional: true, value: (c) => c.drawer },
              { key: 'account', header: 'حساب بانکی', optional: true, value: (c) => c.bankAccountName },
              { key: 'status', header: 'وضعیت', value: (c) => CHEQUE_STATUS[c.status] },
              { key: 'amount', header: 'مبلغ', kind: 'money', value: (c) => c.amount },
              { key: 'note', header: 'یادداشت', optional: true, value: (c) => c.note },
            ]}
          />
        }
      />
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
