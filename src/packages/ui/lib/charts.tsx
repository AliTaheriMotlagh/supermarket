// Charts built to the data-viz method: one validated hue per series (series-1), thin marks (2px lines,
// ≤24px bars with a 4px rounded data end), hairline grid, selective labels, a crosshair or per-mark
// tooltip on hover AND keyboard focus, and a table view twin for every chart. Time runs right→left
// (RTL reading order); the value axis sits on the right.
import { TableProperties } from 'lucide-react';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { cx } from './core.tsx';
import { type Column, DataTable } from './data.tsx';
import { fa } from './iran.tsx';

const compact = new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 });
/** Axis tick for an amount in Rial, shown in Toman: «۱۲٫۵ میلیون». */
export const compactToman = (rial: number) => (rial === 0 ? '۰' : compact.format(rial / 10));

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

/** 0 … ≥max in ~4 round steps (1, 2, 2.5, 5 × 10ⁿ). */
export function niceTicks(max: number, target = 4): number[] {
  if (max <= 0) return [0];
  const raw = max / target;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * pow >= raw) ?? 10) * pow;
  const ticks: number[] = [];
  for (let v = 0; v < max + step; v += step) {
    ticks.push(v);
    if (v >= max) break;
  }
  return ticks;
}

/** Title, optional subtitle, the chart, and a toggle to its accessible table view. */
export function ChartCard<T>({
  title,
  subtitle,
  children,
  table,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  table: { columns: Column<T>[]; rows: T[]; rowKey: (r: T, i: number) => string | number };
  className?: string;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <figure className={cx('rounded-xl border border-line bg-surface p-4 shadow-card', className)}>
      <figcaption className="mb-3 flex items-start justify-between gap-3">
        <div>
          <div className="text-[0.9375rem] font-semibold">{title}</div>
          {subtitle && <div className="mt-0.5 text-xs text-ink-2">{subtitle}</div>}
        </div>
        <button
          type="button"
          aria-pressed={asTable}
          onClick={() => setAsTable((v) => !v)}
          className={cx(
            'inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-ink-2 hover:bg-surface-2',
            asTable && 'bg-surface-2 text-ink',
          )}
        >
          <TableProperties className="size-3.5" />
          جدول
        </button>
      </figcaption>
      {asTable ? (
        <div className="max-h-72 overflow-y-auto">
          <DataTable columns={table.columns} rows={table.rows} rowKey={table.rowKey} dense />
        </div>
      ) : (
        children
      )}
    </figure>
  );
}

type Point = { label: string; value: number };
const AXIS_W = 64;
const PAD_T = 12;
const AXIS_H = 26;

function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const left = Math.min(Math.max(x - 80, 0), Math.max(width - 160, 0));
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 w-40 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-pop"
      style={{ left, top: Math.max(y - 64, 0) }}
    >
      {children}
    </div>
  );
}

