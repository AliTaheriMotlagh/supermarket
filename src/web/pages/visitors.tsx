// Back office for field sales (ویزیتوری): review visitors' orders, turn them into invoices, and post
// the visitors' commission for a period.

import { CheckCheck, FileText, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { Page } from '#contracts/common.ts';
import {
  type CommissionRow,
  ORDER_STATUS,
  type Order,
  type OrderRow,
  type OrderStatus,
} from '#contracts/visitors.ts';
import { isoToJalali, jalaliMonthBounds, todayIso } from '#iran/jalali.ts';
import {
  Amount,
  Badge,
  Button,
  Card,
  DataTable,
  DateRange,
  DescriptionList,
  Dialog,
  Field,
  fa,
  JDate,
  PageHeader,
  Pagination,
  type PickerOption,
  Qty,
  SearchBox,
  Tabs,
  TextInput,
  type Tone,
  useFeedback,
} from '#ui/index.ts';
import { allPages, ExportButton } from '../components/export.tsx';
import { Toolbar } from '../components/page.tsx';
import { PartyPicker, WarehouseSelect } from '../components/pickers.tsx';
import { api } from '../lib/api.ts';
import { useAction, useApi, useListState } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';

const STATUS_TONE: Record<OrderStatus, Tone> = {
  submitted: 'warn',
  approved: 'info',
  invoiced: 'good',
  rejected: 'bad',
  cancelled: 'neutral',
};

export function OrdersPage() {
  const s = useListState({
    status: 'submitted' as OrderStatus | '',
    visitorId: null as number | null,
    from: null as string | null,
    to: null as string | null,
  });
  const [visitor, setVisitor] = useState<PickerOption | null>(null);
  const list = useApi<Page<OrderRow>>('/orders', s.query, { refetchInterval: 60_000 });
  const [open, setOpen] = useState<number | null>(null);
  return (
    <>
      <PageHeader
        title="سفارش‌های ویزیتورها"
        subtitle="سفارش تأییدشده با انتخاب انبار به فاکتور فروش تبدیل می‌شود"
        actions={
          <ExportButton<OrderRow>
            name="سفارش‌ها"
            rows={() => allPages<OrderRow>('/orders', s.query)}
            columns={[
              { key: 'number', header: 'شماره', kind: 'number', sum: false, value: (r) => r.number },
              { key: 'date', header: 'تاریخ', kind: 'date', value: (r) => r.date },
              { key: 'visitor', header: 'ویزیتور', value: (r) => r.visitorName },
              { key: 'customer', header: 'مشتری', value: (r) => r.customerName },
              { key: 'status', header: 'وضعیت', value: (r) => ORDER_STATUS[r.status] },
              { key: 'items', header: 'اقلام', kind: 'number', value: (r) => r.itemCount },
              { key: 'total', header: 'مبلغ', kind: 'money', value: (r) => r.total },
              { key: 'note', header: 'یادداشت', optional: true, value: (r) => r.note },
              {
                key: 'decision',
                header: 'یادداشت تأیید یا رد',
                optional: true,
                value: (r) => r.decisionNote,
              },
            ]}
          />
        }
      />
      <Tabs
        value={s.filters.status}
        onChange={(v) => s.setFilter('status', v)}
        items={[
          { value: '' as const, label: 'همه' },
          ...(Object.keys(ORDER_STATUS) as OrderStatus[]).map((k) => ({ value: k, label: ORDER_STATUS[k] })),
        ]}
      />
      <Card padded={false}>
        <Toolbar>
          <SearchBox
            className="w-full sm:w-56"
            value={s.q}
            onChange={s.setQ}
            placeholder="شماره یا نام مشتری…"
          />
          <div className="w-60">
            <PartyPicker
              partyRole="visitor"
              value={visitor}
              placeholder="همه ویزیتورها"
              onPick={(v) => {
                setVisitor(v);
                s.setFilter('visitorId', v?.id ?? null);
              }}
            />
          </div>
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
          onRowClick={(r) => setOpen(r.id)}
          empty="سفارشی با این شرایط نیست"
          columns={[
            {
              key: 'n',
              header: 'شماره',
              cell: (r) => <span className="num font-medium">{fa(r.number)}</span>,
            },
            { key: 'd', header: 'تاریخ', cell: (r) => <JDate iso={r.date} /> },
            { key: 'v', header: 'ویزیتور', cell: (r) => r.visitorName },
            { key: 'c', header: 'مشتری', cell: (r) => r.customerName },
            {
              key: 'i',
              header: 'اقلام',
              align: 'end',
              cell: (r) => <span className="num">{fa(r.itemCount)}</span>,
            },
            {
              key: 's',
              header: 'وضعیت',
              cell: (r) => <Badge tone={STATUS_TONE[r.status]}>{ORDER_STATUS[r.status]}</Badge>,
            },
            { key: 't', header: 'مبلغ', align: 'end', cell: (r) => <Amount rial={r.total} /> },
          ]}
        />
        {list.data && <Pagination page={s.page} pageSize={50} total={list.data.total} onPage={s.setPage} />}
      </Card>
      {open && <OrderDialog id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function OrderDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const { can } = useSession();
  const { confirm } = useFeedback();
  const o = useApi<Order>(`/orders/${id}`).data;
  const [warehouseId, setWarehouseId] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const decide = useAction(
    (approve: boolean) =>
      api.post<Order>(`/orders/${id}/decision`, {
        approve,
        warehouseId: approve ? warehouseId : undefined,
        note: note || undefined,
      }),
    {
      success: (r) =>
        r.status === 'invoiced'
          ? 'سفارش تأیید و فاکتور شد'
          : r.status === 'approved'
            ? 'سفارش تأیید شد'
            : 'سفارش رد شد',
    },
  );
  const invoice = useAction(() => api.post<Order>(`/orders/${id}/invoice`, { warehouseId }), {
    success: 'فاکتور فروش صادر شد',
  });
  const cancel = useAction(() => api.post(`/orders/${id}/cancel`), {
    success: 'سفارش لغو شد',
    onSuccess: onClose,
  });
  const manage = can('visitor.manage');
  return (
    <Dialog open onClose={onClose} size="xl" title={o ? `سفارش شماره ${fa(o.number)}` : 'سفارش'}>
      {!o ? (
        <p className="py-10 text-center text-ink-3">در حال بارگذاری…</p>
      ) : (
        <div className="flex flex-col gap-4">
          <DescriptionList
            columns={4}
            items={[
              { label: 'تاریخ', value: <JDate iso={o.date} /> },
              { label: 'ویزیتور', value: o.visitorName },
              {
                label: 'مشتری',
                value: (
                  <Link className="text-primary" to={`/parties/${o.customerId}`}>
                    {o.customerName}
                  </Link>
                ),
              },
              { label: 'وضعیت', value: <Badge tone={STATUS_TONE[o.status]}>{ORDER_STATUS[o.status]}</Badge> },
              { label: 'توضیح ویزیتور', value: o.note || '—' },
              { label: 'نظر بررسی', value: o.decisionNote || '—' },
              {
                label: 'فاکتور',
                value: o.saleId ? (
                  <Link className="text-primary" to={`/sales/${o.saleId}`}>
                    مشاهده فاکتور
                  </Link>
                ) : (
                  '—'
                ),
              },
            ]}
          />
          <div className="rounded-lg border border-line">
            <DataTable
              rows={o.lines}
              rowKey={(_, i) => i}
              dense
              columns={[
                { key: 'c', header: 'کد', cell: (l) => <span className="num text-ink-3">{fa(l.code)}</span> },
                { key: 'n', header: 'کالا', cell: (l) => l.name },
                {
                  key: 'q',
                  header: 'مقدار',
                  align: 'end',
                  cell: (l) => <Qty milli={l.qty} unit={l.unitName} />,
                },
                { key: 'p', header: 'فی', align: 'end', cell: (l) => <Amount rial={l.unitPrice} /> },
                {
                  key: 'd',
                  header: 'تخفیف',
                  align: 'end',
                  cell: (l) => (l.discount ? <Amount rial={l.discount} /> : ''),
                },
                {
                  key: 't',
                  header: 'جمع',
                  align: 'end',
                  cell: (l) => <Amount rial={l.total} />,
                  footer: <Amount rial={o.total} label />,
                },
              ]}
            />
          </div>
          {manage && (o.status === 'submitted' || o.status === 'approved') && (
            <div className="grid grid-cols-1 items-end gap-3 rounded-lg bg-surface-2 p-3 md:grid-cols-3">
              <Field label="انبار خروج کالا" hint="با انتخاب انبار، سفارش هم‌زمان فاکتور می‌شود">
                {(fid) => <WarehouseSelect id={fid} value={warehouseId} onChange={setWarehouseId} />}
              </Field>
              {o.status === 'submitted' && (
                <Field label="توضیح بررسی">
                  {(fid) => <TextInput id={fid} value={note} onChange={(e) => setNote(e.target.value)} />}
                </Field>
              )}
              <div className="flex flex-wrap justify-end gap-2 md:col-span-1">
                {o.status === 'submitted' ? (
                  <>
                    <Button
                      variant="danger"
                      icon={<X className="size-4" />}
                      loading={decide.isPending && decide.variables === false}
                      onClick={() => decide.mutate(false)}
                    >
                      رد
                    </Button>
                    <Button
                      icon={<CheckCheck className="size-4" />}
                      loading={decide.isPending && decide.variables === true}
                      onClick={() => decide.mutate(true)}
                    >
                      تأیید و صدور فاکتور
                    </Button>
                  </>
                ) : (
                  <Button
                    icon={<FileText className="size-4" />}
                    loading={invoice.isPending}
                    disabled={!warehouseId}
                    onClick={() => invoice.mutate(undefined)}
                  >
                    صدور فاکتور
                  </Button>
                )}
              </div>
            </div>
          )}
          {(o.status === 'submitted' || o.status === 'approved') && (
            <div>
              <Button
                variant="ghost"
                loading={cancel.isPending}
                onClick={async () => {
                  if (
                    await confirm({
                      title: 'لغو سفارش',
                      message: 'این سفارش لغو می‌شود. ادامه می‌دهید؟',
                      confirmLabel: 'لغو سفارش',
                      danger: true,
                    })
                  )
                    cancel.mutate(undefined);
                }}
              >
                لغو سفارش
              </Button>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}

function thisMonth() {
  const t = isoToJalali(todayIso());
  const b = jalaliMonthBounds(t.jy, t.jm);
  return { from: b.start as string | null, to: b.end as string | null };
}

export function CommissionsPage() {
  const { confirm } = useFeedback();
  const [range, setRange] = useState(thisMonth);
  const data = useApi<CommissionRow[]>('/commissions', range);
  const rows = data.data ?? [];
  const post = useAction(
    (r: CommissionRow) =>
      api.post<{ amount: number; voucherId: number | null }>('/commissions', {
        visitorId: r.visitorId,
        from: range.from,
        to: range.to,
      }),
    {
      success: (r) =>
        r.voucherId ? `کمیسیون ${fa(r.amount / 10)} تومان ثبت شد` : 'کمیسیون تازه‌ای برای ثبت نبود',
    },
  );
  const total = (f: (r: CommissionRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  return (
    <>
      <PageHeader
        title="کمیسیون ویزیتورها"
        subtitle="بر پایه فروش خالص (بدون مالیات بر ارزش افزوده و پس از کسر مرجوعی) مشتریان هر ویزیتور"
        actions={
          <ExportButton<CommissionRow>
            name="کمیسیون ویزیتورها"
            rows={rows}
            columns={[
              { key: 'visitor', header: 'ویزیتور', value: (r) => r.visitorName },
              {
                key: 'rate',
                header: 'نرخ کمیسیون ٪',
                kind: 'percent',
                sum: false,
                value: (r) => r.rateBp / 100,
              },
              { key: 'invoices', header: 'فاکتور', kind: 'number', value: (r) => r.invoiceCount },
              { key: 'sales', header: 'فروش خالص', kind: 'money', value: (r) => r.netSales },
              { key: 'commission', header: 'کمیسیون', kind: 'money', value: (r) => r.commission },
              { key: 'posted', header: 'ثبت شده', kind: 'money', value: (r) => r.posted },
            ]}
          />
        }
      />
      <Card padded={false}>
        <Toolbar>
          <DateRange from={range.from} to={range.to} onChange={setRange} />
          <Button size="sm" variant="ghost" onClick={() => setRange(thisMonth())}>
            ماه جاری
          </Button>
        </Toolbar>
        <DataTable
          rows={rows}
          rowKey={(r) => r.visitorId}
          loading={data.isFetching}
          empty="در این بازه فروشی برای ویزیتورها ثبت نشده است"
          columns={[
            {
              key: 'v',
              header: 'ویزیتور',
              cell: (r) => (
                <Link className="hover:text-primary" to={`/parties/${r.visitorId}`}>
                  {r.visitorName}
                </Link>
              ),
              footer: 'جمع',
            },
            {
              key: 'r',
              header: 'نرخ',
              align: 'end',
              cell: (r) => <span className="num">{fa(r.rateBp / 100)}٪</span>,
            },
            {
              key: 'i',
              header: 'فاکتور',
              align: 'end',
              cell: (r) => <span className="num">{fa(r.invoiceCount)}</span>,
            },
            {
              key: 's',
              header: 'فروش خالص',
              align: 'end',
              cell: (r) => <Amount rial={r.netSales} />,
              footer: <Amount rial={total((r) => r.netSales)} />,
            },
            {
              key: 'c',
              header: 'کمیسیون',
              align: 'end',
              cell: (r) => <Amount rial={r.commission} />,
              footer: <Amount rial={total((r) => r.commission)} />,
            },
            {
              key: 'p',
              header: 'ثبت‌شده',
              align: 'end',
              cell: (r) => (r.posted ? <Amount rial={r.posted} /> : <span className="text-ink-3">—</span>),
            },
            {
              key: 'x',
              header: '',
              align: 'end',
              cell: (r) =>
                r.commission > r.posted && (
                  <Button
                    size="sm"
                    loading={post.isPending && post.variables?.visitorId === r.visitorId}
                    onClick={async () => {
                      if (
                        await confirm({
                          title: `ثبت کمیسیون ${r.visitorName}`,
                          message: 'سند هزینه کمیسیون به بستانکاری حساب ویزیتور ثبت می‌شود.',
                          confirmLabel: 'ثبت سند',
                        })
                      )
                        post.mutate(r);
                    }}
                  >
                    ثبت سند
                  </Button>
                ),
            },
          ]}
        />
      </Card>
    </>
  );
}
