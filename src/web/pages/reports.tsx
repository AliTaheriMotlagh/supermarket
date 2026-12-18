// Reports: the page that lists them all, sales and purchases broken down by any dimension, the store
// day by day, VAT return figures, stock value and stock that does not sell. Figures are net of VAT
// with returns subtracted; profit is net sales minus moving-average cost.

import { Bookmark, ChevronLeft, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  BREAKDOWNS,
  type BreakdownBy,
  type BreakdownRow,
  type DailyRow,
  type DeadStockRow,
  type ValuationRow,
} from '#contracts/reports.ts';
import { formatJalali, isoToJalali, jalaliMonthBounds, todayIso } from '#iran/jalali.ts';
import { formatMoney } from '#iran/money.ts';
import { searchKey } from '#iran/text.ts';
import {
  Amount,
  Badge,
  BarList,
  Button,
  Card,
  ChartCard,
  type Column,
  ColumnChart,
  DataTable,
  EmptyState,
  fa,
  IconButton,
  JDate,
  LineChart,
  PageHeader,
  Qty,
  SearchBox,
  SegmentedBar,
  Select,
  StatTile,
} from '#ui/index.ts';
import { ExportButton } from '../components/export.tsx';
import { WarehouseSelect } from '../components/pickers.tsx';
import { ColumnChooser, type Range, ReportPage, share, useChoice, useRange } from '../components/report.tsx';
import { useApi } from '../lib/hooks.ts';
import { useReportPrefs, useShownColumns } from '../lib/report-prefs.ts';
import { REPORT_GROUPS } from '../lib/reports.ts';
import { useSession } from '../lib/session.tsx';

/** Whole Toman for summaries: the Rial remainder of VAT shares matters only on documents. */
const whole = (rial: number) => Math.round(rial / 10) * 10;
const toman = (rial: number) => formatMoney(whole(rial));

