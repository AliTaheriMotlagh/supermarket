// The visitor's (ویزیتور) phone app: their customers with balances, taking an order at the customer's
// shop at wholesale prices, and following their orders. The order being written is kept on the phone,
// so a lost signal or a closed tab does not lose it.

import { ClipboardList, LogOut, Minus, Phone, Plus, ShoppingBag, Trash2, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Product, ProductRow } from '#contracts/catalog.ts';
import type { Page } from '#contracts/common.ts';
import type { Party } from '#contracts/parties.ts';
import { ORDER_STATUS, type Order, type OrderRow, type OrderStatus } from '#contracts/visitors.ts';
import { formatMoney, lineAmount } from '#iran/money.ts';
import {
  Amount,
  Badge,
  Button,
  cx,
  Dialog,
  EmptyState,
  fa,
  IconButton,
  JDate,
  Qty,
  QtyInput,
  SearchBox,
  Select,
  Spinner,
  TextArea,
  type Tone,
  useFeedback,
} from '#ui/index.ts';
import { CameraScanButton, type ScanOutcome } from '../components/camera-scan.tsx';
import { DemoBanner } from '../layout/app-shell.tsx';
import { api } from '../lib/api.ts';
import { useAction, useApi } from '../lib/hooks.ts';
import { useLiveUpdates } from '../lib/live.ts';
import { useSession } from '../lib/session.tsx';

type Tab = 'customers' | 'order' | 'orders';
type DraftLine = {
  productId: number;
  name: string;
  code: string;
  unitId: number | null;
  unitName: string;
  factor: number;
  price: number;
  qty: number;
  units: { unitId: number | null; name: string; factor: number }[];
};
type Draft = { customer: { id: number; name: string } | null; lines: DraftLine[]; note: string };

const DRAFT = 'visitor-draft';
const emptyDraft = (): Draft => ({ customer: null, lines: [], note: '' });
function readDraft(): Draft {
  try {
    return { ...emptyDraft(), ...(JSON.parse(localStorage.getItem(DRAFT) ?? '{}') as Partial<Draft>) };
  } catch {
    return emptyDraft();
  }
}

const STATUS_TONE: Record<OrderStatus, Tone> = {
  submitted: 'warn',
  approved: 'info',
  invoiced: 'good',
  rejected: 'bad',
  cancelled: 'neutral',
};

