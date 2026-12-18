// A widget the user builds: a formula over the store's figures («سود / فروش × ۱۰۰»), over a period,
// drawn as one figure with its change, a trend, a meter against a target or a table, and toned by the
// user's rules (with an icon and a word, never colour alone).

import { CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react';
import type { Tone, Widget } from '#contracts/preferences.ts';
import type { DailyRow, Dashboard } from '#contracts/reports.ts';
import { periodRange, todayIso } from '#iran/jalali.ts';
import { ColumnChart, cx, fa, LineChart, Sparkline } from '#ui/index.ts';
import { useApi } from '../lib/hooks.ts';
import { change, formatFigure, previousRange, series, shown, toneOf, totals } from './figures.ts';
import { evaluate, isDaily, tryParse, variablesOf } from './formula.ts';
import { Frame, MINUTE, Nothing, type Table } from './frame.tsx';
import { chartOf, DEFAULT_FORMULA, periodOf } from './layout.ts';

const TONE_STYLE: Record<Tone, { text: string; soft: string; icon: typeof CircleCheck; word: string }> = {
  good: { text: 'text-good-ink', soft: 'bg-good-soft', icon: CircleCheck, word: 'خوب' },
  warn: { text: 'text-warn-ink', soft: 'bg-warn-soft', icon: TriangleAlert, word: 'هشدار' },
  bad: { text: 'text-bad-ink', soft: 'bg-bad-soft', icon: CircleAlert, word: 'بد' },
};

export function ToneBadge({ tone }: { tone: Tone }) {
  const t = TONE_STYLE[tone];
  const Icon = t.icon;
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
        t.soft,
        t.text,
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {t.word}
    </span>
  );
}

type Point = { key: string; label: string; value: number | null };
export type CustomFigures = {
  error: string | null;
  loading: boolean;
  format: NonNullable<Widget['format']>;
  value: number | null;
  delta: number | null;
  points: Point[];
  tone: Tone | null;
};

/** What the widget's formula comes to: the figure, its change from the period before, the trend, its tone. */
export function useCustomFigures(widget: Widget): CustomFigures {
  const parsed = tryParse(widget.formula ?? DEFAULT_FORMULA);
  const range = periodRange(periodOf(widget) ?? 'month');
  const uses = parsed.expr ? variablesOf(parsed.expr) : new Set<string>();
  const needsBalances = ['cash', 'receivables', 'payables'].some((v) => uses.has(v as never));
  const daily = !parsed.expr || isDaily(parsed.expr);
  const live = { refetchInterval: MINUTE };
  const now = useApi<DailyRow[]>(parsed.expr ? '/reports/daily' : null, range, live);
  const prev = useApi<DailyRow[]>(
    parsed.expr && widget.compare && daily ? '/reports/daily' : null,
    previousRange(range),
    live,
  );
  const dash = useApi<Dashboard>(needsBalances ? '/dashboard' : null, { date: todayIso() }, live);
  const format = widget.format ?? 'money';
  const empty = {
    error: parsed.error,
    loading: false,
    format,
    value: null,
    delta: null,
    points: [],
    tone: null,
  };
  if (!parsed.expr) return empty;
  const balances = dash.data
    ? { cash: dash.data.cash, receivables: dash.data.receivables, payables: dash.data.payables }
    : null;
  // The whole period at once: a ratio of sums, not a sum of daily ratios.
  const value = now.data ? evaluate(parsed.expr, totals(now.data, balances)) : null;
  const previous = prev.data ? evaluate(parsed.expr, totals(prev.data, balances)) : null;
  return {
    error: null,
    loading: !now.data || (needsBalances && !balances),
    format,
    value,
    delta: change(value, previous),
    points: now.data && daily ? series(parsed.expr, now.data, widget.group ?? 'day') : [],
    tone: toneOf(value, format, widget.rules),
  };
}

