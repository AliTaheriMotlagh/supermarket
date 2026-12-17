// What each dashboard widget shows. Every chart has its table view («جدول»); amounts are whole Toman;
// figures refresh every minute and whenever another screen records something.

import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  Clock3,
  Landmark,
  PackageOpen,
  Repeat,
  TableProperties,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link } from 'react-router';
import type { Widget } from '#contracts/preferences.ts';
import type {
  AgingRow,
  BreakdownRow,
  CashFlow,
  DailyRow,
  Dashboard,
  MonthlyPnlRow,
} from '#contracts/reports.ts';
import { formatJalali, periodRange, todayIso } from '#iran/jalali.ts';
import { formatMoney } from '#iran/money.ts';
import {
  Amount,
  Badge,
  BarList,
  type Column,
  ColumnChart,
  cx,
  DataTable,
  fa,
  JDate,
  LineChart,
  Qty,
  SegmentedBar,
  Skeleton,
  Sparkline,
} from '#ui/index.ts';
import { useApi, useSettings } from '../lib/hooks.ts';
import { byOf, chartOf, ORDERED_BY, periodOf, subtitleOf, titleOf } from './layout.ts';

const whole = (rial: number) => Math.round(rial / 10) * 10;
const toman = (rial: number) => formatMoney(whole(rial));
const pct = (now: number, before: number) =>
  before === 0 ? null : Math.round(((now - before) / before) * 100);
const MINUTE = 60_000;

type Table<T> = { columns: Column<T>[]; rows: T[]; rowKey: (r: T, i: number) => string | number };

