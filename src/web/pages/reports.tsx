// Management reports: sales by product, day, category, cashier and hour; VAT return figures; stock value.
// Net figures exclude VAT and subtract returns; profit is net sales minus moving-average cost.

import { useState } from 'react';
import { Link } from 'react-router';
import type { GroupSalesRow, ProductSalesRow, ValuationRow } from '#contracts/reports.ts';
import { formatJalali, isoToJalali, jalaliMonthBounds, todayIso } from '#iran/jalali.ts';
import { formatMoney } from '#iran/money.ts';
import {
  Amount,
  AreaChart,
  Badge,
  Card,
  ChartCard,
  type Column,
  ColumnChart,
  DataTable,
  DateRange,
  fa,
  JDate,
  PageHeader,
  Qty,
  Select,
  Tabs,
} from '#ui/index.ts';
import { ExportButton, Toolbar } from '../components/page.tsx';
import { WarehouseSelect } from '../components/pickers.tsx';
import { toman } from '../lib/csv.ts';
import { useApi } from '../lib/hooks.ts';
import { useCategoryOptions } from './catalog.tsx';

type Range = { from: string | null; to: string | null };
const thisMonth = (): Range => {
  const t = isoToJalali(todayIso());
  return { from: jalaliMonthBounds(t.jy, t.jm).start, to: todayIso() };
};
const margin = (profit: number, sales: number) =>
  sales ? `${fa(Math.round((profit / sales) * 1000) / 10)}٪` : '—';

type Tab = 'products' | 'day' | 'category' | 'cashier' | 'hour';

export function SalesReportsPage() {
  const [tab, setTab] = useState<Tab>('products');
  const [range, setRange] = useState<Range>(thisMonth);
  return (
    <>
      <PageHeader
        title="گزارش فروش"
        subtitle="مبالغ بدون مالیات بر ارزش افزوده و پس از کسر مرجوعی؛ سود بر پایه میانگین موزون بهای تمام‌شده"
      />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'products', label: 'کالاها' },
          { value: 'day', label: 'روزانه' },
          { value: 'category', label: 'گروه کالا' },
          { value: 'cashier', label: 'صندوقدار' },
          { value: 'hour', label: 'ساعت' },
        ]}
      />
      {tab === 'products' ? (
        <ProductsReport range={range} setRange={setRange} />
      ) : (
        <GroupReport key={tab} tab={tab} range={range} setRange={setRange} />
      )}
    </>
  );
}

function ProductsReport({ range, setRange }: { range: Range; setRange: (r: Range) => void }) {
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [limit, setLimit] = useState(50);
  const categories = useCategoryOptions();
  const data = useApi<ProductSalesRow[]>('/reports/products', { ...range, categoryId, limit });
  const rows = data.data ?? [];
  const sum = (f: (r: ProductSalesRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  return (
    <Card padded={false}>
      <Toolbar>
        <DateRange from={range.from} to={range.to} onChange={setRange} />
        <Select
          className="w-auto"
          value={categoryId ?? ''}
          onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : null)}
        >
          <option value="">همه گروه‌ها</option>
          {categories.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </Select>
        <Select className="w-auto" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
          {[50, 200, 1000].map((n) => (
            <option key={n} value={n}>
              {fa(n)} کالای پرفروش
            </option>
          ))}
        </Select>
        <span className="grow" />
        <ExportButton
          name="فروش-کالا"
          rows={() => [
            ['کد', 'کالا', 'گروه', 'مقدار', 'فروش خالص (تومان)', 'بهای تمام‌شده', 'سود', 'حاشیه سود٪'],
            ...rows.map((r) => [
              r.code,
              r.name,
              r.categoryName,
              r.qty / 1000,
              toman(r.sales),
              toman(r.cost),
              toman(r.profit),
              r.marginBp / 100,
            ]),
          ]}
        />
      </Toolbar>
      <DataTable
        rows={rows}
        rowKey={(r) => r.productId}
        loading={data.isFetching}
        dense
        columns={[
          { key: 'r', header: '#', cell: (_, i) => <span className="num text-ink-3">{fa(i + 1)}</span> },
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
            key: 'c',
            header: 'گروه',
            cell: (r) => <span className="text-ink-2">{r.categoryName ?? '—'}</span>,
          },
          { key: 'q', header: 'مقدار', align: 'end', cell: (r) => <Qty milli={r.qty} /> },
          {
            key: 's',
            header: 'فروش خالص',
            align: 'end',
            cell: (r) => <Amount rial={r.sales} />,
            footer: <Amount rial={sum((r) => r.sales)} />,
          },
          {
            key: 'k',
            header: 'بهای تمام‌شده',
            align: 'end',
            cell: (r) => <Amount rial={r.cost} />,
            footer: <Amount rial={sum((r) => r.cost)} />,
          },
          {
            key: 'p',
            header: 'سود',
            align: 'end',
            cell: (r) => <Amount rial={r.profit} />,
            footer: <Amount rial={sum((r) => r.profit)} />,
          },
          {
            key: 'm',
            header: 'حاشیه',
            align: 'end',
            cell: (r) =>
              r.marginBp < 0 ? (
                <Badge tone="bad">زیان {fa(-r.marginBp / 100)}٪</Badge>
              ) : (
                <span className="num">{fa(r.marginBp / 100)}٪</span>
              ),
            footer: margin(
              sum((r) => r.profit),
              sum((r) => r.sales),
            ),
          },
        ]}
      />
    </Card>
  );
}

