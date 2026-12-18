// The checkout register (صندوق فروش): keyboard- and scanner-first, priced locally from an in-memory
// catalog that syncs by delta, and able to keep selling through a network outage (sales wait in an
// outbox and are sent with the same clientUuid, so none is recorded twice).
//
// Keys: type or scan + Enter · «۳*» before a code sells three · ↑↓ choose a line · + / − change it ·
// Delete removes it · F2 edit line · F3 return · F4 customer · F7 invoice discount · F8 hold ·
// F9 recall · F10 or Enter on an empty box: payment (there F6 cash · F7 card reader · F8 card to card ·
// F9 credit · Enter or F10 saves). Scans through any keyboard layout: see lib/scanner.ts.

import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Barcode,
  CheckCircle2,
  CloudOff,
  LogOut,
  MonitorSmartphone,
  Pause,
  Percent,
  Play,
  Printer,
  RotateCcw,
  ScanLine,
  ShoppingCart,
  Trash2,
  User,
  Wallet,
  Wifi,
  X,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { PosItem } from '#contracts/catalog.ts';
import type { OnlinePayment } from '#contracts/gateway.ts';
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
  Alert,
  Amount,
  Badge,
  Button,
  ChoiceCards,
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
  Segmented,
  Select,
  Spinner,
  TextInput,
  useFeedback,
} from '#ui/index.ts';
import { CameraScanButton, type ScanOutcome } from '../components/camera-scan.tsx';
import { PartyPicker } from '../components/pickers.tsx';
import { DemoBanner } from '../layout/app-shell.tsx';
import { api, RequestError } from '../lib/api.ts';
import { displayPublisher, openCustomerDisplay } from '../lib/customer-display.ts';
import { printDocument } from '../lib/desktop.ts';
import { onMobile } from '../lib/device.ts';
import { useApi, useSettings } from '../lib/hooks.ts';
import { LIVE_CHANGE, useLiveUpdates } from '../lib/live.ts';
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
  qtyProblem,
  removeLine,
  searchItems,
  showSuggestions,
  stepQty,
  updateLine,
} from './cart.ts';
import { ClubPanel } from './club-panel.tsx';
import { PaymentDialog } from './payment-dialog.tsx';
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
        <Alert tone="bad">{(shift.error as Error).message}</Alert>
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
  const [cash, setCash] = useState<number | null>(null);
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
      <div className="w-full max-w-md animate-rise-in overflow-hidden rounded-3xl border border-line bg-surface shadow-pop">
        <div className="bg-hero bg-girih px-6 pt-6 pb-5 text-white">
          <span className="grid size-12 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/25">
            <ShoppingCart className="size-6" />
          </span>
          <h1 className="mt-3 text-xl font-extrabold">شروع شیفت فروش</h1>
          <p className="text-sm opacity-90">{me.fullName}، روز خوبی داشته باشید</p>
        </div>
        <form
          className="flex flex-col gap-5 p-6"
          onSubmit={(e) => {
            e.preventDefault();
            void open();
          }}
        >
          {registers.length > 1 ? (
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium text-ink-2">صندوق</legend>
              <ChoiceCards
                columns={1}
                label="صندوق"
                value={chosen === null ? null : String(chosen)}
                onChange={(v) => setRegisterId(Number(v))}
                options={registers.map((r) => ({
                  value: String(r.id),
                  label: r.name,
                  icon: <ShoppingCart />,
                  disabled: !!r.openShiftId,
                  description: r.openShiftId ? 'شیفت باز دارد' : `${r.warehouseName} · ${r.cashBoxName}`,
                }))}
              />
            </fieldset>
          ) : (
            registers[0] && (
              <div className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2.5 text-sm">
                <ShoppingCart className="size-5 text-ink-3" />
                <span className="font-medium">{registers[0].name}</span>
                <span className="text-ink-3">· {registers[0].warehouseName}</span>
              </div>
            )
          )}
          <Field
            label="پول نقد داخل کشو"
            hint="پول خردی که شیفت را با آن شروع می‌کنید؛ اگر کشو خالی است خالی بگذارید"
          >
            {(id) => (
              <MoneyInput id={id} autoFocus className="input-lg" value={cash} onChange={setCash} words />
            )}
          </Field>
          {error && <Alert tone="bad">{error}</Alert>}
          <Button type="submit" size="xl" loading={busy} disabled={!chosen} icon={<Play />}>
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
type LastSale = { number: number | null; total: number; change: number; id: number | null };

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
  // Whether QR payment works now (asked only when the store has turned it on).
  const qrReady = useApi<{ ok: boolean; message: string | null }>(
    settings.gateway.provider === 'none' ? null : '/pos/online-payments/ready',
    undefined,
    { staleTime: 60_000 },
  ).data;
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
  const [last, setLast] = useState<LastSale | null>(null);
  // The line a scan just added or grew glows once; the scan count restarts the glow on every scan.
  const [scans, setScans] = useState(0);
  const [touched, setTouched] = useState<{ key: string; n: number } | null>(null);
  const scan = useRef<HTMLInputElement>(null);
  const mobile = onMobile();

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
    // A price or product changed on another screen: the register takes it at once.
    const changed = (e: Event) => {
      const topic = (e as CustomEvent<string>).detail;
      if (topic === 'products' || topic === 'settings' || topic === 'catalog') void sync();
    };
    window.addEventListener(LIVE_CHANGE, changed);
    return () => {
      stop = true;
      clearInterval(timer);
      window.removeEventListener(LIVE_CHANGE, changed);
    };
  }, []);
  useLiveUpdates();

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

  // biome-ignore lint/correctness/useExhaustiveDependencies: a scan is the trigger; the selection is where it landed
  useEffect(() => {
    if (scans && cart.selected) setTouched({ key: cart.selected, n: scans });
  }, [scans]);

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
  // The customer display (another window or monitor) follows the cart, then the sale's change.
  const display = useRef<ReturnType<typeof displayPublisher> | null>(null);
  // A QR code being paid shows on the customer display, big enough to scan from there.
  const [qr, setQr] = useState<{ url: string; total: number } | null>(null);
  useEffect(() => {
    const d = displayPublisher();
    display.current = d;
    return () => {
      d.show({ kind: 'idle' });
      d.close();
      display.current = null;
    };
  }, []);
  useEffect(() => {
    display.current?.show(
      qr
        ? { kind: 'qr', url: qr.url, total: qr.total }
        : lines.length
          ? {
              kind: 'cart',
              lines: lines.map((l, i) => {
                const item = itemOf(l.productId);
                return {
                  key: l.key,
                  name: item.name,
                  qty: l.qty,
                  unit: soldUnit(item, l.unitId).name,
                  total: priced.lines[i]?.total ?? 0,
                };
              }),
              discount: priced.discount,
              savings: priced.savings,
              total: priced.total,
            }
          : last
            ? { kind: 'paid', total: last.total, change: last.change }
            : { kind: 'idle' },
    );
  }, [lines, priced, last, itemOf, qr]);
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
  // Suggestions for a name, and for a product code typed by hand (Persian or Latin digits). A scanned
  // barcode still goes in as it is on Enter: an exact code wins over the first suggestion.
  const results = useMemo(() => {
    const code = parseMultiplier(query).code;
    return showSuggestions(code) ? searchItems(catalog?.items ?? [], code, 12) : [];
  }, [query, catalog]);
  const selected = cart.lines.find((l) => l.key === cart.selected) ?? null;
  const canPay = lines.length > 0 && !problem;

  const focusScan = useCallback(() => {
    if (!mobile) setTimeout(() => scan.current?.focus(), 0);
  }, [mobile]);
  const closeModal = useCallback(() => {
    setModal(null);
    focusScan();
  }, [focusScan]);

  const add = (item: PosItem, unitId: number | null, qty: number | null, times: number) => {
    setCart((c) => addItem(c, item, unitId, qty, times));
    setScans((n) => n + 1);
    setLast(null);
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
    const { times, code } = parseMultiplier(query);
    if (!code) {
      if (canPay) setModal('pay');
      return;
    }
    if (!catalog) {
      waiting.current.push(query);
      setQuery('');
      return;
    }
    // A barcode, product code or scale label that matches exactly goes in, unless the cashier has
    // moved down the suggestions to pick another.
    const hit = active === 0 ? resolveScan(index, toEnDigits(code), settings.scale) : null;
    if (hit) return add(hit.item, hit.unitId, hit.qty, times);
    if (results.length) return add(results[Math.min(active, results.length - 1)]!, null, null, times);
    enterCode(query);
  };

  const hold = async () => {
    if (!cart.lines.length) return;
    const label = cart.customer?.name ?? `${fa(cart.lines.length)} قلم — ${formatMoney(priced.total)}`;
    const list = [...held, { id: crypto.randomUUID(), at: new Date().toISOString(), cart, label }];
    setHeld(list);
    await saveHeld(list);
    setCart(emptyCart());
    toast('سبد نگه داشته شد؛ با F9 برش گردانید');
    focusScan();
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
    setLast(null);
    closeModal();
  };

  const newCart = () => {
    setCart(emptyCart());
    focusScan();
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
        F10: () => canPay && setModal('pay'),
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
  const connected = online && !syncError;

  return (
    <div className="flex h-dvh flex-col bg-page">
      <DemoBanner />
      <header className="flex h-15 shrink-0 items-center gap-3 border-b border-line bg-surface px-3 max-sm:h-14 max-sm:gap-2 sm:px-4">
        {leaveForAdmin && (
          <Link
            to="/"
            className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm text-ink-2 hover:bg-surface-2 hover:text-ink"
          >
            <ArrowRight className="size-4" />
            <span className="max-sm:hidden">مدیریت</span>
          </Link>
        )}
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="bg-hero grid size-9 shrink-0 place-items-center rounded-xl text-white shadow-card">
            <ShoppingCart className="size-5" />
          </span>
          <div className="min-w-0 leading-tight">
            <div className="truncate font-bold">{shift.registerName}</div>
            <div className="truncate text-xs text-ink-3">
              {me.fullName}
              <span className="max-md:hidden">
                {' '}
                · <Clock />
              </span>
            </div>
          </div>
        </div>
        <span className="grow" />
        {outbox.length > 0 && (
          <button type="button" onClick={() => setModal('outbox')} className="rounded-full">
            <Badge
              tone={outbox.some((q) => q.error) ? 'bad' : 'warn'}
              icon={<CloudOff className="size-3.5" />}
            >
              {fa(outbox.length)} فروش در صف ارسال
            </Badge>
          </button>
        )}
        <span className="max-sm:hidden">
          {connected ? (
            <Badge tone="good" dot>
              متصل · {fa(catalog?.items.length ?? 0)} کالا
            </Badge>
          ) : (
            <Badge tone="warn" icon={<CloudOff className="size-3.5" />}>
              آفلاین — فروش ادامه دارد
            </Badge>
          )}
        </span>
        <span className="sm:hidden" title={connected ? 'متصل' : 'آفلاین'}>
          {connected ? (
            <Wifi className="size-4.5 text-good" />
          ) : (
            <CloudOff className="size-4.5 text-warn-ink" />
          )}
        </span>
        <IconButton
          label="نمایشگر مشتری"
          className="max-sm:hidden"
          onClick={() =>
            void openCustomerDisplay().then(
              (ok) =>
                ok || toast('مرورگر پنجره را باز نکرد؛ باز شدن پنجره‌ها را برای این نشانی مجاز کنید', 'error'),
            )
          }
        >
          <MonitorSmartphone className="size-4.5" />
        </IconButton>
        <Button size="sm" variant="secondary" onClick={() => setModal('close')}>
          بستن شیفت
        </Button>
        <IconButton label="خروج" onClick={() => void logout()}>
          <LogOut className="size-4.5" />
        </IconButton>
      </header>

      <div className="flex min-h-0 grow gap-3 p-3 max-lg:flex-col max-sm:gap-2 max-sm:p-2">
        <main className="flex min-h-0 grow flex-col gap-3 max-sm:gap-2">
          <div className="relative">
            <ScanLine className="pointer-events-none absolute inset-y-0 right-4 my-auto size-6 text-primary" />
            <input
              ref={scan}
              data-scan
              autoFocus={!mobile}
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
                !mobile &&
                setTimeout(() => document.activeElement === document.body && scan.current?.focus(), 150)
              }
              placeholder={mobile ? 'نام یا کد کالا…' : 'بارکد را اسکن کنید یا نام / کد کالا را بنویسید…'}
              aria-label="بارکد یا نام کالا"
              role="combobox"
              aria-expanded={results.length > 0}
              aria-controls="pos-results"
              aria-autocomplete="list"
              aria-activedescendant={
                results.length ? `pos-result-${results[Math.min(active, results.length - 1)]!.id}` : undefined
              }
              className="input h-14 rounded-2xl pr-13 text-lg shadow-card max-sm:h-12 max-sm:text-base pointer-coarse:pl-14"
              autoComplete="off"
              enterKeyHint="search"
            />
            <CameraScanButton
              continuous
              silent
              onCode={cameraCode}
              className="absolute inset-y-0 left-1.5 my-auto"
            />
            {results.length > 0 && (
              <ul
                id="pos-results"
                aria-label="نتایج جستجو"
                className="absolute inset-x-0 top-full z-20 mt-1.5 max-h-[60dvh] animate-pop-in overflow-auto rounded-2xl border border-line bg-surface p-1.5 shadow-pop"
              >
                {results.map((r, i) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      id={`pos-result-${r.id}`}
                      ref={i === active ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                      aria-current={i === active || undefined}
                      className={cx(
                        'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-start',
                        i === active ? 'bg-primary-soft text-primary-soft-ink' : 'hover:bg-surface-2',
                      )}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => add(r, null, null, parseMultiplier(query).times)}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{r.name}</span>
                        <span className="num text-xs text-ink-3">{fa(r.code)}</span>
                      </span>
                      <span className="shrink-0 text-sm font-semibold">
                        <Amount rial={r.price} />{' '}
                        <span className="text-xs font-normal text-ink-3">/ {r.unit}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <section className="min-h-0 grow overflow-auto rounded-2xl border border-line bg-surface shadow-card">
            {!catalog ? (
              <div className="flex h-full items-center justify-center gap-2 text-ink-2">
                <Spinner /> دریافت فهرست کالاها…
              </div>
            ) : cart.lines.length === 0 ? (
              last ? (
                <SaleDone last={last} />
              ) : (
                <EmptyState icon={<Barcode />} title="سبد خالی است">
                  کالا را اسکن کنید یا نامش را بنویسید و Enter بزنید.
                </EmptyState>
              )
            ) : (
              <CartTable
                lines={lines}
                itemOf={itemOf}
                priced={priced.lines}
                selected={cart.selected}
                touched={touched}
                onSelect={(key) => setCart((c) => ({ ...c, selected: key }))}
                onEdit={(key) => {
                  setCart((c) => ({ ...c, selected: key }));
                  setModal('line');
                }}
                onStep={(key, by) => setCart((c) => stepQty(c, key, by))}
                onRemove={(key) => setCart((c) => removeLine(c, key))}
              />
            )}
          </section>
          {!mobile && <ShortcutBar />}
        </main>

        <aside className="flex w-full shrink-0 flex-col gap-3 max-sm:gap-2 lg:w-[23rem]">
          <button
            type="button"
            onClick={() => setModal('customer')}
            className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-sm shadow-card transition-colors hover:border-primary max-lg:hidden"
          >
            <span
              className={cx(
                'grid size-9 shrink-0 place-items-center rounded-full',
                cart.customer ? 'bg-primary-soft text-primary-soft-ink' : 'bg-surface-2 text-ink-3',
              )}
            >
              <User className="size-4.5" />
            </span>
            <span className="min-w-0 grow text-start">
              <span className="block text-xs text-ink-3">مشتری</span>
              <span className={cx('block truncate font-semibold', !cart.customer && 'text-ink-2')}>
                {cart.customer?.name ?? 'مشتری عمومی'}
              </span>
            </span>
            <Kbd>F4</Kbd>
          </button>

          <div className="rounded-2xl border border-line bg-surface p-4 shadow-card max-lg:p-3">
            <dl className="flex flex-col gap-2 text-sm max-lg:hidden">
              <Row label="تعداد اقلام">{fa(lines.length)}</Row>
              <Row label="جمع">
                <Amount rial={priced.gross} />
              </Row>
              {priced.discount > 0 && (
                <Row label="تخفیف">
                  <Amount rial={-priced.discount} className="text-bad-ink" />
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
            <div className="bg-hero bg-girih mt-3 rounded-2xl px-4 py-3.5 text-white shadow-md max-lg:mt-0 max-lg:flex max-lg:items-center max-lg:justify-between max-lg:py-2.5">
              <div className="text-xs opacity-85">مبلغ قابل پرداخت</div>
              <div
                className="text-4xl leading-tight font-black tracking-tight max-lg:text-2xl"
                data-testid="cart-total"
              >
                <Amount rial={priced.total} />
                <span className="ms-1 text-base font-medium opacity-85 max-lg:text-sm">تومان</span>
              </div>
            </div>
            {priced.savings > 0 && (
              <p className="mt-2 text-center text-sm text-good-ink max-lg:hidden">
                سود شما از این خرید: <Amount rial={priced.savings} label />
              </p>
            )}
            {problem && (
              <Alert tone="bad" className="mt-3">
                {problem}
              </Alert>
            )}
            <Button
              className="mt-3 w-full max-lg:mt-2"
              size="xl"
              disabled={!canPay}
              icon={<Wallet />}
              kbd="F10"
              onClick={() => setModal('pay')}
            >
              پرداخت
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-2 max-lg:flex max-lg:overflow-x-auto max-lg:pb-0.5">
            <ActionButton
              className="lg:hidden"
              icon={<User />}
              label={cart.customer?.name ?? 'مشتری'}
              onClick={() => setModal('customer')}
            />
            <ActionButton
              icon={<Pause />}
              label="نگه‌داشتن"
              k="F8"
              disabled={!lines.length}
              onClick={() => void hold()}
            />
            <ActionButton
              icon={<Play />}
              label={held.length ? `فراخوانی (${fa(held.length)})` : 'فراخوانی'}
              k="F9"
              disabled={!held.length}
              onClick={() => setModal('held')}
            />
            {can('pos.return') && (
              <ActionButton icon={<RotateCcw />} label="مرجوعی" k="F3" onClick={() => setModal('return')} />
            )}
            {can('pos.discount') && (
              <ActionButton
                icon={<Percent />}
                label={cart.invoiceDiscount ? 'تخفیف فاکتور ✓' : 'تخفیف فاکتور'}
                k="F7"
                disabled={!lines.length}
                onClick={() => setModal('discount')}
              />
            )}
            <ActionButton
              icon={<Trash2 />}
              label="سبد جدید"
              disabled={!cart.lines.length}
              onClick={newCart}
            />
          </div>
        </aside>
      </div>

      {modal === 'pay' && (
        <PaymentDialog
          total={priced.total}
          itemCount={lines.length}
          customer={cart.customer}
          onCustomer={(customer) => setCart((c) => ({ ...c, customer }))}
          canCredit={can('pos.credit') && settings.features.credit}
          shiftId={shift.id}
          register={register}
          printDefault={settings.pos.printReceipt}
          online={settings.gateway.provider === 'none' ? undefined : (qrReady?.message ?? null)}
          club={settings.features.club && settings.club.enabled ? settings.club : undefined}
          onQr={setQr}
          onClose={closeModal}
          onPay={async (p) => {
            const body = {
              clientUuid: p.clientUuid,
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
              payments: p.payments,
              cashTendered: p.tendered || undefined,
            };
            try {
              const sale = await api.post<SaleDetail>('/pos/sales', body, { retry: false });
              setLast({ number: sale.number, total: sale.total, change: sale.change, id: sale.id });
              if (p.print) printReceipt(sale.id);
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
          club={settings.features.club && settings.club.enabled}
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
        <Dialog
          open
          onClose={closeModal}
          title="سبدهای نگه‌داشته"
          description="سبدی را برای ادامه فروش انتخاب کنید"
        >
          {held.length === 0 ? (
            <EmptyState icon={<Pause />} title="سبدی نگه داشته نشده است">
              هنگام فروش، با F8 سبد را کنار بگذارید و مشتری بعدی را راه بیندازید.
            </EmptyState>
          ) : (
            <ul className="flex flex-col gap-2">
              {held.map((h) => (
                <li key={h.id} className="flex items-center gap-2">
                  <button
                    type="button"
                    className="flex grow items-center justify-between gap-3 rounded-xl border border-line px-3.5 py-3 text-start transition-colors hover:border-primary hover:bg-primary-soft/40"
                    onClick={() => void recall(h)}
                  >
                    <span className="font-medium">{h.label}</span>
                    <span className="num text-xs text-ink-3">
                      {formatJalaliDateTime(h.at).split(' ').at(-1)}
                    </span>
                  </button>
                  <IconButton
                    label="حذف سبد"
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
        <Dialog
          open
          onClose={closeModal}
          title="فروش‌های در صف ارسال"
          footer={
            <Button variant="secondary" onClick={() => void flush()}>
              ارسال دوباره
            </Button>
          }
        >
          <Alert tone="info" className="mb-3">
            این فروش‌ها هنگام قطع ارتباط ثبت شده‌اند و با برقراری ارتباط خودکار ارسال می‌شوند. فروشی که سرور رد
            کرده با پیامش نشان داده شده است.
          </Alert>
          <ul className="flex flex-col gap-2">
            {outbox.map((q) => (
              <li key={q.body.clientUuid} className="rounded-xl border border-line px-3.5 py-2.5 text-sm">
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
        </Dialog>
      )}
    </div>
  );
}

/** After a sale: what to give back, in figures the cashier reads from across the counter. */
function SaleDone({ last }: { last: LastSale }) {
  return (
    <div className="flex h-full animate-pop-in flex-col items-center justify-center gap-4 p-6 text-center">
      <span className="grid size-16 place-items-center rounded-full bg-good-soft text-good">
        <CheckCircle2 className="size-9" />
      </span>
      <div>
        <h2 className="text-xl font-extrabold">
          {last.number ? `فروش ثبت شد — رسید ${fa(last.number)}` : 'فروش ذخیره شد (آفلاین)'}
        </h2>
        <p className="mt-1 text-ink-2">
          مبلغ فاکتور <Amount rial={last.total} label />
        </p>
      </div>
      {last.change > 0 && (
        <div className="rounded-2xl bg-good-soft px-8 py-4 text-good-ink ring-1 ring-good/25 ring-inset">
          <div className="text-sm">باقی پول مشتری</div>
          <div className="text-5xl font-black tracking-tight">
            <Amount rial={last.change} />
            <span className="ms-1 text-lg font-medium">تومان</span>
          </div>
        </div>
      )}
      {last.id && (
        <Button variant="secondary" icon={<Printer />} onClick={() => printReceipt(last.id!)}>
          چاپ دوباره رسید
        </Button>
      )}
      <p className="text-sm text-ink-3">برای فروش بعدی، کالا را اسکن کنید.</p>
    </div>
  );
}

function ShortcutBar() {
  const keys: [string, string][] = [
    ['F10', 'پرداخت'],
    ['F4', 'مشتری'],
    ['F2', 'ویرایش ردیف'],
    ['F7', 'تخفیف'],
    ['F8', 'نگه‌داشتن'],
    ['F9', 'فراخوانی'],
    ['F3', 'مرجوعی'],
    ['+ −', 'تعداد'],
    ['Del', 'حذف ردیف'],
    ['۳*', 'چند عدد'],
  ];
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-line bg-surface/70 px-3 py-2 text-xs text-ink-3 max-lg:hidden">
      {keys.map(([k, l]) => (
        <span key={k} className="flex items-center gap-1.5">
          <Kbd>{k}</Kbd>
          {l}
        </span>
      ))}
    </div>
  );
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  return <span className="num">{formatJalaliDateTime(now)}</span>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-ink-2">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

function ActionButton({
  icon,
  label,
  k,
  onClick,
  disabled,
  className,
}: {
  icon: ReactNode;
  label: string;
  k?: string;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'flex shrink-0 items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm font-medium shadow-card transition-colors hover:border-primary hover:text-ink disabled:pointer-events-none disabled:opacity-45 max-lg:py-2 [&_svg]:size-4.5 [&_svg]:text-ink-3',
        className,
      )}
    >
      {icon}
      <span className="grow text-start whitespace-nowrap">{label}</span>
      {k && <Kbd>{k}</Kbd>}
    </button>
  );
}

function CartTable({
  lines,
  itemOf,
  priced,
  selected,
  touched,
  onSelect,
  onEdit,
  onStep,
  onRemove,
}: {
  lines: PosLine[];
  itemOf: (id: number) => PosItem;
  priced: { total: number; savings: number }[];
  selected: string | null;
  touched: { key: string; n: number } | null;
  onSelect: (key: string) => void;
  onEdit: (key: string) => void;
  onStep: (key: string, by: 1 | -1) => void;
  onRemove: (key: string) => void;
}) {
  return (
    <table className="w-full text-sm">
      <thead className="sticky top-0 z-10 bg-surface-2/95 text-xs text-ink-2 backdrop-blur-sm">
        <tr>
          {/* Phones: quantity × price go under the name, so the total and +/− stay in view. */}
          <th className="w-10 px-3 py-2.5 text-start font-semibold max-sm:hidden">#</th>
          <th className="px-3 py-2.5 text-start font-semibold">کالا</th>
          <th className="px-3 py-2.5 text-center font-semibold max-sm:hidden">مقدار</th>
          <th className="px-3 py-2.5 text-end font-semibold max-md:hidden">قیمت واحد</th>
          <th className="px-3 py-2.5 text-end font-semibold max-md:hidden">تخفیف</th>
          <th className="px-3 py-2.5 text-end font-semibold">جمع</th>
          <th className="w-10 max-sm:hidden" />
        </tr>
      </thead>
      <tbody>
        {lines.map((l, i) => (
          <CartRow
            key={touched?.key === l.key ? `${l.key}:${touched.n}` : l.key}
            n={i + 1}
            line={l}
            item={itemOf(l.productId)}
            total={priced[i]!.total}
            saving={priced[i]!.savings}
            selected={l.key === selected}
            flash={touched?.key === l.key}
            onSelect={() => onSelect(l.key)}
            onEdit={() => onEdit(l.key)}
            onStep={(by) => onStep(l.key, by)}
            onRemove={() => onRemove(l.key)}
          />
        ))}
      </tbody>
    </table>
  );
}

function Stepper({ line, unit, onStep }: { line: PosLine; unit: string; onStep: (by: 1 | -1) => void }) {
  if (line.weighed) return <Qty milli={line.qty} unit={unit} className="font-semibold" />;
  const btn =
    'grid size-8 place-items-center rounded-lg border border-line-strong bg-surface text-base font-bold text-ink-2 transition-colors hover:border-primary hover:text-primary pointer-coarse:size-10';
  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        aria-label="یکی کمتر"
        className={btn}
        onClick={(e) => {
          e.stopPropagation();
          onStep(-1);
        }}
      >
        −
      </button>
      <span className="min-w-12 text-center" data-testid="line-qty">
        <Qty milli={line.qty} className="font-bold" />
        <span className="block text-[0.7rem] leading-3 text-ink-3">{unit}</span>
      </span>
      <button
        type="button"
        aria-label="یکی بیشتر"
        className={btn}
        onClick={(e) => {
          e.stopPropagation();
          onStep(1);
        }}
      >
        +
      </button>
    </span>
  );
}

function CartRow({
  n,
  line,
  item,
  total,
  saving,
  selected,
  flash,
  onSelect,
  onEdit,
  onStep,
  onRemove,
}: {
  n: number;
  line: PosLine;
  item: PosItem;
  total: number;
  saving: number;
  selected: boolean;
  flash: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onStep: (by: 1 | -1) => void;
  onRemove: () => void;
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
      aria-selected={selected}
      className={cx(
        'cursor-pointer border-t border-line transition-colors',
        selected ? 'bg-primary-soft/70 shadow-[inset_-3px_0_0_var(--primary)]' : 'hover:bg-surface-2/70',
        flash && 'animate-flash',
      )}
    >
      <td className="num px-3 py-2.5 text-ink-3 max-sm:hidden">{fa(n)}</td>
      <td className="px-3 py-2.5 max-sm:ps-3 max-sm:pe-1">
        <div className="font-semibold">{item.name}</div>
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
            <span className="max-md:hidden">
              قیمت مصرف‌کننده <Amount rial={item.consumerPrice} /> ·{' '}
            </span>
            سود شما <Amount rial={saving} />
          </div>
        )}
      </td>
      <td className="px-3 py-2 text-center max-sm:hidden">
        <Stepper line={line} unit={unit.name} onStep={onStep} />
      </td>
      <td className="px-3 py-2.5 text-end max-md:hidden">
        <Amount rial={line.unitPrice ?? unit.price} />
        {line.unitPrice !== undefined && (
          <span className="ms-1 text-xs text-warn-ink" title="قیمت دستی">
            *
          </span>
        )}
      </td>
      <td className="px-3 py-2.5 text-end text-bad-ink max-md:hidden">
        {line.discount ? <Amount rial={line.discount} /> : ''}
      </td>
      <td className="px-3 py-2.5 text-end text-base font-bold max-sm:px-1">
        <Amount rial={total} />
        <div className="mt-1 sm:hidden">
          <Stepper line={line} unit="" onStep={onStep} />
        </div>
      </td>
      <td className="px-1 py-2 max-sm:hidden">
        <IconButton
          label="حذف ردیف"
          className="text-ink-3 hover:bg-bad-soft hover:text-bad-ink"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <X className="size-4" />
        </IconButton>
      </td>
    </tr>
  );
}

// ———————————————————————————————— Dialogs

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
      description={`کد ${fa(item.code)}`}
      footer={
        <>
          <Button
            variant="ghost"
            className="me-auto text-bad-ink hover:bg-bad-soft hover:text-bad-ink"
            icon={<Trash2 />}
            onClick={() => {
              onRemove();
              onClose();
            }}
          >
            حذف ردیف
          </Button>
          <Button variant="secondary" onClick={onClose}>
            انصراف
          </Button>
          <Button disabled={!!problem} onClick={save} kbd="Enter">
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
        <p className="flex items-center justify-between rounded-xl bg-surface-2 px-4 py-3 sm:col-span-2">
          <span className="text-sm text-ink-2">مبلغ ردیف</span>
          <Amount rial={Math.max(0, lineTotal - (discount ?? 0))} label className="text-lg font-bold" />
        </p>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function CustomerDialog({
  value,
  club,
  onClose,
  onPick,
}: {
  value: { id: number; name: string } | null;
  /** The customer club runs: show the member's card, or join them. */
  club: boolean;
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
      title="مشتری این فروش"
      description="برای فروش نسیه، باشگاه مشتریان یا رسید به نام"
      footer={
        <>
          {value && (
            <Button variant="ghost" className="me-auto" onClick={() => onPick(null)}>
              برگشت به مشتری عمومی
            </Button>
          )}
          <Button disabled={!picked} onClick={() => picked && onPick({ id: picked.id, name: picked.label })}>
            تأیید
          </Button>
        </>
      }
    >
      <Field label="جستجوی مشتری" hint="با نام، کد یا شماره موبایل">
        {(id) => (
          <PartyPicker
            id={id}
            partyRole="customer"
            autoFocus
            value={picked}
            onPick={(o) => {
              setPicked(o);
              if (o) onPick({ id: o.id, name: o.label });
            }}
          />
        )}
      </Field>
      {club && (
        <div className="mt-4 flex flex-col">
          <ClubPanel customer={picked ? { id: picked.id, name: picked.label } : null} onPick={onPick} />
        </div>
      )}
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
      description="روی کل سبد، پس از تخفیف ردیف‌ها"
      footer={
        <>
          {value > 0 && (
            <Button
              variant="ghost"
              className="me-auto"
              onClick={() => {
                onSave(0);
                onClose();
              }}
            >
              حذف تخفیف
            </Button>
          )}
          <Button disabled={!!problem} onClick={save} kbd="Enter">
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
        <p className="flex items-center justify-between rounded-xl bg-surface-2 px-4 py-3">
          <span className="text-sm text-ink-2">مبلغ پس از تخفیف</span>
          <Amount rial={Math.max(0, net - (amount ?? 0))} label className="text-lg font-bold" />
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

const REFUND = { cash: 'نقد از صندوق', card: 'به کارت مشتری', credit: 'بستانکار کردن حساب مشتری' } as const;

function ReturnDialog({ shiftId, onClose }: { shiftId: number; onClose: () => void }) {
  const { toast } = useFeedback();
  const [number, setNumber] = useState('');
  const [sale, setSale] = useState<SaleDetail | null>(null);
  const [qty, setQty] = useState<Record<number, number | null>>({});
  const [method, setMethod] = useState<keyof typeof REFUND>('cash');
  const [busy, setBusy] = useState(false);
  const [finding, setFinding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clientUuid = useRef(crypto.randomUUID()).current;
  const find = async () => {
    if (!number.trim()) return;
    setError(null);
    setFinding(true);
    try {
      const s = await api.get<SaleDetail>(`/pos/receipts/${Number(toEnDigits(number))}`);
      setSale(s);
      setQty({});
      setMethod(s.customerId && s.payments.some((p) => p.method === 'credit') ? 'credit' : 'cash');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setFinding(false);
    }
  };
  const chosen = sale?.lines.filter((l) => (qty[l.id] ?? 0) > 0) ?? [];
  const refund = chosen.reduce(
    (a, l) => a + Math.round((l.total * (qty[l.id] ?? 0)) / Math.max(l.qty, 1)),
    0,
  );
  const submit = async () => {
    if (!sale || !chosen.length || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<SaleDetail>('/pos/returns', {
        clientUuid,
        shiftId,
        originalSaleId: sale.id,
        lines: chosen.map((l) => ({ saleLineId: l.id, qty: qty[l.id] })),
        refundMethod: method,
      });
      toast(
        `مرجوعی ثبت شد؛ ${formatMoney(r.total)} ${method === 'credit' ? 'به حساب مشتری برگشت' : 'به مشتری برگردانید'}`,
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
      busy={busy}
      title="مرجوعی از رسید صندوق"
      description="شماره رسید را بنویسید یا بارکد رسید را اسکن کنید"
      footer={
        sale && (
          <>
            {chosen.length > 0 && (
              <span className="me-auto text-sm text-ink-2">
                مبلغ تقریبی بازپرداخت <Amount rial={refund} label className="font-bold text-ink" />
              </span>
            )}
            <Button variant="danger" loading={busy} disabled={!chosen.length} onClick={() => void submit()}>
              ثبت مرجوعی
            </Button>
          </>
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
              data-scan
              dir="ltr"
              inputMode="numeric"
              value={number}
              onChange={(e) => setNumber(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" variant="secondary" loading={finding}>
          جستجو
        </Button>
      </form>
      {sale && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-surface-2 px-3.5 py-2.5 text-sm">
            <span className="font-semibold">رسید {fa(sale.number)}</span>
            <span className="text-ink-2">{formatJalaliDateTime(sale.at)}</span>
            <span className="text-ink-2">{sale.customerName ?? 'مشتری عمومی'}</span>
            <Amount rial={sale.total} label className="ms-auto font-semibold" />
          </div>
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-xs text-ink-2">
                <tr>
                  <th className="px-3 py-2 text-start font-semibold">کالا</th>
                  <th className="px-3 py-2 text-end font-semibold">فروخته</th>
                  <th className="px-3 py-2 text-end font-semibold">قابل برگشت</th>
                  <th className="w-44 px-3 py-2 text-end font-semibold">مقدار برگشتی</th>
                </tr>
              </thead>
              <tbody>
                {sale.lines.map((l) => {
                  const left = l.qty - l.returnedQty;
                  return (
                    <tr key={l.id} className="border-t border-line">
                      <td className="px-3 py-2">{l.name}</td>
                      <td className="px-3 py-2 text-end">
                        <Qty milli={l.qty} unit={l.unitName} />
                      </td>
                      <td className="px-3 py-2 text-end">
                        <Qty milli={left} />
                      </td>
                      <td className="px-3 py-1.5">
                        <div className="flex items-center gap-1">
                          <QtyInput
                            aria-label={`مقدار برگشتی ${l.name}`}
                            value={qty[l.id] ?? null}
                            disabled={left <= 0}
                            onChange={(v) =>
                              setQty({ ...qty, [l.id]: v === null ? null : Math.min(v, left) })
                            }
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
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink-2">بازپرداخت</span>
            <Segmented
              label="بازپرداخت"
              value={method}
              onChange={setMethod}
              options={(Object.keys(REFUND) as (keyof typeof REFUND)[])
                .filter((m) => m !== 'credit' || sale.customerId)
                .map((m) => ({ value: m, label: REFUND[m] }))}
            />
          </div>
        </div>
      )}
      {error && (
        <Alert tone="bad" className="mt-3">
          {error}
        </Alert>
      )}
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
  const unmatchedQr = (useApi<OnlinePayment[]>('/pos/online-payments', { shiftId }).data ?? []).filter(
    (p) => p.unmatched,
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
      busy={busy}
      title={closed ? 'گزارش پایان شیفت (Z)' : 'بستن شیفت'}
      description={closed ? undefined : 'پول نقد کشو را بشمارید و بنویسید؛ اختلاف پس از ثبت نشان داده می‌شود'}
      footer={
        closed ? (
          <>
            <Button
              variant="secondary"
              icon={<Printer />}
              onClick={() => printDocument(`/print/shift/${shiftId}`, { quiet: true })}
            >
              چاپ گزارش
            </Button>
            <Button onClick={finish}>پایان</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              ادامه فروش
            </Button>
            <Button
              variant="danger"
              loading={busy}
              disabled={counted === null || pending > 0}
              onClick={() => void close()}
            >
              بستن شیفت
            </Button>
          </>
        )
      }
    >
      {closed ? (
        <ShiftReport shift={closed} />
      ) : (
        <div className="flex flex-col gap-4">
          {pending > 0 && (
            <Alert tone="warn">
              {fa(pending)} فروش آفلاین هنوز ارسال نشده است. پیش از بستن شیفت، ارتباط با سرور را برقرار کنید.
            </Alert>
          )}
          {unmatchedQr.length > 0 && (
            <Alert tone="bad" title="پرداخت با QR بدون رسید فروش">
              <ul className="mt-1 list-disc ps-5">
                {unmatchedQr.map((p) => (
                  <li key={p.id}>
                    <Amount rial={p.amount} label /> — شماره پیگیری{' '}
                    <bdi className="num" dir="ltr">
                      {p.refId}
                    </bdi>{' '}
                    — {formatJalaliDateTime(p.paidAt ?? p.createdAt)}
                  </li>
                ))}
              </ul>
              <p className="mt-1">
                مشتری پرداخت کرده ولی فروشی با این پرداخت ثبت نشده است؛ فروش را ثبت کنید یا مبلغ را به مشتری
                برگردانید.
              </p>
            </Alert>
          )}
          {unmatched.length > 0 && (
            <Alert tone="bad" title="پرداخت کارتی تأییدشده بدون رسید فروش">
              <ul className="mt-1 list-disc ps-5">
                {unmatched.map((c) => (
                  <li key={c.id}>
                    <Amount rial={c.amount} label /> — مرجع{' '}
                    <bdi className="num" dir="ltr">
                      {c.rrn}
                    </bdi>{' '}
                    — {formatJalaliDateTime(c.at)}
                  </li>
                ))}
              </ul>
              <p className="mt-1">
                پول از کارت مشتری کسر شده ولی فروشی با این مرجع ثبت نشده است؛ فروش را ثبت یا مبلغ را از طریق
                کارتخوان برگشت دهید.
              </p>
            </Alert>
          )}
          {summary && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Mini label="تعداد فروش" value={fa(summary.salesCount)} />
              <Mini label="جمع فروش" value={<Amount rial={summary.salesTotal} />} />
              <Mini label="تعداد مرجوعی" value={fa(summary.returnsCount)} />
              <Mini label="جمع مرجوعی" value={<Amount rial={summary.returnsTotal} />} />
            </div>
          )}
          <Field label="نقد شمارش‌شده در کشو" required>
            {(id) => (
              <MoneyInput
                id={id}
                autoFocus
                className="input-lg"
                words
                value={counted}
                onChange={setCounted}
              />
            )}
          </Field>
          <Field label="توضیحات">
            {(id) => <TextInput id={id} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
          {error && <Alert tone="bad">{error}</Alert>}
        </div>
      )}
    </Dialog>
  );
}

function Mini({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl bg-surface-2 px-3 py-2.5">
      <div className="text-xs text-ink-3">{label}</div>
      <div className="num mt-0.5 text-lg font-bold">{value}</div>
    </div>
  );
}