/** A widget's card: its name, period, the table-view switch for a chart, and (while arranging) its controls. */
export function Frame<T>({
  widget,
  controls,
  table,
  link,
  children,
  loading,
}: {
  widget: Widget;
  controls?: ReactNode;
  table?: Table<T>;
  link?: { to: string; label: string };
  children: ReactNode;
  loading?: boolean;
}) {
  const [asTable, setAsTable] = useState(false);
  const title = titleOf(widget);
  const subtitle = subtitleOf(widget);
  const headingId = `widget-${widget.id}`;
  return (
    <section
      aria-labelledby={headingId}
      className="flex h-full min-w-0 flex-col rounded-xl border border-line bg-surface p-4 shadow-card"
    >
      <header className="mb-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id={headingId} className="truncate text-[0.9375rem] font-semibold">
            {title}
          </h2>
          {subtitle && <p className="mt-0.5 text-xs text-ink-2">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {table && !controls && chartOf(widget) !== 'table' && (
            <button
              type="button"
              aria-pressed={asTable}
              onClick={() => setAsTable((v) => !v)}
              className={cx(
                'inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-xs text-ink-2 hover:bg-surface-2 pointer-coarse:min-h-10',
                asTable && 'bg-surface-2 text-ink',
              )}
            >
              <TableProperties className="size-3.5" aria-hidden />
              جدول
            </button>
          )}
          {controls}
        </div>
      </header>
      <div className="min-h-0 grow">
        {loading ? (
          <Skeleton className="h-40 w-full" />
        ) : table && (asTable || chartOf(widget) === 'table') ? (
          <div className="max-h-72 overflow-y-auto">
            <DataTable columns={table.columns} rows={table.rows} rowKey={table.rowKey} dense />
          </div>
        ) : (
          children
        )}
      </div>
      {link && (
        <Link
          to={link.to}
          className="mt-3 inline-flex min-h-8 items-center gap-1 self-start rounded-lg px-1 text-xs font-medium text-primary hover:underline pointer-coarse:min-h-10"
        >
          {link.label}
          <ChevronLeft className="size-3.5" aria-hidden />
        </Link>
      )}
    </section>
  );
}

const Nothing = ({ children = 'هنوز چیزی ثبت نشده' }: { children?: ReactNode }) => (
  <p className="py-8 text-center text-sm text-ink-3">{children}</p>
);

function useDashboard() {
  return useApi<Dashboard>('/dashboard', { date: todayIso() }, { refetchInterval: MINUTE });
}

function Delta({
  value,
  versus,
  upIsGood = true,
  format,
}: {
  value: number | null;
  versus: string;
  upIsGood?: boolean;
  format?: (v: number) => string;
}) {
  if (value === null) return <p className="mt-1 text-xs text-ink-3">{versus}: —</p>;
  const good = value === 0 ? null : value > 0 === upIsGood;
  return (
    <p className={cx('mt-1 text-xs', good === null ? 'text-ink-3' : good ? 'text-good-ink' : 'text-bad-ink')}>
      <bdi dir="ltr">
        {value > 0 ? '▲ ' : value < 0 ? '▼ ' : ''}
        {format ? format(Math.abs(value)) : fa(Math.abs(value))}
      </bdi>{' '}
      <span className="text-ink-3">{versus}</span>
    </p>
  );
}

export function WidgetView({ widget, controls }: { widget: Widget; controls?: ReactNode }) {
  const props = { widget, controls };
  switch (widget.type) {
    case 'today':
      return <Today {...props} />;
    case 'kpis':
      return <Kpis {...props} />;
    case 'balances':
      return <Balances {...props} />;
    case 'trend':
      return <Trend {...props} />;
    case 'breakdown':
      return <Breakdown {...props} />;
    case 'cashFlow':
      return <CashFlowWidget {...props} />;
    case 'pnl':
      return <Pnl {...props} />;
    case 'aging':
      return <Aging {...props} />;
    case 'lowStock':
      return <LowStock {...props} />;
    case 'cheques':
      return <Cheques {...props} />;
    case 'tasks':
      return <Tasks {...props} />;
  }
}

type Props = { widget: Widget; controls?: ReactNode };

function Today({ widget, controls }: Props) {
  const d = useDashboard().data;
  return (
    <Frame
      widget={widget}
      controls={controls}
      loading={!d}
      link={{ to: '/reports/daily', label: 'گزارش روزانه' }}
    >
      {d && (
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-4xl font-semibold tracking-tight sm:text-5xl">
              <Amount rial={whole(d.today.sales)} />{' '}
              <span className="text-base font-medium text-ink-3">تومان</span>
            </p>
            <Delta
              value={pct(d.today.sales, d.yesterday.sales)}
              versus="نسبت به دیروز"
              format={(v) => `${fa(v)}٪`}
            />
          </div>
          <Sparkline values={d.last30.slice(-12).map((x) => x.sales)} />
        </div>
      )}
    </Frame>
  );
}

function Kpis({ widget, controls }: Props) {
  const d = useDashboard().data;
  const item = (label: string, value: ReactNode, delta?: ReactNode) => (
    <div className="min-w-0 rounded-lg bg-surface-2/60 p-3">
      <p className="text-xs text-ink-2">{label}</p>
      <p className="mt-1 truncate text-xl font-semibold">{value}</p>
      {delta}
    </div>
  );
  return (
    <Frame widget={widget} controls={controls} loading={!d}>
      {d && (
        <div className="grid grid-cols-2 gap-2">
          {item(
            'تعداد رسید',
            fa(d.today.receipts),
            <Delta value={d.today.receipts - d.yesterday.receipts} versus="نسبت به دیروز" />,
          )}
          {item(
            'میانگین سبد خرید',
            <Amount rial={whole(d.today.avgBasket)} />,
            <Delta
              // With no receipt yesterday there was no average to compare with.
              value={d.yesterday.receipts ? d.today.avgBasket - d.yesterday.avgBasket : null}
              versus="نسبت به دیروز"
              format={(v) => formatMoney(whole(v), { label: false })}
            />,
          )}
          {item('سود ناخالص امروز', <Amount rial={whole(d.today.profit)} />)}
          {item(
            'مرجوعی امروز',
            <Amount rial={whole(d.today.returns)} />,
            <Delta
              value={d.today.returns - d.yesterday.returns}
              versus="نسبت به دیروز"
              upIsGood={false}
              format={(v) => formatMoney(whole(v), { label: false })}
            />,
          )}
        </div>
      )}
    </Frame>
  );
}

function Row({
  to,
  icon,
  label,
  children,
}: {
  to: string;
  icon?: ReactNode;
  label: ReactNode;
  children: ReactNode;
}) {
  return (
    <li>
      <Link
        to={to}
        className="-mx-2 flex min-h-10 items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2"
      >
        <span className="flex min-w-0 items-center gap-2 text-ink-2">
          {icon}
          <span className="truncate">{label}</span>
        </span>
        <span className="shrink-0 font-semibold">{children}</span>
      </Link>
    </li>
  );
}

function Balances({ widget, controls }: Props) {
  const d = useDashboard().data;
  return (
    <Frame widget={widget} controls={controls} loading={!d}>
      {d && (
        <ul className="flex flex-col">
          <Row
            to="/funds"
            icon={<Landmark className="size-4 text-ink-3" aria-hidden />}
            label="موجودی نقد و بانک"
          >
            <Amount rial={whole(d.cash)} />
          </Row>
          <Row to="/reports/aging?side=receivable" label="مطالبات از مشتریان">
            <Amount rial={whole(d.receivables)} />
          </Row>
          <Row to="/reports/aging?side=payable" label="بدهی به تأمین‌کنندگان">
            <Amount rial={whole(d.payables)} />
          </Row>
        </ul>
      )}
    </Frame>
  );
}

function Trend({ widget, controls }: Props) {
  const range = periodRange(periodOf(widget) ?? 'days30');
  const q = useApi<DailyRow[]>('/reports/daily', range, { refetchInterval: MINUTE });
  const rows = q.data ?? [];
  const chart = chartOf(widget);
  const table: Table<DailyRow> = {
    columns: [
      { key: 'd', header: 'تاریخ', cell: (r) => <JDate iso={r.date} /> },
      { key: 's', header: 'فروش خالص', align: 'end', cell: (r) => <Amount rial={whole(r.sales)} /> },
      { key: 'p', header: 'سود ناخالص', align: 'end', cell: (r) => <Amount rial={whole(r.profit)} /> },
    ],
    rows: [...rows].reverse(),
    rowKey: (r) => r.date,
  };
  const labels = rows.map((r) => formatJalali(r.date).slice(5));
  return (
    <Frame
      widget={widget}
      controls={controls}
      table={table}
      loading={!q.data}
      link={{ to: '/reports/daily', label: 'گزارش روزانه' }}
    >
      {rows.every((r) => !r.sales) ? (
        <Nothing>در این دوره فروشی نبوده</Nothing>
      ) : chart === 'column' ? (
        <ColumnChart
          data={rows.map((r, i) => ({ label: labels[i]!, value: Math.max(r.sales, 0) }))}
          valueLabel={(p) => (
            <>
              <div className="text-sm font-semibold">{toman(p.value)}</div>
              <div className="text-ink-2">{p.label}</div>
            </>
          )}
        />
      ) : (
        <LineChart
          labels={labels}
          area={chart === 'area'}
          series={
            chart === 'area'
              ? [{ name: 'فروش خالص', values: rows.map((r) => r.sales) }]
              : [
                  { name: 'فروش خالص', values: rows.map((r) => r.sales) },
                  { name: 'سود ناخالص', values: rows.map((r) => r.profit) },
                ]
          }
          valueLabel={toman}
        />
      )}
    </Frame>
  );
}

function Breakdown({ widget, controls }: Props) {
  const by = byOf(widget);
  const chart = chartOf(widget);
  const range = periodRange(periodOf(widget) ?? 'week');
  const q = useApi<BreakdownRow[]>(
    '/reports/breakdown',
    { ...range, by, limit: 20 },
    { refetchInterval: MINUTE },
  );
  const rows = q.data ?? [];
  const ordered = ORDERED_BY.includes(by);
  const total = rows.reduce((a, r) => a + r.amount, 0);
  const table: Table<BreakdownRow> = {
    columns: [
      { key: 'l', header: 'عنوان', cell: (r) => r.label },
      { key: 'a', header: 'مبلغ', align: 'end', cell: (r) => <Amount rial={whole(r.amount)} /> },
      {
        key: 's',
        header: 'سهم',
        align: 'end',
        cell: (r) => (total ? `${fa(Math.round((r.amount / total) * 1000) / 10)}٪` : '—'),
      },
    ],
    rows,
    rowKey: (r) => r.key,
  };
  const reportLink =
    by === 'supplier' || by === 'purchaseProduct'
      ? `/reports/purchases?by=${by}&from=${range.from}&to=${range.to}`
      : by === 'expense'
        ? `/reports/expenses?from=${range.from}&to=${range.to}`
        : `/reports/sales?by=${by}&from=${range.from}&to=${range.to}`;
  return (
    <Frame
      widget={widget}
      controls={controls}
      table={table}
      loading={!q.data}
      link={{ to: reportLink, label: 'گزارش کامل' }}
    >
      {!rows.some((r) => r.amount > 0) ? (
        <Nothing>در این دوره چیزی نبوده</Nothing>
      ) : chart === 'share' ? (
        <SegmentedBar
          values
          parts={rows.map((r) => ({ key: r.key, label: r.label, value: r.amount }))}
          format={toman}
        />
      ) : chart === 'column' ? (
        <ColumnChart
          data={(ordered ? rows : rows.slice(0, 8)).map((r) => ({
            label: ordered ? r.label.replace(/^ساعت /, '') : r.label,
            value: Math.max(r.amount, 0),
          }))}
          valueLabel={(p) => (
            <>
              <div className="text-sm font-semibold">{toman(p.value)}</div>
              <div className="text-ink-2">{by === 'hour' ? `ساعت ${p.label}` : p.label}</div>
            </>
          )}
        />
      ) : (
        <BarList
          rows={rows.slice(0, 8).map((r) => ({ key: r.key, label: r.label, value: Math.max(r.amount, 0) }))}
          value={(v) => <Amount rial={whole(v)} />}
        />
      )}
    </Frame>
  );
}

function CashFlowWidget({ widget, controls }: Props) {
  const range = periodRange(periodOf(widget) ?? 'year');
  const q = useApi<CashFlow>('/reports/cash-flow', range, { refetchInterval: MINUTE });
  const f = q.data;
  const months = f?.months ?? [];
  const table: Table<CashFlow['months'][number]> = {
    columns: [
      { key: 'm', header: 'ماه', cell: (m) => m.label },
      { key: 'i', header: 'ورود', align: 'end', cell: (m) => <Amount rial={whole(m.inflow)} /> },
      { key: 'o', header: 'خروج', align: 'end', cell: (m) => <Amount rial={whole(m.outflow)} /> },
    ],
    rows: months,
    rowKey: (m) => m.month,
  };
  return (
    <Frame
      widget={widget}
      controls={controls}
      table={table}
      loading={!f}
      link={{ to: `/reports/cash-flow?from=${range.from}&to=${range.to}`, label: 'گزارش کامل' }}
    >
      {f && months.length > 1 ? (
        <LineChart
          labels={months.map((m) => m.label)}
          series={[
            { name: 'ورود', values: months.map((m) => m.inflow) },
            { name: 'خروج', values: months.map((m) => m.outflow) },
          ]}
          valueLabel={toman}
        />
      ) : (
        f && (
          <dl className="grid grid-cols-3 gap-2 text-center">
            {[
              ['ورود', months[0]?.inflow ?? 0],
              ['خروج', months[0]?.outflow ?? 0],
              ['مانده', f.closing],
            ].map(([label, value]) => (
              <div key={label as string} className="rounded-lg bg-surface-2/60 p-3">
                <dt className="text-xs text-ink-2">{label}</dt>
                <dd className="mt-1 font-semibold">
                  <Amount rial={whole(value as number)} />
                </dd>
              </div>
            ))}
          </dl>
        )
      )}
    </Frame>
  );
}

function Pnl({ widget, controls }: Props) {
  const range = periodRange(periodOf(widget) ?? 'year');
  const q = useApi<MonthlyPnlRow[]>('/reports/pnl-monthly', range, { refetchInterval: MINUTE });
  const rows = q.data ?? [];
  const table: Table<MonthlyPnlRow> = {
    columns: [
      { key: 'm', header: 'ماه', cell: (r) => r.label },
      { key: 'r', header: 'درآمد', align: 'end', cell: (r) => <Amount rial={whole(r.revenue)} /> },
      { key: 'e', header: 'هزینه', align: 'end', cell: (r) => <Amount rial={whole(r.expenses)} /> },
      { key: 'n', header: 'سود خالص', align: 'end', cell: (r) => <Amount rial={whole(r.netProfit)} /> },
    ],
    rows,
    rowKey: (r) => r.month,
  };
  return (
    <Frame
      widget={widget}
      controls={controls}
      table={table}
      loading={!q.data}
      link={{ to: `/reports/pnl?from=${range.from}&to=${range.to}`, label: 'گزارش کامل' }}
    >
      {rows.every((r) => !r.revenue && !r.expenses) ? (
        <Nothing>هنوز سندی ثبت نشده</Nothing>
      ) : (
        <LineChart
          labels={rows.map((r) => r.label)}
          series={[
            { name: 'درآمد', values: rows.map((r) => r.revenue) },
            { name: 'هزینه‌ها', values: rows.map((r) => r.expenses) },
            { name: 'سود خالص', values: rows.map((r) => r.netProfit) },
          ]}
          valueLabel={toman}
        />
      )}
    </Frame>
  );
}

const BUCKETS = ['تا ۳۰ روز', '۳۱ تا ۶۰ روز', '۶۱ تا ۹۰ روز', 'بیش از ۹۰ روز'];

function Aging({ widget, controls }: Props) {
  const side = widget.side ?? 'receivable';
  const chart = chartOf(widget);
  const q = useApi<AgingRow[]>('/reports/aging', { side }, { refetchInterval: MINUTE });
  const rows = q.data ?? [];
  const buckets = BUCKETS.map((label, i) => ({
    key: i,
    label,
    value: rows.reduce((a, r) => a + r.buckets[i]!, 0),
  }));
  const table: Table<AgingRow> = {
    columns: [
      { key: 'n', header: side === 'receivable' ? 'مشتری' : 'تأمین‌کننده', cell: (r) => r.name },
      { key: 't', header: 'جمع', align: 'end', cell: (r) => <Amount rial={whole(r.total)} /> },
      { key: 'o', header: 'بیش از ۹۰ روز', align: 'end', cell: (r) => <Amount rial={whole(r.buckets[3])} /> },
    ],
    rows,
    rowKey: (r) => r.partyId,
  };
  return (
    <Frame
      widget={widget}
      controls={controls}
      table={table}
      loading={!q.data}
      link={{ to: `/reports/aging?side=${side}`, label: 'گزارش کامل' }}
    >
      {!rows.length ? (
        <Nothing>{side === 'receivable' ? 'هیچ مشتری بدهکار نیست' : 'به هیچ تأمین‌کننده‌ای بدهی نیست'}</Nothing>
      ) : chart === 'bars' ? (
        <BarList
          rows={rows.slice(0, 8).map((r) => ({ key: r.partyId, label: r.name, value: r.total }))}
          value={(v) => <Amount rial={whole(v)} />}
        />
      ) : (
        <SegmentedBar values parts={buckets} format={toman} />
      )}
    </Frame>
  );
}

function LowStock({ widget, controls }: Props) {
  const d = useDashboard().data;
  return (
    <Frame widget={widget} controls={controls} loading={!d} link={{ to: '/stock', label: 'موجودی کالا' }}>
      {d &&
        (d.lowStock.length ? (
          <ul className="flex flex-col">
            {d.lowStock.map((p) => (
              <Row
                key={p.productId}
                to={`/products/${p.productId}`}
                icon={<AlertTriangle className="size-4 shrink-0 text-warn" aria-hidden />}
                label={p.name}
              >
                <span className="text-xs font-normal text-ink-2">
                  <Qty milli={p.qty} unit={p.unitName} /> از {fa(p.minStock / 1000)}
                </span>
              </Row>
            ))}
          </ul>
        ) : (
          <p className="flex items-center justify-center gap-2 py-8 text-sm text-ink-2">
            <CheckCircle2 className="size-4 text-good" aria-hidden />
            موجودی همه کالاها کافی است
          </p>
        ))}
    </Frame>
  );
}

function Cheques({ widget, controls }: Props) {
  const d = useDashboard().data;
  return (
    <Frame widget={widget} controls={controls} loading={!d} link={{ to: '/cheques', label: 'همه چک‌ها' }}>
      {d &&
        (d.chequesDue.length ? (
          <ul className="flex flex-col">
            {d.chequesDue.map((c) => (
              <Row
                key={c.id}
                to="/cheques"
                label={
                  <>
                    <Badge tone={c.direction === 'received' ? 'info' : 'warn'}>
                      {c.direction === 'received' ? 'دریافتی' : 'پرداختی'}
                    </Badge>{' '}
                    {c.partyName}
                    <span className="block text-xs text-ink-3">
                      سررسید <JDate iso={c.dueDate} />
                    </span>
                  </>
                }
              >
                <Amount rial={whole(c.amount)} />
              </Row>
            ))}
          </ul>
        ) : (
          <Nothing>چکی در روزهای آینده سررسید نمی‌شود</Nothing>
        ))}
    </Frame>
  );
}

function Tasks({ widget, controls }: Props) {
  const d = useDashboard().data;
  const features = useSettings()?.features;
  return (
    <Frame widget={widget} controls={controls} loading={!d}>
      {d && (
        <ul className="flex flex-col">
          <Row to="/shifts" icon={<Clock3 className="size-4 text-ink-3" aria-hidden />} label="شیفت‌های باز">
            {fa(d.openShifts)}
          </Row>
          {features?.visitors !== false && (
            <Row
              to="/orders"
              icon={<PackageOpen className="size-4 text-ink-3" aria-hidden />}
              label="سفارش‌های در انتظار تأیید"
            >
              {fa(d.pendingOrders)}
            </Row>
          )}
          {features?.cheques !== false && (
            <Row
              to="/cheques"
              icon={<AlertTriangle className="size-4 text-ink-3" aria-hidden />}
              label="چک‌های نزدیک سررسید"
            >
              {fa(d.chequesDue.length)}
            </Row>
          )}
          <Row
            to="/recurring-expenses"
            icon={<Repeat className="size-4 text-ink-3" aria-hidden />}
            label="هزینه‌های تکراری سررسیده"
          >
            {fa(d.expensesDue)}
          </Row>
        </ul>
      )}
    </Frame>
  );
}
