// Customers, suppliers and visitors: one record per person or company, a running balance from the
// books, credit limits, the visitor who serves a customer, and the account statement.

import { ListPlus, Plus, Upload } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Ledger } from '#contracts/accounting.ts';
import type { Page } from '#contracts/common.ts';
import type { Party, PartySides } from '#contracts/parties.ts';
import { formatMoney } from '#iran/money.ts';
import { amountToWords } from '#iran/words.ts';
import {
  Amount,
  Badge,
  Button,
  Card,
  Checkbox,
  type Column,
  DataTable,
  DateRange,
  Field,
  fa,
  JDate,
  MoneyInput,
  PageHeader,
  Pagination,
  PercentInput,
  SearchBox,
  Select,
  Tabs,
  TextArea,
  TextInput,
  useFeedback,
} from '#ui/index.ts';
import { allPages, ExportButton } from '../components/export.tsx';
import { BackLink, FormSection, SaveButtons, Toolbar } from '../components/page.tsx';
import { PartyPicker } from '../components/pickers.tsx';
import { QuickRows } from '../components/quick-rows.tsx';
import { useAfterCreate, useFreshKey } from '../lib/after-create.ts';
import { api } from '../lib/api.ts';
import { useAction, useApi, useForm, useListState, useSettings } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';

type Role = '' | 'customer' | 'supplier' | 'visitor';

/** Balance on the party's account: positive = they owe us (بدهکار), negative = we owe them (بستانکار). */
export function Balance({ rial }: { rial: number }) {
  if (rial === 0) return <span className="text-ink-3">تسویه</span>;
  return (
    <span className="whitespace-nowrap">
      <Amount rial={Math.abs(rial)} />{' '}
      <span className={rial > 0 ? 'text-xs text-info-ink' : 'text-xs text-warn-ink'}>
        {rial > 0 ? 'بدهکار' : 'بستانکار'}
      </span>
    </span>
  );
}

