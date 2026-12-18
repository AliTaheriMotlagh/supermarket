// The event log (رویدادنگاری): who did what, when, to which record, read as sentences; filtered by
// words, record, action, person and day, with one record's whole history a click away.

import { ExternalLink, History, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { AUDIT_ACTIONS, AUDIT_ENTITIES, type AuditEntry } from '#contracts/auth.ts';
import type { Page } from '#contracts/common.ts';
import {
  Amount,
  Badge,
  Button,
  Card,
  DataTable,
  DateRange,
  DescriptionList,
  Dialog,
  fa,
  JDateTime,
  PageHeader,
  Pagination,
  SearchBox,
  Select,
} from '#ui/index.ts';
import { allPages, ExportButton } from '../components/export.tsx';
import { Toolbar } from '../components/page.tsx';
import { useApi, useListState } from '../lib/hooks.ts';

export const actionName = (a: string) => AUDIT_ACTIONS[a]?.label ?? a;
export const entityName = (e: string) => AUDIT_ENTITIES[e] ?? e;

/** Actions about the person themselves, which take no record in their sentence. */
const SELF = new Set(['login', 'logout', 'login_failed', 'change_password', 'bulk_price']);

type Data = Record<string, unknown>;
const dataOf = (e: AuditEntry): Data =>
  e.data && typeof e.data === 'object' && !Array.isArray(e.data) ? (e.data as Data) : {};

/** The record as a reader knows it: «فاکتور فروش شماره ۱۲», «شخص «نمایشگاه»». */
export function recordName(e: AuditEntry): string {
  const d = dataOf(e);
  const kind = entityName(e.entity);
  if (typeof d.number === 'number' || typeof d.number === 'string')
    return `${kind} شماره ${fa(String(d.number))}`;
  if (typeof d.name === 'string' && d.name) return `${kind} «${d.name}»`;
  if (typeof d.username === 'string') return `${kind} «${d.username}»`;
  return e.entityId ? `${kind} ${fa(e.entityId)}` : kind;
}

/** One sentence for the entry: «مریم فاکتور فروش شماره ۱۲ را ثبت کرد». */
export function sentence(e: AuditEntry): string {
  const who = e.userName ?? 'برنامه';
  const past = AUDIT_ACTIONS[e.action]?.past;
  if (!past) return `${who}: ${actionName(e.action)} ${recordName(e)}`;
  return SELF.has(e.action) ? `${who} ${past}` : `${who} ${recordName(e)} را ${past}`;
}

/** Where the record lives in the app, when it has a page of its own. */
export function recordLink(e: AuditEntry): string | null {
  const id = e.entityId;
  if (e.action === 'delete') return null;
  switch (e.entity) {
    case 'invoice':
    case 'invoice_return':
      return id ? `/sales/${id}` : null;
    case 'purchase':
    case 'purchase_return':
      return id ? `/purchases/${id}` : null;
    case 'receipt':
    case 'payment':
    case 'transfer':
      return id ? `/treasury/${id}` : null;
    case 'voucher':
      return id ? `/vouchers/${id}` : null;
    case 'product':
      return id ? `/products/${id}` : null;
    case 'party':
      return id ? `/parties/${id}` : null;
    case 'quote':
      return id ? `/quotes/${id}` : null;
    case 'stock_doc':
      return id ? `/stock-docs/${id}` : null;
    case 'club_member':
      return id ? `/club/${id}` : null;
    case 'cheque':
      return '/cheques';
    case 'shift':
      return '/shifts';
    case 'account':
    case 'detail':
      return '/accounts';
    case 'fiscal_year':
      return '/fiscal-years';
    case 'settings':
      return '/settings';
    case 'user':
    case 'role':
      return '/users';
    default:
      return null;
  }
}

/** What each recorded field is called; fields not named here stay in the technical details. */
const FIELD: Record<string, string> = {
  number: 'شماره',
  name: 'نام',
  code: 'کد',
  amount: 'مبلغ',
  total: 'جمع',
  status: 'وضعیت',
  username: 'نام کاربری',
  fullName: 'نام کامل',
  reason: 'دلیل',
  why: 'چرا',
  description: 'شرح',
  date: 'تاریخ',
  salePrice: 'قیمت فروش',
  consumerPrice: 'قیمت مصرف‌کننده',
  purchasePrice: 'قیمت خرید',
  barcode: 'بارکد',
  isActive: 'فعال',
  isCustomer: 'مشتری',
  isSupplier: 'تأمین‌کننده',
  phone: 'تلفن',
  mobile: 'موبایل',
  quantity: 'مقدار',
  count: 'تعداد',
  points: 'امتیاز',
  role: 'نقش',
  roleId: 'نقش',
  percent: 'درصد',
};
const MONEY = new Set(['amount', 'total', 'salePrice', 'consumerPrice', 'purchasePrice']);

function fieldValue(key: string, v: unknown) {
  if (typeof v === 'boolean') return v ? 'بله' : 'خیر';
  if (MONEY.has(key) && typeof v === 'number') return <Amount rial={v} label />;
  if (typeof v === 'number' || typeof v === 'string') return fa(String(v));
  return null;
}

function changes(e: AuditEntry) {
  return Object.entries(dataOf(e))
    .filter(([k, v]) => FIELD[k] && fieldValue(k, v) !== null)
    .map(([k, v]) => ({ label: FIELD[k]!, value: fieldValue(k, v) }));
}

const NO_FILTERS = { entity: '', entityId: '', action: '', userId: '', from: '', to: '' };

export function AuditPage() {
  const s = useListState(NO_FILTERS);
  const f = s.filters;
  const list = useApi<Page<AuditEntry>>('/audit', s.query);
  const people = useApi<{ id: number; name: string }[]>('/audit/users').data ?? [];
  const [open, setOpen] = useState<AuditEntry | null>(null);
  const filtered = s.q !== '' || Object.values(f).some((v) => v !== '');
  const clear = () => {
    s.setQ('');
    for (const k of Object.keys(NO_FILTERS) as (keyof typeof NO_FILTERS)[]) s.setFilter(k, '');
  };
  const history = (e: AuditEntry) => {
    clear();
    s.setFilter('entity', e.entity);
    s.setFilter('entityId', e.entityId ?? '');
    setOpen(null);
  };
  const sorted = (labels: [string, string][]) => labels.sort((a, b) => a[1].localeCompare(b[1], 'fa'));
  return (
    <>
      <PageHeader
        title="رویدادنگاری"
        subtitle="چه کسی، چه زمانی، چه کاری کرد؛ این فهرست ویرایش‌پذیر نیست"
        actions={
          <ExportButton<AuditEntry>
            name="رویدادنگاری"
            rows={() => allPages<AuditEntry>('/audit', s.query)}
            defaults={{ totals: false }}
            columns={[
              { key: 'at', header: 'زمان', kind: 'datetime', value: (r) => r.at },
              { key: 'user', header: 'کاربر', value: (r) => r.userName ?? 'برنامه' },
              { key: 'action', header: 'عمل', value: (r) => actionName(r.action) },
              { key: 'record', header: 'رکورد', value: (r) => recordName(r) },
              { key: 'sentence', header: 'شرح', value: (r) => sentence(r) },
              {
                key: 'data',
                header: 'جزئیات فنی',
                optional: true,
                value: (r) => (r.data === null || r.data === undefined ? null : JSON.stringify(r.data)),
              },
            ]}
          />
        }
      />
      <Card padded={false}>
        <Toolbar>
          <SearchBox
            className="w-full sm:w-64"
            value={s.q}
            onChange={s.setQ}
            placeholder="نام، شماره یا عمل؛ مثلاً «حذف فاکتور»"
          />
          <Select
            className="w-auto"
            aria-label="نوع رکورد"
            value={f.entity}
            onChange={(e) => {
              s.setFilter('entity', e.target.value);
              s.setFilter('entityId', '');
            }}
          >
            <option value="">همه رکوردها</option>
            {sorted(Object.entries(AUDIT_ENTITIES)).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Select
            className="w-auto"
            aria-label="عمل"
            value={f.action}
            onChange={(e) => s.setFilter('action', e.target.value)}
          >
            <option value="">همه عمل‌ها</option>
            {sorted(Object.entries(AUDIT_ACTIONS).map(([k, v]) => [k, v.label])).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Select
            className="w-auto"
            aria-label="کاربر"
            value={f.userId}
            onChange={(e) => s.setFilter('userId', e.target.value)}
          >
            <option value="">همه کاربران</option>
            {people.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.name}
              </option>
            ))}
          </Select>
          <DateRange
            from={f.from || null}
            to={f.to || null}
            onChange={(r) => {
              s.setFilter('from', r.from ?? '');
              s.setFilter('to', r.to ?? '');
            }}
          />
          {filtered && (
            <Button variant="ghost" size="sm" icon={<X className="size-4" />} onClick={clear}>
              پاک کردن فیلترها
            </Button>
          )}
        </Toolbar>
        {f.entityId && (
          <div className="flex items-center gap-2 border-b border-line bg-surface-2 px-4 py-2 text-sm">
            <History className="size-4 text-ink-3" />
            سابقه {entityName(f.entity)} <span className="num">{fa(f.entityId)}</span>
          </div>
        )}
        <DataTable
          rows={list.data?.rows}
          rowKey={(r) => r.id}
          loading={list.isFetching}
          dense
          onRowClick={setOpen}
          empty={filtered ? 'رویدادی با این فیلترها پیدا نشد' : 'هنوز رویدادی ثبت نشده است'}
          columns={[
            { key: 't', header: 'زمان', cell: (r) => <JDateTime at={r.at} /> },
            {
              key: 'u',
              header: 'کاربر',
              cell: (r) => r.userName ?? <span className="text-ink-3">برنامه</span>,
            },
            {
              key: 'a',
              header: 'عمل',
              cell: (r) => (
                <Badge tone={r.action === 'delete' || r.action === 'login_failed' ? 'bad' : undefined}>
                  {actionName(r.action)}
                </Badge>
              ),
            },
            { key: 'e', header: 'رکورد', cell: (r) => <span className="text-ink-2">{recordName(r)}</span> },
          ]}
        />
        {list.data && <Pagination page={s.page} pageSize={50} total={list.data.total} onPage={s.setPage} />}
      </Card>
      {open && <EntryDialog entry={open} onClose={() => setOpen(null)} onHistory={history} />}
    </>
  );
}

