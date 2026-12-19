// Changing a widget while seeing it: a panel at the side of the page (a sheet at the bottom on a
// phone), with no dimmed or blurred backdrop, so every change shows on the widget itself at once. The
// widget being changed is outlined; the arrows at the top move to the widget before or after.

import {
  ChartArea,
  ChartBar,
  ChartBarStacked,
  ChartColumn,
  ChartSpline,
  ChevronLeft,
  ChevronRight,
  Copy,
  Gauge,
  Hash,
  Plus,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import {
  type ChartType,
  type FigureFormat,
  FORMATS,
  GROUPS,
  type Group,
  type Rule,
  TONES,
  type Tone,
  WIDGET_SIZES,
  type Widget,
  type WidgetSize,
} from '#contracts/preferences.ts';
import { BREAKDOWNS, type BreakdownBy } from '#contracts/reports.ts';
import { PERIODS, type PeriodKey } from '#iran/jalali.ts';
import { toEnDigits } from '#iran/text.ts';
import { Button, cx, fa, IconButton, Segmented, Select, Switch, TextInput, TileChoices } from '#ui/index.ts';
import { ToneBadge, useCustomFigures } from './custom.tsx';
import { formatFigure, PRESETS } from './figures.ts';
import { VARIABLES, type Variable } from './formula.ts';
import { chartOf, chartOptions, DEFAULT_FORMULA, SPECS, titleOf } from './layout.ts';

const CHART_ICONS: Record<ChartType, ReactNode> = {
  number: <Hash />,
  meter: <Gauge />,
  line: <ChartSpline />,
  area: <ChartArea />,
  column: <ChartColumn />,
  bars: <ChartBar />,
  share: <ChartBarStacked />,
  table: <Table2 />,
};

/** The three widths, drawn as how much of a row each takes. */
const SIZE_ICONS: Record<WidgetSize, ReactNode> = {
  s: <SizeIcon filled={1} />,
  m: <SizeIcon filled={2} />,
  l: <SizeIcon filled={4} />,
};
function SizeIcon({ filled }: { filled: number }) {
  return (
    <svg viewBox="0 0 28 12" className="!h-3 !w-9" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <rect
          key={i}
          x={21 - i * 7}
          y={0}
          width={6}
          height={12}
          rx={1.5}
          className={i < filled ? 'fill-current' : 'fill-current opacity-20'}
        />
      ))}
    </svg>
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