export function PartiesPage() {
  const nav = useNavigate();
  const { can } = useSession();
  const features = useSettings()?.features;
  const s = useListState({ role: '' as Role, status: 'active' });
  const list = useApi<Page<Party>>('/parties', s.query);
  const [bulk, setBulk] = useState(false);
  const [bulkRoles, setBulkRoles] = useState({ isCustomer: true, isSupplier: false });
  const columns: Column<Party>[] = [
    { key: 'code', header: 'کد', cell: (p) => <span className="num text-ink-2">{fa(p.code)}</span> },
    {
      key: 'name',
      header: 'نام',
      cell: (p) => (
        <div>
          <div className="font-medium">{p.name}</div>
          {p.visitorName && <div className="text-xs text-ink-3">ویزیتور: {p.visitorName}</div>}
        </div>
      ),
    },
    {
      key: 'roles',
      header: 'نقش',
      cell: (p) => (
        <span className="flex flex-wrap gap-1">
          {p.isCustomer && <Badge tone="info">مشتری</Badge>}
          {p.isSupplier && <Badge tone="primary">تأمین‌کننده</Badge>}
          {p.isVisitor && <Badge tone="warn">ویزیتور</Badge>}
        </span>
      ),
    },
    {
      key: 'mobile',
      header: 'موبایل',
      cell: (p) => <span className="num">{p.mobile ? fa(p.mobile) : '—'}</span>,
    },
    {
      key: 'limit',
      header: 'سقف اعتبار',
      align: 'end',
      cell: (p) =>
        p.creditLimit === null ? (
          <span className="text-ink-3">نامحدود</span>
        ) : (
          <Amount rial={p.creditLimit} />
        ),
    },
    { key: 'balance', header: 'مانده حساب', align: 'end', cell: (p) => <Balance rial={p.balance} /> },
  ];
  return (
    <>
      <PageHeader
        title="اشخاص"
        subtitle="مشتریان، تأمین‌کنندگان و ویزیتورها؛ هر شخص یک حساب تفصیلی دارد"
        actions={
          can('parties.write') && (
            <>
              <ExportButton<Party>
                name="اشخاص"
                rows={() => allPages<Party>('/parties', s.query)}
                defaults={{ totals: false }}
                columns={[
                  { key: 'code', header: 'کد', value: (p) => p.code },
                  { key: 'name', header: 'نام', value: (p) => p.name },
                  {
                    key: 'kind',
                    header: 'حقیقی یا حقوقی',
                    value: (p) => (p.kind === 'company' ? 'حقوقی' : 'حقیقی'),
                  },
                  { key: 'mobile', header: 'موبایل', value: (p) => p.mobile },
                  { key: 'phone', header: 'تلفن', value: (p) => p.phone },
                  { key: 'nationalId', header: 'کد ملی', value: (p) => p.nationalId },
                  { key: 'economicCode', header: 'کد اقتصادی', value: (p) => p.economicCode },
                  { key: 'address', header: 'نشانی', value: (p) => p.address },
                  { key: 'postalCode', header: 'کد پستی', value: (p) => p.postalCode },
                  { key: 'credit', header: 'سقف اعتبار', kind: 'money', value: (p) => p.creditLimit },
                  {
                    key: 'debit',
                    header: 'بدهکار',
                    kind: 'money',
                    value: (p) => (p.balance > 0 ? p.balance : null),
                  },
                  {
                    key: 'creditor',
                    header: 'بستانکار',
                    kind: 'money',
                    value: (p) => (p.balance < 0 ? -p.balance : null),
                  },
                ]}
              />
              <Button
                variant="secondary"
                icon={<Upload className="size-4.5" />}
                onClick={() =>
                  nav(s.filters.role === 'supplier' ? '/parties/import?role=supplier' : '/parties/import')
                }
              >
                ورود از اکسل
              </Button>
              <Button
                variant="secondary"
                icon={<ListPlus className="size-4.5" />}
                onClick={() => {
                  setBulkRoles({
                    isCustomer: s.filters.role !== 'supplier',
                    isSupplier: s.filters.role === 'supplier',
                  });
                  setBulk(true);
                }}
              >
                تعریف چندتایی
              </Button>
              <Button icon={<Plus className="size-4.5" />} onClick={() => nav('/parties/new')}>
                شخص جدید
              </Button>
            </>
          )
        }
      />
      <QuickRows
        open={bulk}
        onClose={() => setBulk(false)}
        title="تعریف چند شخص با هم"
        noun="شخص"
        endpoint="/parties/import"
        body={bulkRoles}
        columns={[
          { key: 'name', label: 'نام', required: true, width: 'min-w-48' },
          { key: 'mobile', label: 'موبایل', kind: 'ltr' },
          { key: 'phone', label: 'تلفن', kind: 'ltr' },
          { key: 'nationalId', label: 'کد ملی / شناسه ملی', kind: 'ltr' },
          { key: 'code', label: 'کد (خالی: شماره بعدی)', kind: 'ltr' },
          { key: 'address', label: 'نشانی', width: 'min-w-48' },
        ]}
        options={
          <fieldset className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <legend className="sr-only">همه این اشخاص</legend>
            <span className="text-sm text-ink-2">همه این اشخاص:</span>
            <Checkbox
              label="مشتری"
              checked={bulkRoles.isCustomer}
              onChange={(x) => setBulkRoles((r) => ({ ...r, isCustomer: x }))}
            />
            <Checkbox
              label="تأمین‌کننده"
              checked={bulkRoles.isSupplier}
              onChange={(x) => setBulkRoles((r) => ({ ...r, isSupplier: x }))}
            />
            <span className="text-xs text-ink-3">یک شخص می‌تواند هم مشتری باشد هم تأمین‌کننده</span>
          </fieldset>
        }
      />
      <Tabs
        value={s.filters.role}
        onChange={(v) => s.setFilter('role', v)}
        items={[
          { value: '', label: 'همه' },
          { value: 'customer', label: 'مشتریان' },
          { value: 'supplier', label: 'تأمین‌کنندگان' },
          ...(features?.visitors === false ? [] : [{ value: 'visitor' as const, label: 'ویزیتورها' }]),
        ]}
      />
      <Card padded={false}>
        <Toolbar>
          <SearchBox
            className="w-full sm:w-72"
            value={s.q}
            onChange={s.setQ}
            placeholder="نام، کد یا موبایل…"
            autoFocus
          />
          <Select
            className="w-auto"
            value={s.filters.status}
            onChange={(e) => s.setFilter('status', e.target.value)}
          >
            <option value="active">فعال</option>
            <option value="inactive">غیرفعال</option>
            <option value="all">همه</option>
          </Select>
        </Toolbar>
        <DataTable
          columns={columns}
          rows={list.data?.rows}
          rowKey={(p) => p.id}
          loading={list.isFetching}
          onRowClick={(p) => nav(`/parties/${p.id}`)}
        />
        {list.data && <Pagination page={s.page} pageSize={50} total={list.data.total} onPage={s.setPage} />}
      </Card>
    </>
  );
}

