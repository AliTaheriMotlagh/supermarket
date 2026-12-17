// What the customer sees on the monitor facing them: a welcome while the register is idle, then
// every item as it is scanned with the amount to pay in large type, and the change once paid.
import { Check, Maximize, ShoppingBasket } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Amount, cx, fa, QrCode, Qty } from '#ui/index.ts';
import { type DisplayState, subscribeDisplay } from '../lib/customer-display.ts';
import { useSettings } from '../lib/hooks.ts';

export function CustomerDisplayPage() {
  const [state, setState] = useState<DisplayState>({ kind: 'idle' });
  const [full, setFull] = useState(false);
  const store = useSettings()?.store.name ?? '';
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => subscribeDisplay(setState), []);
  useEffect(() => {
    document.title = 'نمایشگر مشتری';
    const onFull = () => setFull(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', onFull);
    return () => document.removeEventListener('fullscreenchange', onFull);
  }, []);
  // The newest item is the one the customer is looking for.
  const count = state.kind === 'cart' ? state.lines.length : 0;
  useEffect(() => {
    if (count) list.current?.lastElementChild?.scrollIntoView({ block: 'end' });
  }, [count]);

  return (
    <div className="flex h-dvh select-none flex-col bg-page text-ink">
      <header className="flex items-center gap-3 border-b border-line bg-surface px-6 py-4">
        <span className="grid size-10 place-items-center rounded-xl bg-primary text-primary-ink">
          <ShoppingBasket className="size-5.5" aria-hidden />
        </span>
        <span className="text-xl font-bold">{store}</span>
        {!full && (
          <button
            type="button"
            className="ms-auto inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm text-ink-2 hover:bg-surface-2"
            onClick={() => void document.documentElement.requestFullscreen().catch(() => {})}
          >
            <Maximize className="size-4" aria-hidden />
            تمام صفحه
          </button>
        )}
      </header>

      {state.kind === 'cart' && state.lines.length > 0 ? (
        <main className="grid min-h-0 grow grid-cols-[1fr_minmax(18rem,26rem)] max-md:grid-cols-1">
          <ol ref={list} className="min-h-0 overflow-y-auto px-6 py-4" aria-label="اقلام خرید">
            {state.lines.map((l, i) => (
              <li
                key={l.key}
                className={cx(
                  'flex items-baseline gap-4 border-b border-line py-3 text-lg',
                  i === state.lines.length - 1 && 'animate-flash',
                )}
              >
                <span className="num w-8 text-ink-3">{fa(i + 1)}</span>
                <span className="min-w-0 grow truncate font-medium">{l.name}</span>
                <span className="text-ink-2">
                  <Qty milli={l.qty} unit={l.unit} />
                </span>
                <span className="w-40 text-end font-semibold">
                  <Amount rial={l.total} />
                </span>
              </li>
            ))}
          </ol>
          <aside className="flex flex-col justify-end gap-4 border-s border-line bg-surface p-8 max-md:border-s-0 max-md:border-t">
            {state.discount > 0 && (
              <p className="flex justify-between text-lg text-ink-2">
                تخفیف <Amount rial={state.discount} />
              </p>
            )}
            {state.savings > 0 && (
              <p className="flex justify-between text-lg text-good-ink">
                سود شما از این خرید <Amount rial={state.savings} />
              </p>
            )}
            <div className="rounded-2xl bg-primary p-6 text-primary-ink">
              <p className="text-lg opacity-90">مبلغ قابل پرداخت</p>
              <p className="text-5xl font-bold leading-tight" aria-live="polite">
                <Amount rial={state.total} /> <span className="text-[0.45em] font-medium">تومان</span>
              </p>
            </div>
          </aside>
        </main>
      ) : state.kind === 'paid' ? (
        <Center>
          <span className="grid size-20 place-items-center rounded-full bg-good-soft text-good-ink">
            <Check className="size-10" strokeWidth={3} aria-hidden />
          </span>
          <p className="text-3xl font-bold">سپاس از خرید شما</p>
          <p className="text-xl text-ink-2">
            مبلغ خرید: <Amount rial={state.total} label />
          </p>
          {state.change > 0 && (
            <p className="rounded-2xl bg-warn-soft px-8 py-4 text-3xl font-bold text-warn-ink">
              باقی‌مانده شما: <Amount rial={state.change} />{' '}
              <span className="text-[0.6em] font-medium">تومان</span>
            </p>
          )}
        </Center>
      ) : state.kind === 'qr' ? (
        <Center>
          <p className="text-3xl font-bold">برای پرداخت، این کد را با دوربین گوشی اسکن کنید</p>
          <div className="rounded-3xl bg-white p-4 shadow-pop">
            <QrCode value={state.url} size={340} label="کد پرداخت با QR" />
          </div>
          <p className="text-2xl text-ink-2">
            مبلغ قابل پرداخت: <Amount rial={state.total} label />
          </p>
        </Center>
      ) : state.kind === 'test' ? (
        <Center>
          <span className="grid size-20 place-items-center rounded-full bg-good-soft text-good-ink">
            <Check className="size-10" strokeWidth={3} aria-hidden />
          </span>
          <p className="text-3xl font-bold">نمایشگر مشتری کار می‌کند</p>
          <p className="text-xl text-ink-2">این پیام آزمایشی از صفحه «آزمایش دستگاه‌ها» آمده است.</p>
        </Center>
      ) : (
        <Center>
          <p className="text-4xl font-bold">به {store || 'فروشگاه'} خوش آمدید</p>
          <p className="text-xl text-ink-2">اقلام خرید شما اینجا نشان داده می‌شود.</p>
        </Center>
      )}
    </div>
  );
}

function Center({ children }: { children: ReactNode }) {
  return (
    <main className="flex grow flex-col items-center justify-center gap-5 p-8 text-center animate-fade-in">
      {children}
    </main>
  );
}