export function VisitorApp() {
  const { me, logout } = useSession();
  useLiveUpdates();
  const [tab, setTab] = useState<Tab>('customers');
  const [draft, setDraft] = useState<Draft>(readDraft);
  useEffect(() => localStorage.setItem(DRAFT, JSON.stringify(draft)), [draft]);
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col bg-page">
      <DemoBanner />
      <header className="sticky top-0 z-10 flex h-14 items-center justify-between border-b border-line bg-surface px-4">
        <div>
          <div className="text-sm font-bold">{me.fullName}</div>
          <div className="text-xs text-ink-3">ویزیتور</div>
        </div>
        <IconButton label="خروج" onClick={() => void logout()}>
          <LogOut className="size-5" />
        </IconButton>
      </header>
      <main key={tab} className="grow animate-page-in p-3 pb-24">
        {tab === 'customers' && (
          <Customers
            onOrder={(c) => {
              setDraft((d) => (d.customer?.id === c.id ? d : { ...emptyDraft(), customer: c }));
              setTab('order');
            }}
          />
        )}
        {tab === 'order' && (
          <OrderForm
            draft={draft}
            setDraft={setDraft}
            onPickCustomer={() => setTab('customers')}
            onSent={() => setTab('orders')}
          />
        )}
        {tab === 'orders' && <Orders />}
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-10 mx-auto flex max-w-xl border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
        {(
          [
            ['customers', 'مشتریان', <Users key="u" />],
            [
              'order',
              draft.lines.length ? `سفارش (${fa(draft.lines.length)})` : 'سفارش جدید',
              <ShoppingBag key="s" />,
            ],
            ['orders', 'سفارش‌ها', <ClipboardList key="c" />],
          ] as const
        ).map(([key, label, icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={cx(
              'flex grow flex-col items-center gap-0.5 py-2 text-xs [&_svg]:size-5',
              tab === key ? 'text-primary' : 'text-ink-3',
            )}
          >
            {icon}
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}

function Customers({ onOrder }: { onOrder: (c: { id: number; name: string }) => void }) {
  const [q, setQ] = useState('');
  const list = useApi<Page<Party>>('/visitor/customers', { q });
  return (
    <div className="flex flex-col gap-3">
      <SearchBox value={q} onChange={setQ} placeholder="نام، کد یا موبایل مشتری…" />
      {list.isLoading && <Spinner />}
      {list.data?.rows.length === 0 && (
        <EmptyState
          icon={<Users />}
          title={q.trim() ? 'مشتری‌ای با این نام پیدا نشد' : 'هنوز مشتری‌ای به شما سپرده نشده'}
        >
          {q.trim()
            ? 'بخشی از نام، کد یا شماره موبایل را بنویسید.'
            : 'نام مشتری را جستجو کنید یا از مدیر فروش بخواهید مشتریان مسیرتان را به شما بسپارد.'}
        </EmptyState>
      )}
      {list.data?.rows.map((c) => (
        <div key={c.id} className="rounded-xl border border-line bg-surface p-3 shadow-card">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-semibold">{c.name}</div>
              {c.address && <div className="text-xs text-ink-3">{c.address}</div>}
              {c.visitorId === null && <div className="text-xs text-ink-3">مشتری فروشگاه (بدون ویزیتور)</div>}
            </div>
            {c.mobile && (
              <a
                href={`tel:${c.mobile}`}
                className="rounded-lg p-2 text-primary hover:bg-primary-soft"
                aria-label={`تماس با ${c.name}`}
              >
                <Phone className="size-4.5" />
              </a>
            )}
          </div>
          <div className="mt-2 flex items-center justify-between text-sm">
            <span>
              مانده:{' '}
              {c.balance === 0 ? (
                <span className="text-ink-3">تسویه</span>
              ) : (
                <>
                  <Amount rial={Math.abs(c.balance)} />{' '}
                  <span className="text-xs text-ink-3">{c.balance > 0 ? 'بدهکار' : 'بستانکار'}</span>
                </>
              )}
            </span>
            <Button
              size="sm"
              icon={<Plus className="size-4" />}
              onClick={() => onOrder({ id: c.id, name: c.name })}
            >
              سفارش
            </Button>
          </div>
          {c.creditLimit !== null && (
            <div className="mt-1 text-xs text-ink-3">
              سقف اعتبار: <Amount rial={c.creditLimit} /> · مانده اعتبار:{' '}
              <Amount rial={Math.max(0, c.creditLimit - c.balance)} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function OrderForm({
  draft,
  setDraft,
  onPickCustomer,
  onSent,
}: {
  draft: Draft;
  setDraft: (f: (d: Draft) => Draft) => void;
  onPickCustomer: () => void;
  onSent: () => void;
}) {
  const { toast } = useFeedback();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState<number | null>(null);
  const searching = q.trim().length >= 2;
  const products = useApi<Page<ProductRow>>(searching ? '/products' : null, { q, pageSize: 20 });
  const total = draft.lines.reduce((a, l) => a + lineAmount(l.price, l.qty), 0);
  const send = useAction(
    () =>
      api.post<Order>('/orders', {
        customerId: draft.customer?.id,
        lines: draft.lines.map((l) => ({ productId: l.productId, unitId: l.unitId, qty: l.qty })),
        note: draft.note || undefined,
      }),
    {
      success: (o) => `سفارش ${fa(o.number)} به مبلغ ${formatMoney(o.total)} ثبت شد`,
      onSuccess: () => {
        setDraft(() => emptyDraft());
        onSent();
      },
    },
  );
  const add = async (row: ProductRow): Promise<boolean> => {
    setAdding(row.id);
    try {
      const p = await api.get<Product>(`/products/${row.id}`);
      setDraft((d) => {
        const same = d.lines.find((l) => l.productId === p.id && l.unitId === null);
        if (same) return { ...d, lines: d.lines.map((l) => (l === same ? { ...l, qty: l.qty + 1000 } : l)) };
        const units = [
          { unitId: null, name: p.unitName, factor: 1000 },
          ...p.units.map((u) => ({ unitId: u.unitId, name: u.unitName, factor: u.factor })),
        ];
        return {
          ...d,
          lines: [
            ...d.lines,
            {
              productId: p.id,
              name: p.name,
              code: p.code,
              unitId: null,
              unitName: p.unitName,
              factor: 1000,
              price: p.wholesalePrice,
              qty: 1000,
              units,
            },
          ],
        };
      });
      setQ('');
      return true;
    } catch (e) {
      toast((e as Error).message, 'error');
      return false;
    } finally {
      setAdding(null);
    }
  };
  /** A code from the camera: the product with that barcode goes into the order. */
  const cameraCode = async (code: string): Promise<ScanOutcome> => {
    try {
      const { rows } = await api.get<Page<ProductRow>>('/products', { q: code, pageSize: 5 });
      const row = rows.find((r) => r.barcode === code) ?? (rows.length === 1 ? rows[0] : undefined);
      if (!row) return { ok: false, text: `کالایی با بارکد «${code}» پیدا نشد` };
      return (await add(row)) ? { ok: true, text: row.name } : { ok: false, text: 'افزوده نشد' };
    } catch (e) {
      return { ok: false, text: (e as Error).message };
    }
  };
  const update = (i: number, patch: Partial<DraftLine>) =>
    setDraft((d) => ({ ...d, lines: d.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={onPickCustomer}
        className="flex items-center justify-between rounded-xl border border-line bg-surface p-3 text-start shadow-card"
      >
        <span className="text-sm text-ink-2">مشتری</span>
        <span className="font-semibold">{draft.customer?.name ?? 'انتخاب مشتری'}</span>
      </button>
      <div className="flex items-center gap-2">
        <div className="grow">
          <SearchBox value={q} onChange={setQ} placeholder="افزودن کالا: نام، کد یا بارکد…" />
        </div>
        <CameraScanButton
          continuous
          onCode={cameraCode}
          className="shrink-0 border border-line bg-surface text-primary shadow-card"
        />
      </div>
      {searching && (
        <ul className="flex flex-col gap-1 rounded-xl border border-line bg-surface p-1 shadow-card">
          {products.isFetching && !products.data && <Spinner />}
          {products.data?.rows.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                disabled={adding !== null}
                onClick={() => void add(p)}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-start hover:bg-surface-2"
              >
                <span>
                  <span className="block text-sm">{p.name}</span>
                  <span className="text-xs text-ink-3">
                    موجودی <Qty milli={p.stock} unit={p.unitName} />
                  </span>
                </span>
                <span className="text-sm">
                  {adding === p.id ? <Spinner /> : <Amount rial={p.wholesalePrice} />}
                </span>
              </button>
            </li>
          ))}
          {products.data?.rows.length === 0 && (
            <li className="px-3 py-2 text-sm text-ink-3">کالایی پیدا نشد</li>
          )}
        </ul>
      )}
      {searching ? null : draft.lines.length === 0 ? (
        <EmptyState icon={<ShoppingBag />} title="سفارش خالی است">
          کالا را جستجو کنید و به سفارش اضافه کنید.
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-2">
          {draft.lines.map((l, i) => (
            <li
              key={`${l.productId}-${i}`}
              className="rounded-xl border border-line bg-surface p-3 shadow-card"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="text-sm font-medium">{l.name}</div>
                <IconButton
                  label="حذف"
                  onClick={() => setDraft((d) => ({ ...d, lines: d.lines.filter((_, j) => j !== i) }))}
                >
                  <Trash2 className="size-4" />
                </IconButton>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <IconButton label="کمتر" onClick={() => l.qty > 1000 && update(i, { qty: l.qty - 1000 })}>
                  <Minus className="size-4" />
                </IconButton>
                <div className="w-20">
                  <QtyInput
                    aria-label="تعداد"
                    decimal={false}
                    value={l.qty}
                    onChange={(v) => v && v > 0 && update(i, { qty: v })}
                  />
                </div>
                <IconButton label="بیشتر" onClick={() => update(i, { qty: l.qty + 1000 })}>
                  <Plus className="size-4" />
                </IconButton>
                {l.units.length > 1 ? (
                  <Select
                    className="w-auto"
                    value={l.unitId ?? ''}
                    onChange={(e) => {
                      const u = l.units.find((x) => String(x.unitId ?? '') === e.target.value)!;
                      const base = l.price / (l.factor / 1000);
                      update(i, {
                        unitId: u.unitId,
                        unitName: u.name,
                        factor: u.factor,
                        price: Math.round((base * u.factor) / 1000),
                      });
                    }}
                  >
                    {l.units.map((u) => (
                      <option key={u.unitId ?? 'base'} value={u.unitId ?? ''}>
                        {u.name}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <span className="text-sm text-ink-2">{l.unitName}</span>
                )}
                <span className="grow text-end text-sm font-semibold">
                  <Amount rial={lineAmount(l.price, l.qty)} />
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {!searching && draft.lines.length > 0 && (
        <>
          <TextArea
            rows={2}
            placeholder="توضیح برای انبار یا مدیر فروش…"
            value={draft.note}
            onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))}
          />
          <div className="sticky bottom-20 rounded-xl border border-line bg-surface p-3 shadow-pop">
            <div className="flex items-center justify-between">
              <span className="text-sm text-ink-2">جمع (بدون مالیات)</span>
              <span className="text-lg font-bold">
                <Amount rial={total} label />
              </span>
            </div>
            <Button
              className="mt-2 w-full"
              size="lg"
              loading={send.isPending}
              disabled={!draft.customer || !draft.lines.length}
              onClick={() => send.mutate(undefined)}
            >
              {draft.customer ? 'ارسال سفارش' : 'اول مشتری را انتخاب کنید'}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function Orders() {
  const [status, setStatus] = useState<OrderStatus | ''>('');
  const list = useApi<Page<OrderRow>>('/orders', { status: status || undefined, pageSize: 100 });
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <Select value={status} onChange={(e) => setStatus(e.target.value as OrderStatus | '')}>
        <option value="">همه سفارش‌ها</option>
        {(Object.keys(ORDER_STATUS) as OrderStatus[]).map((k) => (
          <option key={k} value={k}>
            {ORDER_STATUS[k]}
          </option>
        ))}
      </Select>
      {list.data?.rows.length === 0 && <EmptyState icon={<ClipboardList />} title="سفارشی نیست" />}
      {list.data?.rows.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => setOpen(o.id)}
          className="rounded-xl border border-line bg-surface p-3 text-start shadow-card"
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">{o.customerName}</span>
            <Badge tone={STATUS_TONE[o.status]}>{ORDER_STATUS[o.status]}</Badge>
          </div>
          <div className="mt-1 flex items-center justify-between text-sm text-ink-2">
            <span>
              شماره {fa(o.number)} · <JDate iso={o.date} /> · {fa(o.itemCount)} قلم
            </span>
            <Amount rial={o.total} />
          </div>
        </button>
      ))}
      {open && <OrderDetail id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function OrderDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const o = useApi<Order>(`/orders/${id}`).data;
  const cancel = useAction(() => api.post(`/orders/${id}/cancel`), {
    success: 'سفارش لغو شد',
    onSuccess: onClose,
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={o ? `سفارش ${fa(o.number)}` : 'سفارش'}
      footer={
        o?.status === 'submitted' && (
          <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate(undefined)}>
            لغو سفارش
          </Button>
        )
      }
    >
      {!o ? (
        <Spinner />
      ) : (
        <div className="flex flex-col gap-2 text-sm">
          <div className="flex justify-between">
            <span>{o.customerName}</span>
            <Badge tone={STATUS_TONE[o.status]}>{ORDER_STATUS[o.status]}</Badge>
          </div>
          {o.decisionNote && <p className="rounded-lg bg-surface-2 p-2">نظر مدیر: {o.decisionNote}</p>}
          <ul className="divide-y divide-line">
            {o.lines.map((l, i) => (
              <li key={i} className="flex justify-between gap-2 py-1.5">
                <span>
                  {l.name}{' '}
                  <span className="text-ink-3">
                    × <Qty milli={l.qty} unit={l.unitName} />
                  </span>
                </span>
                <Amount rial={l.total} />
              </li>
            ))}
          </ul>
          <div className="flex justify-between border-t border-line-strong pt-2 font-bold">
            <span>جمع با مالیات</span>
            <Amount rial={o.total} label />
          </div>
        </div>
      )}
    </Dialog>
  );
}