type PartyForm = {
  kind: 'person' | 'company';
  name: string;
  code: string;
  isCustomer: boolean;
  isSupplier: boolean;
  isVisitor: boolean;
  nationalId: string;
  economicCode: string;
  mobile: string;
  phone: string;
  address: string;
  postalCode: string;
  limited: boolean;
  creditLimit: number | null;
  visitor: { id: number; label: string } | null;
  commissionBp: number | null;
  note: string;
  isActive: boolean;
};

const BLANK: PartyForm = {
  kind: 'person',
  name: '',
  code: '',
  isCustomer: true,
  isSupplier: false,
  isVisitor: false,
  nationalId: '',
  economicCode: '',
  mobile: '',
  phone: '',
  address: '',
  postalCode: '',
  limited: false,
  creditLimit: null,
  visitor: null,
  commissionBp: null,
  note: '',
  isActive: true,
};

export function PartyPage() {
  const { id } = useParams();
  const isNew = id === 'new';
  const fresh = useFreshKey();
  const party = useApi<Party>(isNew ? null : `/parties/${id}`);
  if (!isNew && !party.data) return <div className="py-20 text-center text-ink-3">در حال بارگذاری…</div>;
  return <PartyEditor key={party.data?.id ?? fresh} party={party.data ?? null} />;
}