export function ReportsHubPage() {
  const { can } = useSession();
  const [q, setQ] = useState('');
  const key = searchKey(q);
  const groups = REPORT_GROUPS.map((g) => ({
    ...g,
    reports: g.reports.filter(
      (r) =>
        can(r.perm) &&
        (!key || searchKey([r.title, r.description, ...(r.keywords ?? []), g.title].join(' ')).includes(key)),
    ),
  })).filter((g) => g.reports.length);
  const mine = useReportPrefs();
  const saved = mine.saved.filter((r) => !key || searchKey(r.title).includes(key));
  return (
    <>
      <PageHeader
        title="گزارش‌ها"
        subtitle="همه گزارش‌های فروش، خرید، اشخاص، مالی و انبار"
        actions={
          <SearchBox className="w-full sm:w-64" value={q} onChange={setQ} placeholder="جستجوی گزارش…" />
        }
      />
      {groups.length === 0 && saved.length === 0 && <EmptyState title="گزارشی با این نام پیدا نشد" />}
      <div className="flex flex-col gap-6">
        {saved.length > 0 && (
          <section aria-labelledby="reports-mine">
            <h2 id="reports-mine" className="mb-2 text-sm font-semibold text-ink-2">
              گزارش‌های من
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {saved.map((r) => (
                <li
                  key={r.id}
                  className="flex items-center gap-2 rounded-xl border border-primary/30 bg-surface p-2 ps-4 shadow-card"
                >
                  <Bookmark className="size-4 shrink-0 text-primary" aria-hidden />
                  <Link to={r.url} className="min-w-0 grow truncate py-2 font-semibold hover:text-primary">
                    {r.title}
                  </Link>
                  <IconButton
                    label={`برداشتن «${r.title}» از گزارش‌های من`}
                    onClick={() =>
                      void mine.save(
                        { saved: mine.saved.filter((x) => x.id !== r.id) },
                        'از «گزارش‌های من» برداشته شد',
                      )
                    }
                  >
                    <X className="size-4" />
                  </IconButton>
                </li>
              ))}
            </ul>
          </section>
        )}
        {groups.map((g) => (
          <section key={g.title} aria-labelledby={`reports-${g.title}`}>
            <h2 id={`reports-${g.title}`} className="mb-2 text-sm font-semibold text-ink-2">
              {g.title}
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {g.reports.map((r) => (
                <li key={r.to}>
                  <Link
                    to={r.to}
                    className="group flex h-full items-start gap-3 rounded-xl border border-line bg-surface p-4 shadow-card transition-[border-color,box-shadow] hover:border-primary/40 hover:shadow-md"
                  >
                    <span className="min-w-0 grow">
                      <span className="block font-semibold group-hover:text-primary">{r.title}</span>
                      <span className="mt-1 block text-sm leading-6 text-ink-2">{r.description}</span>
                    </span>
                    <ChevronLeft
                      className="mt-0.5 size-4 shrink-0 text-ink-3 group-hover:text-primary"
                      aria-hidden
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

// ── Breakdowns ─────────────────────────────────────────────────────────────────────────

const SALES_BY = [
  'product',
  'category',
  'brand',
  'customer',
  'cashier',
  'register',
  'payment',
  'hour',
  'weekday',
] as const;
const PURCHASES_BY = ['supplier', 'purchaseProduct'] as const;
/** Where a row of a breakdown leads, if anywhere. */
const LINK: Partial<Record<BreakdownBy, (key: string) => string | null>> = {
  product: (k) => `/products/${k}`,
  purchaseProduct: (k) => `/products/${k}`,
  customer: (k) => (k === '0' ? null : `/parties/${k}`),
  supplier: (k) => `/parties/${k}`,
  expense: (k) => `/ledger?accountId=${k}`,
};
/** Dimensions with a natural order (hours, weekdays) chart as columns in that order. */
const ORDERED: BreakdownBy[] = ['hour', 'weekday'];

export function SalesReportsPage() {
  return <BreakdownPage title="تحلیل فروش" dims={SALES_BY} file="فروش" measure="فروش خالص" />;
}

export function PurchasesReportPage() {
  return <BreakdownPage title="تحلیل خرید" dims={PURCHASES_BY} file="خرید" measure="خرید خالص" />;
}

function BreakdownPage({
  title,
  dims,
  file,
  measure,
}: {
  title: string;
  dims: readonly BreakdownBy[];
  file: string;
  measure: string;
}) {
  const [range, setRange] = useRange();
  const [by, setBy] = useChoice<BreakdownBy>('by', dims, dims[0]!);
  const [limit, setLimit] = useState(50);
  const data = useApi<BreakdownRow[]>('/reports/breakdown', { ...range, by, limit });
  const rows = data.data ?? [];
  const total = rows.reduce((a, r) => a + r.amount, 0);
  const profit = rows.reduce((a, r) => a + (r.profit ?? 0), 0);
  const hasProfit = rows.some((r) => r.profit !== null);
  const hasQty = rows.some((r) => r.qty !== null);
  const label = BREAKDOWNS[by].replace(/ \(.*\)$/, '');
  const link = LINK[by];
  // Payments are what customers paid, VAT included; everything else is net of VAT.
  const amountName = by === 'payment' ? 'مبلغ با مالیات' : measure;
  const columns: Column<BreakdownRow>[] = [
    {
      key: 'i',
      header: '#',
      mobile: 'hide',
      cell: (_, i) => <span className="num text-ink-3">{fa(i + 1)}</span>,
    },
    {
      key: 'l',
      header: label,
      cell: (r) => {
        const to = link?.(r.key);
        return to ? (
          <Link className="hover:text-primary" to={to}>
            {r.label}
          </Link>
        ) : (
          r.label
        );
      },
      footer: 'جمع',
    },
    ...(hasQty
      ? [
          {
            key: 'q',
            header: 'مقدار',
            align: 'end' as const,
            cell: (r: BreakdownRow) => <Qty milli={r.qty ?? 0} />,
          },
        ]
      : []),
    {
      key: 'c',
      header: by === 'supplier' || by === 'purchaseProduct' ? 'تعداد فاکتور' : 'تعداد رسید',
      align: 'end',
      mobile: 'hide',
      cell: (r) => <span className="num">{fa(r.count)}</span>,
    },
    {
      key: 'a',
      header: amountName,
      align: 'end',
      cell: (r) => <Amount whole rial={r.amount} />,
      footer: <Amount whole rial={total} />,
    },
    ...(hasProfit
      ? [
          {
            key: 'p',
            header: 'سود ناخالص',
            align: 'end' as const,
            cell: (r: BreakdownRow) => <Amount whole rial={r.profit ?? 0} />,
            footer: <Amount whole rial={profit} />,
          },
          {
            key: 'm',
            header: 'حاشیه سود',
            align: 'end' as const,
            cell: (r: BreakdownRow) =>
              (r.profit ?? 0) < 0 ? (
                <Badge tone="bad">زیان</Badge>
              ) : (
                <span className="num">{share(r.profit ?? 0, r.amount)}</span>
              ),
            footer: share(profit, total),
          },
        ]
      : []),
    {
      key: 's',
      header: 'سهم',
      align: 'end',
      cell: (r) => <span className="num text-ink-2">{share(r.amount, total)}</span>,
    },
  ];
  const ordered = ORDERED.includes(by);
  const choose = useShownColumns('breakdown', columns);
  return (
    <ReportPage
      title={title}
      subtitle="مبالغ بدون مالیات بر ارزش افزوده و پس از کسر مرجوعی"
      range={range}
      onRange={setRange}
      filters={
        <>
          <Select
            className="w-auto"
            aria-label="بر حسب"
            value={by}
            onChange={(e) => setBy(e.target.value as BreakdownBy)}
          >
            {dims.map((d) => (
              <option key={d} value={d}>
                بر حسب {BREAKDOWNS[d].replace(/ \(.*\)$/, '')}
              </option>
            ))}
          </Select>
          {!ordered && by !== 'payment' && (
            <Select
              className="w-auto"
              aria-label="تعداد ردیف"
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
            >
              {[20, 50, 200, 1000].map((n) => (
                <option key={n} value={n}>
                  {fa(n)} ردیف اول
                </option>
              ))}
            </Select>
          )}
          <span className="grow" />
          <ColumnChooser columns={columns} locked="l" hidden={choose.hidden} onChange={choose.setHidden} />
          <ExportButton<BreakdownRow>
            name={`${file} بر حسب ${label}`}
            rows={rows}
            columns={[
              { key: 'label', header: label, value: (r) => r.label },
              ...(hasQty
                ? [{ key: 'qty', header: 'مقدار', kind: 'qty' as const, value: (r: BreakdownRow) => r.qty }]
                : []),
              { key: 'count', header: 'تعداد', kind: 'number', value: (r) => r.count },
              { key: 'amount', header: amountName, kind: 'money', value: (r) => r.amount },
              ...(hasProfit
                ? [
                    {
                      key: 'profit',
                      header: 'سود ناخالص',
                      kind: 'money' as const,
                      value: (r: BreakdownRow) => r.profit,
                    },
                    {
                      key: 'margin',
                      header: 'حاشیه سود ٪',
                      kind: 'percent' as const,
                      value: (r: BreakdownRow) =>
                        r.amount ? Math.round(((r.profit ?? 0) / r.amount) * 1000) / 10 : null,
                    },
                  ]
                : []),
            ]}
          />
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        <StatTile label={amountName} value={<Amount whole rial={total} />} />
        {hasProfit && <StatTile label="سود ناخالص" value={<Amount whole rial={profit} />} />}
        {hasProfit && <StatTile label="حاشیه سود" value={share(profit, total)} />}
      </div>
      {rows.length > 0 && (
        <ChartCard
          title={`${amountName} بر حسب ${label}`}
          subtitle={
            ordered
              ? 'تومان'
              : by === 'payment'
                ? 'سهم هر روش از کل'
                : `${fa(Math.min(rows.length, 10))} ردیف اول، تومان`
          }
          table={{ columns, rows, rowKey: (r) => r.key }}
        >
          {ordered ? (
            <ColumnChart
              data={rows.map((r) => ({ label: r.label.replace(/^ساعت /, ''), value: Math.max(r.amount, 0) }))}
              valueLabel={(p) => (
                <>
                  <div className="text-sm font-semibold">{toman(p.value)}</div>
                  <div className="text-ink-2">{by === 'hour' ? `ساعت ${p.label}` : p.label}</div>
                </>
              )}
            />
          ) : by === 'payment' ? (
            <SegmentedBar
              parts={rows.map((r) => ({ key: r.key, label: r.label, value: r.amount }))}
              format={toman}
            />
          ) : (
            <BarList
              rows={rows
                .slice(0, 10)
                .map((r) => ({ key: r.key, label: r.label, value: Math.max(r.amount, 0) }))}
              value={(v) => <Amount whole rial={v} />}
            />
          )}
        </ChartCard>
      )}
      <Card padded={false}>
        <DataTable
          columns={choose.shown}
          rows={rows}
          rowKey={(r) => r.key}
          loading={data.isFetching}
          dense
          empty="در این دوره چیزی ثبت نشده"
        />
      </Card>
    </ReportPage>
  );
}

// ── Day by day ─────────────────────────────────────────────────────────────────────────

export function DailyReportPage() {
  const [range, setRange] = useRange();
  const data = useApi<DailyRow[]>('/reports/daily', range);
  const rows = data.data ?? [];
  const sum = (f: (r: DailyRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  const money = (f: (r: DailyRow) => number, header: string, key: string): Column<DailyRow> => ({
    key,
    header,
    align: 'end',
    cell: (r) => (f(r) ? <Amount whole rial={f(r)} /> : <span className="text-ink-3">—</span>),
    footer: <Amount whole rial={sum(f)} />,
  });
  const columns: Column<DailyRow>[] = [
    { key: 'd', header: 'تاریخ', cell: (r) => <JDate iso={r.date} />, footer: 'جمع' },
    {
      key: 'n',
      header: 'رسید',
      align: 'end',
      cell: (r) => <span className="num">{fa(r.receipts)}</span>,
      footer: <span className="num">{fa(sum((r) => r.receipts))}</span>,
    },
    money((r) => r.sales, 'فروش خالص', 's'),
    money((r) => r.profit, 'سود ناخالص', 'p'),
    money((r) => r.returns, 'مرجوعی', 'r'),
    money((r) => r.purchases, 'خرید', 'b'),
    money((r) => r.expenses, 'هزینه', 'e'),
  ];
  // Newest first in the table; the chart runs oldest (right) to newest (left).
  const newest = [...rows].reverse();
  return (
    <ReportPage
      title="گزارش روزانه"
      subtitle="هر روز: فروش و سود (بدون مالیات، پس از مرجوعی)، مرجوعی، خرید و هزینه‌های ثبت‌شده"
      range={range}
      onRange={setRange}
      filters={
        <>
          <span className="grow" />
          <ExportButton<DailyRow>
            name="گزارش روزانه"
            rows={rows}
            columns={[
              { key: 'date', header: 'تاریخ', kind: 'date', value: (r) => r.date },
              { key: 'receipts', header: 'تعداد رسید', kind: 'number', value: (r) => r.receipts },
              { key: 'sales', header: 'فروش خالص', kind: 'money', value: (r) => r.sales },
              { key: 'profit', header: 'سود ناخالص', kind: 'money', value: (r) => r.profit },
              { key: 'returns', header: 'مرجوعی', kind: 'money', value: (r) => r.returns },
              { key: 'purchases', header: 'خرید', kind: 'money', value: (r) => r.purchases },
              { key: 'expenses', header: 'هزینه', kind: 'money', value: (r) => r.expenses },
            ]}
          />
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatTile label="فروش خالص" value={<Amount whole rial={sum((r) => r.sales)} />} />
        <StatTile label="سود ناخالص" value={<Amount whole rial={sum((r) => r.profit)} />} />
        <StatTile label="خرید" value={<Amount whole rial={sum((r) => r.purchases)} />} />
        <StatTile label="هزینه‌ها" value={<Amount whole rial={sum((r) => r.expenses)} />} />
      </div>
      {rows.length > 1 && (
        <ChartCard
          title="فروش و سود روزانه"
          subtitle="تومان"
          table={{ columns, rows: newest, rowKey: (r) => r.date }}
        >
          <LineChart
            labels={rows.map((r) => formatJalali(r.date).slice(5))}
            series={[
              { name: 'فروش خالص', values: rows.map((r) => r.sales) },
              { name: 'سود ناخالص', values: rows.map((r) => r.profit) },
            ]}
            valueLabel={toman}
          />
        </ChartCard>
      )}
      <Card padded={false}>
        <DataTable columns={columns} rows={newest} rowKey={(r) => r.date} loading={data.isFetching} dense />
      </Card>
    </ReportPage>
  );
}

// ── VAT ────────────────────────────────────────────────────────────────────────────────

type Vat = {
  from: string;
  to: string;
  salesBase: number;
  salesVat: number;
  purchasesBase: number;
  purchasesVat: number;
  payable: number;
};

/** Quarter (فصل) bounds of the current Jalali year: the VAT return period. */
function quarter(offset = 0): Range {
  const t = isoToJalali(todayIso());
  let q = Math.floor((t.jm - 1) / 3) + offset;
  let jy = t.jy;
  while (q < 0) {
    q += 4;
    jy -= 1;
  }
  return { from: jalaliMonthBounds(jy, q * 3 + 1).start, to: jalaliMonthBounds(jy, q * 3 + 3).end };
}

export function VatReportPage() {
  const [range, setRange] = useRange('season');
  const v = useApi<Vat>('/reports/vat', range).data;
  return (
    <ReportPage
      title="گزارش مالیات بر ارزش افزوده"
      subtitle="مبنای اظهارنامه فصلی: مالیات فروش منهای اعتبار مالیاتی خرید"
      range={range}
      onRange={setRange}
      filters={
        <>
          <Button size="sm" variant="soft" onClick={() => setRange(quarter())}>
            کل فصل جاری
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setRange(quarter(-1))}>
            فصل قبل
          </Button>
        </>
      }
    >
      {v && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Card title="فروش">
            <VatLine label="مبلغ فروش بدون مالیات" rial={v.salesBase} />
            <VatLine label="مالیات و عوارض فروش" rial={v.salesVat} strong />
          </Card>
          <Card title="خرید">
            <VatLine label="مبلغ خرید بدون مالیات" rial={v.purchasesBase} />
            <VatLine label="اعتبار مالیاتی خرید" rial={v.purchasesVat} strong />
          </Card>
          <Card title={v.payable >= 0 ? 'مالیات قابل پرداخت' : 'اعتبار مالیاتی قابل انتقال'}>
            <div className="py-3 text-2xl font-bold xl:text-3xl">
              <Amount rial={Math.abs(v.payable)} label />
            </div>
            <p className="text-xs text-ink-3">
              از <JDate iso={v.from} long /> تا <JDate iso={v.to} long />
            </p>
          </Card>
        </div>
      )}
      <p className="text-xs leading-6 text-ink-3">
        نرخ مالیات هر کالا در تعریف کالا و نرخ پیش‌فرض در تنظیمات تعیین می‌شود. فقط خرید از فروشنده‌ای که فاکتور
        رسمی می‌دهد اعتبار مالیاتی دارد؛ پیش از اظهار با سامانه مؤدیان تطبیق دهید.
      </p>
    </ReportPage>
  );
}

function VatLine({ label, rial, strong }: { label: string; rial: number; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line py-2 last:border-0">
      <span className="text-sm text-ink-2">{label}</span>
      <span className={strong ? 'font-bold' : ''}>
        <Amount rial={rial} />
      </span>
    </div>
  );
}

// ── Stock ──────────────────────────────────────────────────────────────────────────────

export function ValuationPage() {
  const [warehouseId, setWarehouseId] = useState<number | null>(null);
  const [all, setAll] = useState(true);
  const data = useApi<ValuationRow[]>('/reports/valuation', { warehouseId: all ? undefined : warehouseId });
  const rows = data.data ?? [];
  const total = rows.reduce((a, r) => a + r.value, 0);
  return (
    <ReportPage
      title="ارزش موجودی کالا"
      subtitle="به بهای میانگین موزون، بر حسب گروه کالا"
      filters={
        <>
          <Select
            className="w-auto"
            aria-label="انبار"
            value={all ? 'all' : 'one'}
            onChange={(e) => setAll(e.target.value === 'all')}
          >
            <option value="all">همه انبارها</option>
            <option value="one">یک انبار</option>
          </Select>
          {!all && (
            <div className="w-56">
              <WarehouseSelect value={warehouseId} onChange={setWarehouseId} />
            </div>
          )}
          <span className="grow" />
          <ExportButton<ValuationRow>
            name="ارزش موجودی"
            rows={rows}
            columns={[
              { key: 'category', header: 'گروه', value: (r) => r.categoryName },
              { key: 'products', header: 'تعداد کالا', kind: 'number', value: (r) => r.products },
              { key: 'qty', header: 'مقدار', kind: 'qty', value: (r) => r.qty },
              { key: 'value', header: 'ارزش', kind: 'money', value: (r) => r.value },
            ]}
          />
        </>
      }
    >
      <StatTile label="ارزش کل موجودی" value={<Amount whole rial={total} />} />
      <Card padded={false}>
        <DataTable
          rows={rows}
          rowKey={(r) => r.categoryName}
          loading={data.isFetching}
          columns={[
            { key: 'c', header: 'گروه کالا', cell: (r) => r.categoryName, footer: 'جمع' },
            {
              key: 'p',
              header: 'تعداد کالا',
              align: 'end',
              cell: (r) => <span className="num">{fa(r.products)}</span>,
            },
            { key: 'q', header: 'مقدار', align: 'end', cell: (r) => <Qty milli={r.qty} /> },
            {
              key: 's',
              header: 'سهم',
              align: 'end',
              cell: (r) => <span className="num text-ink-2">{share(r.value, total)}</span>,
            },
            {
              key: 'v',
              header: 'ارزش',
              align: 'end',
              cell: (r) => <Amount whole rial={r.value} />,
              footer: <Amount whole rial={total} label />,
            },
          ]}
        />
      </Card>
    </ReportPage>
  );
}

const DEAD_DAYS = ['30', '60', '90', '180', '365'] as const;

export function DeadStockPage() {
  const [days, setDays] = useChoice('days', DEAD_DAYS, '60');
  const data = useApi<DeadStockRow[]>('/reports/dead-stock', { days });
  const rows = data.data ?? [];
  const value = rows.reduce((a, r) => a + r.value, 0);
  return (
    <ReportPage
      title="کالاهای راکد"
      subtitle="کالاهای دارای موجودی که در این مدت فروش نرفته‌اند؛ سرمایه‌ای که در انبار خوابیده"
      filters={
        <>
          <Select
            className="w-auto"
            aria-label="مدت بدون فروش"
            value={days}
            onChange={(e) => setDays(e.target.value as (typeof DEAD_DAYS)[number])}
          >
            {DEAD_DAYS.map((d) => (
              <option key={d} value={d}>
                بدون فروش در {fa(d)} روز اخیر
              </option>
            ))}
          </Select>
          <span className="grow" />
          <ExportButton<DeadStockRow>
            name="کالاهای راکد"
            rows={rows}
            columns={[
              { key: 'code', header: 'کد کالا', value: (r) => r.code },
              { key: 'name', header: 'نام کالا', value: (r) => r.name },
              { key: 'qty', header: 'موجودی', kind: 'qty', value: (r) => r.qty },
              { key: 'unit', header: 'واحد', value: (r) => r.unitName },
              { key: 'value', header: 'ارزش', kind: 'money', value: (r) => r.value },
              { key: 'last', header: 'آخرین فروش', kind: 'date', value: (r) => r.lastSale },
            ]}
          />
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <StatTile label="تعداد کالا" value={fa(rows.length)} />
        <StatTile label="ارزش موجودی راکد" value={<Amount whole rial={value} />} />
      </div>
      <Card padded={false}>
        <DataTable
          rows={rows}
          rowKey={(r) => r.productId}
          loading={data.isFetching}
          dense
          empty="کالای راکدی نیست"
          columns={[
            {
              key: 'n',
              header: 'کالا',
              cell: (r) => (
                <Link className="hover:text-primary" to={`/products/${r.productId}`}>
                  <span className="num text-ink-3">{fa(r.code)}</span> {r.name}
                </Link>
              ),
              footer: 'جمع',
            },
            {
              key: 'q',
              header: 'موجودی',
              align: 'end',
              cell: (r) => <Qty milli={r.qty} unit={r.unitName} />,
            },
            {
              key: 'v',
              header: 'ارزش',
              align: 'end',
              cell: (r) => <Amount whole rial={r.value} />,
              footer: <Amount whole rial={value} />,
            },
            {
              key: 'l',
              header: 'آخرین فروش',
              cell: (r) => (r.lastSale ? <JDate iso={r.lastSale} /> : <Badge tone="warn">هرگز</Badge>),
            },
          ]}
        />
      </Card>
    </ReportPage>
  );
}