/** One series over time: a 2px line with a 10% wash, crosshair + tooltip, the latest value labelled. */
export function AreaChart({
  data,
  height = 220,
  format = compactToman,
  valueLabel,
}: {
  data: Point[];
  height?: number;
  format?: (v: number) => string;
  valueLabel: (v: number) => ReactNode;
}) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const ticks = niceTicks(Math.max(...data.map((d) => d.value), 0));
  const top = ticks.at(-1)! || 1;
  const plotW = Math.max(width - AXIS_W, 10);
  const plotH = height - PAD_T - AXIS_H;
  // index 0 (oldest) at the right edge, the newest at the left
  const x = (i: number) => (data.length <= 1 ? plotW / 2 : plotW - (i / (data.length - 1)) * plotW);
  const y = (v: number) => PAD_T + plotH - (v / top) * plotH;
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(i)},${y(d.value)}`).join('');
  const area = data.length ? `${line}L${x(data.length - 1)},${y(0)}L${x(0)},${y(0)}Z` : '';
  const last = data.length - 1;
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(plotW / 70))));

  const nearest = (clientX: number, rect: DOMRect) => {
    const px = clientX - rect.left;
    if (data.length <= 1) return 0;
    const i = Math.round(((plotW - px) / plotW) * (data.length - 1));
    return Math.min(Math.max(i, 0), last);
  };

  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label="نمودار روند"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: arrow keys move the crosshair; the table view is the full alternative
          tabIndex={0}
          className="block outline-none"
          onPointerMove={(e) => setActive(nearest(e.clientX, e.currentTarget.getBoundingClientRect()))}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive(last)}
          onBlur={() => setActive(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setActive((a) => Math.min((a ?? last) + 1, last));
            if (e.key === 'ArrowRight') setActive((a) => Math.max((a ?? last) - 1, 0));
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={0}
                x2={plotW}
                y1={y(t)}
                y2={y(t)}
                stroke={t === 0 ? 'var(--axis)' : 'var(--grid)'}
                strokeWidth={1}
              />
              <text
                x={plotW + 8}
                y={y(t)}
                dy="0.35em"
                textAnchor="start"
                fontSize={11}
                fill="var(--ink-2)"
                className="num"
              >
                {format(t)}
              </text>
            </g>
          ))}
          {/* Counted back from the newest point so it is always labelled; edge labels anchor inward. */}
          {data.map((d, i) =>
            (last - i) % labelEvery === 0 ? (
              <text
                key={i}
                x={x(i)}
                y={height - 8}
                direction="ltr"
                textAnchor={
                  data.length > 1 && i === last ? 'start' : data.length > 1 && i === 0 ? 'end' : 'middle'
                }
                fontSize={11}
                fill="var(--ink-2)"
              >
                {d.label}
              </text>
            ) : null,
          )}
          <path d={area} fill="var(--series-1)" fillOpacity={0.1} />
          <path
            d={line}
            fill="none"
            stroke="var(--series-1)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {active !== null && (
            <line x1={x(active)} x2={x(active)} y1={PAD_T} y2={y(0)} stroke="var(--axis)" strokeWidth={1} />
          )}
          {data.length > 0 && (
            <circle
              cx={x(active ?? last)}
              cy={y(data[active ?? last]!.value)}
              r={4.5}
              fill="var(--series-1)"
              stroke="var(--surface)"
              strokeWidth={2}
            />
          )}
        </svg>
      )}
      {active !== null && data[active] && (
        <Tooltip x={x(active)} y={y(data[active].value)} width={width}>
          <div className="text-sm font-semibold">{valueLabel(data[active].value)}</div>
          <div className="text-ink-2">{data[active].label}</div>
        </Tooltip>
      )}
    </div>
  );
}

/** One value per category (hours, days): ≤24px columns, rounded data end, per-column tooltip. */
export function ColumnChart({
  data,
  height = 200,
  format = compactToman,
  valueLabel,
  highlight,
}: {
  data: Point[];
  height?: number;
  format?: (v: number) => string;
  valueLabel: (p: Point) => ReactNode;
  highlight?: number;
}) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const ticks = niceTicks(Math.max(...data.map((d) => d.value), 0));
  const top = ticks.at(-1)! || 1;
  const plotW = Math.max(width - AXIS_W, 10);
  const plotH = height - PAD_T - AXIS_H;
  const band = plotW / Math.max(data.length, 1);
  const barW = Math.min(24, Math.max(band - 2, 2));
  const cx_ = (i: number) => plotW - (i + 0.5) * band;
  const y = (v: number) => PAD_T + plotH - (v / top) * plotH;
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(plotW / 44))));

  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="نمودار ستونی" className="block">
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={0}
                x2={plotW}
                y1={y(t)}
                y2={y(t)}
                stroke={t === 0 ? 'var(--axis)' : 'var(--grid)'}
                strokeWidth={1}
              />
              <text x={plotW + 8} y={y(t)} dy="0.35em" fontSize={11} fill="var(--ink-2)" className="num">
                {format(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const h = Math.max(y(0) - y(d.value), d.value > 0 ? 1 : 0);
            const r = Math.min(4, h, barW / 2);
            const left = cx_(i) - barW / 2;
            const topY = y(0) - h;
            const path = `M${left},${y(0)}V${topY + r}Q${left},${topY} ${left + r},${topY}H${left + barW - r}Q${left + barW},${topY} ${left + barW},${topY + r}V${y(0)}Z`;
            const dim = highlight !== undefined && highlight !== i;
            return (
              // biome-ignore lint/a11y/noInteractiveElementToNoninteractiveRole: a focusable bar announces its value; the table view is the full alternative
              <g
                key={d.label}
                tabIndex={0}
                role="graphics-symbol"
                aria-label={`${d.label}: ${format(d.value)}`}
                onPointerEnter={() => setActive(i)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                className="outline-none"
              >
                <rect x={cx_(i) - band / 2} y={PAD_T} width={band} height={plotH} fill="transparent" />
                {h > 0 && (
                  <path
                    d={path}
                    fill={dim ? 'var(--deemph)' : 'var(--series-1)'}
                    opacity={active === i ? 0.8 : 1}
                  />
                )}
                {(i % labelEvery === 0 || i === data.length - 1) && (
                  <text x={cx_(i)} y={height - 8} textAnchor="middle" fontSize={11} fill="var(--ink-2)">
                    {d.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      {active !== null && data[active] && (
        <Tooltip x={cx_(active)} y={y(data[active].value)} width={width}>
          {valueLabel(data[active])}
        </Tooltip>
      )}
    </div>
  );
}

/** Ranked horizontal bars (one hue), largest first, value at the tip. */
export function BarList({
  rows,
  value,
}: {
  rows: { key: string | number; label: ReactNode; value: number }[];
  value: (v: number) => ReactNode;
}) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="flex flex-col gap-2.5">
      {rows.map((r) => (
        <li key={r.key} className="text-sm">
          <div className="mb-1 flex items-baseline justify-between gap-3">
            <span className="truncate">{r.label}</span>
            <span className="num shrink-0 font-medium">{value(r.value)}</span>
          </div>
          <div className="h-2 rounded-full bg-surface-2">
            <div
              className="h-2 rounded-full bg-series-1"
              style={{ width: `${Math.max((r.value / max) * 100, r.value > 0 ? 1.5 : 0)}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Small trend line: context in the de-emphasis grey, the latest point in the accent. */
