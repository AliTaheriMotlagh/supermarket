// General ledger screens: vouchers (سند حسابداری), chart of accounts (کدینگ), detail accounts (تفصیلی),
// six-column trial balance, account ledger, income statement and balance sheet, fiscal years.

import {
  BookOpen,
  ChevronDown,
  ChevronLeft,
  FilePlus2,
  Lock,
  Plus,
  Printer,
  Scale,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  ACCOUNT_LEVELS,
  ACCOUNT_TYPES,
  type Account,
  type BalanceSheet,
  DETAIL_KINDS,
  type DetailAccount,
  type DetailKind,
  type FiscalYear,
  type IncomeStatement,
  type Ledger,
  type LedgerRow,
  POSTING_GROUPS,
  POSTING_ROLES,
  type PostingAccount,
  type PostingRole,
  type StatementSection,
  type TrialBalanceRow,
  VOUCHER_SOURCES,
  type Voucher,
  type VoucherRow,
} from '#contracts/accounting.ts';
import type { Page } from '#contracts/common.ts';
import { isoToJalali, todayIso } from '#iran/jalali.ts';
import {
  Amount,
  Badge,
  Button,
  Card,
  type Column,
  cx,
  DataTable,
  DateInput,
  DateRange,
  DescriptionList,
  Dialog,
  EmptyState,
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
  useFeedback,
} from '#ui/index.ts';
import { EntityDialog, type FieldDef } from '../components/crud.tsx';
import { allPages, ExportButton } from '../components/export.tsx';
import { BackLink, FormSection, PrintButton, Toolbar } from '../components/page.tsx';
import { AccountPicker, DetailPicker, FiscalYearSelect } from '../components/pickers.tsx';
import { api } from '../lib/api.ts';
import { useAction, useApi, useListState } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';

const STATUS = { draft: { label: 'موقت', tone: 'warn' }, posted: { label: 'قطعی', tone: 'good' } } as const;

/** Where the document behind a system voucher lives in the app. */
function sourceLink(v: Pick<VoucherRow, 'source' | 'sourceId'>): string | null {
  if (!v.sourceId) return null;
  switch (v.source) {
    case 'sale':
    case 'sale_return':
      return `/sales/${v.sourceId}`;
    case 'purchase':
    case 'purchase_return':
      return `/purchases/${v.sourceId}`;
    case 'receipt':
    case 'payment':
    case 'transfer':
      return `/treasury/${v.sourceId}`;
    case 'inventory':
      return `/stock-docs/${v.sourceId}`;
    case 'reversal':
      return `/vouchers/${v.sourceId}`;
    case 'pos_shift':
      return '/shifts';
    case 'cheque':
      return '/cheques';
    default:
      return null;
  }
}

// ———————————————————————————————— Vouchers