const GROUP = {
  day: { path: '/reports/by-day', label: 'روز', file: 'فروش-روزانه' },
  category: { path: '/reports/by-category', label: 'گروه کالا', file: 'فروش-گروه' },
  cashier: { path: '/reports/by-cashier', label: 'صندوقدار', file: 'فروش-صندوقدار' },
  hour: { path: '/reports/by-hour', label: 'ساعت', file: 'فروش-ساعتی' },
} as const;

function GroupReport({
  tab,
  range,
  setRange,
}: {
  tab: Exclude<Tab, 'products'>;
  range: Range;
  setRange: (r: Range) => void;
}) {
  const g = GROUP[tab];
  const data = useApi<GroupSalesRow[]>(g.path, range);
  const rows = data.data ?? [];
  const sum = (f: (r: GroupSalesRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  const label = (r: GroupSalesRow) =>
    tab === 'day' ? (
      <JDate iso={r.key} />
    ) : tab === 'hour' ? (
      <span className="num">{fa(r.label)}</span>
    ) : (
      r.label
    );
  const columns: Column<GroupSalesRow>[] = [
    { key: 'l', header: g.label, cell: label, footer: 'جمع' },
    {
      key: 'r',
      header: 'تعداد فاکتور',
      align: 'end',
      cell: (r) => <span className="num">{fa(r.receipts)}</span>,
      footer: <span className="num">{fa(sum((r) => r.receipts))}</span>,
    },
    {
      key: 'a',
      header: 'میانگین سبد',
      align: 'end',
      cell: (r) => (r.receipts ? <Amount rial={Math.round(r.sales / r.receipts)} /> : '—'),
    },
    {
      key: 's',
      header: 'فروش خالص',
      align: 'end',
      cell: (r) => <Amount rial={r.sales} />,
      footer: <Amount rial={sum((r) => r.sales)} />,
    },
    {
      key: 'p',
      header: 'سود',
      align: 'end',
      cell: (r) => <Amount rial={r.profit} />,
      footer: <Amount rial={sum((r) => r.profit)} />,
    },
    {
      key: 'm',
      header: 'حاشیه',
      align: 'end',
      cell: (r) => <span className="num">{margin(r.profit, r.sales)}</span>,
      footer: margin(
        sum((r) => r.profit),
        sum((r) => r.sales),
      ),
    },
  ];
  const chronological =
    tab === 'day' || tab === 'hour' ? [...rows].sort((a, b) => a.key.localeCompare(b.key)) : rows;
  const points = chronological.map((r) => ({
    label: tab === 'day' ? formatJalali(r.key).slice(5) : fa(r.label),
    value: r.sales,
  }));
  return (
    <div className="flex flex-col gap-4">
      <Card padded={false}>
        <Toolbar>
          <DateRange from={range.from} to={range.to} onChange={setRange} />
          <span className="grow" />
          <ExportButton
            name={g.file}
            rows={() => [
              [g.label, 'تعداد فاکتور', 'فروش خالص (تومان)', 'بهای تمام‌شده', 'سود'],
              ...chronological.map((r) => [
                tab === 'day' ? formatJalali(r.key) : r.label,
                r.receipts,
                toman(r.sales),
                toman(r.cost),
                toman(r.profit),
              ]),
            ]}
          />
        </Toolbar>
      </Card>
      {rows.length > 1 && (
        <ChartCard
          title={`فروش خالص بر حسب ${g.label}`}
          subtitle="تومان"
          table={{ columns, rows: chronological, rowKey: (r) => r.key }}
        >
          {tab === 'day' ? (
            <AreaChart data={points} valueLabel={(v) => formatMoney(v)} />
          ) : (
            <ColumnChart
              data={points}
              valueLabel={(p) => (
                <>
                  <div className="text-sm font-semibold">{formatMoney(p.value)}</div>
                  <div className="text-ink-2">{p.label}</div>
                </>
              )}
            />
          )}
        </ChartCard>
      )}
      <Card padded={false}>
        <DataTable
          columns={columns}
          rows={chronological}
          rowKey={(r) => r.key}
          loading={data.isFetching}
          dense
        />
      </Card>
    </div>
  );
}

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
  const [range, setRange] = useState<Range>(() => quarter());
  const v = useApi<Vat>('/reports/vat', range).data;
  return (
    <>
      <PageHeader
        title="گزارش مالیات بر ارزش افزوده"
        subtitle="مبنای اظهارنامه فصلی: مالیات فروش منهای اعتبار مالیاتی خرید"
      />
      <Card padded={false} className="mb-4">
        <Toolbar>
          <DateRange from={range.from} to={range.to} onChange={setRange} />
          <button
            type="button"
            className="rounded-md px-2 py-1 text-sm text-primary hover:bg-primary-soft"
            onClick={() => setRange(quarter())}
          >
            فصل جاری
          </button>
          <button
            type="button"
            className="rounded-md px-2 py-1 text-sm text-primary hover:bg-primary-soft"
            onClick={() => setRange(quarter(-1))}
          >
            فصل قبل
          </button>
        </Toolbar>
      </Card>
      {v && (
        <div className="grid gap-4 md:grid-cols-3">
          <Card title="فروش">
            <VatLine label="مبلغ فروش بدون مالیات" rial={v.salesBase} />
            <VatLine label="مالیات و عوارض فروش" rial={v.salesVat} strong />
          </Card>
          <Card title="خرید">
            <VatLine label="مبلغ خرید بدون مالیات" rial={v.purchasesBase} />
            <VatLine label="اعتبار مالیاتی خرید" rial={v.purchasesVat} strong />
          </Card>
          <Card title={v.payable >= 0 ? 'مالیات قابل پرداخت' : 'اعتبار مالیاتی قابل انتقال'}>
            <div className="py-3 text-3xl font-bold">
              <Amount rial={Math.abs(v.payable)} label />
            </div>
            <p className="text-xs text-ink-3">
              از <JDate iso={v.from} long /> تا <JDate iso={v.to} long />
            </p>
          </Card>
        </div>
      )}
      <p className="mt-4 text-xs text-ink-3">
        نرخ مالیات هر کالا در تعریف کالا و نرخ پیش‌فرض در تنظیمات تعیین می‌شود. فقط خرید از فروشنده‌ای که فاکتور
        رسمی می‌دهد اعتبار مالیاتی دارد؛ پیش از اظهار با سامانه مؤدیان تطبیق دهید.
      </p>
    </>
  );
}

function VatLine({ label, rial, strong }: { label: string; rial: number; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between border-b border-line py-2 last:border-0">
      <span className="text-sm text-ink-2">{label}</span>
      <span className={strong ? 'font-bold' : ''}>
        <Amount rial={rial} />
      </span>
    </div>
  );
}

export function ValuationPage() {
  const [warehouseId, setWarehouseId] = useState<number | null>(null);
  const [all, setAll] = useState(true);
  const data = useApi<ValuationRow[]>('/reports/valuation', { warehouseId: all ? undefined : warehouseId });
  const rows = data.data ?? [];
  const total = rows.reduce((a, r) => a + r.value, 0);
  return (
    <>
      <PageHeader title="ارزش موجودی کالا" subtitle="به بهای میانگین موزون، بر حسب گروه کالا" />
      <Card padded={false}>
        <Toolbar>
          <Select
            className="w-auto"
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
          <ExportButton
            name="ارزش-موجودی"
            rows={() => [
              ['گروه', 'تعداد کالا', 'مقدار', 'ارزش (تومان)'],
              ...rows.map((r) => [r.categoryName, r.products, r.qty / 1000, toman(r.value)]),
            ]}
          />
        </Toolbar>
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
              cell: (r) => (
                <span className="num text-ink-2">
                  {total ? `${fa(Math.round((r.value / total) * 1000) / 10)}٪` : '—'}
                </span>
              ),
            },
            {
              key: 'v',
              header: 'ارزش',
              align: 'end',
              cell: (r) => <Amount rial={r.value} />,
              footer: <Amount rial={total} label />,
            },
          ]}
        />
      </Card>
    </>
  );
}
