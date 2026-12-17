// The dashboard: widgets each user arranges for themselves (which, in what order, how wide, drawn how,
// over what period), kept on the server so they follow the user to any device. «چیدمان» switches to
// arranging: drag a widget by its handle with a mouse or finger (or move it with the keys), change it,
// remove it, add another, or go back to the default.

import { Check, GripVertical, LayoutGrid, Plus, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  type DashboardLayout,
  type Preferences,
  WIDGET_SIZES,
  WIDGETS,
  type Widget,
  type WidgetSize,
  type WidgetType,
} from '#contracts/preferences.ts';
import { BREAKDOWNS, type BreakdownBy } from '#contracts/reports.ts';
import { formatJalali, PERIODS, type PeriodKey, todayIso } from '#iran/jalali.ts';
import {
  Button,
  cx,
  Dialog,
  IconButton,
  PageHeader,
  PageSkeleton,
  Segmented,
  Select,
  useFeedback,
} from '#ui/index.ts';
import { SetupChecklist } from '../components/setup-checklist.tsx';
import { chartOptions, defaultLayout, newWidget, SPECS, titleOf } from '../dashboard/layout.ts';
import { useSortable } from '../dashboard/sortable.ts';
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
};

export function DashboardPage() {
  const prefs = useApi<Preferences>('/auth/preferences', undefined, { staleTime: Number.POSITIVE_INFINITY });
  const [widgets, setWidgets] = useState<Widget[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [tuning, setTuning] = useState<string | null>(null);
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
  const byId = new Map(list.map((w) => [w.id, w]));
  const sortable = useSortable(
    list.map((w) => w.id),
    (ids) => change(ids.map((id) => byId.get(id)!)),
    grid,
  );
  const update = (id: string, patch: Partial<Widget>) =>
    change(list.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  const remove = (id: string) => change(list.filter((w) => w.id !== id));
  const tuned = tuning ? byId.get(tuning) : undefined;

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
          <SlidersHorizontal className="inline size-4 align-text-bottom" aria-hidden /> نمودار، دوره و اندازه
          را عوض کنید.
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
      <div ref={grid} className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {sortable.order.map((id) => {
          const w = byId.get(id);
          if (!w) return null;
          const title = titleOf(w);
          return (
            <div
              key={id}
              data-widget-id={id}
              className={cx(
                'min-w-0 transition-[opacity,box-shadow]',
                SPAN[w.size],
                sortable.active === id && 'z-10 rounded-xl opacity-80 shadow-lg ring-2 ring-primary',
              )}
            >
              <WidgetView
                widget={w}
                controls={
                  editing && (
                    <>
                      <IconButton label={`تنظیم ${title}`} onClick={() => setTuning(id)}>
                        <SlidersHorizontal className="size-4" />
                      </IconButton>
                      <IconButton label={`حذف ${title}`} onClick={() => remove(id)}>
                        <X className="size-4" />
                      </IconButton>
                      <button
                        type="button"
                        aria-label={`جابه‌جا کردن ${title}`}
                        title="بکشید یا با فاصله و کلیدهای جهت جابه‌جا کنید"
                        className="inline-grid size-9 shrink-0 cursor-grab touch-none place-items-center rounded-lg text-ink-2 hover:bg-surface-2 hover:text-ink active:cursor-grabbing aria-pressed:bg-primary-soft aria-pressed:text-primary-soft-ink pointer-coarse:size-11"
                        {...sortable.handle(id, title)}
                      >
                        <GripVertical className="size-4" />
                      </button>
                    </>
                  )
                }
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
          onAdd={(type) => {
            const w = newWidget(type, list);
            change([...list, w]);
            setAdding(false);
            requestAnimationFrame(() =>
              document
                .querySelector(`[data-widget-id="${w.id}"]`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
            );
          }}
        />
      )}
      {tuned && (
        <TuneWidget widget={tuned} onChange={(p) => update(tuned.id, p)} onClose={() => setTuning(null)} />
      )}
    </>
  );
}

function AddWidget({
  onAdd,
  onClose,
  hidden,
}: {
  onAdd: (t: WidgetType) => void;
  onClose: () => void;
  /** Kinds of widget for parts of the program the store switched off. */
  hidden: WidgetType[];
}) {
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
              <button
                type="button"
                onClick={() => onAdd(t)}
                className="flex h-full w-full flex-col items-start gap-1 rounded-xl border border-line p-3 text-start transition-colors hover:border-primary/50 hover:bg-primary-soft/40 focus-visible:outline-2 focus-visible:outline-focus"
              >
                <span className="font-semibold">{WIDGETS[t]}</span>
                <span className="text-xs leading-5 text-ink-2">{DESCRIPTION[t]}</span>
              </button>
            </li>
          ))}
      </ul>
    </Dialog>
  );
}

