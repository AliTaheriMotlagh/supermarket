// The checkout register (صندوق فروش): keyboard- and scanner-first, priced locally from an in-memory
// catalog that syncs by delta, and able to keep selling through a network outage (sales wait in an
// outbox and are sent with the same clientUuid, so none is recorded twice).
//
// Keys: type or scan + Enter · «۳*» before a code sells three · ↑↓ choose a line · + / − change it ·
// Delete removes it · F2 edit line · F3 return · F4 customer · F7 invoice discount · F8 hold ·
// F9 recall · F10 or Enter on an empty box: payment (there F6 cash · F7 card reader · F8 card to card ·
// F9 credit). Scans through any keyboard layout: see lib/scanner.ts.

import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Barcode,
  CloudOff,
  CreditCard,
  LogOut,
  Pause,
  Play,
  RotateCcw,
  ScanLine,
  ShoppingCart,
  Trash2,
  User,
  Wallet,
  Wifi,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { PosItem } from '#contracts/catalog.ts';
import type { CardPayment, Register, SaleDetail, ShiftSummary } from '#contracts/sales.ts';
import { DEFAULT_SETTINGS } from '#contracts/settings.ts';
import { formatJalaliDateTime } from '#iran/jalali.ts';
import { formatMoney, lineAmount, percentOf } from '#iran/money.ts';
import { toEnDigits } from '#iran/text.ts';
import {
  type CartOptions,
  cartProblem,
  indexCatalog,
  priceCart,
  resolveScan,
  soldUnit,
} from '#pricing/cart.ts';
import {
  Amount,
  Badge,
  Button,
  cx,
  Dialog,
  EmptyState,
  Field,
  fa,
  IconButton,
  Kbd,
  MoneyInput,
  PercentInput,
  type PickerOption,
  Qty,
  QtyInput,
  Select,
  Spinner,
  TextInput,
  useFeedback,
} from '#ui/index.ts';
import { CameraScanButton, type ScanOutcome } from '../components/camera-scan.tsx';
import { PartyPicker } from '../components/pickers.tsx';
import { DemoBanner } from '../layout/app-shell.tsx';
import { api, RequestError } from '../lib/api.ts';
import { printDocument } from '../lib/desktop.ts';
import { useApi, useSettings } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';
import { ShiftReport } from '../pages/sales.tsx';
import {
  addItem,
  type Cart,
  emptyCart,
  type LocalCatalog,
  moveSelection,
  type PosLine,
  parseMultiplier,
  paymentsOf,
  qtyProblem,
  quickTenders,
  removeLine,
  searchItems,
  stepQty,
  updateLine,
} from './cart.ts';
import {
  dropQueued,
  enqueue,
  flushOutbox,
  type HeldCart,
  loadCatalog,
  loadHeld,
  loadOutbox,
  type Queued,
  saveHeld,
  syncCatalog,
} from './store.ts';

export function PosPage() {
  const shift = useApi<ShiftSummary | null>('/pos/shift');
  if (shift.isLoading)
    return (
      <FullScreen>
        <Spinner />
      </FullScreen>
    );
  if (shift.error)
    return (
      <FullScreen>
        <p className="text-bad-ink">{(shift.error as Error).message}</p>
      </FullScreen>
    );
  if (!shift.data) return <OpenShift />;
  return <Checkout shift={shift.data} />;
}

function FullScreen({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-page p-4">
      <DemoBanner floating />
      {children}
    </div>
  );
}

// ———————————————————————————————— Opening a shift

