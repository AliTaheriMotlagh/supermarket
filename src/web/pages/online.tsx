// فروشگاه اینترنتی, the shop's daily screen: orders from the marketplace as they arrive, answered in
// a tap each (accept with a time, send, delivered; or reject with a reason the customer sees). A
// delivered order becomes an invoice by itself. Before the shop is connected, this is where it connects.

import { Bike, Check, ExternalLink, Globe, PackageCheck, Phone, Printer, RefreshCw, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { Page } from '#contracts/common.ts';
import { PAY_METHODS } from '#contracts/market.ts';
import {
  isActiveOrder,
  ONLINE_ORDER_STATUS,
  type OnlineOrder,
  type OnlineStatus,
  REJECT_REASONS,
} from '#contracts/online.ts';
import {
  Alert,
  Amount,
  Badge,
  Button,
  Card,
  cx,
  DataTable,
  Dialog,
  EmptyState,
  Field,
  fa,
  JDateTime,
  PageHeader,
  Pagination,
  Qty,
  Select,
  Skeleton,
  Switch,
  Tabs,
  TextInput,
  type Tone,
} from '#ui/index.ts';
import { api } from '../lib/api.ts';
import { printDocument } from '../lib/desktop.ts';
import { useAction, useApi } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';

export const STATUS_TONE: Record<OnlineOrder['status'], Tone> = {
  new: 'warn',
  accepted: 'info',
  sending: 'info',
  delivered: 'good',
  rejected: 'bad',
  cancelled: 'neutral',
};

/** The shop's connection, refreshed often: new orders also arrive by live update. */
export const useOnlineStatus = () =>
  useApi<OnlineStatus>('/online/status', undefined, { refetchInterval: 30_000 });

const minutesAgo = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  return m < 1 ? 'همین حالا' : m < 60 ? `${fa(m)} دقیقه پیش` : `${fa(Math.round(m / 60))} ساعت پیش`;
};