function PartyEditor({ party }: { party: Party | null }) {
  const { can } = useSession();
  const visitors = useSettings()?.features.visitors ?? true;
  const [tab, setTab] = useState<'info' | 'statement'>(party ? 'statement' : 'info');
  const form = useForm<PartyForm>(
    party
      ? {
          ...BLANK,
          ...party,
          code: party.code,
          nationalId: party.nationalId ?? '',
          economicCode: party.economicCode ?? '',
          mobile: party.mobile ?? '',
          phone: party.phone ?? '',
          address: party.address ?? '',
          postalCode: party.postalCode ?? '',
          note: party.note ?? '',
          limited: party.creditLimit !== null,
          visitor: party.visitorId ? { id: party.visitorId, label: party.visitorName ?? '' } : null,
        }
      : BLANK,
  );
  const v = form.values;
  const e = form.errors;
  const created = useAfterCreate();
  const save = useAction(
    (_again: boolean) => {
      const { limited, visitor, ...rest } = v;
      const body = {
        ...rest,
        code: v.code || undefined,
        creditLimit: limited ? (v.creditLimit ?? 0) : null,
        visitorId: visitor?.id ?? null,
        commissionBp: v.commissionBp ?? 0,
      };
      return party
        ? api.put(`/parties/${party.id}`, body).then(() => party)
        : api.post<{ id: number }>('/parties', body);
    },
    {
      success: party ? 'ذخیره شد' : undefined,
      onError: form.fail,
      onSuccess: (r, again) =>
        !party &&
        created(
          { noun: 'شخص', name: v.name, list: '/parties', open: `/parties/${r.id}` },
          again ? 'new' : undefined,
        ),
    },
  );
  const text = (k: keyof PartyForm, label: string, opts: { ltr?: boolean; hint?: string } = {}) => (
    <Field label={label} error={e[k]} hint={opts.hint}>
      {(id) => (
        <TextInput
          id={id}
          dir={opts.ltr ? 'ltr' : undefined}
          value={v[k] as string}
          invalid={!!e[k]}
          onChange={(x) => form.set(k, x.target.value as never)}
        />
      )}
    </Field>
  );
  return (
    <>
      <PageHeader
        back={<BackLink to="/parties">اشخاص</BackLink>}
        title={party?.name ?? 'شخص جدید'}
        subtitle={
          party && (
            <span>
              کد {fa(party.code)} · مانده: <Balance rial={party.balance} />
            </span>
          )
        }
        actions={
          can('parties.write') && (
            <SaveButtons creating={!party} busy={save.isPending} save={(again) => save.mutate(again)} />
          )
        }
      />
      {party && (
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'statement', label: 'صورت‌حساب' },
            { value: 'info', label: 'مشخصات' },
          ]}
        />
      )}
      {tab === 'statement' && party ? (
        <div className="flex flex-col gap-4">
          <BothSides party={party} />
          <Statement party={party} />
        </div>
      ) : (
        <fieldset disabled={!can('parties.write')} className="flex flex-col gap-4">
          <FormSection title="مشخصات">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <Field label="نوع">
                {(id) => (
                  <Select
                    id={id}
                    value={v.kind}
                    onChange={(x) => form.set('kind', x.target.value as PartyForm['kind'])}
                  >
                    <option value="person">شخص حقیقی</option>
                    <option value="company">شخص حقوقی (شرکت)</option>
                  </Select>
                )}
              </Field>
              <Field label="نام" required error={e.name} className="md:col-span-2">
                {(id) => (
                  <TextInput
                    id={id}
                    autoFocus={!party}
                    value={v.name}
                    invalid={!!e.name}
                    onChange={(x) => form.set('name', x.target.value)}
                  />
                )}
              </Field>
              <div className="flex flex-col gap-2 md:col-span-3 md:flex-row md:gap-6">
                <Checkbox label="مشتری" checked={v.isCustomer} onChange={(x) => form.set('isCustomer', x)} />
                <Checkbox
                  label="تأمین‌کننده"
                  checked={v.isSupplier}
                  onChange={(x) => form.set('isSupplier', x)}
                />
                {(visitors || v.isVisitor) && (
                  <Checkbox
                    label="ویزیتور (بازاریاب)"
                    checked={v.isVisitor}
                    onChange={(x) => form.set('isVisitor', x)}
                  />
                )}
                {e.isCustomer && <p className="text-xs text-bad-ink">{e.isCustomer}</p>}
              </div>
              {text('code', 'کد', { ltr: true, hint: party ? undefined : 'خالی: شماره بعدی' })}
              {text('nationalId', v.kind === 'person' ? 'کد ملی' : 'شناسه ملی', { ltr: true })}
              {text('economicCode', 'کد اقتصادی', { ltr: true })}
              {text('mobile', 'موبایل', { ltr: true })}
              {text('phone', 'تلفن', { ltr: true })}
              {text('postalCode', 'کد پستی', { ltr: true })}
              <Field label="نشانی" className="md:col-span-3">
                {(id) => (
                  <TextArea id={id} value={v.address} onChange={(x) => form.set('address', x.target.value)} />
                )}
              </Field>
            </div>
          </FormSection>
          {v.isCustomer && (
            <FormSection title="فروش اعتباری">
              <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-3">
                <Checkbox
                  label="سقف اعتبار دارد"
                  hint="بدون سقف: فروش نسیه نامحدود"
                  checked={v.limited}
                  onChange={(x) => form.set('limited', x)}
                />
                {v.limited && (
                  <Field
                    label="سقف اعتبار"
                    error={e.creditLimit}
                    hint={v.creditLimit ? amountToWords(v.creditLimit) : undefined}
                  >
                    {(id) => (
                      <MoneyInput
                        id={id}
                        value={v.creditLimit}
                        onChange={(x) => form.set('creditLimit', x)}
                      />
                    )}
                  </Field>
                )}
                {(visitors || v.visitor) && (
                  <Field label="ویزیتور این مشتری" error={e.visitorId}>
                    {() => (
                      <PartyPicker
                        partyRole="visitor"
                        value={v.visitor}
                        onPick={(o) => form.set('visitor', o)}
                      />
                    )}
                  </Field>
                )}
              </div>
            </FormSection>
          )}
          {v.isVisitor && (
            <FormSection title="کمیسیون ویزیتور">
              <div className="max-w-xs">
                <Field label="درصد کمیسیون از فروش خالص" error={e.commissionBp}>
                  {(id) => (
                    <PercentInput
                      id={id}
                      value={v.commissionBp}
                      onChange={(x) => form.set('commissionBp', x)}
                    />
                  )}
                </Field>
              </div>
            </FormSection>
          )}
          <FormSection title="سایر">
            <div className="grid grid-cols-1 gap-4">
              <Field label="یادداشت">
                {(id) => (
                  <TextArea id={id} value={v.note} onChange={(x) => form.set('note', x.target.value)} />
                )}
              </Field>
              <Checkbox label="فعال" checked={v.isActive} onChange={(x) => form.set('isActive', x)} />
            </div>
          </FormSection>
        </fieldset>
      )}
    </>
  );
}