export function Custom({ widget, controls }: { widget: Widget; controls?: React.ReactNode }) {
  const f = useCustomFigures(widget);
  const chart = chartOf(widget);
  const format = f.format;
  const table: Table<Point> | undefined =
    f.error || !f.points.length
      ? undefined
      : {
          columns: [
            { key: 'l', header: 'دوره', cell: (p) => p.label },
            {
              key: 'v',
              header: 'مقدار',
              align: 'end',
              cell: (p) => <span className="num">{formatFigure(p.value, format)}</span>,
            },
          ],
          rows: [...f.points].reverse(),
          rowKey: (p) => p.key,
        };
  return (
    <Frame widget={widget} controls={controls} table={table} loading={!f.error && f.loading}>
      {f.error ? (
        <p className="rounded-lg bg-bad-soft p-3 text-sm text-bad-ink">فرمول این ویجت درست نیست: {f.error}</p>
      ) : chart === 'line' || chart === 'area' || chart === 'column' ? (
        !f.points.some((p) => p.value) ? (
          <Nothing>در این دوره چیزی نبوده</Nothing>
        ) : chart === 'column' ? (
          <ColumnChart
            data={f.points.map((p) => ({ label: p.label, value: Math.max(shown(p.value ?? 0, format), 0) }))}
            format={(v) => formatFigure(format === 'money' ? v * 10 : v, format)}
            valueLabel={(p) => (
              <>
                <div className="text-sm font-semibold">
                  {formatFigure(format === 'money' ? p.value * 10 : p.value, format)}
                </div>
                <div className="text-ink-2">{p.label}</div>
              </>
            )}
          />
        ) : (
          <LineChart
            labels={f.points.map((p) => p.label)}
            area={chart === 'area'}
            series={[
              { name: widget.title || 'مقدار', values: f.points.map((p) => shown(p.value ?? 0, format)) },
            ]}
            format={(v) => formatFigure(format === 'money' ? v * 10 : v, format)}
            valueLabel={(v) => formatFigure(format === 'money' ? v * 10 : v, format)}
          />
        )
      ) : chart === 'meter' ? (
        <Meter value={f.value} format={format} target={widget.target} tone={f.tone} />
      ) : (
        <Figure f={f} format={format} />
      )}
    </Frame>
  );
}

function Figure({ f, format }: { f: CustomFigures; format: CustomFigures['format'] }) {
  const good = f.delta === null || f.delta === 0 ? null : f.delta > 0;
  return (
    <div className="flex items-end justify-between gap-3">
      <div className="min-w-0">
        <p className={cx('num text-4xl font-semibold tracking-tight', f.tone && TONE_STYLE[f.tone].text)}>
          {formatFigure(f.value, format)}
          {format === 'money' && f.value !== null && (
            <span className="ms-1.5 text-base font-medium text-ink-3">تومان</span>
          )}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
          {f.tone && <ToneBadge tone={f.tone} />}
          {f.delta !== null && (
            <span className={good === null ? 'text-ink-3' : good ? 'text-good-ink' : 'text-bad-ink'}>
              <bdi dir="ltr">
                {f.delta > 0 ? '▲ ' : f.delta < 0 ? '▼ ' : ''}
                {fa(Math.abs(f.delta))}٪
              </bdi>{' '}
              <span className="text-ink-3">نسبت به دوره قبل</span>
            </span>
          )}
        </div>
      </div>
      {f.points.length > 2 && <Sparkline values={f.points.map((p) => p.value ?? 0)} />}
    </div>
  );
}

function Meter({
  value,
  target,
  format,
  tone,
}: {
  value: number | null;
  target?: number;
  format: NonNullable<Widget['format']>;
  tone: Tone | null;
}) {
  if (!target) return <Nothing>برای این نمودار، هدف را در تنظیم ویجت بنویسید</Nothing>;
  const v = value === null ? null : shown(value, format);
  const ratio = v === null ? 0 : v / target;
  return (
    <div className="flex flex-col gap-2 py-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="num text-3xl font-semibold">
          {v === null ? '—' : `${fa(Math.round(ratio * 100))}٪`}
        </span>
        {tone && <ToneBadge tone={tone} />}
      </div>
      <div className="h-3 overflow-hidden rounded-full bg-surface-2" aria-hidden>
        <div
          className="h-full rounded-full bg-[var(--series-1)] transition-[width] duration-500"
          style={{ width: `${Math.min(Math.max(ratio, 0), 1) * 100}%` }}
        />
      </div>
      <meter className="sr-only" min={0} max={target} value={v ?? 0} aria-label="نسبت به هدف" />
      <p className="text-xs text-ink-2">
        <span className="num">{formatFigure(value, format)}</span> از هدف{' '}
        <span className="num">{formatFigure(format === 'money' ? target * 10 : target, format)}</span>
        {format === 'money' ? ' تومان' : ''}
      </p>
    </div>
  );
}