export function Sparkline({
  values,
  width = 96,
  height = 28,
}: {
  values: number[];
  width?: number;
  height?: number;
}) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const x = (i: number) => width - (i / (values.length - 1)) * (width - 6) - 3;
  const y = (v: number) => height - 3 - (v / max) * (height - 6);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join('');
  return (
    <svg width={width} height={height} aria-hidden="true" className="block">
      <path
        d={d}
        fill="none"
        stroke="var(--deemph)"
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx={x(values.length - 1)} cy={y(values.at(-1)!)} r={3} fill="var(--series-1)" />
    </svg>
  );
}

/** label · value · signed change against a named period · optional trend. */
export function StatTile({
  label,
  value,
  delta,
  trend,
  hero,
}: {
  label: string;
  value: ReactNode;
  delta?: { value: number; versus: string; upIsGood?: boolean; format?: (v: number) => string };
  trend?: number[];
  hero?: boolean;
}) {
  const good = delta && (delta.value === 0 ? null : delta.value > 0 === (delta.upIsGood ?? true));
  return (
    <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
      <div className="text-sm text-ink-2">{label}</div>
      <div className="mt-1.5 flex items-end justify-between gap-3">
        <div className={cx('font-semibold tracking-tight', hero ? 'text-5xl' : 'text-2xl')}>{value}</div>
        {trend && <Sparkline values={trend} />}
      </div>
      {delta && (
        <div
          className={cx(
            'mt-1.5 text-xs',
            good === null ? 'text-ink-3' : good ? 'text-good-ink' : 'text-bad-ink',
          )}
        >
          <bdi dir="ltr">
            {delta.value > 0 ? '▲ ' : delta.value < 0 ? '▼ ' : ''}
            {delta.format ? delta.format(Math.abs(delta.value)) : fa(Math.abs(delta.value))}
          </bdi>{' '}
          <span className="text-ink-3">{delta.versus}</span>
        </div>
      )}
    </div>
  );
}