function EntryDialog({
  entry,
  onClose,
  onHistory,
}: {
  entry: AuditEntry;
  onClose: () => void;
  onHistory: (e: AuditEntry) => void;
}) {
  const link = recordLink(entry);
  const recorded = changes(entry);
  return (
    <Dialog
      open
      onClose={onClose}
      title={sentence(entry)}
      footer={
        <>
          {entry.entityId && (
            <Button
              variant="secondary"
              icon={<History className="size-4" />}
              onClick={() => onHistory(entry)}
            >
              همه رویدادهای این رکورد
            </Button>
          )}
          {link && (
            <Link
              to={link}
              onClick={onClose}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-sm text-primary hover:bg-primary/5"
            >
              <ExternalLink className="size-4" />
              باز کردن {entityName(entry.entity)}
            </Link>
          )}
        </>
      }
    >
      <DescriptionList
        columns={2}
        items={[
          { label: 'زمان', value: <JDateTime at={entry.at} /> },
          { label: 'کاربر', value: entry.userName ?? 'برنامه' },
          { label: 'عمل', value: actionName(entry.action) },
          { label: 'رکورد', value: recordName(entry) },
        ]}
      />
      {recorded.length > 0 && (
        <>
          <h3 className="mt-4 mb-2 text-sm font-semibold">آنچه ثبت شد</h3>
          <DescriptionList columns={2} items={recorded} />
        </>
      )}
      {entry.data != null && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-ink-3">جزئیات فنی</summary>
          <pre dir="ltr" className="mt-2 max-h-72 overflow-auto rounded-lg bg-surface-2 p-3 text-xs">
            {JSON.stringify(entry.data, null, 2)}
          </pre>
        </details>
      )}
    </Dialog>
  );
}
