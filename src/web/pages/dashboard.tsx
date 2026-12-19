// The dashboard: widgets each user arranges for themselves (which, in what order, how wide, drawn how,
// over what period, and widgets of their own built from a formula), kept on the server so they follow
// the user to any device. «چیدمان» switches to arranging: drag a widget by its handle with a mouse or
// finger (or move it with the keys) and the others glide out of its way; change it in a side panel
// that leaves it in view; copy it, remove it, add another, or go back to the default.

import {
  ChartArea,
  ChartBar,
  ChartColumn,
  Check,
  CircleDollarSign,
  Clock3,
  Copy,
  GripVertical,
  Hourglass,
  LayoutGrid,
  ListChecks,
  PackageOpen,
  Plus,
  RotateCcw,
  ScrollText,
  Sigma,
  SlidersHorizontal,
  Sun,
  Wallet,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { memo, type RefObject, useEffect, useRef, useState } from 'react';
import {
  type DashboardLayout,
  type Preferences,
  WIDGETS,
  type Widget,
  type WidgetSize,
  type WidgetType,
} from '#contracts/preferences.ts';
import { formatJalali, todayIso } from '#iran/jalali.ts';
import { Button, cx, Dialog, IconButton, PageHeader, PageSkeleton, useFeedback } from '#ui/index.ts';
import { SetupChecklist } from '../components/setup-checklist.tsx';
import { PRESETS } from '../dashboard/figures.ts';
import { useFlip } from '../dashboard/flip.ts';
import { defaultLayout, duplicate, newWidget, titleOf } from '../dashboard/layout.ts';
import { type Sortable, useSortable } from '../dashboard/sortable.ts';
import { TunePanel } from '../dashboard/tune-panel.tsx';
import { WidgetView } from '../dashboard/widgets.tsx';
import { api } from '../lib/api.ts';
import { useApi, useSettings } from '../lib/hooks.ts';

const SPAN: Record<WidgetSize, string> = { s: '', m: 'md:col-span-2', l: 'md:col-span-2 xl:col-span-4' };
const DESCRIPTION: Record<WidgetType, string> = {
  today: 'مبلغ فروش امروز در مقایسه با دیروز، با روند روزهای اخیر',
  kpis: 'تعداد رسید، میانگین سبد خرید، سود و مرجوعی امروز',
  balances: 'موجودی نقد و بانک، مطالبات از مشتریان و بدهی به تأمین‌کنندگان',
  trend: 'فروش و سود روز به روز در دوره‌ای که انتخاب می‌کنید',
  breakdown: 'فروش، خرید یا هزینه بر حسب کالا، گروه، مشتری، ساعت، روش پرداخت و…',
  cashFlow: 'پولی که هر ماه به صندوق‌ها و بانک‌ها آمد و رفت',
  pnl: 'درآمد، هزینه و سود خالص هر ماه',
  aging: 'بدهی مشتریان یا طلب تأمین‌کنندگان به تفکیک قدمت',
  lowStock: 'کالاهایی که موجودی‌شان به حداقل رسیده',
  cheques: 'چک‌های دریافتی و پرداختی نزدیک سررسید',
  tasks: 'شیفت‌های باز، سفارش‌های در انتظار و چک‌های سررسید',
  custom: 'هر عددی که بخواهید با فرمول از فروش، سود، خرید، هزینه و مانده‌ها؛ با هدف و رنگ شرطی',
};
const ICON: Record<WidgetType, ReactNode> = {
  today: <Sun />,
  kpis: <ListChecks />,
  balances: <Wallet />,
  trend: <ChartArea />,
  breakdown: <ChartBar />,
  cashFlow: <CircleDollarSign />,
  pnl: <ChartColumn />,
  aging: <Hourglass />,
  lowStock: <PackageOpen />,
  cheques: <ScrollText />,
  tasks: <Clock3 />,
  custom: <Sigma />,
};

export function DashboardPage() {
  const prefs = useApi<Preferences>('/auth/preferences', undefined, { staleTime: Number.POSITIVE_INFINITY });
  const [widgets, setWidgets] = useState<Widget[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [tuning, setTuning] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const { toast, confirm } = useFeedback();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<DashboardLayout | null>(null);

  useEffect(() => {
    if (prefs.data && widgets === null) setWidgets((prefs.data.dashboard ?? defaultLayout()).widgets);
  }, [prefs.data, widgets]);

  const flush = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const layout = pending.current;
    pending.current = null;
    if (layout === null) return;
    api.put('/auth/preferences', { dashboard: layout }).catch((e: Error) => toast(e.message, 'error'));
  };
  // Changes are saved half a second after the last one, and at once when leaving the page.
  const flushOnLeave = useRef(flush);
  flushOnLeave.current = flush;
  useEffect(() => () => flushOnLeave.current(), []);

  const change = (next: Widget[]) => {
    setWidgets(next);
    pending.current = { widgets: next };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 500);
  };

  // A widget of a part of the program the store switched off is left out (and from the saved layout
  // at the next change); it can be added again once the part is back on.
  const features = useSettings()?.features;
  const list = (widgets ?? []).filter((w) => w.type !== 'cheques' || features?.cheques !== false);
  // The layout as it stands now, for an undo pressed after other changes.
  const current = useRef(list);
  current.current = list;
  const byId = new Map(list.map((w) => [w.id, w]));
  const sortable = useSortable(
    list.map((w) => w.id),
    (ids) => change(ids.map((id) => byId.get(id)!)),
    grid,
  );
  const update = (id: string, patch: Partial<Widget>) =>
    change(list.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  const remove = (id: string) => {
    if (tuning === id) setTuning(null);
    const removed = list.find((w) => w.id === id);
    const at = list.findIndex((w) => w.id === id);
    change(list.filter((w) => w.id !== id));
    if (removed)
      toast(`«${titleOf(removed)}» حذف شد`, 'info', {
        action: {
          label: 'برگرداندن',
          onClick: () => {
            const now = current.current;
            if (now.some((w) => w.id === removed.id)) return;
            change([...now.slice(0, at), removed, ...now.slice(at)]);
          },
        },
      });
  };
  const copy = (id: string) => {
    const next = duplicate(list, id);
    change(next);
    const added = next[next.findIndex((w) => w.id === id) + 1];
    if (added) reveal(added.id, tuning === id);
  };
  /** Scrolls to a widget (just added or copied) and, if asked, opens its settings. */
  const reveal = (id: string, tune = false) => {
    setFresh(id);
    if (tune) setTuning(id);
    requestAnimationFrame(() =>
      document
        .querySelector(`[data-widget-id="${id}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
    );
  };
  const tuned = tuning ? byId.get(tuning) : undefined;
  // What a widget's buttons do, behind one steady reference: a widget is drawn again only when it or
  // its own state changes, not when another moves (a drag stays smooth however many charts there are).
  const act = useRef<CardActions>(null as unknown as CardActions);
  act.current = {
    tune: (id) => setTuning((t) => (t === id ? null : id)),
    copy,
    remove,
    handle: sortable.handle,
  };
  useFlip(
    grid,
    sortable.order.map((id) => `${id}:${byId.get(id)?.size}`).join(' ') + (tuning ? ' tuning' : ''),
  );
  // The widget being changed stays in view beside the panel.
  useEffect(() => {
    if (tuning)
      document
        .querySelector(`[data-widget-id="${tuning}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [tuning]);

  if (!widgets) return <PageSkeleton />;
  return (
    <>
      <PageHeader
        title="داشبورد"
        subtitle={formatJalali(todayIso(), 'long')}
        actions={
          editing ? (
            <>
              <Button variant="soft" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
                افزودن ویجت
              </Button>
              <Button
                variant="ghost"
                icon={<RotateCcw className="size-4" />}
                onClick={async () => {
                  if (
                    await confirm({
                      title: 'چیدمان پیش‌فرض',
                      message: 'ویجت‌ها به چیدمان اول برمی‌گردند و تغییرهای شما کنار گذاشته می‌شود.',
                      confirmLabel: 'برگرداندن',
                    })
                  ) {
                    change(defaultLayout().widgets);
                    pending.current = null;
                    api
                      .put('/auth/preferences', { dashboard: null })
                      .catch((e: Error) => toast(e.message, 'error'));
                  }
                }}
              >
                چیدمان پیش‌فرض
              </Button>
              <Button
                icon={<Check className="size-4" />}
                onClick={() => {
                  flush();
                  setEditing(false);
                  setTuning(null);
                }}
              >
                پایان چیدمان
              </Button>
            </>
          ) : (
            <Button
              variant="secondary"
              icon={<LayoutGrid className="size-4" />}
              onClick={() => setEditing(true)}
            >
              چیدمان
            </Button>
          )
        }
      />
      <SetupChecklist />
      {editing && (
        <p className="mb-3 rounded-lg bg-info-soft px-3 py-2 text-sm text-info-ink">
          ویجت را با دستگیره <GripVertical className="inline size-4 align-text-bottom" aria-hidden /> بکشید،
          یا دستگیره را انتخاب کنید و با فاصله و کلیدهای جهت جابه‌جا کنید. با{' '}
          <SlidersHorizontal className="inline size-4 align-text-bottom" aria-hidden /> نام، نمودار، دوره و
          اندازه را عوض کنید؛ تغییرها همان لحظه روی ویجت دیده می‌شود.
        </p>
      )}
      {list.length === 0 && (
        <div className="rounded-xl border border-dashed border-line-strong p-10 text-center">
          <p className="text-ink-2">داشبورد خالی است.</p>
          <Button
            className="mt-3"
            icon={<Plus className="size-4" />}
            onClick={() => {
              setEditing(true);
              setAdding(true);
            }}
          >
            افزودن ویجت
          </Button>
        </div>
      )}
      <div
        ref={grid}
        className={cx(
          'grid grid-cols-1 gap-4 transition-[margin] duration-200 md:grid-cols-2 xl:grid-cols-4',
          // Room beside the open settings panel, so the widget being changed is never under it.
          tuned && 'md:me-[24rem] max-md:mb-[62dvh]',
        )}
      >
        {sortable.order.map((id) => {
          const w = byId.get(id);
          if (!w) return null;
          const title = titleOf(w);
          return (
            <div
              key={id}
              data-widget-id={id}
              data-dragging={sortable.active === id || undefined}
              {...sortable.card(id, title)}
              onAnimationEnd={() => fresh === id && setFresh(null)}
              className={cx(
                'min-w-0 rounded-xl transition-[opacity,box-shadow,scale] duration-200 pointer-fine:cursor-grab',
                SPAN[w.size],
                fresh === id && 'animate-rise-in',
                sortable.active === id &&
                  'z-10 scale-[1.02] opacity-90 shadow-pop ring-2 ring-primary will-change-transform',
                tuning === id && 'ring-2 ring-primary ring-offset-2 ring-offset-page',
                tuning && tuning !== id && 'opacity-60 hover:opacity-100',
              )}
            >
              <WidgetCard
                widget={w}
                title={title}
                editing={editing}
                tuned={tuning === id}
                pressed={sortable.active === id}
                act={act}
              />
            </div>
          );
        })}
      </div>
      <div aria-live="polite" className="sr-only">
        {sortable.message}
      </div>
      {adding && (
        <AddWidget
          hidden={features?.cheques === false ? ['cheques'] : []}
          onClose={() => setAdding(false)}
          onAdd={(type, over) => {
            const w = newWidget(type, list, over);
            change([...list, w]);
            setAdding(false);
            // A widget of one's own is built in its settings straight away.
            reveal(w.id, type === 'custom');
          }}
        />
      )}
      {tuned && editing && (
        <TunePanel
          widget={tuned}
          onChange={(p) => update(tuned.id, p)}
          onClose={() => {
            const id = tuned.id;
            setTuning(null);
            requestAnimationFrame(() =>
              document.querySelector<HTMLElement>(`[data-widget-id="${id}"] [aria-label^="تنظیم"]`)?.focus(),
            );
          }}
          onRemove={() => remove(tuned.id)}
          onDuplicate={() => copy(tuned.id)}
          onStep={(by) => {
            const order = sortable.order.filter((x) => byId.has(x));
            const next = order[order.indexOf(tuned.id) + by];
            if (next) setTuning(next);
          }}
          position={{ index: sortable.order.indexOf(tuned.id), count: list.length }}
        />
      )}
    </>
  );
}

function AddWidget({
  onAdd,
  onClose,
  hidden,
}: {
  onAdd: (t: WidgetType, over?: Partial<Widget>) => void;
  onClose: () => void;
  /** Kinds of widget for parts of the program the store switched off. */
  hidden: WidgetType[];
}) {
  const tile =
    'flex h-full w-full items-start gap-3 rounded-xl border border-line p-3 text-start transition-colors hover:border-primary/50 hover:bg-primary-soft/40 focus-visible:outline-2 focus-visible:outline-focus';
  return (
    <Dialog
      open
      onClose={onClose}
      title="افزودن ویجت"
      description="ویجت به انتهای داشبورد اضافه می‌شود؛ بعد آن را جابه‌جا کنید."
      size="lg"
    >
      <ul className="grid gap-2 sm:grid-cols-2">
        {(Object.keys(WIDGETS) as WidgetType[])
          .filter((t) => !hidden.includes(t))
          .map((t) => (
            <li key={t}>
              <button type="button" onClick={() => onAdd(t)} className={tile}>
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink-2 [&_svg]:size-4.5">
                  {ICON[t]}
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold">{WIDGETS[t]}</span>
                  <span className="mt-0.5 block text-xs leading-5 text-ink-2">{DESCRIPTION[t]}</span>
                </span>
              </button>
            </li>
          ))}
      </ul>
      <h3 className="mt-5 mb-2 text-sm font-semibold text-ink-2">ویجت‌های آماده با فرمول</h3>
      <ul className="grid gap-2 sm:grid-cols-3">
        {PRESETS.map((p) => (
          <li key={p.title}>
            <button
              type="button"
              onClick={() =>
                onAdd('custom', { title: p.title, formula: p.formula, format: p.format, chart: 'number' })
              }
              className={tile}
            >
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{p.title}</span>
                <span className="mt-0.5 block text-xs leading-5 text-ink-2">{p.hint}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

type CardActions = {
  tune: (id: string) => void;
  copy: (id: string) => void;
  remove: (id: string) => void;
  handle: Sortable['handle'];
};

/** One widget with its buttons in «چیدمان»; drawn again only when its own props change. */
const WidgetCard = memo(function WidgetCard({
  widget,
  title,
  editing,
  tuned,
  pressed,
  act,
}: {
  widget: Widget;
  title: string;
  editing: boolean;
  tuned: boolean;
  /** Being moved: the handle shows it (and its key handler sees it). */
  pressed: boolean;
  act: RefObject<CardActions>;
}) {
  const id = widget.id;
  return (
    <WidgetView
      widget={widget}
      controls={
        editing && (
          <>
            <IconButton label={`تنظیم ${title}`} onClick={() => act.current.tune(id)} aria-pressed={tuned}>
              <SlidersHorizontal className="size-4" />
            </IconButton>
            <IconButton label={`نسخه دوم از ${title}`} onClick={() => act.current.copy(id)}>
              <Copy className="size-4" />
            </IconButton>
            <IconButton label={`حذف ${title}`} onClick={() => act.current.remove(id)}>
              <X className="size-4" />
            </IconButton>
            <button
              type="button"
              aria-label={`جابه‌جا کردن ${title}`}
              title="بکشید یا با فاصله و کلیدهای جهت جابه‌جا کنید"
              className="inline-grid size-9 shrink-0 cursor-grab touch-none place-items-center rounded-lg text-ink-2 hover:bg-surface-2 hover:text-ink active:cursor-grabbing aria-pressed:bg-primary-soft aria-pressed:text-primary-soft-ink pointer-coarse:size-11"
              {...act.current.handle(id, title)}
              aria-pressed={pressed}
            >
              <GripVertical className="size-4" />
            </button>
          </>
        )
      }
    />
  );
});
