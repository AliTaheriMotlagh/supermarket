// سامانه مؤدیان: whether invoices are flowing, which were accepted or rejected and why, and retry.

import { CloudUpload, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { Page } from '#contracts/common.ts';
import {
  type MoadianStatus,
  TAX_STATUS,
  TAX_SUBJECT,
  type TaxInvoiceRow,
  type TaxStatus,
} from '#contracts/moadian.ts';
import {
  Amount,
  Badge,
  Button,
  Card,
  DataTable,
  Dialog,
  fa,
  JDate,
  JDateTime,
  PageHeader,
  Pagination,
  SearchBox,
  Tabs,
} from '#ui/index.ts';
import { allPages, ExportButton } from '../components/export.tsx';
import { Toolbar } from '../components/page.tsx';
import { api } from '../lib/api.ts';
import { useAction, useApi, useListState } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';
import { TAX_TONE } from '../lib/tax.ts';

export function MoadianPage() {
  const { can } = useSession();
  const status = useApi<MoadianStatus>('/moadian/status', undefined, { refetchInterval: 15_000 }).data;
  const s = useListState({ status: '' as TaxStatus | '' });
  const list = useApi<Page<TaxInvoiceRow>>('/moadian/invoices', s.query, { refetchInterval: 15_000 });
  const [open, setOpen] = useState<TaxInvoiceRow | null>(null);
  const sync = useAction(
    () => api.post<{ created: number; sent: number; decided: number }>('/moadian/sync'),
    {
      success: (r) =>
        `${fa(r.created)} صورتحساب ساخته، ${fa(r.sent)} ارسال و ${fa(r.decided)} نتیجه دریافت شد`,
    },
  );
  const ready = status?.enabled && status.credentials && status.memoryId;
  return (
    <>
      <PageHeader
        title="سامانه مؤدیان"
        subtitle="صورتحساب الکترونیکی هر فروش و برگشت از فروش، خودکار و هر دقیقه ارسال می‌شود"
        actions={
          <>
            <ExportButton<TaxInvoiceRow>
              name="صورتحساب‌های مؤدیان"
              rows={() => allPages<TaxInvoiceRow>('/moadian/invoices', s.query)}
              columns={[
                { key: 'date', header: 'تاریخ', kind: 'date', value: (r) => r.date },
                {
                  key: 'sale',
                  header: 'فروش',
                  value: (r) => `${r.saleKind === 'return' ? 'برگشت' : 'فروش'} ${r.saleNumber}`,
                },
                { key: 'subject', header: 'موضوع', value: (r) => TAX_SUBJECT[r.subject] },
                {
                  key: 'type',
                  header: 'نوع صورتحساب',
                  kind: 'number',
                  sum: false,
                  value: (r) => r.invoiceType,
                },
                { key: 'taxid', header: 'شماره منحصربه‌فرد مالیاتی', value: (r) => r.taxid },
                { key: 'status', header: 'وضعیت', value: (r) => TAX_STATUS[r.status] },
                { key: 'reference', header: 'شماره پیگیری', value: (r) => r.referenceNumber },
                {
                  key: 'sent',
                  header: 'زمان ارسال',
                  kind: 'datetime',
                  optional: true,
                  value: (r) => r.sentAt,
                },
                {
                  key: 'errors',
                  header: 'خطاها',
                  optional: true,
                  value: (r) => (r.errors.length ? r.errors.join(' | ') : null),
                },
                { key: 'total', header: 'مبلغ', kind: 'money', value: (r) => r.total },
              ]}
            />
            {can('accounting.write') && (
              <Button
                icon={<CloudUpload className="size-4.5" />}
                loading={sync.isPending}
                disabled={!status?.enabled}
                onClick={() => sync.mutate(undefined)}
              >
                ارسال اکنون
              </Button>
            )}
          </>
        }
      />
      {status && (
        <div className="mb-4 grid gap-3 md:grid-cols-5">
          <Card className="md:col-span-2">
            <div className="flex flex-col gap-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-ink-2">وضعیت</span>
                {ready ? (
                  <Badge tone="good">فعال</Badge>
                ) : (
                  <Badge tone="warn">{status.enabled ? 'تنظیمات ناقص' : 'غیرفعال'}</Badge>
                )}
              </div>
              <div className="flex justify-between">
                <span className="text-ink-2">شناسه حافظه مالیاتی</span>
                <span dir="ltr" className="num">
                  {status.memoryId || '—'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-2">کلید و گواهی امضا</span>
                <span>{status.credentials ? 'روی سرور تنظیم شده' : 'تنظیم نشده'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-2">ارسال فروش‌ها از</span>
                <JDate iso={status.startDate} />
              </div>
              <div className="flex justify-between">
                <span className="text-ink-2">آخرین ارسال</span>
                <JDateTime at={status.lastSyncAt} />
              </div>
              {status.lastError && (
                <p className="rounded-lg bg-bad-soft px-2 py-1 text-bad-ink">{status.lastError}</p>
              )}
              {!ready && (
                <p className="text-xs text-ink-3">
                  شناسه حافظه و شماره اقتصادی را در{' '}
                  <Link className="text-primary underline underline-offset-2" to="/settings">
                    تنظیمات
                  </Link>{' '}
                  وارد و ارسال را فعال کنید؛ کلید خصوصی و گواهی امضا را مدیر سرور با متغیرهای
                  MOADIAN_PRIVATE_KEY_FILE و MOADIAN_CERTIFICATE_FILE معرفی می‌کند.
                </p>
              )}
            </div>
          </Card>
          {(Object.keys(TAX_STATUS) as TaxStatus[]).map((k) => (
            <Card key={k}>
              <div className="text-xs text-ink-2">{TAX_STATUS[k]}</div>
              <div className="num mt-1 text-2xl font-bold">{fa(status.counts[k])}</div>
            </Card>
          ))}
        </div>
      )}
      <Tabs
        value={s.filters.status}
        onChange={(v) => s.setFilter('status', v)}
        items={[
          { value: '' as const, label: 'همه' },
          ...(Object.keys(TAX_STATUS) as TaxStatus[]).map((k) => ({
            value: k,
            label: TAX_STATUS[k],
            count: status?.counts[k],
          })),
        ]}
      />
      <Card padded={false}>
        <Toolbar>
          <SearchBox
            className="w-full sm:w-72"
            value={s.q}
            onChange={s.setQ}
            placeholder="شماره مالیاتی یا شماره رسید/فاکتور…"
          />
        </Toolbar>
        <DataTable
          rows={list.data?.rows}
          rowKey={(r) => r.id}
          loading={list.isFetching}
          onRowClick={setOpen}
          empty="صورتحسابی نیست"
          columns={[
            { key: 'd', header: 'تاریخ', cell: (r) => <JDate iso={r.date} /> },
            {
              key: 'n',
              header: 'سند فروش',
              cell: (r) => (
                <span>
                  {r.saleKind === 'return' ? 'برگشت' : r.channel === 'pos' ? 'رسید' : 'فاکتور'}{' '}
                  <span className="num">{fa(r.saleNumber)}</span>
                </span>
              ),
            },
            {
              key: 't',
              header: 'شماره مالیاتی',
              cell: (r) => (
                <span dir="ltr" className="num text-xs">
                  {r.taxid.startsWith('LOCAL') ? '—' : r.taxid}
                </span>
              ),
            },
            {
              key: 'k',
              header: 'نوع',
              cell: (r) => (
                <span className="text-ink-2">
                  {TAX_SUBJECT[r.subject]} · نوع {fa(r.invoiceType)}
                </span>
              ),
            },
            {
              key: 's',
              header: 'وضعیت',
              cell: (r) => <Badge tone={TAX_TONE[r.status]}>{TAX_STATUS[r.status]}</Badge>,
            },
            {
              key: 'e',
              header: 'خطا',
              cell: (r) => <span className="line-clamp-1 text-xs text-bad-ink">{r.errors[0] ?? ''}</span>,
            },
            { key: 'a', header: 'مبلغ', align: 'end', cell: (r) => <Amount rial={r.total} /> },
          ]}
        />
        {list.data && <Pagination page={s.page} pageSize={50} total={list.data.total} onPage={s.setPage} />}
      </Card>
      {open && <TaxInvoiceDialog row={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function TaxInvoiceDialog({ row, onClose }: { row: TaxInvoiceRow; onClose: () => void }) {
  const { can } = useSession();
  const retry = useAction(() => api.post(`/moadian/invoices/${row.id}/retry`), {
    success: 'صورتحساب دوباره در صف ارسال قرار گرفت',
    onSuccess: onClose,
  });
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={`صورتحساب ${TAX_SUBJECT[row.subject]} — ${row.saleKind === 'return' ? 'برگشت' : 'فروش'} ${fa(row.saleNumber)}`}
      footer={
        row.status === 'failed' &&
        can('accounting.write') && (
          <Button
            icon={<RotateCcw className="size-4" />}
            loading={retry.isPending}
            onClick={() => retry.mutate(undefined)}
          >
            ساخت دوباره و ارسال
          </Button>
        )
      }
    >
      <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-ink-3">شماره مالیاتی</dt>
          <dd dir="ltr" className="num text-start">
            {row.taxid.startsWith('LOCAL') ? '—' : row.taxid}
          </dd>
        </div>
        <div>
          <dt className="text-ink-3">صورتحساب مرجع</dt>
          <dd dir="ltr" className="num text-start">
            {row.irtaxid ?? '—'}
          </dd>
        </div>
        <div>
          <dt className="text-ink-3">شماره پیگیری سامانه</dt>
          <dd dir="ltr" className="num text-start text-xs">
            {row.referenceNumber ?? '—'}
          </dd>
        </div>
        <div>
          <dt className="text-ink-3">وضعیت</dt>
          <dd>
            <Badge tone={TAX_TONE[row.status]}>{TAX_STATUS[row.status]}</Badge>{' '}
            <span className="text-xs text-ink-3">{fa(row.attempts)} بار ارسال</span>
          </dd>
        </div>
      </dl>
      {row.errors.length > 0 && (
        <div className="mt-4">
          <h3 className="mb-1 text-sm font-semibold text-bad-ink">خطاها</h3>
          <ul className="list-disc ps-5 text-sm">
            {row.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-ink-3">
            پس از رفع مشکل (مثلاً ثبت شناسه کالا در صفحه کالا)، «ساخت دوباره و ارسال» را بزنید.
          </p>
        </div>
      )}
      {row.warnings.length > 0 && (
        <div className="mt-4">
          <h3 className="mb-1 text-sm font-semibold text-warn-ink">هشدارها</h3>
          <ul className="list-disc ps-5 text-sm">
            {row.warnings.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-4 text-sm">
        <Link className="text-primary" to={`/sales/${row.saleId}`}>
          مشاهده سند فروش
        </Link>
      </p>
    </Dialog>
  );
}