export function VouchersPage() {
  const nav = useNavigate();
  const { can } = useSession();
  const s = useListState({
    fiscalYearId: null as number | null,
    status: '',
    source: '',
    from: null as string | null,
    to: null as string | null,
  });
  const list = useApi<Page<VoucherRow>>('/vouchers', s.query);
  return (
    <>
      <PageHeader
        title="اسناد حسابداری"
        subtitle="اسناد خودکار فروش، خرید، انبار و خزانه به‌همراه اسناد دستی"
        actions={
          <>
            <ExportButton<VoucherRow>
              name="اسناد حسابداری"
              rows={() => allPages<VoucherRow>('/vouchers', s.query)}
              columns={[
                { key: 'number', header: 'شماره', kind: 'number', sum: false, value: (r) => r.number },
                { key: 'date', header: 'تاریخ', kind: 'date', value: (r) => r.date },
                { key: 'description', header: 'شرح', value: (r) => r.description },
                { key: 'source', header: 'منبع', value: (r) => VOUCHER_SOURCES[r.source] ?? r.source },
                { key: 'status', header: 'وضعیت', value: (r) => (r.status === 'draft' ? 'موقت' : 'قطعی') },
                { key: 'user', header: 'ثبت‌کننده', optional: true, value: (r) => r.createdByName },
                { key: 'total', header: 'مبلغ', kind: 'money', value: (r) => r.total },
              ]}
            />
            {can('accounting.write') && (
              <Button icon={<FilePlus2 className="size-4.5" />} onClick={() => nav('/vouchers/new')}>
                سند جدید
              </Button>
            )}
          </>
        }
      />
      <Card padded={false}>
        <Toolbar>
          <SearchBox
            className="w-full sm:w-56"
            value={s.q}
            onChange={s.setQ}
            placeholder="شماره یا شرح سند…"
          />
          <FiscalYearSelect value={s.filters.fiscalYearId} onChange={(v) => s.setFilter('fiscalYearId', v)} />
          <Select
            className="w-auto"
            value={s.filters.status}
            onChange={(e) => s.setFilter('status', e.target.value)}
          >
            <option value="">همه وضعیت‌ها</option>
            <option value="draft">موقت</option>
            <option value="posted">قطعی</option>
          </Select>
          <Select
            className="w-auto"
            value={s.filters.source}
            onChange={(e) => s.setFilter('source', e.target.value)}
          >
            <option value="">همه منابع</option>
            {Object.entries(VOUCHER_SOURCES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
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
          onRowClick={(r) => nav(`/vouchers/${r.id}`)}
          columns={[
            {
              key: 'n',
              header: 'شماره',
              cell: (r) => <span className="num font-medium">{fa(r.number)}</span>,
            },
            { key: 'd', header: 'تاریخ', cell: (r) => <JDate iso={r.date} /> },
            {
              key: 's',
              header: 'شرح',
              cell: (r) => <span className="line-clamp-1">{fa(r.description)}</span>,
            },
            {
              key: 'src',
              header: 'منبع',
              cell: (r) => <span className="text-ink-2">{VOUCHER_SOURCES[r.source] ?? r.source}</span>,
            },
            {
              key: 'st',
              header: 'وضعیت',
              cell: (r) => <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>,
            },
            {
              key: 'u',
              header: 'ثبت‌کننده',
              cell: (r) => <span className="text-ink-3">{r.createdByName ?? 'سیستم'}</span>,
            },
            { key: 't', header: 'جمع', align: 'end', cell: (r) => <Amount rial={r.total} /> },
          ]}
        />
        {list.data && <Pagination page={s.page} pageSize={50} total={list.data.total} onPage={s.setPage} />}
      </Card>
    </>
  );
}

export function VoucherPage() {
  const { id } = useParams();
  if (id === 'new') return <VoucherEditor />;
  return <VoucherLoader key={id} id={Number(id)} />;
}

function VoucherLoader({ id }: { id: number }) {
  const v = useApi<Voucher>(`/vouchers/${id}`).data;
  if (!v || v.id !== id) return <div className="py-20 text-center text-ink-3">در حال بارگذاری…</div>;
  return v.status === 'draft' ? <VoucherEditor voucher={v} /> : <VoucherView v={v} />;
}

function VoucherView({ v }: { v: Voucher }) {
  const nav = useNavigate();
  const { can } = useSession();
  const { confirm } = useFeedback();
  const reverse = useAction(() => api.post<{ id: number; number: number }>(`/vouchers/${v.id}/reverse`), {
    success: (r) => `سند معکوس شماره ${fa(r.number)} ثبت شد`,
    onSuccess: (r) => nav(`/vouchers/${r.id}`),
  });
  const link = sourceLink(v);
  const debit = v.lines.reduce((a, l) => a + l.debit, 0);
  const credit = v.lines.reduce((a, l) => a + l.credit, 0);
  return (
    <>
      <PageHeader
        back={<BackLink to="/vouchers">اسناد حسابداری</BackLink>}
        title={`سند شماره ${fa(v.number)}`}
        actions={
          <>
            <PrintButton href={`/print/voucher/${v.id}`} />
            {can('accounting.write') && v.source !== 'reversal' && (
              <Button
                variant="secondary"
                loading={reverse.isPending}
                onClick={async () => {
                  if (
                    await confirm({
                      title: 'سند معکوس',
                      message:
                        'سند قطعی ویرایش نمی‌شود؛ یک سند معکوس با تاریخ امروز ثبت می‌شود که اثر این سند را خنثی می‌کند. ادامه می‌دهید؟',
                      confirmLabel: 'ثبت سند معکوس',
                      danger: true,
                    })
                  )
                    reverse.mutate(undefined);
                }}
              >
                سند معکوس
              </Button>
            )}
          </>
        }
      />
      <Card className="mb-4">
        <DescriptionList
          columns={4}
          items={[
            { label: 'تاریخ', value: <JDate iso={v.date} long /> },
            { label: 'وضعیت', value: <Badge tone={STATUS[v.status].tone}>{STATUS[v.status].label}</Badge> },
            {
              label: 'منبع',
              value: link ? (
                <Link className="text-primary" to={link}>
                  {VOUCHER_SOURCES[v.source] ?? v.source}
                </Link>
              ) : (
                (VOUCHER_SOURCES[v.source] ?? v.source)
              ),
            },
            { label: 'ثبت‌کننده', value: v.createdByName ?? 'سیستم' },
            { label: 'شرح', value: fa(v.description) },
          ]}
        />
      </Card>
      <Card padded={false}>
        <VoucherLinesTable v={v} debit={debit} credit={credit} />
      </Card>
    </>
  );
}

function VoucherLinesTable({ v, debit, credit }: { v: Voucher; debit: number; credit: number }) {
  return (
    <DataTable
      rows={v.lines}
      rowKey={(l) => l.lineNo}
      columns={[
        { key: 'n', header: 'ردیف', cell: (l) => <span className="num text-ink-3">{fa(l.lineNo)}</span> },
        {
          key: 'a',
          header: 'حساب',
          cell: (l) => (
            <Link className="hover:text-primary" to={`/ledger?accountId=${l.accountId}`}>
              <span className="num text-ink-3">{fa(l.accountCode)}</span> {l.accountName}
            </Link>
          ),
        },
        {
          key: 'dt',
          header: 'تفصیلی',
          cell: (l) =>
            l.detailId ? (
              <Link className="hover:text-primary" to={`/ledger?detailId=${l.detailId}`}>
                {l.detailName}
              </Link>
            ) : (
              '—'
            ),
        },
        { key: 's', header: 'شرح', cell: (l) => <span className="text-ink-2">{fa(l.description)}</span> },
        {
          key: 'd',
          header: 'بدهکار',
          align: 'end',
          cell: (l) => (l.debit ? <Amount rial={l.debit} /> : ''),
          footer: <Amount rial={debit} />,
        },
        {
          key: 'c',
          header: 'بستانکار',
          align: 'end',
          cell: (l) => (l.credit ? <Amount rial={l.credit} /> : ''),
          footer: <Amount rial={credit} />,
        },
      ]}
    />
  );
}

type Line = {
  key: number;
  account: Account | null;
  detail: PickerOption | null;
  debit: number | null;
  credit: number | null;
  description: string;
};
let lineSeq = 0;
const blankLine = (): Line => ({
  key: ++lineSeq,
  account: null,
  detail: null,
  debit: null,
  credit: null,
  description: '',
});
const isBlank = (l: Line) => !l.account && !l.debit && !l.credit && !l.description;

function VoucherEditor({ voucher }: { voucher?: Voucher }) {
  const nav = useNavigate();
  const { confirm } = useFeedback();
  const accounts = useApi<Account[]>('/accounts', undefined, { staleTime: 60_000 }).data;
  const [date, setDate] = useState<string | null>(voucher?.date ?? todayIso());
  const [description, setDescription] = useState(voucher?.description ?? '');
  const [lines, setLines] = useState<Line[]>(() =>
    voucher
      ? [
          ...voucher.lines.map((l) => ({
            key: ++lineSeq,
            account: null as Account | null,
            accountId: l.accountId,
            detail: l.detailId ? { id: l.detailId, label: l.detailName ?? '' } : null,
            debit: l.debit || null,
            credit: l.credit || null,
            description: l.description,
          })),
          blankLine(),
        ]
      : [blankLine(), blankLine()],
  );
  // Accounts arrive asynchronously; resolve the loaded lines' accounts once they do.
  const resolved = useMemo(
    () =>
      lines.map((l) =>
        l.account || !('accountId' in l)
          ? l
          : {
              ...l,
              account: accounts?.find((a) => a.id === (l as Line & { accountId: number }).accountId) ?? null,
            },
      ),
    [lines, accounts],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const update = (key: number, patch: Partial<Line>) => {
    const next = resolved.map((l) => (l.key === key ? { ...l, ...patch } : l));
    if (!isBlank(next[next.length - 1]!)) next.push(blankLine());
    setLines(next);
  };
  const filled = resolved.filter((l) => !isBlank(l));
  const debit = filled.reduce((a, l) => a + (l.debit ?? 0), 0);
  const credit = filled.reduce((a, l) => a + (l.credit ?? 0), 0);
  const diff = debit - credit;
  const body = () => ({
    date,
    description,
    lines: filled.map((l) => ({
      accountId: l.account?.id,
      detailId: l.detail?.id ?? null,
      debit: l.debit ?? 0,
      credit: l.credit ?? 0,
      description: l.description || description,
    })),
  });
  const save = useAction(
    async (post: boolean) => {
      if (!voucher)
        return api.post<{ id: number; number: number }>(`/vouchers${post ? '?post=1' : ''}`, body());
      await api.put(`/vouchers/${voucher.id}`, body());
      if (post) await api.post(`/vouchers/${voucher.id}/confirm`);
      return { id: voucher.id, number: voucher.number };
    },
    {
      success: (r) => `سند ${fa(r.number)} ذخیره شد`,
      onSuccess: (r, post) => (post || !voucher ? nav(`/vouchers/${r.id}`, { replace: true }) : undefined),
      onError: (e) => setErrors(e.fields),
    },
  );
  const remove = useAction(() => api.del(`/vouchers/${voucher!.id}`), {
    success: 'سند حذف شد',
    onSuccess: () => nav('/vouchers', { replace: true }),
  });
  // Index of a filled line in the request body, for mapping server errors (lines.N.*) back.
  const bodyIndex = (l: Line) => filled.indexOf(l);
  return (
    <>
      <PageHeader
        back={<BackLink to="/vouchers">اسناد حسابداری</BackLink>}
        title={voucher ? `سند موقت شماره ${fa(voucher.number)}` : 'سند حسابداری جدید'}
        subtitle="سند موقت قابل ویرایش است؛ پس از قطعی شدن فقط با سند معکوس اصلاح می‌شود."
        actions={
          voucher && (
            <>
              <PrintButton href={`/print/voucher/${voucher.id}`} />
              <Button
                variant="danger"
                icon={<Trash2 className="size-4" />}
                loading={remove.isPending}
                onClick={async () => {
                  if (
                    await confirm({
                      title: 'حذف سند موقت',
                      message: 'این سند حذف می‌شود. ادامه می‌دهید؟',
                      confirmLabel: 'حذف',
                      danger: true,
                    })
                  )
                    remove.mutate(undefined);
                }}
              >
                حذف
              </Button>
            </>
          )
        }
      />
      <div className="flex flex-col gap-4">
        <FormSection title="مشخصات سند">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <Field label="تاریخ" error={errors.date}>
              {(id) => <DateInput id={id} value={date} onChange={setDate} invalid={!!errors.date} />}
            </Field>
            <Field label="شرح سند" required error={errors.description} className="md:col-span-3">
              {(id) => (
                <TextInput
                  id={id}
                  value={description}
                  invalid={!!errors.description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              )}
            </Field>
          </div>
        </FormSection>
        <Card padded={false}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem] text-sm">
              <thead className="bg-surface-2 text-xs text-ink-2">
                <tr>
                  <th className="w-10 px-2 py-2 text-start font-medium">#</th>
                  <th className="w-72 px-2 py-2 text-start font-medium">حساب معین</th>
                  <th className="w-52 px-2 py-2 text-start font-medium">تفصیلی</th>
                  <th className="px-2 py-2 text-start font-medium">شرح ردیف</th>
                  <th className="w-40 px-2 py-2 text-end font-medium">بدهکار (تومان)</th>
                  <th className="w-40 px-2 py-2 text-end font-medium">بستانکار (تومان)</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {resolved.map((l, i) => {
                  const n = bodyIndex(l);
                  const err = (f: string) => (n >= 0 ? errors[`lines.${n}.${f}`] : undefined);
                  const rowError = n >= 0 ? errors[`lines.${n}`] : undefined;
                  return (
                    <tr key={l.key} className="border-t border-line align-top">
                      <td className="num px-2 py-2 text-ink-3">{fa(i + 1)}</td>
                      <td className="px-2 py-1.5">
                        <AccountPicker
                          value={l.account?.id ?? null}
                          invalid={!!err('accountId')}
                          onPick={(a) =>
                            update(l.key, {
                              account: a,
                              detail: a?.detailKind === l.account?.detailKind ? l.detail : null,
                            })
                          }
                        />
                        {(err('accountId') || rowError) && (
                          <p className="mt-1 text-xs text-bad-ink">{err('accountId') ?? rowError}</p>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        {l.account?.detailKind ? (
                          <DetailPicker
                            kind={l.account.detailKind}
                            value={l.detail}
                            invalid={!!err('detailId')}
                            onPick={(d) => update(l.key, { detail: d })}
                          />
                        ) : (
                          <span className="block py-2 text-xs text-ink-3">—</span>
                        )}
                        {err('detailId') && <p className="mt-1 text-xs text-bad-ink">{err('detailId')}</p>}
                      </td>
                      <td className="px-2 py-1.5">
                        <TextInput
                          aria-label={`شرح ردیف ${fa(i + 1)}`}
                          value={l.description}
                          placeholder={description}
                          onChange={(e) => update(l.key, { description: e.target.value })}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <MoneyInput
                          words={false}
                          aria-label={`بدهکار ردیف ${fa(i + 1)}`}
                          value={l.debit}
                          onChange={(v) => update(l.key, { debit: v, credit: v ? null : l.credit })}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <MoneyInput
                          words={false}
                          aria-label={`بستانکار ردیف ${fa(i + 1)}`}
                          value={l.credit}
                          onChange={(v) => update(l.key, { credit: v, debit: v ? null : l.debit })}
                        />
                      </td>
                      <td className="px-1 py-1.5">
                        {!isBlank(l) && (
                          <IconButton
                            label="حذف ردیف"
                            onClick={() => setLines(resolved.filter((x) => x.key !== l.key))}
                          >
                            <Trash2 className="size-4" />
                          </IconButton>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t-2 border-line-strong bg-surface-2 font-semibold">
                <tr>
                  <td colSpan={4} className="px-3 py-2.5">
                    {diff === 0 ? (
                      debit > 0 && <Badge tone="good">سند تراز است</Badge>
                    ) : (
                      <span className="flex items-center gap-2">
                        <Badge tone="bad">اختلاف {fa(Math.abs(diff) / 10)} تومان</Badge>
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Scale className="size-3.5" />}
                          onClick={() => {
                            const last = resolved.filter((x) => x.account).at(-1);
                            if (!last) return;
                            const own = (last.debit ?? 0) - (last.credit ?? 0);
                            const want = own - diff;
                            update(
                              last.key,
                              want >= 0
                                ? { debit: want || null, credit: null }
                                : { credit: -want, debit: null },
                            );
                          }}
                        >
                          تراز با آخرین ردیف
                        </Button>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-end">
                    <Amount rial={debit} />
                  </td>
                  <td className="px-3 py-2.5 text-end">
                    <Amount rial={credit} />
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
          {(errors[''] || errors.lines) && (
            <p className="px-4 pb-3 text-sm text-bad-ink">{errors[''] ?? errors.lines}</p>
          )}
        </Card>
        <div className="flex justify-end gap-2">
          <Button
            variant="secondary"
            loading={save.isPending && save.variables === false}
            onClick={() => save.mutate(false)}
          >
            ذخیره موقت
          </Button>
          <Button
            loading={save.isPending && save.variables === true}
            disabled={diff !== 0 || debit === 0}
            onClick={() => save.mutate(true)}
          >
            ذخیره و قطعی
          </Button>
        </div>
      </div>
    </>
  );
}

// ———————————————————————————————— Chart of accounts and detail accounts

const NATURE = { debit: 'بدهکار', credit: 'بستانکار', none: '—' } as const;

export function AccountsPage() {
  const [tab, setTab] = useState<'chart' | 'details' | 'posting'>('chart');
  return (
    <>
      <PageHeader
        title="حساب‌ها"
        subtitle="کدینگ سه‌سطحی گروه، کل و معین؛ و حساب‌های تفصیلی اشخاص، صندوق، بانک و مراکز هزینه"
      />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'chart', label: 'کدینگ حساب‌ها' },
          { value: 'details', label: 'حساب‌های تفصیلی' },
          { value: 'posting', label: 'حساب‌های سندهای خودکار' },
        ]}
      />
      {tab === 'chart' ? <ChartOfAccounts /> : tab === 'details' ? <DetailAccounts /> : <PostingAccounts />}
    </>
  );
}

/**
 * Which account each automatic voucher (sale, purchase, payment, stock…) uses. Changing one affects
 * vouchers from now on; earlier ones keep their accounts.
 */
function PostingAccounts() {
  const { can } = useSession();
  const editable = can('accounting.write');
  const list = useApi<PostingAccount[]>('/posting-accounts');
  const accounts = useApi<Account[]>('/accounts', undefined, { staleTime: 60_000 }).data ?? [];
  // Only what the user changed on this screen; everything else shows as the server has it.
  const [edits, setEdits] = useState<Partial<Record<PostingRole, string>>>({});
  const rows = list.data ?? [];
  const codeOf = (p: PostingAccount) => edits[p.role] ?? p.code;
  const changed = rows.filter((p) => codeOf(p) !== p.code);
  const save = useAction(
    () =>
      api.put<PostingAccount[]>(
        '/posting-accounts',
        Object.fromEntries(rows.map((p) => [p.role, codeOf(p)])),
      ),
    {
      success: 'حساب‌های سندهای خودکار ذخیره شد',
      onSuccess: () => setEdits({}),
    },
  );
  if (!list.data) return <div className="py-20 text-center text-ink-3">در حال بارگذاری…</div>;
  return (
    <div className="flex flex-col gap-4 pb-20">
      <p className="text-sm text-ink-2">
        فروش، خرید، دریافت و پرداخت و جابه‌جایی کالا خودشان سند می‌زنند. اینجا مشخص می‌کنید هر کدام در کدام حساب
        معین بنشیند. تغییر از سند بعدی اثر دارد و سندهای قبلی همان‌طور می‌مانند.
      </p>
      {POSTING_GROUPS.map((title, group) => (
        <FormSection key={title} title={title}>
          <div className="flex flex-col divide-y divide-line">
            {rows
              .filter((p) => POSTING_ROLES[p.role].group === group)
              .map((p) => {
                const role = POSTING_ROLES[p.role];
                const code = codeOf(p);
                const current = accounts.find((a) => a.code === code);
                const id = `posting-${p.role}`;
                return (
                  <div key={p.role} className="grid items-center gap-2 py-3 md:grid-cols-[1fr_22rem]">
                    <div>
                      <label htmlFor={id} className="font-medium">
                        {role.label}
                      </label>
                      <div className="text-sm text-ink-3">{role.hint}</div>
                    </div>
                    <div className="flex flex-col gap-1">
                      {editable ? (
                        <AccountPicker
                          id={id}
                          value={current?.id ?? null}
                          onPick={(a) => a && setEdits((e) => ({ ...e, [p.role]: a.code }))}
                        />
                      ) : (
                        <span id={id}>
                          {fa(code)} — {current?.name ?? p.account?.name ?? 'حساب پیدا نشد'}
                        </span>
                      )}
                      {code !== p.defaultCode && (
                        <div className="flex items-center gap-2 text-xs text-ink-3">
                          <span>پیش‌فرض برنامه: {fa(p.defaultCode)}</span>
                          {editable && (
                            <button
                              type="button"
                              className="text-primary hover:underline"
                              onClick={() => setEdits((e) => ({ ...e, [p.role]: p.defaultCode }))}
                            >
                              برگرداندن به پیش‌فرض
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
          </div>
        </FormSection>
      ))}
      {editable && changed.length > 0 && (
        <div className="sticky bottom-4 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3 shadow-card">
          <span className="text-sm">{fa(changed.length)} حساب تغییر کرده است</span>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setEdits({})} disabled={save.isPending}>
              انصراف
            </Button>
            <Button loading={save.isPending} onClick={() => save.mutate(undefined)} data-page-save>
              ذخیره
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

type AccountDialogState = { mode: 'create'; parent: Account | null } | { mode: 'edit'; account: Account };

function nextChildCode(parent: Account | null, all: Account[]): string {
  const siblings = all
    .filter((a) => a.parentId === (parent?.id ?? null))
    .map((a) => Number(a.code.slice(parent?.code.length ?? 0)));
  const next = (siblings.length ? Math.max(...siblings) : 0) + 1;
  return parent ? parent.code + String(next).padStart(2, '0') : String(next);
}

function ChartOfAccounts() {
  const { can } = useSession();
  const list = useApi<Account[]>('/accounts');
  const all = list.data ?? [];
  const [q, setQ] = useState('');
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [dialog, setDialog] = useState<AccountDialogState | null>(null);
  const byId = new Map(all.map((a) => [a.id, a]));
  const hidden = (a: Account): boolean => {
    for (let p = a.parentId; p !== null; p = byId.get(p)?.parentId ?? null) if (collapsed.has(p)) return true;
    return false;
  };
  const term = q.trim();
  const rows = term
    ? all.filter((a) => a.code.startsWith(term) || a.name.includes(term))
    : all.filter((a) => !hidden(a));
  const hasChildren = new Set(all.map((a) => a.parentId));
  const toggle = (id: number) =>
    setCollapsed((c) => (c.has(id) ? new Set([...c].filter((x) => x !== id)) : new Set([...c, id])));
  const columns: Column<Account>[] = [
    {
      key: 'name',
      header: 'حساب',
      cell: (a) => (
        <span
          className={cx(
            'flex items-center gap-1.5',
            a.level === 1 && 'font-bold',
            a.level === 2 && 'font-semibold',
            !a.isActive && 'text-ink-3 line-through',
          )}
          style={{ paddingInlineStart: term ? 0 : (a.level - 1) * 24 }}
        >
          {hasChildren.has(a.id) && !term ? (
            <IconButton label={collapsed.has(a.id) ? 'باز کردن' : 'بستن'} onClick={() => toggle(a.id)}>
              {collapsed.has(a.id) ? <ChevronLeft className="size-4" /> : <ChevronDown className="size-4" />}
            </IconButton>
          ) : (
            <span className="inline-block w-7" />
          )}
          <span className="num text-ink-3">{fa(a.code)}</span>
          {a.name}
          {a.isSystem && <Lock className="size-3 text-ink-3" aria-label="حساب سیستمی" />}
        </span>
      ),
    },
    { key: 'lvl', header: 'سطح', cell: (a) => <span className="text-ink-2">{ACCOUNT_LEVELS[a.level]}</span> },
    { key: 'type', header: 'نوع', cell: (a) => ACCOUNT_TYPES[a.type] },
    { key: 'nat', header: 'ماهیت', cell: (a) => NATURE[a.nature] },
    {
      key: 'det',
      header: 'تفصیلی',
      cell: (a) =>
        a.detailKind ? (
          <Badge tone={a.detailRequired ? 'primary' : 'neutral'}>{DETAIL_KINDS[a.detailKind]}</Badge>
        ) : (
          ''
        ),
    },
    {
      key: 'x',
      header: '',
      align: 'end',
      cell: (a) => (
        <span className="flex justify-end gap-1">
          <Link
            to={`/ledger?accountId=${a.id}`}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-2 hover:bg-surface-2 hover:text-primary"
          >
            <BookOpen className="size-3.5" />
            گردش
          </Link>
          {can('accounting.write') && a.level < 3 && (
            <Button
              size="sm"
              variant="ghost"
              icon={<Plus className="size-3.5" />}
              onClick={() => setDialog({ mode: 'create', parent: a })}
            >
              زیرحساب
            </Button>
          )}
          {can('accounting.write') && (
            <Button size="sm" variant="ghost" onClick={() => setDialog({ mode: 'edit', account: a })}>
              ویرایش
            </Button>
          )}
        </span>
      ),
    },
  ];
  return (
    <Card padded={false}>
      <Toolbar>
        <SearchBox className="w-full sm:w-64" value={q} onChange={setQ} placeholder="کد یا نام حساب…" />
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setCollapsed(new Set(all.filter((a) => a.level === 2).map((a) => a.id)))}
        >
          بستن معین‌ها
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setCollapsed(new Set())}>
          باز کردن همه
        </Button>
        <span className="grow" />
        {can('accounting.write') && (
          <Button
            size="sm"
            icon={<Plus className="size-4" />}
            onClick={() => setDialog({ mode: 'create', parent: null })}
          >
            گروه جدید
          </Button>
        )}
      </Toolbar>
      <DataTable columns={columns} rows={rows} rowKey={(a) => a.id} loading={list.isFetching} dense />
      {dialog && <AccountDialog state={dialog} all={all} onClose={() => setDialog(null)} />}
    </Card>
  );
}

function AccountDialog({
  state,
  all,
  onClose,
}: {
  state: AccountDialogState;
  all: Account[];
  onClose: () => void;
}) {
  const parent = state.mode === 'create' ? state.parent : null;
  const level = state.mode === 'edit' ? state.account.level : parent ? parent.level + 1 : 1;
  const fields: FieldDef[] = [
    {
      name: 'code',
      label: 'کد حساب',
      type: 'ltr',
      required: true,
      hint: parent ? `با کد «${fa(parent.code)}» شروع می‌شود` : 'یک رقم',
    },
    { name: 'name', label: 'نام حساب', required: true },
    ...(state.mode === 'create' && level === 1
      ? [
          {
            name: 'type',
            label: 'نوع حساب',
            type: 'select' as const,
            options: Object.entries(ACCOUNT_TYPES).map(([value, label]) => ({ value, label })),
          },
        ]
      : []),
    {
      name: 'nature',
      label: 'ماهیت',
      type: 'select',
      options: Object.entries(NATURE).map(([value, label]) => ({
        value,
        label: value === 'none' ? 'بدون ماهیت' : label,
      })),
    },
    ...(level === 3
      ? [
          {
            name: 'detailKind',
            label: 'حساب تفصیلی',
            type: 'select' as const,
            options: Object.entries(DETAIL_KINDS).map(([value, label]) => ({ value, label })),
          },
          { name: 'detailRequired', label: 'انتخاب تفصیلی در سند الزامی است', type: 'checkbox' as const },
        ]
      : []),
    { name: 'isActive', label: 'فعال', type: 'checkbox' },
  ];
  const initial =
    state.mode === 'edit'
      ? {
          code: state.account.code,
          name: state.account.name,
          nature: state.account.nature,
          detailKind: state.account.detailKind,
          detailRequired: state.account.detailRequired,
          isActive: state.account.isActive,
        }
      : {
          code: nextChildCode(parent, all),
          name: '',
          parentId: parent?.id ?? null,
          type: parent?.type ?? 'expense',
          nature: parent?.nature ?? 'debit',
          detailKind: null,
          detailRequired: false,
          isActive: true,
        };
  return (
    <EntityDialog
      open
      onClose={onClose}
      editing={state.mode === 'edit'}
      title={
        state.mode === 'edit'
          ? `ویرایش ${state.account.name}`
          : parent
            ? `زیرحساب ${parent.name} (${ACCOUNT_LEVELS[level as 2 | 3]})`
            : 'گروه حساب جدید'
      }
      fields={fields}
      initial={initial}
      submit={(v) => {
        const clean = { ...v, nature: v.nature ?? undefined, type: v.type ?? undefined };
        return state.mode === 'edit'
          ? api.put(`/accounts/${state.account.id}`, clean)
          : api.post('/accounts', clean);
      }}
    />
  );
}

function DetailAccounts() {
  const { can } = useSession();
  const [kind, setKind] = useState<DetailKind | ''>('');
  const [q, setQ] = useState('');
  const list = useApi<DetailAccount[]>('/details', { kind: kind || undefined, q: q || undefined });
  const [editing, setEditing] = useState<DetailAccount | 'new' | null>(null);
  return (
    <Card padded={false}>
      <Toolbar>
        <SearchBox className="w-full sm:w-64" value={q} onChange={setQ} placeholder="نام یا کد تفصیلی…" />
        <Select className="w-auto" value={kind} onChange={(e) => setKind(e.target.value as DetailKind | '')}>
          <option value="">همه انواع</option>
          {Object.entries(DETAIL_KINDS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
        <span className="grow" />
        {can('accounting.write') && (
          <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
            مرکز هزینه جدید
          </Button>
        )}
      </Toolbar>
      <DataTable
        rows={list.data}
        rowKey={(d) => d.id}
        loading={list.isFetching}
        dense
        columns={[
          { key: 'c', header: 'کد', cell: (d) => <span className="num">{fa(d.code)}</span> },
          {
            key: 'n',
            header: 'نام',
            cell: (d) => <span className={d.isActive ? '' : 'text-ink-3 line-through'}>{d.name}</span>,
          },
          { key: 'k', header: 'نوع', cell: (d) => <Badge>{DETAIL_KINDS[d.kind]}</Badge> },
          {
            key: 'x',
            header: '',
            align: 'end',
            cell: (d) => (
              <span className="flex justify-end gap-1">
                <Link
                  to={`/ledger?detailId=${d.id}`}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-2 hover:bg-surface-2 hover:text-primary"
                >
                  <BookOpen className="size-3.5" />
                  گردش
                </Link>
                {can('accounting.write') && d.kind === 'cost_center' && (
                  <Button size="sm" variant="ghost" onClick={() => setEditing(d)}>
                    ویرایش
                  </Button>
                )}
              </span>
            ),
          },
        ]}
      />
      {editing && (
        <EntityDialog
          open
          onClose={() => setEditing(null)}
          editing={editing !== 'new'}
          title={editing === 'new' ? 'مرکز هزینه جدید' : `ویرایش ${editing.name}`}
          fields={[
            { name: 'name', label: 'نام', required: true },
            { name: 'isActive', label: 'فعال', type: 'checkbox' },
          ]}
          initial={
            editing === 'new'
              ? { name: '', isActive: true }
              : { name: editing.name, isActive: editing.isActive }
          }
          submit={(v) =>
            editing === 'new' ? api.post('/cost-centers', v) : api.put(`/details/${editing.id}`, v)
          }
        />
      )}
      <p className="border-t border-line px-4 py-3 text-xs text-ink-3">
        تفصیلی اشخاص، صندوق‌ها و حساب‌های بانکی هنگام تعریف آن‌ها خودکار ساخته می‌شود و نامشان همراه آن‌ها تغییر
        می‌کند.
      </p>
    </Card>
  );
}

// ———————————————————————————————— Reports

type PeriodFilter = { fiscalYearId: number | null; from: string | null; to: string | null };

function PeriodToolbar({
  value,
  onChange,
  children,
}: {
  value: PeriodFilter;
  onChange: (v: PeriodFilter) => void;
  children?: React.ReactNode;
}) {
  return (
    <Toolbar>
      <FiscalYearSelect
        value={value.fiscalYearId}
        onChange={(fiscalYearId) => onChange({ ...value, fiscalYearId })}
      />
      <DateRange from={value.from} to={value.to} onChange={(r) => onChange({ ...value, ...r })} />
      {children}
    </Toolbar>
  );
}

/** Splits a debit-positive balance into the debit or credit column. */
const side = (n: number) => ({ debit: Math.max(n, 0), credit: Math.max(-n, 0) });

export function TrialBalancePage() {
  const nav = useNavigate();
  const [period, setPeriod] = useState<PeriodFilter>({ fiscalYearId: null, from: null, to: null });
  const [level, setLevel] = useState(3);
  const data = useApi<TrialBalanceRow[]>('/reports/trial-balance', { ...period, level });
  const rows = data.data ?? [];
  const sum = (f: (r: TrialBalanceRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  const t = {
    od: sum((r) => side(r.opening).debit),
    oc: sum((r) => side(r.opening).credit),
    d: sum((r) => r.debit),
    c: sum((r) => r.credit),
    cd: sum((r) => side(r.closing).debit),
    cc: sum((r) => side(r.closing).credit),
  };
  const money = (n: number) => (n ? <Amount rial={n} /> : <span className="text-ink-3">—</span>);
  const balanced = t.d === t.c && t.cd === t.cc;
  return (
    <>
      <PageHeader
        title="تراز آزمایشی شش‌ستونی"
        subtitle="مانده ابتدای دوره، گردش دوره و مانده پایان دوره"
        actions={
          <ExportButton
            name="تراز آزمایشی"
            rows={rows}
            columns={[
              { key: 'code', header: 'کد', value: (r) => r.code },
              { key: 'name', header: 'نام حساب', value: (r) => r.name },
              { key: 'od', header: 'مانده اول بدهکار', kind: 'money', value: (r) => side(r.opening).debit },
              {
                key: 'oc',
                header: 'مانده اول بستانکار',
                kind: 'money',
                value: (r) => side(r.opening).credit,
              },
              { key: 'd', header: 'گردش بدهکار', kind: 'money', value: (r) => r.debit },
              { key: 'c', header: 'گردش بستانکار', kind: 'money', value: (r) => r.credit },
              { key: 'cd', header: 'مانده بدهکار', kind: 'money', value: (r) => side(r.closing).debit },
              { key: 'cc', header: 'مانده بستانکار', kind: 'money', value: (r) => side(r.closing).credit },
            ]}
          />
        }
      />
      <Card padded={false}>
        <PeriodToolbar value={period} onChange={setPeriod}>
          <Select className="w-auto" value={level} onChange={(e) => setLevel(Number(e.target.value))}>
            <option value={1}>سطح گروه</option>
            <option value={2}>سطح کل</option>
            <option value={3}>سطح معین</option>
            <option value={4}>سطح تفصیلی</option>
          </Select>
          <span className="grow" />
          {rows.length > 0 &&
            (balanced ? <Badge tone="good">تراز است</Badge> : <Badge tone="bad">تراز نیست</Badge>)}
        </PeriodToolbar>
        <DataTable
          rows={rows}
          rowKey={(r, i) => `${r.accountId}-${r.detailId}-${i}`}
          loading={data.isFetching}
          dense
          onRowClick={(r) =>
            nav(
              r.detailId
                ? `/ledger?detailId=${r.detailId}${r.accountId ? `&accountId=${r.accountId}` : ''}`
                : `/ledger?accountId=${r.accountId}`,
            )
          }
          columns={[
            { key: 'c', header: 'کد', cell: (r) => <span className="num text-ink-3">{fa(r.code)}</span> },
            {
              key: 'n',
              header: 'حساب',
              cell: (r) => <span className={r.level === 1 ? 'font-semibold' : ''}>{r.name}</span>,
              footer: 'جمع',
            },
            {
              key: 'od',
              header: 'مانده اول — بدهکار',
              align: 'end',
              cell: (r) => money(side(r.opening).debit),
              footer: money(t.od),
            },
            {
              key: 'oc',
              header: 'مانده اول — بستانکار',
              align: 'end',
              cell: (r) => money(side(r.opening).credit),
              footer: money(t.oc),
            },
            {
              key: 'd',
              header: 'گردش بدهکار',
              align: 'end',
              cell: (r) => money(r.debit),
              footer: money(t.d),
            },
            {
              key: 'cr',
              header: 'گردش بستانکار',
              align: 'end',
              cell: (r) => money(r.credit),
              footer: money(t.c),
            },
            {
              key: 'cd',
              header: 'مانده — بدهکار',
              align: 'end',
              cell: (r) => money(side(r.closing).debit),
              footer: money(t.cd),
            },
            {
              key: 'cc',
              header: 'مانده — بستانکار',
              align: 'end',
              cell: (r) => money(side(r.closing).credit),
              footer: money(t.cc),
            },
          ]}
        />
      </Card>
    </>
  );
}

export function LedgerPage() {
  const [params, setParams] = useSearchParams();
  const accountId = params.get('accountId') ? Number(params.get('accountId')) : null;
  const detailId = params.get('detailId') ? Number(params.get('detailId')) : null;
  const [period, setPeriod] = useState<PeriodFilter>({ fiscalYearId: null, from: null, to: null });
  const details = useApi<DetailAccount[]>(detailId ? '/details' : null).data;
  const detail = details?.find((d) => d.id === detailId);
  const data = useApi<Ledger>(accountId || detailId ? '/reports/ledger' : null, {
    ...period,
    accountId,
    detailId,
  });
  const l = data.data;
  const setParam = (k: string, v: number | null) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, String(v));
    else next.delete(k);
    setParams(next, { replace: true });
  };
  const balance = (n: number) => (
    <span className="inline-flex items-center gap-1.5">
      <Amount rial={Math.abs(n)} />
      <span className="text-[0.6875rem] text-ink-3">{n > 0 ? 'بد' : n < 0 ? 'بس' : ''}</span>
    </span>
  );
  return (
    <>
      <PageHeader
        title="دفتر حساب (گردش حساب)"
        subtitle="هر سطح حساب یا یک تفصیلی؛ با مانده لحظه‌ای"
        actions={
          l && (
            <ExportButton<LedgerRow | null>
              name="دفتر حساب"
              rows={[null, ...l.rows]}
              columns={[
                { key: 'date', header: 'تاریخ', kind: 'date', value: (r) => r?.date },
                { key: 'voucher', header: 'سند', value: (r) => r?.voucherNumber },
                { key: 'account', header: 'حساب', value: (r) => r && `${r.accountCode} ${r.accountName}` },
                { key: 'detail', header: 'تفصیلی', value: (r) => r?.detailName },
                {
                  key: 'description',
                  header: 'شرح',
                  value: (r) => (r ? r.description : 'مانده ابتدای دوره'),
                },
                { key: 'debit', header: 'بدهکار', kind: 'money', value: (r) => r?.debit },
                { key: 'credit', header: 'بستانکار', kind: 'money', value: (r) => r?.credit },
                {
                  key: 'balance',
                  header: 'مانده',
                  kind: 'money',
                  sum: false,
                  value: (r) => (r ? r.balance : l.opening),
                },
              ]}
            />
          )
        }
      />
      <Card padded={false}>
        <PeriodToolbar value={period} onChange={setPeriod}>
          <div className="w-72">
            <AccountPicker anyLevel value={accountId} onPick={(a) => setParam('accountId', a?.id ?? null)} />
          </div>
          <div className="w-60">
            <DetailPicker
              kind={null}
              value={detailId ? { id: detailId, label: detail?.name ?? '…' } : null}
              onPick={(d) => setParam('detailId', d?.id ?? null)}
            />
          </div>
        </PeriodToolbar>
        {!accountId && !detailId ? (
          <EmptyState icon={<BookOpen />} title="یک حساب یا تفصیلی انتخاب کنید">
            گردش حساب از ابتدای سال مالی با مانده هر ردیف نمایش داده می‌شود.
          </EmptyState>
        ) : (
          <>
            {l && (
              <div className="grid grid-cols-2 gap-4 border-b border-line p-4 sm:grid-cols-4">
                <Stat label="مانده ابتدای دوره">{balance(l.opening)}</Stat>
                <Stat label="گردش بدهکار">
                  <Amount rial={l.debit} />
                </Stat>
                <Stat label="گردش بستانکار">
                  <Amount rial={l.credit} />
                </Stat>
                <Stat label="مانده پایان دوره" strong>
                  {balance(l.closing)}
                </Stat>
              </div>
            )}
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
                {
                  key: 'a',
                  header: 'حساب',
                  cell: (r) => (
                    <span className="text-ink-2">
                      <span className="num">{fa(r.accountCode)}</span> {r.accountName}
                    </span>
                  ),
                },
                { key: 't', header: 'تفصیلی', cell: (r) => r.detailName ?? '' },
                { key: 's', header: 'شرح', cell: (r) => fa(r.description) },
                {
                  key: 'dr',
                  header: 'بدهکار',
                  align: 'end',
                  cell: (r) => (r.debit ? <Amount rial={r.debit} /> : ''),
                },
                {
                  key: 'cr',
                  header: 'بستانکار',
                  align: 'end',
                  cell: (r) => (r.credit ? <Amount rial={r.credit} /> : ''),
                },
                { key: 'b', header: 'مانده', align: 'end', cell: (r) => balance(r.balance) },
              ]}
            />
          </>
        )}
      </Card>
    </>
  );
}

function Stat({ label, children, strong }: { label: string; children: React.ReactNode; strong?: boolean }) {
  return (
    <div>
      <div className="text-xs text-ink-3">{label}</div>
      <div className={cx('mt-1', strong ? 'text-lg font-bold' : 'font-medium')}>{children}</div>
    </div>
  );
}

export function StatementsPage() {
  const [tab, setTab] = useState<'income' | 'balance'>('income');
  const [period, setPeriod] = useState<PeriodFilter>({ fiscalYearId: null, from: null, to: null });
  const income = useApi<IncomeStatement>(tab === 'income' ? '/reports/income-statement' : null, period).data;
  const sheet = useApi<BalanceSheet>(tab === 'balance' ? '/reports/balance-sheet' : null, {
    fiscalYearId: period.fiscalYearId,
    to: period.to,
  }).data;
  const lines: StatementExportRow[] =
    tab === 'income'
      ? income
        ? [
            ...statementRows(income.revenue),
            ...statementRows(income.cogs, true),
            { section: '', code: '', name: 'سود ناخالص', amount: income.grossProfit },
            ...statementRows(income.expenses, true),
            {
              section: '',
              code: '',
              name: income.netProfit >= 0 ? 'سود خالص' : 'زیان خالص',
              amount: income.netProfit,
            },
          ]
        : []
      : sheet
        ? [
            ...statementRows(sheet.assets),
            ...statementRows(sheet.liabilities),
            ...statementRows(sheet.equity),
            { section: '', code: '', name: 'سود (زیان) دوره جاری', amount: sheet.currentProfit },
            {
              section: '',
              code: '',
              name: 'جمع بدهی‌ها و حقوق مالکانه',
              amount: sheet.liabilities.total + sheet.equity.total + sheet.currentProfit,
            },
          ]
        : [];
  return (
    <>
      <PageHeader
        title="صورت‌های مالی"
        actions={
          <>
            {lines.length > 0 && (
              <ExportButton<StatementExportRow>
                name={tab === 'income' ? 'صورت سود و زیان' : 'ترازنامه'}
                rows={lines}
                defaults={{ totals: false }}
                columns={[
                  { key: 'section', header: 'بخش', value: (r) => r.section },
                  { key: 'code', header: 'کد', value: (r) => r.code },
                  { key: 'name', header: 'شرح', value: (r) => r.name },
                  { key: 'amount', header: 'مبلغ', kind: 'money', value: (r) => r.amount },
                ]}
              />
            )}
            <span className="max-sm:hidden">
              <Button variant="ghost" icon={<Printer className="size-4" />} onClick={() => window.print()}>
                چاپ
              </Button>
            </span>
          </>
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'income', label: 'صورت سود و زیان' },
          { value: 'balance', label: 'ترازنامه' },
        ]}
      />
      <Card padded={false} className="no-print mb-4">
        <PeriodToolbar value={period} onChange={setPeriod} />
      </Card>
      {tab === 'income' && income && (
        <div className="mx-auto flex max-w-3xl flex-col gap-4">
          <p className="text-center text-sm text-ink-2">
            از <JDate iso={income.from} long /> تا <JDate iso={income.to} long />
          </p>
          <Section s={income.revenue} />
          <Section s={income.cogs} negative />
          <TotalRow label="سود ناخالص" value={income.grossProfit} />
          <Section s={income.expenses} negative />
          <TotalRow label={income.netProfit >= 0 ? 'سود خالص' : 'زیان خالص'} value={income.netProfit} hero />
        </div>
      )}
      {tab === 'balance' && sheet && (
        <>
          <p className="mb-3 text-center text-sm text-ink-2">
            به تاریخ <JDate iso={sheet.date} long />
            {sheet.difference !== 0 && (
              <Badge tone="bad">
                اختلاف <Amount rial={sheet.difference} />
              </Badge>
            )}
          </p>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="flex flex-col gap-4">
              <Section s={sheet.assets} />
              <TotalRow label="جمع دارایی‌ها" value={sheet.assets.total} hero />
            </div>
            <div className="flex flex-col gap-4">
              <Section s={sheet.liabilities} />
              <Section s={sheet.equity} />
              <TotalRow label="سود (زیان) دوره جاری" value={sheet.currentProfit} />
              <TotalRow
                label="جمع بدهی‌ها و حقوق مالکانه"
                value={sheet.liabilities.total + sheet.equity.total + sheet.currentProfit}
                hero
              />
            </div>
          </div>
        </>
      )}
    </>
  );
}

type StatementExportRow = { section: string; code: string; name: string; amount: number };

/** A statement section as file rows: its accounts, then its total (costs as negatives, as on screen). */
function statementRows(s: StatementSection, negative = false): StatementExportRow[] {
  const sign = negative ? -1 : 1;
  return [
    ...s.rows.map((r) => ({ section: s.title, code: r.code, name: r.name, amount: sign * r.amount })),
    { section: s.title, code: '', name: `جمع ${s.title}`, amount: sign * s.total },
  ];
}

function Section({ s, negative }: { s: StatementSection; negative?: boolean }) {
  return (
    <Card title={s.title}>
      <ul className="flex flex-col divide-y divide-line text-sm">
        {s.rows.map((r) => (
          <li key={r.code} className="flex justify-between gap-3 py-1.5">
            <span>
              <span className="num text-ink-3">{fa(r.code)}</span> {r.name}
            </span>
            <Amount rial={negative ? -r.amount : r.amount} negative="paren" />
          </li>
        ))}
        {s.rows.length === 0 && <li className="py-1.5 text-ink-3">—</li>}
      </ul>
      <div className="mt-2 flex justify-between border-t border-line-strong pt-2 font-semibold">
        <span>جمع {s.title}</span>
        <Amount rial={negative ? -s.total : s.total} negative="paren" />
      </div>
    </Card>
  );
}

function TotalRow({ label, value, hero }: { label: string; value: number; hero?: boolean }) {
  return (
    <div
      className={cx(
        'flex items-center justify-between rounded-xl px-4 py-3',
        hero
          ? 'bg-primary-soft text-lg font-bold text-primary-soft-ink'
          : 'border border-line bg-surface font-semibold',
      )}
    >
      <span>{label}</span>
      <Amount rial={value} negative="paren" label />
    </div>
  );
}

// ———————————————————————————————— Fiscal years

export function FiscalYearsPage() {
  const { can } = useSession();
  const { confirm, toast } = useFeedback();
  const list = useApi<FiscalYear[]>('/fiscal-years');
  const [creating, setCreating] = useState(false);
  const close = useAction(
    (id: number) =>
      api.post<{ nextYearId: number; openingVoucherId: number | null }>(`/fiscal-years/${id}/close`),
    { success: 'سال مالی بسته شد و مانده‌ها به سال بعد منتقل شد' },
  );
  const renumber = useAction((id: number) => api.post(`/fiscal-years/${id}/renumber`), {
    success: 'شماره اسناد بر اساس تاریخ مرتب شد',
  });
  const years = list.data ?? [];
  const nextYear = years.length
    ? Math.max(...years.map((y) => isoToJalali(y.startDate).jy)) + 1
    : isoToJalali(todayIso()).jy;
  const manage = can('accounting.close');
  return (
    <>
      <PageHeader
        title="سال‌های مالی"
        subtitle="بستن سال: بستن حساب‌های موقت به سود انباشته، سند اختتامیه و سند افتتاحیه سال بعد"
        actions={
          manage && (
            <Button icon={<Plus className="size-4.5" />} onClick={() => setCreating(true)}>
              سال مالی جدید
            </Button>
          )
        }
      />
      <Card padded={false}>
        <DataTable
          rows={list.data}
          rowKey={(y) => y.id}
          loading={list.isFetching}
          columns={[
            { key: 't', header: 'عنوان', cell: (y) => <span className="font-medium">{y.title}</span> },
            { key: 's', header: 'شروع', cell: (y) => <JDate iso={y.startDate} /> },
            { key: 'e', header: 'پایان', cell: (y) => <JDate iso={y.endDate} /> },
            {
              key: 'st',
              header: 'وضعیت',
              cell: (y) =>
                y.status === 'open' ? (
                  <Badge tone="good">باز</Badge>
                ) : (
                  <Badge icon={<Lock className="size-3" />}>بسته</Badge>
                ),
            },
            {
              key: 'x',
              header: '',
              align: 'end',
              cell: (y) =>
                manage &&
                y.status === 'open' && (
                  <span className="flex justify-end gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={renumber.isPending && renumber.variables === y.id}
                      onClick={async () => {
                        if (
                          await confirm({
                            title: 'مرتب‌سازی شماره اسناد',
                            message: `شماره همه اسناد ${y.title} به ترتیب تاریخ از ۱ بازنویسی می‌شود.`,
                            confirmLabel: 'مرتب کن',
                          })
                        )
                          renumber.mutate(y.id);
                      }}
                    >
                      مرتب‌سازی اسناد
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      loading={close.isPending && close.variables === y.id}
                      onClick={async () => {
                        if (y.endDate > todayIso())
                          toast(
                            'این سال مالی هنوز به پایان نرسیده است؛ پیش از بستن، اسناد آن را کامل کنید.',
                            'info',
                          );
                        if (
                          await confirm({
                            title: `بستن ${y.title}`,
                            message:
                              'پس از بستن، هیچ سندی در این سال ثبت یا ویرایش نمی‌شود. حساب‌های درآمد و هزینه به سود انباشته بسته می‌شوند و مانده حساب‌های دائمی با سند افتتاحیه به سال بعد می‌رود. پیش از این کار پشتیبان بگیرید.',
                            confirmLabel: 'بستن سال مالی',
                            danger: true,
                          })
                        )
                          close.mutate(y.id);
                      }}
                    >
                      بستن سال
                    </Button>
                  </span>
                ),
            },
          ]}
        />
      </Card>
      {creating && <NewFiscalYear suggested={nextYear} onClose={() => setCreating(false)} />}
    </>
  );
}

function NewFiscalYear({ suggested, onClose }: { suggested: number; onClose: () => void }) {
  const [year, setYear] = useState(String(suggested));
  const create = useAction(() => api.post('/fiscal-years', { jalaliYear: Number(year) }), {
    success: 'سال مالی ایجاد شد',
    onSuccess: onClose,
  });
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="سال مالی جدید"
      footer={
        <Button loading={create.isPending} onClick={() => create.mutate(undefined)}>
          ایجاد
        </Button>
      }
    >
      <Field label="سال شمسی" hint="از ۱ فروردین تا پایان اسفند">
        {(id) => (
          <TextInput
            id={id}
            dir="ltr"
            inputMode="numeric"
            value={year}
            onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))}
          />
        )}
      </Field>
    </Dialog>
  );
}