const SALES_DIMS: BreakdownBy[] = [
  'product',
  'category',
  'brand',
  'customer',
  'cashier',
  'register',
  'payment',
  'hour',
  'weekday',
];
const OTHER_DIMS: BreakdownBy[] = ['supplier', 'purchaseProduct', 'expense'];

function TuneWidget({
  widget,
  onChange,
  onClose,
}: {
  widget: Widget;
  onChange: (patch: Partial<Widget>) => void;
  onClose: () => void;
}) {
  const spec = SPECS[widget.type];
  const charts = chartOptions(widget);
  return (
    <Dialog
      open
      onClose={onClose}
      title={`تنظیم «${titleOf(widget)}»`}
      footer={<Button onClick={onClose}>تمام</Button>}
    >
      <div className="flex flex-col gap-4">
        {widget.type === 'breakdown' && (
          <Labelled label="بر حسب">
            <Select
              aria-label="بر حسب"
              value={widget.by ?? 'product'}
              onChange={(e) => onChange({ by: e.target.value as BreakdownBy })}
            >
              {SALES_DIMS.map((d) => (
                <option key={d} value={d}>
                  فروش بر حسب {BREAKDOWNS[d]}
                </option>
              ))}
              {OTHER_DIMS.map((d) => (
                <option key={d} value={d}>
                  {d === 'expense'
                    ? 'هزینه بر حسب حساب'
                    : `خرید بر حسب ${BREAKDOWNS[d].replace(/ \(.*\)$/, '')}`}
                </option>
              ))}
            </Select>
          </Labelled>
        )}
        {widget.type === 'aging' && (
          <Labelled label="کدام حساب">
            <Segmented
              label="کدام حساب"
              fill
              value={widget.side ?? 'receivable'}
              onChange={(side) => onChange({ side })}
              options={[
                { value: 'receivable', label: 'مطالبات از مشتریان' },
                { value: 'payable', label: 'بدهی به تأمین‌کنندگان' },
              ]}
            />
          </Labelled>
        )}
        {charts.length > 0 && (
          <Labelled label="نوع نمودار">
            <Segmented
              label="نوع نمودار"
              fill
              value={widget.chart ?? charts[0]!.value}
              onChange={(chart) => onChange({ chart })}
              options={charts}
            />
          </Labelled>
        )}
        {spec.period && (
          <Labelled label="دوره">
            <Select
              aria-label="دوره"
              value={widget.period ?? spec.period}
              onChange={(e) => onChange({ period: e.target.value as PeriodKey })}
            >
              {(Object.keys(PERIODS) as PeriodKey[]).map((p) => (
                <option key={p} value={p}>
                  {PERIODS[p]}
                </option>
              ))}
            </Select>
          </Labelled>
        )}
        <Labelled label="اندازه">
          <Segmented
            label="اندازه"
            fill
            value={widget.size}
            onChange={(size) => onChange({ size })}
            options={(Object.keys(WIDGET_SIZES) as WidgetSize[]).map((s) => ({
              value: s,
              label: WIDGET_SIZES[s],
            }))}
          />
        </Labelled>
      </div>
    </Dialog>
  );
}

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-ink-2">{label}</span>
      {children}
    </div>
  );
}