function OpenShift() {
  const qc = useQueryClient();
  const { me, logout } = useSession();
  const registers = (useApi<Register[]>('/registers').data ?? []).filter((r) => r.isActive);
  const [registerId, setRegisterId] = useState<number | null>(null);
  const [cash, setCash] = useState<number | null>(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = registerId ?? registers.find((r) => !r.openShiftId)?.id ?? null;
  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post('/pos/shifts', { registerId: chosen, openingCash: cash ?? 0 });
      await qc.invalidateQueries({ queryKey: ['/pos/shift'] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <FullScreen>
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-pop">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <ShoppingCart className="size-6" />
          </div>
          <div>
            <h1 className="text-lg font-bold">شروع شیفت فروش</h1>
            <p className="text-sm text-ink-2">{me.fullName}</p>
          </div>
        </div>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void open();
          }}
        >
          <Field label="صندوق">
            {(id) => (
              <Select id={id} value={chosen ?? ''} onChange={(e) => setRegisterId(Number(e.target.value))}>
                {registers.map((r) => (
                  <option key={r.id} value={r.id} disabled={!!r.openShiftId}>
                    {r.name} — {r.warehouseName}
                    {r.openShiftId ? ' (شیفت باز دارد)' : ''}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="موجودی نقد اول شیفت" hint="پول خردی که در کشوی صندوق است">
            {(id) => <MoneyInput id={id} value={cash} onChange={setCash} words />}
          </Field>
          {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad-ink">{error}</p>}
          <Button
            type="submit"
            size="lg"
            loading={busy}
            disabled={!chosen}
            icon={<Play className="size-4.5" />}
          >
            شروع فروش
          </Button>
          <div className="flex justify-between text-sm">
            <Link to="/" className="text-ink-2 hover:text-primary">
              بازگشت
            </Link>
            <button type="button" className="text-ink-2 hover:text-bad-ink" onClick={() => void logout()}>
              خروج از حساب
            </button>
          </div>
        </form>
      </div>
    </FullScreen>
  );
}

// ———————————————————————————————— The register

type Modal = 'pay' | 'line' | 'customer' | 'discount' | 'held' | 'return' | 'close' | 'outbox' | null;

/** A short tone: a scanner beep the cashier hears without looking. */
function beep(ok: boolean) {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = ok ? 1250 : 320;
    g.gain.value = 0.06;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + (ok ? 0.07 : 0.25));
    o.onended = () => void ctx.close();
  } catch {
    /* no audio: silent */
  }
}

/** Prints a receipt without leaving the register. */
const printReceipt = (id: number) => printDocument(`/print/sale/${id}`, { quiet: true });

function Checkout({ shift }: { shift: ShiftSummary }) {
  const { me, can, logout } = useSession();
  const { toast } = useFeedback();
  const settings = useSettings() ?? DEFAULT_SETTINGS;
  const register = useApi<Register[]>('/registers', undefined, { staleTime: 5 * 60_000 }).data?.find(
    (r) => r.id === shift.registerId,
  );
  const [catalog, setCatalog] = useState<LocalCatalog | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [cart, setCart] = useState<Cart>(emptyCart);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [modal, setModal] = useState<Modal>(null);
  const [held, setHeld] = useState<HeldCart[]>([]);
  const [outbox, setOutbox] = useState<Queued[]>([]);
  const [last, setLast] = useState<{
    number: number | null;
    total: number;
    change: number;
    id: number | null;
  } | null>(null);
  const scan = useRef<HTMLInputElement>(null);

  // Catalog: start from the device copy, then keep it fresh.
  useEffect(() => {
    let stop = false;
    let current: LocalCatalog | null = null;
    const sync = async () => {
      try {
        current = await syncCatalog(current);
        if (!stop) {
          setCatalog(current);
          setSyncError(null);
        }
      } catch (e) {
        if (!stop) setSyncError((e as Error).message);
      }
    };
    void loadCatalog().then((local) => {
      if (local && !current) {
        current = local;
        if (!stop) setCatalog(local);
      }
      void sync();
    });
    const timer = setInterval(sync, 60_000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, []);

  // Outbox: sales made offline go out as soon as the server answers.
  const flush = useCallback(async () => {
    const { left, sent } = await flushOutbox();
    setOutbox(left);
    if (sent.length) toast(`${fa(sent.length)} فروش آفلاین به سرور ارسال شد`);
  }, [toast]);
  useEffect(() => {
    void loadHeld().then(setHeld);
    void loadOutbox().then(setOutbox);
    const up = () => {
      setOnline(true);
      void flush();
    };
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    const timer = setInterval(() => void flush(), 20_000);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
      clearInterval(timer);
    };
  }, [flush]);

  const index = useMemo(() => indexCatalog(catalog?.items ?? []), [catalog]);
  const itemOf = useCallback((id: number) => index.byId.get(id)!, [index]);
  const lines = useMemo(() => cart.lines.filter((l) => index.byId.has(l.productId)), [cart.lines, index]);
  const { roundingStep, roundingMode, maxDiscountBp } = settings.pos;
  const cartOptions = useMemo(
    (): CartOptions => ({
      invoiceDiscount: cart.invoiceDiscount,
      rounding: { step: roundingStep, mode: roundingMode },
      maxDiscountBp,
    }),
    [cart.invoiceDiscount, roundingStep, roundingMode, maxDiscountBp],
  );
  const priced = useMemo(() => priceCart(lines, itemOf, cartOptions), [lines, itemOf, cartOptions]);
  // What the server would refuse (a discount over the amount or over the store's cap): shown, and no payment.
  const problem = useMemo(() => cartProblem(lines, itemOf, cartOptions), [lines, itemOf, cartOptions]);
  /** The problem the cart would have with one line changed, or with another invoice discount. */
  const problemWith = useCallback(
    (change: { key?: string; patch?: Partial<PosLine>; invoiceDiscount?: number }) =>
      cartProblem(
        lines.map((l) => (l.key === change.key ? { ...l, ...change.patch } : l)),
        itemOf,
        { ...cartOptions, invoiceDiscount: change.invoiceDiscount ?? cartOptions.invoiceDiscount },
      ),
    [lines, itemOf, cartOptions],
  );
  const results = useMemo(
    () =>
      /\p{L}/u.test(query) && query.trim().length >= 2
        ? searchItems(catalog?.items ?? [], parseMultiplier(query).code, 12)
        : [],
    [query, catalog],
  );
  const selected = cart.lines.find((l) => l.key === cart.selected) ?? null;

  const focusScan = useCallback(() => setTimeout(() => scan.current?.focus(), 0), []);
  const closeModal = useCallback(() => {
    setModal(null);
    focusScan();
  }, [focusScan]);

  const add = (item: PosItem, unitId: number | null, qty: number | null, times: number) => {
    setCart((c) => addItem(c, item, unitId, qty, times));
    setQuery('');
    setActive(0);
    beep(true);
  };

  /** A code scanned or typed with Enter: a barcode, product code or scale label, else a name. */
  const enterCode = (text: string) => {
    const { times, code } = parseMultiplier(text);
    const hit = resolveScan(index, toEnDigits(code), settings.scale);
    if (hit) return add(hit.item, hit.unitId, hit.qty, times);
    const found = searchItems(catalog?.items ?? [], code, 2);
    if (found.length === 1) return add(found[0]!, null, null, times);
    beep(false);
    toast(`کالایی با «${code}» پیدا نشد`, 'error');
    setQuery('');
  };

  /** A code from the phone camera: exact barcodes and scale labels only (no name guessing). */
  const cameraCode = (code: string): ScanOutcome => {
    if (!catalog) {
      waiting.current.push(code);
      return { ok: true, text: 'پس از دریافت فهرست کالاها اضافه می‌شود' };
    }
    const hit = resolveScan(index, toEnDigits(code), settings.scale);
    if (!hit) {
      beep(false);
      return { ok: false, text: `کالایی با بارکد «${code}» پیدا نشد` };
    }
    add(hit.item, hit.unitId, hit.qty, 1);
    return { ok: true, text: hit.item.name };
  };

  // Scans made while the catalog is still loading wait for it instead of being lost.
  const waiting = useRef<string[]>([]);
  useEffect(() => {
    if (!catalog || !waiting.current.length) return;
    const codes = waiting.current;
    waiting.current = [];
    for (const c of codes) enterCode(c);
  });

  const onEnter = () => {
    if (results.length)
      return add(results[Math.min(active, results.length - 1)]!, null, null, parseMultiplier(query).times);
    if (!parseMultiplier(query).code) {
      if (cart.lines.length) setModal('pay');
      return;
    }
    if (!catalog) {
      waiting.current.push(query);
      setQuery('');
      return;
    }
    enterCode(query);
  };

  const hold = async () => {
    if (!cart.lines.length) return;
    const label = cart.customer?.name ?? `${fa(cart.lines.length)} قلم — ${formatMoney(priced.total)}`;
    const list = [...held, { id: crypto.randomUUID(), at: new Date().toISOString(), cart, label }];
    setHeld(list);
    await saveHeld(list);
    setCart(emptyCart());
    toast('سبد نگه داشته شد');
  };

  const recall = async (h: HeldCart) => {
    let list = held.filter((x) => x.id !== h.id);
    if (cart.lines.length)
      list = [
        ...list,
        {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          cart,
          label: cart.customer?.name ?? `${fa(cart.lines.length)} قلم`,
        },
      ];
    setHeld(list);
    await saveHeld(list);
    setCart(h.cart);
    closeModal();
  };

  // Keyboard map for the whole register (dialogs handle their own keys).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (modal) return;
      const typing = query !== '';
      const keys: Record<string, () => void> = {
        F2: () => selected && setModal('line'),
        F3: () => can('pos.return') && setModal('return'),
        F4: () => setModal('customer'),
        F7: () => can('pos.discount') && cart.lines.length && setModal('discount'),
        F8: () => void hold(),
        F9: () => setModal('held'),
        F10: () => cart.lines.length && !problem && setModal('pay'),
      };
      const fn = keys[e.key];
      if (fn) {
        e.preventDefault();
        fn();
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (results.length)
          setActive((a) =>
            e.key === 'ArrowDown' ? Math.min(a + 1, results.length - 1) : Math.max(a - 1, 0),
          );
        else setCart((c) => moveSelection(c, e.key === 'ArrowDown' ? 1 : -1));
        return;
      }
      if (!typing && selected && (e.key === '+' || e.key === '-')) {
        e.preventDefault();
        setCart((c) => stepQty(c, selected.key, e.key === '+' ? 1 : -1));
      }
      if (!typing && selected && e.key === 'Delete') {
        e.preventDefault();
        setCart((c) => removeLine(c, selected.key));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const leaveForAdmin = me.permissions.some(
    (p) => !p.startsWith('pos.') && p !== 'catalog.read' && p !== 'parties.read',
  );

  return (
    <div className="flex h-dvh flex-col bg-page">
      <DemoBanner />
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-4 max-sm:gap-2 max-sm:px-2">
        {leaveForAdmin && (
          <Link to="/" className="flex items-center gap-1 text-sm text-ink-2 hover:text-primary">
            <ArrowRight className="size-4" />
            مدیریت
          </Link>
        )}
        <div className="flex items-center gap-2 font-semibold whitespace-nowrap">
          <ShoppingCart className="size-5 text-primary" />
          {shift.registerName}
        </div>
        <span className="truncate text-sm text-ink-2 max-sm:hidden">{me.fullName}</span>
        <span className="max-md:hidden">
          <Clock />
        </span>
        <span className="grow" />
        {outbox.length > 0 && (
          <button type="button" onClick={() => setModal('outbox')}>
            <Badge
              tone={outbox.some((q) => q.error) ? 'bad' : 'warn'}
              icon={<CloudOff className="size-3.5" />}
            >
              {fa(outbox.length)} فروش در صف ارسال
            </Badge>
          </button>
        )}
        {online && !syncError ? (
          <Badge tone="good" icon={<Wifi className="size-3.5" />}>
            متصل · {fa(catalog?.items.length ?? 0)} کالا
          </Badge>
        ) : (
          <Badge tone="warn" icon={<CloudOff className="size-3.5" />}>
            آفلاین — فروش ادامه دارد
          </Badge>
        )}
        <Button size="sm" variant="secondary" onClick={() => setModal('close')}>
          بستن شیفت
        </Button>
        <IconButton label="خروج" onClick={() => void logout()}>
          <LogOut className="size-4.5" />
        </IconButton>
      </header>

      <div className="flex min-h-0 grow flex-col gap-3 p-3 lg:flex-row">
        <main className="flex min-h-0 grow flex-col gap-3">
          <div className="relative">
            <ScanLine className="pointer-events-none absolute inset-y-0 right-4 my-auto size-6 text-ink-3" />
            <input
              ref={scan}
              data-scan
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onEnter();
                }
                if (e.key === 'Escape') setQuery('');
              }}
              onBlur={() =>
                !modal &&
                setTimeout(() => document.activeElement === document.body && scan.current?.focus(), 150)
              }
              placeholder="بارکد را اسکن کنید یا نام / کد کالا را بنویسید…"
              aria-label="بارکد یا نام کالا"
              className="input h-14 pr-13 text-lg pointer-coarse:pl-14"
              autoComplete="off"
            />
            <CameraScanButton
              continuous
              silent
              onCode={cameraCode}
              className="absolute inset-y-0 left-1.5 my-auto"
            />
            {results.length > 0 && (
              <ul
                aria-label="نتایج جستجو"
                className="absolute inset-x-0 top-full z-20 mt-1 max-h-96 overflow-auto rounded-xl border border-line bg-surface p-1 shadow-pop"
              >
                {results.map((r, i) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      aria-current={i === active || undefined}
                      className={cx(
                        'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-start',
                        i === active ? 'bg-primary-soft' : 'hover:bg-surface-2',
                      )}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => add(r, null, null, parseMultiplier(query).times)}
                    >
                      <span>
                        {r.name} <span className="num text-xs text-ink-3">{fa(r.code)}</span>
                      </span>
                      <span className="text-sm">
                        <Amount rial={r.price} /> <span className="text-xs text-ink-3">/ {r.unit}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <section className="min-h-0 grow overflow-auto rounded-xl border border-line bg-surface shadow-card">
            {!catalog ? (
              <div className="flex h-full items-center justify-center gap-2 text-ink-2">
                <Spinner /> دریافت فهرست کالاها…
              </div>
            ) : cart.lines.length === 0 ? (
              <EmptyState icon={<Barcode />} title="سبد خالی است">
                کالا را اسکن کنید. <Kbd>F9</Kbd> سبدهای نگه‌داشته · <Kbd>F3</Kbd> مرجوعی
              </EmptyState>
            ) : (
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-surface-2 text-xs text-ink-2">
                  <tr>
                    {/* Phones: quantity × price go under the name, so the total and +/− stay in view. */}
                    <th className="w-10 px-3 py-2 text-start font-medium max-sm:hidden">#</th>
                    <th className="px-3 py-2 text-start font-medium">کالا</th>
                    <th className="px-3 py-2 text-end font-medium max-sm:hidden">مقدار</th>
                    <th className="px-3 py-2 text-end font-medium max-sm:hidden">فی</th>
                    <th className="px-3 py-2 text-end font-medium max-sm:hidden">تخفیف</th>
                    <th className="px-3 py-2 text-end font-medium">جمع</th>
                    <th className="w-24 max-sm:w-20" />
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <CartRow
                      key={l.key}
                      n={i + 1}
                      line={l}
                      item={itemOf(l.productId)}
                      total={priced.lines[i]!.total}
                      saving={priced.lines[i]!.savings}
                      selected={l.key === cart.selected}
                      onSelect={() => setCart((c) => ({ ...c, selected: l.key }))}
                      onEdit={() => {
                        setCart((c) => ({ ...c, selected: l.key }));
                        setModal('line');
                      }}
                      onStep={(by) => setCart((c) => stepQty(c, l.key, by))}
                    />
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </main>

        <aside className="flex w-full shrink-0 flex-col gap-3 lg:w-96">
          <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
            <button
              type="button"
              onClick={() => setModal('customer')}
              className="mb-3 flex w-full items-center gap-2 rounded-lg border border-dashed border-line-strong px-3 py-2 text-sm hover:border-primary"
            >
              <User className="size-4 text-ink-3" />
              {cart.customer ? (
                <span className="font-medium">{cart.customer.name}</span>
              ) : (
                <span className="text-ink-3">مشتری عمومی</span>
              )}
              <span className="grow" />
              <Kbd>F4</Kbd>
            </button>
            <dl className="flex flex-col gap-1.5 text-sm">
              <Row label="تعداد اقلام">{fa(lines.length)}</Row>
              <Row label="جمع">
                <Amount rial={priced.gross} />
              </Row>
              {priced.discount > 0 && (
                <Row label="تخفیف">
                  <Amount rial={-priced.discount} />
                </Row>
              )}
              <Row label="مالیات بر ارزش افزوده (در قیمت)">
                <Amount rial={priced.vat} muted />
              </Row>
              {priced.rounding !== 0 && (
                <Row label="گرد کردن">
                  <Amount rial={priced.rounding} />
                </Row>
              )}
            </dl>
            <div className="mt-3 rounded-xl bg-primary-soft px-4 py-3 text-primary-soft-ink">
              <div className="text-xs">مبلغ قابل پرداخت</div>
              <div className="text-4xl font-black tracking-tight">
                <Amount rial={priced.total} />
                <span className="ms-1 text-base font-medium">تومان</span>
              </div>
            </div>
            {priced.savings > 0 && (
              <p className="mt-2 text-center text-sm text-good-ink">
                سود شما از این خرید: <Amount rial={priced.savings} label />
              </p>
            )}
            {problem && (
              <p role="alert" className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad-ink">
                {problem}
              </p>
            )}
            <Button
              className="mt-3 w-full"
              size="lg"
              disabled={!lines.length || !!problem}
              icon={<Wallet className="size-5" />}
              onClick={() => setModal('pay')}
            >
              پرداخت <Kbd>F10</Kbd>
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <ActionButton
              icon={<Pause />}
              label="نگه‌داشتن"
              k="F8"
              disabled={!lines.length}
              onClick={() => void hold()}
            />
            <ActionButton
              icon={<Play />}
              label={`فراخوانی (${fa(held.length)})`}
              k="F9"
              disabled={!held.length}
              onClick={() => setModal('held')}
            />
            {can('pos.return') && (
              <ActionButton icon={<RotateCcw />} label="مرجوعی" k="F3" onClick={() => setModal('return')} />
            )}
            {can('pos.discount') && (
              <ActionButton
                icon={<CreditCard />}
                label="تخفیف فاکتور"
                k="F7"
                disabled={!lines.length}
                onClick={() => setModal('discount')}
              />
            )}
            <ActionButton
              icon={<Trash2 />}
              label="سبد جدید"
              disabled={!cart.lines.length}
              onClick={() => {
                setCart(emptyCart());
                focusScan();
              }}
            />
          </div>
          {last && (
            <div className="rounded-xl border border-line bg-surface p-3 text-sm shadow-card">
              <div className="flex items-center justify-between">
                <span className="text-ink-2">{last.number ? `رسید ${fa(last.number)}` : 'فروش آفلاین'}</span>
                <Amount rial={last.total} label />
              </div>
              {last.change > 0 && (
                <div className="mt-1 flex items-center justify-between text-base font-bold">
                  <span>باقی پول مشتری</span>
                  <Amount rial={last.change} label />
                </div>
              )}
              {last.id && (
                <button
                  type="button"
                  className="mt-1 text-xs text-primary"
                  onClick={() => printReceipt(last.id!)}
                >
                  چاپ دوباره رسید
                </button>
              )}
            </div>
          )}
        </aside>
      </div>

      {modal === 'pay' && (
        <PaymentDialog
          total={priced.total}
          customer={cart.customer}
          canCredit={can('pos.credit')}
          shiftId={shift.id}
          cardReader={!!register?.cardReader}
          onClose={closeModal}
          onPay={async (t) => {
            const p = paymentsOf(priced.total, t);
            const payments = p.payments.map((x) =>
              x.method === 'card' && t.cardReference ? { ...x, reference: t.cardReference } : x,
            );
            const body = {
              clientUuid: crypto.randomUUID(),
              shiftId: shift.id,
              customerId: cart.customer?.id ?? null,
              lines: lines.map((l) => ({
                productId: l.productId,
                unitId: l.unitId,
                qty: l.qty,
                unitPrice: l.unitPrice,
                discount: l.discount,
              })),
              invoiceDiscount: cart.invoiceDiscount || undefined,
              payments,
              cashTendered: t.tendered || undefined,
            };
            try {
              const sale = await api.post<SaleDetail>('/pos/sales', body);
              setLast({ number: sale.number, total: sale.total, change: sale.change, id: sale.id });
              if (settings.pos.printReceipt) printReceipt(sale.id);
            } catch (e) {
              if (!(e instanceof RequestError) || e.status !== 0) throw e;
              setOutbox(await enqueue({ body, at: new Date().toISOString(), total: priced.total }));
              setLast({ number: null, total: priced.total, change: p.change, id: null });
              toast('ارتباط با سرور قطع است؛ فروش ذخیره شد و خودکار ارسال می‌شود', 'info');
            }
            setCart(emptyCart());
            beep(true);
            closeModal();
          }}
        />
      )}
      {modal === 'line' && selected && (
        <LineDialog
          line={selected}
          item={itemOf(selected.productId)}
          onClose={closeModal}
          problemWith={(patch) => problemWith({ key: selected.key, patch })}
          onSave={(patch) => setCart((c) => updateLine(c, selected.key, patch))}
          onRemove={() => setCart((c) => removeLine(c, selected.key))}
        />
      )}
      {modal === 'customer' && (
        <CustomerDialog
          value={cart.customer}
          onClose={closeModal}
          onPick={(customer) => {
            setCart((c) => ({ ...c, customer }));
            closeModal();
          }}
        />
      )}
      {modal === 'discount' && (
        <InvoiceDiscountDialog
          net={priced.gross - (priced.discount - cart.invoiceDiscount)}
          value={cart.invoiceDiscount}
          problemWith={(invoiceDiscount) => problemWith({ invoiceDiscount })}
          onClose={closeModal}
          onSave={(invoiceDiscount) => setCart((c) => ({ ...c, invoiceDiscount }))}
        />
      )}
      {modal === 'held' && (
        <Dialog open onClose={closeModal} title="سبدهای نگه‌داشته">
          {held.length === 0 ? (
            <p className="py-6 text-center text-ink-3">سبدی نگه داشته نشده است</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {held.map((h) => (
                <li key={h.id} className="flex items-center gap-2">
                  <button
                    type="button"
                    className="flex grow items-center justify-between rounded-lg border border-line px-3 py-2 text-start hover:border-primary"
                    onClick={() => void recall(h)}
                  >
                    <span>{h.label}</span>
                    <span className="num text-xs text-ink-3">
                      {formatJalaliDateTime(h.at).split(' ').at(-1)}
                    </span>
                  </button>
                  <IconButton
                    label="حذف"
                    onClick={async () => {
                      const list = held.filter((x) => x.id !== h.id);
                      setHeld(list);
                      await saveHeld(list);
                    }}
                  >
                    <Trash2 className="size-4" />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}
        </Dialog>
      )}
      {modal === 'return' && <ReturnDialog shiftId={shift.id} onClose={closeModal} />}
      {modal === 'close' && (
        <CloseShiftDialog shiftId={shift.id} pending={outbox.length} onClose={closeModal} />
      )}
      {modal === 'outbox' && (
        <Dialog open onClose={closeModal} title="فروش‌های در صف ارسال">
          <p className="mb-3 text-sm text-ink-2">
            این فروش‌ها هنگام قطع ارتباط ثبت شده‌اند و با برقراری ارتباط خودکار ارسال می‌شوند. فروشی که سرور رد
            کرده با پیامش نشان داده شده است.
          </p>
          <ul className="flex flex-col gap-2">
            {outbox.map((q) => (
              <li key={q.body.clientUuid} className="rounded-lg border border-line px-3 py-2 text-sm">
                <div className="flex items-center justify-between">
                  <span className="num">{formatJalaliDateTime(q.at)}</span>
                  <Amount rial={q.total} label />
                </div>
                {q.error && (
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="text-bad-ink">{q.error}</span>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={async () => setOutbox(await dropQueued(q.body.clientUuid))}
                    >
                      حذف
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <Button className="mt-3" variant="secondary" onClick={() => void flush()}>
            ارسال دوباره
          </Button>
        </Dialog>
      )}
    </div>
  );
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  return <span className="num hidden text-sm text-ink-3 md:inline">{formatJalaliDateTime(now)}</span>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-ink-2">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function ActionButton({
  icon,
  label,
  k,
  onClick,
  disabled,
}: {
  icon: ReactNode;
  label: string;
  k?: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm shadow-card hover:border-primary disabled:opacity-50 [&_svg]:size-4 [&_svg]:text-ink-2"
    >
      {icon}
      <span className="grow text-start">{label}</span>
      {k && <Kbd>{k}</Kbd>}
    </button>
  );
}

function CartRow({
  n,
  line,
  item,
  total,
  saving,
  selected,
  onSelect,
  onEdit,
  onStep,
}: {
  n: number;
  line: PosLine;
  item: PosItem;
  total: number;
  saving: number;
  selected: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onStep: (by: 1 | -1) => void;
}) {
  const unit = soldUnit(item, line.unitId);
  const ref = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  return (
    <tr
      ref={ref}
      onClick={onSelect}
      onDoubleClick={onEdit}
      className={cx(
        'cursor-pointer border-t border-line',
        selected ? 'bg-primary-soft' : 'hover:bg-surface-2',
      )}
    >
      <td className="num px-3 py-2 text-ink-3 max-sm:hidden">{fa(n)}</td>
      <td className="px-3 py-2 max-sm:ps-3 max-sm:pe-1">
        <div className="font-medium">{item.name}</div>
        <div className="text-xs text-ink-2 sm:hidden">
          <Qty milli={line.qty} unit={unit.name} /> × <Amount rial={line.unitPrice ?? unit.price} />
          {line.discount ? (
            <>
              {' '}
              − <Amount rial={line.discount} />
            </>
          ) : null}
        </div>
        {saving > 0 && (
          <div className="text-xs text-good-ink">
            <span className="max-sm:hidden">
              قیمت مصرف‌کننده <Amount rial={item.consumerPrice} /> ·{' '}
            </span>
            سود شما <Amount rial={saving} />
          </div>
        )}
      </td>
      <td className="px-3 py-2 text-end max-sm:hidden">
        <Qty milli={line.qty} unit={unit.name} />
      </td>
      <td className="px-3 py-2 text-end max-sm:hidden">
        <Amount rial={line.unitPrice ?? unit.price} />
        {line.unitPrice !== undefined && <span className="ms-1 text-xs text-warn-ink">*</span>}
      </td>
      <td className="px-3 py-2 text-end max-sm:hidden">
        {line.discount ? <Amount rial={line.discount} /> : ''}
      </td>
      <td className="px-3 py-2 text-end font-semibold max-sm:px-1">
        <Amount rial={total} />
      </td>
      <td className="px-2 py-1 max-sm:px-1">
        {!line.weighed && (
          <span className="flex justify-end gap-1">
            <IconButton
              label="یکی کمتر"
              onClick={(e) => {
                e.stopPropagation();
                onStep(-1);
              }}
            >
              −
            </IconButton>
            <IconButton
              label="یکی بیشتر"
              onClick={(e) => {
                e.stopPropagation();
                onStep(1);
              }}
            >
              +
            </IconButton>
          </span>
        )}
      </td>
    </tr>
  );
}

// ———————————————————————————————— Dialogs

function PaymentDialog({
  total,
  customer,
  canCredit,
  shiftId,
  cardReader,
  onClose,
  onPay,
}: {
  total: number;
  customer: { id: number; name: string } | null;
  canCredit: boolean;
  shiftId: number;
  /** The register has a connected card reader: the card amount is charged on it before saving. */
  cardReader: boolean;
  onClose: () => void;
  onPay: (t: {
    card: number;
    transfer: number;
    credit: number;
    tendered: number;
    cardReference?: string;
  }) => Promise<void>;
}) {
  const [card, setCard] = useState(0);
  const [approval, setApproval] = useState<CardPayment | null>(null);
  const [charging, setCharging] = useState(false);
  const [manualCard, setManualCard] = useState(false);
  const [transfer, setTransfer] = useState(0);
  const [credit, setCredit] = useState(0);
  const [tendered, setTendered] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cashShare = total - card - transfer - credit;
  const t = { card, transfer, credit, tendered: tendered ?? Math.max(cashShare, 0) };
  const p = paymentsOf(total, t);
  const problem =
    p.problem ?? (credit > 0 && !customer ? 'برای فروش نسیه ابتدا مشتری را انتخاب کنید (F4)' : null);
  const needsCharge = cardReader && card > 0 && !approval && !manualCard;
  const submit = async (cardReference = approval?.rrn ?? undefined) => {
    if (problem || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onPay({ ...t, cardReference });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  /** Sends the card amount to the terminal and waits; on approval the sale is saved with its RRN. */
  const charge = async () => {
    if (problem || charging || busy) return;
    setCharging(true);
    setError(null);
    try {
      const r = await api.post<CardPayment>('/pos/card-payments', {
        clientUuid: crypto.randomUUID(),
        shiftId,
        amount: card,
      });
      if (r.status === 'approved') {
        setApproval(r);
        beep(true);
        await submit(r.rrn ?? undefined);
      } else {
        beep(false);
        setError(r.message ?? 'تراکنش ناموفق بود');
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCharging(false);
    }
  };
  const go = () => void (needsCharge ? charge() : submit());
  const allTo = (method: 'cash' | 'card' | 'transfer' | 'credit') => {
    if (approval && method !== 'card') return;
    if (!approval) setCard(method === 'card' ? total : 0);
    setTransfer(method === 'transfer' ? total : 0);
    setCredit(method === 'credit' ? total : 0);
    setTendered(method === 'cash' ? null : 0);
  };
  // F6–F9 put the whole amount on one method: most sales are paid one way.
  const keys = useRef(allTo);
  keys.current = allTo;
  useEffect(() => {
    const methods: Record<string, 'cash' | 'card' | 'transfer' | 'credit'> = {
      F6: 'cash',
      F7: 'card',
      F8: 'transfer',
      F9: 'credit',
    };
    const onKey = (e: KeyboardEvent) => {
      const m = methods[e.key];
      if (!m || (m === 'credit' && (!canCredit || !customer))) return;
      e.preventDefault();
      keys.current(m);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canCredit, customer]);
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title="دریافت وجه"
      footer={
        <>
          {cardReader && card > 0 && !approval && (
            <Button variant="ghost" onClick={() => setManualCard((m) => !m)}>
              {manualCard ? 'ارسال به کارتخوان' : 'کارت روی دستگاه کشیده شد (ثبت دستی)'}
            </Button>
          )}
          <span className="grow" />
          <Button size="lg" loading={busy || charging} disabled={!!problem} onClick={go}>
            {needsCharge ? `ارسال ${formatMoney(card)} به کارتخوان (Enter)` : 'ثبت فروش (Enter)'}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
        className="flex flex-col gap-4"
      >
        {charging && (
          <div className="flex items-center gap-3 rounded-xl bg-info-soft px-4 py-3 text-info-ink">
            <Spinner />
            <span className="text-base font-semibold">
              مبلغ به کارتخوان ارسال شد؛ منتظر کشیدن کارت مشتری…
            </span>
          </div>
        )}
        {approval && (
          <div className="rounded-xl bg-good-soft px-4 py-3 text-good-ink">
            پرداخت کارتی تأیید شد — شماره مرجع{' '}
            <span className="num" dir="ltr">
              {approval.rrn}
            </span>
            {approval.maskedPan && (
              <span className="num ms-2" dir="ltr">
                {approval.maskedPan}
              </span>
            )}
          </div>
        )}
        <div className="flex items-end justify-between rounded-xl bg-surface-2 px-4 py-3">
          <span className="text-ink-2">مبلغ فاکتور</span>
          <span className="text-3xl font-black">
            <Amount rial={total} label />
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={!!approval} onClick={() => allTo('cash')}>
            همه نقد <Kbd>F6</Kbd>
          </Button>
          <Button variant="secondary" disabled={!!approval} onClick={() => allTo('card')}>
            همه کارتخوان <Kbd>F7</Kbd>
          </Button>
          <Button variant="secondary" disabled={!!approval} onClick={() => allTo('transfer')}>
            همه کارت به کارت <Kbd>F8</Kbd>
          </Button>
          {canCredit && (
            <Button variant="secondary" disabled={!customer || !!approval} onClick={() => allTo('credit')}>
              همه نسیه <Kbd>F9</Kbd>
            </Button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="کارتخوان">
            {(id) => (
              <MoneyInput
                id={id}
                value={card || null}
                disabled={!!approval || charging}
                onChange={(v) => setCard(v ?? 0)}
              />
            )}
          </Field>
          <Field label="کارت به کارت">
            {(id) => <MoneyInput id={id} value={transfer || null} onChange={(v) => setTransfer(v ?? 0)} />}
          </Field>
          {canCredit && (
            <Field label={customer ? `نسیه به حساب ${customer.name}` : 'نسیه (نیاز به مشتری)'}>
              {(id) => <MoneyInput id={id} value={credit || null} onChange={(v) => setCredit(v ?? 0)} />}
            </Field>
          )}
          <Field label={`نقد دریافتی (سهم نقد: ${formatMoney(Math.max(cashShare, 0))})`}>
            {(id) => (
              <MoneyInput
                id={id}
                data-autofocus
                value={tendered}
                placeholder={`${formatMoney(Math.max(cashShare, 0), { label: false })} (دقیق)`}
                onChange={setTendered}
              />
            )}
          </Field>
        </div>
        {cashShare > 0 && (
          <div className="flex flex-wrap gap-2">
            {quickTenders(cashShare).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setTendered(v)}
                className={cx(
                  'rounded-lg border px-3 py-1.5 text-sm',
                  t.tendered === v ? 'border-primary bg-primary-soft' : 'border-line hover:border-primary',
                )}
              >
                <Amount rial={v} />
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center justify-between rounded-xl border border-line px-4 py-3 text-lg">
          <span>باقی پول مشتری</span>
          <span className="text-2xl font-bold">
            <Amount rial={p.change} label />
          </span>
        </div>
        {(problem || error) && (
          <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad-ink">{error ?? problem}</p>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function LineDialog({
  line,
  item,
  onClose,
  problemWith,
  onSave,
  onRemove,
}: {
  line: PosLine;
  item: PosItem;
  onClose: () => void;
  problemWith: (patch: Partial<PosLine>) => string | null;
  onSave: (patch: Partial<PosLine>) => void;
  onRemove: () => void;
}) {
  const { can } = useSession();
  const [unitId, setUnitId] = useState<number | null>(line.unitId);
  const [qty, setQty] = useState<number | null>(line.qty);
  const [price, setPrice] = useState<number | null>(line.unitPrice ?? null);
  const [discount, setDiscount] = useState<number | null>(line.discount ?? null);
  const unit = soldUnit(item, unitId);
  const decimal = unit.unitId === item.unitId && item.decimal;
  const qtyError = qty === null ? 'مقدار را وارد کنید' : qtyProblem(item, unitId, qty);
  const patch = { unitId, qty: qty ?? 0, unitPrice: price ?? undefined, discount: discount || undefined };
  const lineTotal = lineAmount(price ?? unit.price, qty ?? 0);
  const discountError = qtyError ? null : problemWith(patch);
  const problem = qtyError ?? discountError;
  const save = () => {
    if (problem) return;
    onSave(patch);
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={item.name}
      footer={
        <>
          <Button
            variant="danger"
            icon={<Trash2 className="size-4" />}
            onClick={() => {
              onRemove();
              onClose();
            }}
          >
            حذف ردیف
          </Button>
          <span className="grow" />
          <Button disabled={!!problem} onClick={save}>
            تأیید
          </Button>
        </>
      }
    >
      <form
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {item.units.length > 0 && (
          <Field label="واحد فروش">
            {(id) => (
              <Select
                id={id}
                value={unitId ?? item.unitId}
                onChange={(e) =>
                  setUnitId(Number(e.target.value) === item.unitId ? null : Number(e.target.value))
                }
              >
                <option value={item.unitId}>{item.unit}</option>
                {item.units.map((u) => (
                  <option key={u.unitId} value={u.unitId}>
                    {u.name} ({fa(u.factor / 1000)} {item.unit})
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field label={`مقدار (${unit.name})`} error={qtyError ?? undefined}>
          {(id) => <QtyInput id={id} data-autofocus decimal={decimal} value={qty} onChange={setQty} />}
        </Field>
        {can('pos.price') && (
          <Field label="قیمت واحد" hint={`قیمت فهرست: ${formatMoney(unit.price)}`}>
            {(id) => <MoneyInput id={id} value={price} onChange={setPrice} />}
          </Field>
        )}
        {can('pos.discount') && (
          <div className="sm:col-span-2">
            <DiscountFields base={lineTotal} value={discount} onChange={setDiscount} error={discountError} />
          </div>
        )}
        <p className="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-2 text-sm sm:col-span-2">
          <span className="text-ink-2">مبلغ ردیف</span>
          <Amount rial={Math.max(0, lineTotal - (discount ?? 0))} label />
        </p>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function CustomerDialog({
  value,
  onClose,
  onPick,
}: {
  value: { id: number; name: string } | null;
  onClose: () => void;
  onPick: (c: { id: number; name: string } | null) => void;
}) {
  const [picked, setPicked] = useState<PickerOption | null>(
    value ? { id: value.id, label: value.name } : null,
  );
  return (
    <Dialog
      open
      onClose={onClose}
      title="مشتری"
      footer={
        <>
          {value && (
            <Button variant="ghost" onClick={() => onPick(null)}>
              مشتری عمومی
            </Button>
          )}
          <Button disabled={!picked} onClick={() => picked && onPick({ id: picked.id, name: picked.label })}>
            تأیید
          </Button>
        </>
      }
    >
      <PartyPicker
        partyRole="customer"
        autoFocus
        value={picked}
        onPick={(o) => {
          setPicked(o);
          if (o) onPick({ id: o.id, name: o.label });
        }}
      />
      <p className="mt-2 text-xs text-ink-3">
        برای فروش نسیه، باشگاه مشتریان یا فاکتور به نام، مشتری را با نام، کد یا شماره موبایل پیدا کنید.
      </p>
    </Dialog>
  );
}

function InvoiceDiscountDialog({
  net,
  value,
  problemWith,
  onClose,
  onSave,
}: {
  /** What the invoice discount applies to: the cart after line discounts. */
  net: number;
  value: number;
  problemWith: (invoiceDiscount: number) => string | null;
  onClose: () => void;
  onSave: (v: number) => void;
}) {
  const [amount, setAmount] = useState<number | null>(value || null);
  const problem = problemWith(amount ?? 0);
  const save = () => {
    if (problem) return;
    onSave(amount ?? 0);
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="تخفیف فاکتور"
      footer={
        <>
          {value > 0 && (
            <Button
              variant="ghost"
              onClick={() => {
                onSave(0);
                onClose();
              }}
            >
              حذف تخفیف
            </Button>
          )}
          <span className="grow" />
          <Button disabled={!!problem} onClick={save}>
            اعمال
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <DiscountFields base={net} value={amount} onChange={setAmount} error={problem} autoFocus />
        <p className="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-2 text-sm">
          <span className="text-ink-2">مبلغ پس از تخفیف</span>
          <Amount rial={Math.max(0, net - (amount ?? 0))} label />
        </p>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

/**
 * A discount typed either as an amount or as a percent of `base`; the other box follows. The percent
 * is rounded to whole Toman. `error` is shown under both.
 */
function DiscountFields({
  base,
  value,
  onChange,
  error,
  autoFocus,
}: {
  base: number;
  value: number | null;
  onChange: (rial: number | null) => void;
  error?: string | null;
  autoFocus?: boolean;
}) {
  // The percent the user typed, kept while they type it; otherwise it follows the amount.
  const [typed, setTyped] = useState<number | null | undefined>(undefined);
  const percent =
    typed !== undefined ? typed : value && base > 0 ? Math.round((value * 10_000) / base) : null;
  return (
    <div className="grid grid-cols-[1fr_7rem] gap-3">
      <Field label="مبلغ تخفیف" error={error ?? undefined}>
        {(id) => (
          <MoneyInput
            id={id}
            autoFocus={autoFocus}
            value={value}
            invalid={!!error}
            onChange={(v) => {
              setTyped(undefined);
              onChange(v);
            }}
          />
        )}
      </Field>
      <Field label="درصد">
        {(id) => (
          <PercentInput
            id={id}
            value={percent}
            invalid={!!error}
            onChange={(bp) => {
              setTyped(bp);
              onChange(bp ? Math.round(percentOf(base, bp) / 10) * 10 : null);
            }}
          />
        )}
      </Field>
    </div>
  );
}

function ReturnDialog({ shiftId, onClose }: { shiftId: number; onClose: () => void }) {
  const { toast } = useFeedback();
  const [number, setNumber] = useState('');
  const [sale, setSale] = useState<SaleDetail | null>(null);
  const [qty, setQty] = useState<Record<number, number | null>>({});
  const [method, setMethod] = useState<'cash' | 'card' | 'credit'>('cash');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const find = async () => {
    setError(null);
    try {
      const s = await api.get<SaleDetail>(`/pos/receipts/${Number(toEnDigits(number))}`);
      setSale(s);
      setQty({});
      if (s.customerId && s.payments.some((p) => p.method === 'credit')) setMethod('credit');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const chosen = sale?.lines.filter((l) => (qty[l.id] ?? 0) > 0) ?? [];
  const submit = async () => {
    if (!sale || !chosen.length) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<SaleDetail>('/pos/returns', {
        clientUuid: crypto.randomUUID(),
        shiftId,
        originalSaleId: sale.id,
        lines: chosen.map((l) => ({ saleLineId: l.id, qty: qty[l.id] })),
        refundMethod: method,
      });
      toast(
        `مرجوعی ثبت شد؛ مبلغ ${formatMoney(r.total)} ${method === 'credit' ? 'به حساب مشتری' : 'به مشتری'} برگردانده شود`,
      );
      printReceipt(r.id);
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title="مرجوعی از رسید صندوق"
      footer={
        sale && (
          <Button variant="danger" loading={busy} disabled={!chosen.length} onClick={() => void submit()}>
            ثبت مرجوعی
          </Button>
        )
      }
    >
      <form
        className="mb-4 flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void find();
        }}
      >
        <Field label="شماره رسید" className="grow">
          {(id) => (
            <TextInput
              id={id}
              autoFocus
              dir="ltr"
              inputMode="numeric"
              value={number}
              onChange={(e) => setNumber(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" variant="secondary">
          جستجو
        </Button>
      </form>
      {sale && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-ink-2">
            رسید {fa(sale.number)} · {formatJalaliDateTime(sale.at)} · {sale.customerName ?? 'مشتری عمومی'} ·{' '}
            <Amount rial={sale.total} label />
          </p>
          <table className="w-full text-sm">
            <thead className="text-xs text-ink-2">
              <tr>
                <th className="py-1 text-start font-medium">کالا</th>
                <th className="py-1 text-end font-medium">فروخته</th>
                <th className="py-1 text-end font-medium">قابل برگشت</th>
                <th className="w-40 py-1 text-end font-medium">مقدار برگشتی</th>
              </tr>
            </thead>
            <tbody>
              {sale.lines.map((l) => {
                const left = l.qty - l.returnedQty;
                return (
                  <tr key={l.id} className="border-t border-line">
                    <td className="py-1.5">{l.name}</td>
                    <td className="py-1.5 text-end">
                      <Qty milli={l.qty} unit={l.unitName} />
                    </td>
                    <td className="py-1.5 text-end">
                      <Qty milli={left} />
                    </td>
                    <td className="py-1.5">
                      <div className="flex items-center gap-1">
                        <QtyInput
                          value={qty[l.id] ?? null}
                          disabled={left <= 0}
                          onChange={(v) => setQty({ ...qty, [l.id]: v === null ? null : Math.min(v, left) })}
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={left <= 0}
                          onClick={() => setQty({ ...qty, [l.id]: left })}
                        >
                          همه
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <Field label="بازپرداخت">
            {(id) => (
              <Select id={id} value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
                <option value="cash">نقد از صندوق</option>
                <option value="card">به کارت مشتری</option>
                {sale.customerId && <option value="credit">بستانکار کردن حساب مشتری</option>}
              </Select>
            )}
          </Field>
        </div>
      )}
      {error && <p className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad-ink">{error}</p>}
    </Dialog>
  );
}

function CloseShiftDialog({
  shiftId,
  pending,
  onClose,
}: {
  shiftId: number;
  pending: number;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const summary = useApi<ShiftSummary>(`/shifts/${shiftId}`).data;
  const unmatched = (useApi<CardPayment[]>('/pos/card-payments', { shiftId }).data ?? []).filter(
    (c) => c.unmatched,
  );
  const [counted, setCounted] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [closed, setClosed] = useState<ShiftSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = async () => {
    setBusy(true);
    setError(null);
    try {
      setClosed(
        await api.post<ShiftSummary>(`/pos/shifts/${shiftId}/close`, {
          countedCash: counted ?? 0,
          note: note || undefined,
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const finish = () => void qc.invalidateQueries({ queryKey: ['/pos/shift'] });
  return (
    <Dialog
      open
      onClose={closed ? finish : onClose}
      size="lg"
      title={closed ? 'گزارش پایان شیفت (Z)' : 'بستن شیفت'}
      footer={
        closed ? (
          <>
            <Button
              variant="secondary"
              onClick={() => printDocument(`/print/shift/${shiftId}`, { quiet: true })}
            >
              چاپ گزارش
            </Button>
            <Button onClick={finish}>پایان</Button>
          </>
        ) : (
          <Button
            variant="danger"
            loading={busy}
            disabled={counted === null || pending > 0}
            onClick={() => void close()}
          >
            بستن شیفت
          </Button>
        )
      }
    >
      {closed ? (
        <ShiftReport shift={closed} />
      ) : (
        <div className="flex flex-col gap-4">
          {pending > 0 && (
            <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn-ink">
              {fa(pending)} فروش آفلاین هنوز ارسال نشده است. پیش از بستن شیفت، ارتباط با سرور را برقرار کنید.
            </p>
          )}
          {unmatched.length > 0 && (
            <div className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad-ink">
              <p className="font-semibold">پرداخت کارتی تأییدشده بدون رسید فروش:</p>
              <ul className="mt-1 list-disc ps-5">
                {unmatched.map((c) => (
                  <li key={c.id}>
                    <Amount rial={c.amount} label /> — مرجع{' '}
                    <span className="num" dir="ltr">
                      {c.rrn}
                    </span>{' '}
                    — {formatJalaliDateTime(c.at)}
                  </li>
                ))}
              </ul>
              <p className="mt-1">
                پول از کارت مشتری کسر شده ولی فروشی با این مرجع ثبت نشده است؛ فروش را ثبت یا مبلغ را از طریق
                کارتخوان برگشت دهید.
              </p>
            </div>
          )}
          {summary && (
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <Row label="تعداد فروش">{fa(summary.salesCount)}</Row>
              <Row label="جمع فروش">
                <Amount rial={summary.salesTotal} />
              </Row>
              <Row label="تعداد مرجوعی">{fa(summary.returnsCount)}</Row>
              <Row label="جمع مرجوعی">
                <Amount rial={summary.returnsTotal} />
              </Row>
            </dl>
          )}
          <Field label="نقد شمارش‌شده در کشو" hint="پول نقد را بشمارید؛ سیستم اختلاف را پس از ثبت نشان می‌دهد">
            {(id) => <MoneyInput id={id} autoFocus words value={counted} onChange={setCounted} />}
          </Field>
          <Field label="توضیحات">
            {(id) => <TextInput id={id} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
          {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad-ink">{error}</p>}
        </div>
      )}
    </Dialog>
  );
}