export function OnlineOrdersPage() {
  const { can } = useSession();
  const status = useOnlineStatus();
  const [tab, setTab] = useState<'active' | 'done'>('active');
  const [page, setPage] = useState(1);
  const st = status.data;
  const active = useApi<Page<OnlineOrder>>(st?.connected ? '/online/orders' : null, { status: 'active' });
  const done = useApi<Page<OnlineOrder>>(st?.connected && tab === 'done' ? '/online/orders' : null, {
    status: 'done',
    page,
  });
  const [openId, setOpenId] = useState<string | null>(null);
  const all = [...(active.data?.rows ?? []), ...(done.data?.rows ?? [])];
  const open = all.find((o) => o.id === openId) ?? null;

  if (!st) return <Skeleton className="h-64" />;
  if (!st.connected)
    return (
      <>
        <PageHeader title="سفارش‌های اینترنتی" />
        {can('online.manage') ? (
          <ConnectCard />
        ) : (
          <EmptyState icon={<Globe className="size-8" />} title="فروشگاه هنوز به بازار اینترنتی وصل نشده است">
            مدیر فروشگاه آن را از «راه‌اندازی فروشگاه اینترنتی» وصل می‌کند.
          </EmptyState>
        )}
      </>
    );

  const rows = active.data?.rows ?? [];
  const columns: { key: 'new' | 'accepted' | 'sending'; title: string; empty: string }[] = [
    { key: 'new', title: 'تازه', empty: 'سفارش تازه‌ای نیست' },
    { key: 'accepted', title: 'در حال آماده کردن', empty: 'سفارشی در دست آماده کردن نیست' },
    { key: 'sending', title: 'در راه', empty: 'پیکی در راه نیست' },
  ];
  return (
    <>
      <PageHeader
        title="سفارش‌های اینترنتی"
        subtitle="سفارش تازه با صدا خبر داده می‌شود؛ تحویل‌شده‌ها خودکار فاکتور می‌شوند"
        actions={<ShopControls status={st} />}
      />
      <ShopNotices status={st} />
      <Tabs
        value={tab}
        onChange={(t) => {
          setTab(t);
          setPage(1);
        }}
        items={[
          { value: 'active', label: 'جاری', count: rows.length },
          { value: 'done', label: 'تمام‌شده' },
        ]}
      />
      {tab === 'active' ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          {columns.map((col) => {
            const list = rows.filter((o) => o.status === col.key);
            return (
              <section key={col.key} aria-label={col.title} className="flex flex-col gap-2">
                <h2 className="flex items-center gap-2 px-1 text-sm font-semibold text-ink-2">
                  {col.title}
                  <span className="num rounded-full bg-surface-2 px-2 text-xs">{fa(list.length)}</span>
                </h2>
                {list.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-line px-3 py-6 text-center text-sm text-ink-3">
                    {col.empty}
                  </p>
                ) : (
                  list.map((o) => <OrderCard key={o.id} order={o} onOpen={() => setOpenId(o.id)} />)
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <Card className="mt-4" padded={false}>
          <DataTable
            rows={done.data?.rows}
            loading={done.isLoading}
            rowKey={(o) => o.id}
            onRowClick={(o) => setOpenId(o.id)}
            empty="هنوز سفارشی تمام نشده است"
            columns={[
              { key: 'number', header: 'سفارش', cell: (o) => <span className="num">{fa(o.number)}</span> },
              { key: 'at', header: 'زمان', cell: (o) => <JDateTime at={o.placedAt} /> },
              { key: 'customer', header: 'مشتری', cell: (o) => `${o.customer.name}، ${o.address.area}` },
              {
                key: 'status',
                header: 'وضعیت',
                cell: (o) => (
                  <Badge tone={STATUS_TONE[o.status]} dot>
                    {ONLINE_ORDER_STATUS[o.status]}
                  </Badge>
                ),
              },
              {
                key: 'sale',
                header: 'فاکتور',
                mobile: 'hide',
                cell: (o) =>
                  o.saleId ? (
                    <Link className="text-primary hover:underline" to={`/sales/${o.saleId}`}>
                      {fa(o.saleNumber ?? o.saleId)}
                    </Link>
                  ) : (
                    '—'
                  ),
              },
              { key: 'total', header: 'مبلغ', align: 'end', cell: (o) => <Amount rial={o.total} /> },
            ]}
          />
          {done.data && (
            <Pagination page={page} pageSize={done.data.pageSize} total={done.data.total} onPage={setPage} />
          )}
        </Card>
      )}
      <OrderDialog order={open} status={st} onClose={() => setOpenId(null)} />
    </>
  );
}

/** «Taking orders» at a tap (a rush hour, closing early), and the shop's page on the marketplace. */
export function ShopControls({ status }: { status: OnlineStatus }) {
  const { can } = useSession();
  const toggle = useAction(
    (open: boolean) => api.put<OnlineStatus>('/online/config', { ...status.config, open }),
    {
      success: (s) =>
        s.config.open ? 'فروشگاه دوباره سفارش می‌گیرد' : 'فروشگاه تا روشن کردن دوباره سفارش نمی‌گیرد',
    },
  );
  return (
    <>
      {can('online.manage') && (
        <Switch
          label="سفارش می‌گیریم"
          checked={status.config.open}
          disabled={toggle.isPending}
          onChange={(open) => toggle.mutate(open)}
        />
      )}
      {status.storeUrl && (
        <a
          href={status.storeUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-line-strong bg-surface px-4 text-[0.9375rem] font-medium shadow-xs hover:bg-surface-2"
        >
          <ExternalLink className="size-4" />
          صفحه فروشگاه
        </a>
      )}
    </>
  );
}

/** What keeps orders from coming, and a failing connection: said once, at the top. */
export function ShopNotices({ status }: { status: OnlineStatus }) {
  const sync = useAction(() => api.post<OnlineStatus>('/online/sync'), { success: 'با بازار هماهنگ شد' });
  return (
    <div className="mb-4 flex flex-col gap-2 empty:hidden">
      {status.missing.length > 0 && (
        <Alert
          tone="warn"
          title="برای گرفتن سفارش این‌ها مانده است"
          action={
            <Link to="/online/settings" className="font-semibold underline">
              راه‌اندازی
            </Link>
          }
        >
          <ul className="list-disc ps-5">
            {status.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </Alert>
      )}
      {!status.config.open && status.missing.length === 0 && (
        <Alert tone="info">فروشگاه در بازار بسته است و سفارش تازه نمی‌گیرد.</Alert>
      )}
      {status.lastError && (
        <Alert
          tone="bad"
          title="ارتباط با بازار برقرار نیست"
          action={
            <Button
              size="sm"
              variant="secondary"
              loading={sync.isPending}
              onClick={() => sync.mutate(undefined)}
            >
              <RefreshCw className="size-4" />
              دوباره امتحان کن
            </Button>
          }
        >
          {status.lastError}
          {status.lastSyncAt && (
            <span className="block text-xs">
              آخرین ارتباط موفق: <JDateTime at={status.lastSyncAt} />
            </span>
          )}
        </Alert>
      )}
    </div>
  );
}

function OrderCard({ order: o, onOpen }: { order: OnlineOrder; onOpen: () => void }) {
  const count = o.items.length;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cx(
        'flex flex-col gap-1.5 rounded-xl border bg-surface p-3 text-start shadow-card transition-colors hover:border-primary/50',
        o.status === 'new' ? 'border-warn/60 ring-1 ring-warn/30' : 'border-line',
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="font-bold">سفارش {fa(o.number)}</span>
        <span className="text-xs text-ink-3">{minutesAgo(o.placedAt)}</span>
      </span>
      <span className="text-sm text-ink-2">
        {o.customer.name}، {o.address.area}
      </span>
      <span className="flex items-center justify-between gap-2 text-sm">
        <span className="text-ink-3">{fa(count)} قلم</span>
        <Amount rial={o.total} />
      </span>
      <span className="flex flex-wrap gap-1.5">
        {o.payment.paid ? (
          <Badge tone="good">پرداخت شده</Badge>
        ) : (
          <Badge tone="neutral">{PAY_METHODS[o.payment.method]}</Badge>
        )}
        {o.status === 'accepted' && o.minutes ? <Badge tone="info">{fa(o.minutes)} دقیقه</Badge> : null}
      </span>
    </button>
  );
}

const MINUTES = [15, 20, 30, 45, 60, 90, 120];

function OrderDialog({
  order: o,
  status,
  onClose,
}: {
  order: OnlineOrder | null;
  status: OnlineStatus;
  onClose: () => void;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState<string>(REJECT_REASONS[0]);
  const [other, setOther] = useState('');
  const areaMinutes = status.config.areas.find((a) => a.name === o?.address.area)?.minutes ?? 30;
  const [minutes, setMinutes] = useState<number | null>(null);
  const close = () => {
    setRejecting(false);
    setMinutes(null);
    setOther('');
    onClose();
  };
  const decide = useAction(
    (u: { status: 'accepted' | 'sending' | 'delivered' | 'rejected'; minutes?: number; reason?: string }) =>
      api.post<OnlineOrder>(`/online/orders/${encodeURIComponent(o!.id)}/decide`, u),
    {
      success: (r) =>
        r.status === 'delivered'
          ? `سفارش ${fa(r.number)} تحویل شد${r.saleNumber ? ` و فاکتور ${fa(r.saleNumber)} ثبت شد` : ''}`
          : `سفارش ${fa(r.number)}: ${ONLINE_ORDER_STATUS[r.status]}`,
      onSuccess: (r) => {
        if (!isActiveOrder(r.status)) close();
        setRejecting(false);
      },
    },
  );
  const invoice = useAction(
    () => api.post<{ saleId: number }>(`/online/orders/${encodeURIComponent(o!.id)}/invoice`),
    {
      success: 'فاکتور ثبت شد',
    },
  );
  if (!o) return null;
  const busy = decide.isPending || invoice.isPending;
  const chosenMinutes = minutes ?? areaMinutes;
  const rejectReason = reason === 'other' ? other.trim() : reason;
  return (
    <Dialog
      open
      onClose={close}
      busy={busy}
      size="lg"
      title={`سفارش ${fa(o.number)}`}
      description={
        <span className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS_TONE[o.status]} dot>
            {ONLINE_ORDER_STATUS[o.status]}
          </Badge>
          <span>
            ثبت <JDateTime at={o.placedAt} />
          </span>
        </span>
      }
      footer={
        <>
          <Button
            variant="secondary"
            icon={<Printer className="size-4" />}
            onClick={() => printDocument(`/print/online-order/${encodeURIComponent(o.id)}`)}
          >
            چاپ برگه سفارش
          </Button>
          {o.status === 'new' && !rejecting && (
            <>
              <Button variant="ghost" icon={<X className="size-4" />} onClick={() => setRejecting(true)}>
                رد سفارش
              </Button>
              <Button
                icon={<Check className="size-4" />}
                loading={decide.isPending}
                onClick={() => decide.mutate({ status: 'accepted', minutes: chosenMinutes })}
              >
                پذیرش، {fa(chosenMinutes)} دقیقه
              </Button>
            </>
          )}
          {o.status === 'new' && rejecting && (
            <>
              <Button variant="ghost" onClick={() => setRejecting(false)}>
                انصراف
              </Button>
              <Button
                variant="danger"
                loading={decide.isPending}
                disabled={!rejectReason}
                onClick={() => decide.mutate({ status: 'rejected', reason: rejectReason })}
              >
                رد سفارش
              </Button>
            </>
          )}
          {o.status === 'accepted' && (
            <>
              <Button variant="ghost" icon={<X className="size-4" />} onClick={() => setRejecting(true)}>
                رد سفارش
              </Button>
              <Button
                icon={<Bike className="size-4" />}
                loading={decide.isPending}
                onClick={() => decide.mutate({ status: 'sending' })}
              >
                پیک رفت
              </Button>
            </>
          )}
          {o.status === 'sending' && (
            <Button
              icon={<PackageCheck className="size-4" />}
              loading={decide.isPending}
              onClick={() => decide.mutate({ status: 'delivered' })}
            >
              تحویل شد
            </Button>
          )}
          {o.status === 'delivered' &&
            (o.saleId ? (
              <Link
                to={`/sales/${o.saleId}`}
                className="inline-flex h-10 items-center rounded-lg bg-primary px-4 font-medium text-primary-ink"
              >
                دیدن فاکتور {fa(o.saleNumber ?? o.saleId)}
              </Link>
            ) : (
              <Button loading={invoice.isPending} onClick={() => invoice.mutate(undefined)}>
                ثبت فاکتور
              </Button>
            ))}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {o.status === 'new' && !rejecting && (
          <Field label="تا رسیدن به مشتری" hint="مشتری همین زمان را می‌بیند.">
            {(id) => (
              <Select id={id} value={chosenMinutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                {[...new Set([areaMinutes, ...MINUTES])]
                  .sort((a, b) => a - b)
                  .map((m) => (
                    <option key={m} value={m}>
                      {fa(m)} دقیقه
                    </option>
                  ))}
              </Select>
            )}
          </Field>
        )}
        {rejecting && isActiveOrder(o.status) && (
          <div className="grid gap-3 rounded-xl bg-bad-soft/60 p-3 sm:grid-cols-2">
            <Field label="دلیل رد" hint="مشتری این دلیل را می‌بیند.">
              {(id) => (
                <Select id={id} value={reason} onChange={(e) => setReason(e.target.value)}>
                  {REJECT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                  <option value="other">دلیل دیگر…</option>
                </Select>
              )}
            </Field>
            {reason === 'other' && (
              <Field label="دلیل">
                {(id) => (
                  <TextInput
                    id={id}
                    value={other}
                    maxLength={200}
                    onChange={(e) => setOther(e.target.value)}
                  />
                )}
              </Field>
            )}
            {o.payment.paid && (
              <p className="text-sm text-bad-ink sm:col-span-2">
                این سفارش پرداخت شده است: پس از رد، مبلغ <Amount rial={o.total} /> را به کارت مشتری برگردانید.
              </p>
            )}
          </div>
        )}
        {(o.status === 'rejected' || o.status === 'cancelled') && o.payment.paid && (
          <Alert tone="warn" title="بازگرداندن پول مشتری">
            مبلغ <Amount rial={o.total} /> آنلاین پرداخت شده بود
            {o.payment.cardPan ? (
              <>
                {' '}
                با کارت <bdi dir="ltr">{o.payment.cardPan}</bdi>
              </>
            ) : null}
            ؛ آن را از پنل درگاه یا با کارت‌به‌کارت برگردانید.
          </Alert>
        )}
        {(o.status === 'rejected' || o.status === 'cancelled') && o.reason && (
          <p className="text-sm text-ink-2">دلیل: {o.reason}</p>
        )}
        <section className="grid gap-1 rounded-xl border border-line p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">{o.customer.name}</span>
            <a href={`tel:${o.customer.phone}`} className="inline-flex items-center gap-1 text-primary">
              <Phone className="size-4" />
              <bdi dir="ltr" className="num">
                {o.customer.phone}
              </bdi>
            </a>
          </div>
          <p>
            {o.address.area}، {o.address.line}
            {o.address.plaque ? `، پلاک ${o.address.plaque}` : ''}
            {o.address.unit ? `، واحد ${o.address.unit}` : ''}
          </p>
          {o.address.note && <p className="text-ink-2">{o.address.note}</p>}
          {o.note && (
            <p className="rounded-lg bg-warn-soft px-2 py-1 text-warn-soft-ink">یادداشت مشتری: {o.note}</p>
          )}
        </section>
        <DataTable
          dense
          rows={o.items}
          rowKey={(l) => l.ref}
          columns={[
            { key: 'name', header: 'کالا', cell: (l) => l.name },
            { key: 'qty', header: 'مقدار', align: 'end', cell: (l) => <Qty milli={l.qty} unit={l.unit} /> },
            {
              key: 'price',
              header: 'فی',
              align: 'end',
              mobile: 'hide',
              cell: (l) => <Amount rial={l.price} />,
            },
            { key: 'total', header: 'مبلغ', align: 'end', cell: (l) => <Amount rial={l.total} /> },
          ]}
        />
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
          <dt className="text-ink-2">جمع کالاها</dt>
          <dd className="text-end">
            <Amount rial={o.subtotal} />
          </dd>
          {o.discount > 0 && (
            <>
              <dt className="text-ink-2">تخفیف{o.coupon ? ` (${o.coupon})` : ''}</dt>
              <dd className="text-end text-good">
                − <Amount rial={o.discount} />
              </dd>
            </>
          )}
          <dt className="text-ink-2">هزینه ارسال</dt>
          <dd className="text-end">{o.deliveryFee ? <Amount rial={o.deliveryFee} /> : 'رایگان'}</dd>
          <dt className="border-t border-line pt-1 font-semibold">مبلغ کل</dt>
          <dd className="border-t border-line pt-1 text-end font-semibold">
            <Amount rial={o.total} />
          </dd>
          <dt className="text-ink-2">پرداخت</dt>
          <dd className="text-end">
            {o.payment.paid
              ? `آنلاین پرداخت شده${o.payment.refId ? `، پیگیری ${fa(o.payment.refId)}` : ''}`
              : 'دریافت از مشتری هنگام تحویل'}
          </dd>
        </dl>
      </div>
    </Dialog>
  );
}

/** Connecting the shop: the marketplace's address and the one-time code its operator gave. */
export function ConnectCard() {
  const [url, setUrl] = useState('');
  const [code, setCode] = useState('');
  const connect = useAction(() => api.post<OnlineStatus>('/online/connect', { url, code }), {
    success: 'فروشگاه به بازار وصل شد',
  });
  return (
    <Card
      className="mx-auto max-w-2xl"
      title="فروشگاه خود را به بازار اینترنتی وصل کنید"
      icon={<Globe className="size-5" />}
    >
      <ol className="mb-5 list-decimal space-y-1.5 ps-5 text-sm leading-7 text-ink-2">
        <li>از گرداننده بازار، کد اتصال فروشگاه را بگیرید (هفت روز اعتبار دارد).</li>
        <li>نشانی بازار و کد را این‌جا بنویسید و «اتصال» را بزنید.</li>
        <li>محله‌های ارسال و کالاهایی را که آنلاین می‌فروشید انتخاب کنید؛ سفارش‌ها همین‌جا با صدا می‌رسند.</li>
      </ol>
      <form
        className="grid gap-4 sm:grid-cols-[2fr_1fr_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          connect.mutate(undefined);
        }}
      >
        <Field label="نشانی بازار" hint="همان نشانی‌ای که گرداننده بازار به شما داده است">
          {(id) => (
            <TextInput
              id={id}
              dir="ltr"
              inputMode="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              required
            />
          )}
        </Field>
        <Field label="کد اتصال">
          {(id) => (
            <TextInput
              id={id}
              dir="ltr"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
            />
          )}
        </Field>
        <Button type="submit" loading={connect.isPending}>
          اتصال
        </Button>
      </form>
    </Card>
  );
}