export function TunePanel({
  widget,
  onChange,
  onClose,
  onRemove,
  onDuplicate,
  onStep,
  position,
}: {
  widget: Widget;
  onChange: (patch: Partial<Widget>) => void;
  onClose: () => void;
  onRemove: () => void;
  onDuplicate: () => void;
  /** Tune the widget before (-1) or after (1). */
  onStep: (by: -1 | 1) => void;
  position: { index: number; count: number };
}) {
  const spec = SPECS[widget.type];
  const charts = chartOptions(widget);
  const panel = useRef<HTMLElement>(null);
  // Focus moves into the panel when it opens or shows another widget; Esc closes it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per widget shown
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('input, select, button[role="radio"][tabindex="0"]')?.focus();
  }, [widget.id]);
  return (
    <aside
      ref={panel}
      aria-label={`تنظیم «${titleOf(widget)}»`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
      className="fixed inset-y-0 end-0 z-40 flex w-[min(24rem,100vw)] animate-panel-in flex-col border-s border-line bg-surface shadow-pop max-md:inset-x-0 max-md:top-auto max-md:h-[62dvh] max-md:w-full max-md:rounded-t-2xl max-md:border-s-0 max-md:border-t"
    >
      <header className="flex items-center gap-1 border-b border-line px-3 py-2.5">
        <IconButton label="ویجت قبلی" onClick={() => onStep(-1)} disabled={position.index === 0}>
          <ChevronRight className="size-4" />
        </IconButton>
        <div className="min-w-0 grow text-center">
          <h2 className="truncate font-semibold">{titleOf(widget)}</h2>
          <p className="text-xs text-ink-3">
            ویجت {fa(position.index + 1)} از {fa(position.count)} · هر تغییر همین حالا روی داشبورد دیده می‌شود
          </p>
        </div>
        <IconButton
          label="ویجت بعدی"
          onClick={() => onStep(1)}
          disabled={position.index >= position.count - 1}
        >
          <ChevronLeft className="size-4" />
        </IconButton>
        <IconButton label="بستن تنظیم" onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </header>

      <div className="flex grow flex-col gap-5 overflow-y-auto overscroll-contain p-4">
        <Labelled label="نام ویجت">
          <TextInput
            aria-label="نام ویجت"
            value={widget.title ?? ''}
            maxLength={60}
            placeholder={titleOf({ ...widget, title: undefined })}
            onChange={(e) => onChange({ title: e.target.value || undefined })}
          />
        </Labelled>

        {widget.type === 'custom' && <FormulaSettings widget={widget} onChange={onChange} />}

        {widget.type === 'breakdown' && (
          <Labelled label="بر حسب">
            <Select
              aria-label="بر حسب"
              value={widget.by ?? 'product'}
              onChange={(e) => onChange({ by: e.target.value as BreakdownBy })}
            >
              <optgroup label="فروش">
                {SALES_DIMS.map((d) => (
                  <option key={d} value={d}>
                    فروش بر حسب {BREAKDOWNS[d]}
                  </option>
                ))}
              </optgroup>
              <optgroup label="خرید و هزینه">
                {OTHER_DIMS.map((d) => (
                  <option key={d} value={d}>
                    {d === 'expense'
                      ? 'هزینه بر حسب حساب'
                      : `خرید بر حسب ${BREAKDOWNS[d].replace(/ \(.*\)$/, '')}`}
                  </option>
                ))}
              </optgroup>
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
            <TileChoices
              label="نوع نمودار"
              columns={charts.length === 4 ? 4 : 3}
              value={chartOf(widget) ?? charts[0]!.value}
              onChange={(chart) => onChange({ chart })}
              options={charts.map((c) => ({ ...c, icon: CHART_ICONS[c.value] }))}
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
          <TileChoices
            label="اندازه"
            value={widget.size}
            onChange={(size) => onChange({ size })}
            options={(Object.keys(WIDGET_SIZES) as WidgetSize[]).map((s) => ({
              value: s,
              label: WIDGET_SIZES[s],
              icon: SIZE_ICONS[s],
            }))}
          />
        </Labelled>
      </div>

      <footer className="flex items-center gap-2 border-t border-line px-4 py-3">
        <Button variant="ghost" icon={<Copy className="size-4" />} onClick={onDuplicate}>
          نسخه دوم
        </Button>
        <Button
          variant="ghost"
          className="text-bad-ink"
          icon={<Trash2 className="size-4" />}
          onClick={onRemove}
        >
          حذف
        </Button>
        <span className="grow" />
        <Button onClick={onClose}>تمام</Button>
      </footer>
    </aside>
  );
}

/** The figure a custom widget works out, how it reads, and the rules that tone it. */
function FormulaSettings({
  widget,
  onChange,
}: {
  widget: Widget;
  onChange: (patch: Partial<Widget>) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const f = useCustomFigures(widget);
  const formula = widget.formula ?? DEFAULT_FORMULA;
  const format = widget.format ?? 'money';
  const insert = (text: string) => {
    const el = field.current;
    const at = el?.selectionStart ?? formula.length;
    const end = el?.selectionEnd ?? at;
    const before = formula.slice(0, at);
    const pad = before && !/[\s(]$/.test(before) ? ' ' : '';
    const next = `${before}${pad}${text} ${formula.slice(end)}`.replace(/\s+$/, ' ');
    // Keep the space after the chip so the next thing typed stands apart from it.
    onChange({ formula: next });
    requestAnimationFrame(() => {
      // Someone quick may have typed on already; the caret is then where they left it.
      if (!el || el.value !== next) return;
      el.focus();
      const caret = `${before + pad + text} `.length;
      el.setSelectionRange(caret, caret);
    });
  };
  const rules = widget.rules ?? [];
  const setRule = (i: number, patch: Partial<Rule>) =>
    onChange({ rules: rules.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  return (
    <>
      <Labelled label="از یک نمونه شروع کنید">
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p.title}
              type="button"
              title={p.hint}
              onClick={() => onChange({ formula: p.formula, format: p.format, title: p.title })}
              className={cx(
                'rounded-full border px-2.5 py-1 text-xs transition-colors',
                formula === p.formula
                  ? 'border-primary bg-primary-soft text-primary-soft-ink'
                  : 'border-line hover:bg-surface-2',
              )}
            >
              {p.title}
            </button>
          ))}
        </div>
      </Labelled>
      <Labelled label="فرمول">
        <input
          ref={field}
          aria-label="فرمول"
          dir="rtl"
          value={formula}
          aria-invalid={!!f.error || undefined}
          aria-describedby="formula-result"
          onChange={(e) => onChange({ formula: e.target.value })}
          className="input font-medium"
          autoComplete="off"
        />
        <fieldset className="flex flex-wrap gap-1" aria-label="داده‌ها و عملگرها">
          {(Object.keys(VARIABLES) as Variable[]).map((v) => (
            <button
              key={v}
              type="button"
              title={VARIABLES[v].hint}
              onClick={() => insert(VARIABLES[v].fa)}
              className="rounded-md bg-surface-2 px-2 py-1 text-xs hover:bg-primary-soft hover:text-primary-soft-ink"
            >
              {VARIABLES[v].fa}
            </button>
          ))}
          {['+', '−', '×', '÷', '(', ')', '٪'].map((op) => (
            <button
              key={op}
              type="button"
              onClick={() => insert(op === '٪' ? '%' : op)}
              className="min-w-7 rounded-md border border-line px-2 py-1 text-xs hover:bg-surface-2"
            >
              {op}
            </button>
          ))}
        </fieldset>
        <p
          id="formula-result"
          role="status"
          className={cx('text-sm', f.error ? 'text-bad-ink' : 'text-ink-2')}
        >
          {f.error ? (
            f.error
          ) : (
            <>
              حاصل در این دوره:{' '}
              <span className="num font-semibold text-ink">{formatFigure(f.value, format)}</span>
              {format === 'money' && f.value !== null ? ' تومان' : ''} {f.tone && <ToneBadge tone={f.tone} />}
            </>
          )}
        </p>
      </Labelled>
      <Labelled label="نمایش عدد">
        <Segmented
          label="نمایش عدد"
          fill
          value={format}
          onChange={(v: FigureFormat) => onChange({ format: v })}
          options={(Object.keys(FORMATS) as FigureFormat[]).map((k) => ({ value: k, label: FORMATS[k] }))}
        />
      </Labelled>
      {chartOf(widget) !== 'number' && chartOf(widget) !== 'meter' && (
        <Labelled label="هر نقطه نمودار">
          <Segmented
            label="هر نقطه نمودار"
            fill
            value={widget.group ?? 'day'}
            onChange={(v: Group) => onChange({ group: v })}
            options={(Object.keys(GROUPS) as Group[]).map((k) => ({ value: k, label: GROUPS[k] }))}
          />
        </Labelled>
      )}
      {chartOf(widget) === 'meter' && (
        <Labelled label={`هدف${format === 'money' ? ' (تومان)' : ''}`}>
          <NumberField
            label="هدف"
            value={widget.target}
            onChange={(target) => onChange({ target: target && target > 0 ? target : undefined })}
          />
        </Labelled>
      )}
      <Switch
        label="مقایسه با دوره قبل"
        hint="تغییر نسبت به دوره هم‌اندازه پیش از آن"
        checked={!!widget.compare}
        onChange={(compare) => onChange({ compare })}
      />
      <Labelled label="رنگ بر اساس مقدار">
        <ul className="flex flex-col gap-2">
          {rules.map((r, i) => (
            <li key={i} className="flex items-center gap-1.5">
              <span className="text-xs text-ink-2">اگر</span>
              <Select
                aria-label="شرط"
                value={r.op}
                onChange={(e) => setRule(i, { op: e.target.value as Rule['op'] })}
                className="w-24"
              >
                <option value="lt">کمتر از</option>
                <option value="gt">بیشتر از</option>
              </Select>
              <NumberField
                label="مقدار شرط"
                value={r.value}
                onChange={(value) => setRule(i, { value: value ?? 0 })}
              />
              <Select
                aria-label="رنگ"
                value={r.tone}
                onChange={(e) => setRule(i, { tone: e.target.value as Tone })}
                className="w-24"
              >
                {(Object.keys(TONES) as Tone[]).map((t) => (
                  <option key={t} value={t}>
                    {TONES[t]}
                  </option>
                ))}
              </Select>
              <IconButton
                label="حذف شرط"
                onClick={() => onChange({ rules: rules.filter((_, j) => j !== i) })}
              >
                <X className="size-4" />
              </IconButton>
            </li>
          ))}
        </ul>
        {rules.length < 4 && (
          <Button
            variant="ghost"
            size="sm"
            icon={<Plus className="size-4" />}
            className="self-start"
            onClick={() => onChange({ rules: [...rules, { op: 'lt', value: 0, tone: 'bad' }] })}
          >
            افزودن شرط
          </Button>
        )}
        {rules.length > 1 && (
          <p className="text-xs text-ink-3">اولین شرطی که برقرار باشد رنگ را تعیین می‌کند.</p>
        )}
      </Labelled>
    </>
  );
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
}) {
  return (
    <TextInput
      aria-label={label}
      inputMode="decimal"
      dir="ltr"
      className="num min-w-0 grow"
      defaultValue={value === undefined ? '' : String(value)}
      onChange={(e) => {
        const raw = toEnDigits(e.target.value)
          .replace(/[,٬\s]/g, '')
          .replace('٫', '.');
        if (raw === '') return onChange(undefined);
        const n = Number(raw);
        if (Number.isFinite(n)) onChange(n);
      }}
    />
  );
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-ink-2">{label}</span>
      {children}
    </div>
  );
}