/**
 * For one who both buys from and sells to the store: what each side owes, and setting one against the
 * other (تهاتر) in one voucher.
 */
function BothSides({ party }: { party: Party }) {
  const { can } = useSession();
  const { confirm } = useFeedback();
  const sides = useApi<PartySides>(`/parties/${party.id}/sides`).data;
  const offset = useAction(() => api.post<{ voucherId: number }>(`/parties/${party.id}/offset`), {
    success: 'تهاتر ثبت شد',
  });
  if (!sides || (!(party.isCustomer && party.isSupplier) && !(sides.receivable > 0 && sides.payable > 0)))
    return null;
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
        <div>
          <div className="text-xs text-ink-3">طلب فروشگاه از او (فروش نسیه)</div>
          <Amount rial={sides.receivable} className="text-lg font-bold" />
        </div>
        <div>
          <div className="text-xs text-ink-3">بدهی فروشگاه به او (خرید نسیه)</div>
          <Amount rial={sides.payable} className="text-lg font-bold" />
        </div>
        {sides.offsettable > 0 && can('accounting.write') && (
          <Button
            variant="soft"
            className="ms-auto"
            loading={offset.isPending}
            onClick={async () => {
              if (
                await confirm({
                  title: 'تهاتر طلب و بدهی',
                  message: `${formatMoney(sides.offsettable)} از بدهی فروشگاه به «${party.name}» با طلب از او تسویه می‌شود و یک سند حسابداری ثبت می‌شود.`,
                  confirmLabel: 'ثبت تهاتر',
                })
              )
                offset.mutate(undefined);
            }}
          >
            تهاتر {formatMoney(sides.offsettable)}
          </Button>
        )}
      </div>
    </Card>
  );
}

function Statement({ party }: { party: Party }) {
  const [range, setRange] = useState<{ from: string | null; to: string | null }>({ from: null, to: null });
  const data = useApi<{ party: Party } & Ledger>(`/parties/${party.id}/statement`, range);
  const l = data.data;
  return (
    <Card padded={false}>
      <Toolbar>
        <DateRange from={range.from} to={range.to} onChange={setRange} />
        {l && (
          <span className="mr-auto text-sm text-ink-2">
            مانده ابتدای دوره: <Balance rial={l.opening} />
          </span>
        )}
      </Toolbar>
      <DataTable
        rows={l?.rows}
        rowKey={(_, i) => i}
        loading={data.isFetching}
        empty="گردشی در این دوره نیست"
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
          { key: 's', header: 'شرح', cell: (r) => <span className="text-ink-2">{fa(r.description)}</span> },
          {
            key: 'a',
            header: 'حساب',
            cell: (r) => <span className="text-xs text-ink-3">{r.accountName}</span>,
          },
          {
            key: 'dr',
            header: 'بدهکار',
            align: 'end',
            cell: (r) => (r.debit ? <Amount rial={r.debit} /> : ''),
            footer: l && <Amount rial={l.debit} />,
          },
          {
            key: 'cr',
            header: 'بستانکار',
            align: 'end',
            cell: (r) => (r.credit ? <Amount rial={r.credit} /> : ''),
            footer: l && <Amount rial={l.credit} />,
          },
          {
            key: 'b',
            header: 'مانده',
            align: 'end',
            cell: (r) => <Balance rial={r.balance} />,
            footer: l && <Balance rial={l.closing} />,
          },
        ]}
      />
    </Card>
  );
}
