// Today at a glance: one hero figure (today's sales), a KPI row against yesterday, the 30-day trend,
// sales by hour, best sellers, and what needs attention (low stock, cheques due, open shifts).

import { AlertTriangle, CheckCircle2, Clock3, PackageOpen } from 'lucide-react';
import { Link } from 'react-router';
import type { Dashboard } from '#contracts/reports.ts';
import { formatJalali, todayIso } from '#iran/jalali.ts';
import { formatMoney } from '#iran/money.ts';
import {
  Amount,
  AreaChart,
  Badge,
  BarList,
  Card,
  ChartCard,
  ColumnChart,
  EmptyState,
  fa,
  JDate,
  PageHeader,
  Qty,
  StatTile,
} from '#ui/index.ts';
import { SetupChecklist } from '../components/setup-checklist.tsx';
import { useApi } from '../lib/hooks.ts';

/** Summaries show whole Toman; the Rial remainder from VAT shares only matters on documents. */
const whole = (rial: number) => Math.round(rial / 10) * 10;
const toman = (rial: number) => formatMoney(whole(rial));
const pctChange = (now: number, before: number) =>
  before === 0 ? null : Math.round(((now - before) / before) * 100);

export function DashboardPage() {
  const { data: d } = useApi<Dashboard>('/dashboard', { date: todayIso() }, { refetchInterval: 60_000 });
  if (!d) return <div className="py-20 text-center text-ink-3">در حال بارگذاری…</div>;
  const salesDelta = pctChange(d.today.sales, d.yesterday.sales);
  const trend = d.last30.map((x) => x.sales);

  return (
    <>
      <PageHeader title="نمای کلی امروز" subtitle={formatJalali(d.date, 'long')} />
      <SetupChecklist />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="sm:col-span-2">
          <StatTile
            hero
            label="فروش امروز"
            value={
              <>
                <Amount rial={whole(d.today.sales)} />{' '}
                <span className="text-base font-medium text-ink-3">تومان</span>
              </>
            }
            trend={trend.slice(-12)}
            delta={
              salesDelta === null
                ? undefined
                : { value: salesDelta, versus: 'نسبت به دیروز', format: (v) => `${fa(v)}٪` }
            }
          />
        </div>
        <StatTile
          label="تعداد رسید"
          value={fa(d.today.receipts)}
          delta={{ value: d.today.receipts - d.yesterday.receipts, versus: 'نسبت به دیروز' }}
        />
        <StatTile
          label="میانگین سبد خرید"
          value={<Amount rial={whole(d.today.avgBasket)} />}
          delta={{
            value: d.today.avgBasket - d.yesterday.avgBasket,
            versus: 'نسبت به دیروز',
            format: (v) => formatMoney(whole(v), { label: false }),
          }}
        />
        <StatTile label="سود ناخالص امروز" value={<Amount rial={whole(d.today.profit)} />} />
        <StatTile
          label="مرجوعی امروز"
          value={<Amount rial={whole(d.today.returns)} />}
          delta={{
            value: d.today.returns - d.yesterday.returns,
            versus: 'نسبت به دیروز',
            upIsGood: false,
            format: (v) => formatMoney(whole(v), { label: false }),
          }}
        />
        <StatTile label="مطالبات از مشتریان" value={<Amount rial={whole(d.receivables)} />} />
        <StatTile label="بدهی به تأمین‌کنندگان" value={<Amount rial={whole(d.payables)} />} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-5">
        <ChartCard
          className="xl:col-span-3"
          title="فروش ۳۰ روز گذشته"
          subtitle="مبلغ فروش هر روز (تومان)"
          table={{
            columns: [
              { key: 'd', header: 'تاریخ', cell: (r) => <JDate iso={r.date} /> },
              {
                key: 's',
                header: 'فروش (تومان)',
                align: 'end',
                cell: (r) => <Amount rial={whole(r.sales)} />,
              },
              {
                key: 'p',
                header: 'سود ناخالص',
                align: 'end',
                cell: (r) => <Amount rial={whole(r.profit)} />,
              },
            ],
            rows: d.last30,
            rowKey: (r) => r.date,
          }}
        >
          <AreaChart
            data={d.last30.map((x) => ({ label: formatJalali(x.date).slice(5), value: x.sales }))}
            valueLabel={toman}
          />
        </ChartCard>
        <ChartCard
          className="xl:col-span-2"
          title="فروش امروز بر حسب ساعت"
          subtitle="ساعت به وقت تهران"
          table={{
            columns: [
              { key: 'h', header: 'ساعت', cell: (r) => fa(r.hour) },
              { key: 'r', header: 'رسید', align: 'end', cell: (r) => fa(r.receipts) },
              {
                key: 's',
                header: 'فروش (تومان)',
                align: 'end',
                cell: (r) => <Amount rial={whole(r.sales)} />,
              },
            ],
            rows: d.byHour,
            rowKey: (r) => r.hour,
          }}
        >
          <ColumnChart
            data={d.byHour.map((h) => ({ label: fa(h.hour), value: h.sales }))}
            valueLabel={(p) => (
              <>
                <div className="text-sm font-semibold">{toman(p.value)}</div>
                <div className="text-ink-2">ساعت {p.label}</div>
              </>
            )}
          />
        </ChartCard>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="پرفروش‌ترین کالاها (۷ روز)">
          {d.topProducts.length ? (
            <BarList
              rows={d.topProducts.map((p) => ({ key: p.productId, label: p.name, value: p.sales }))}
              value={(v) => <Amount rial={whole(v)} />}
            />
          ) : (
            <EmptyState title="هنوز فروشی ثبت نشده" />
          )}
        </Card>
        <Card
          title="کالاهای زیر حداقل موجودی"
          actions={
            <Link to="/stock" className="text-xs text-primary">
              همه
            </Link>
          }
          padded={false}
        >
          {d.lowStock.length ? (
            <ul className="divide-y divide-line">
              {d.lowStock.map((p) => (
                <li key={p.productId} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <AlertTriangle className="size-4 shrink-0 text-warn" aria-hidden="true" />
                    <span className="truncate">{p.name}</span>
                  </span>
                  <span className="shrink-0 text-xs text-ink-2">
                    <Qty milli={p.qty} unit={p.unitName} /> از حداقل {fa(p.minStock / 1000)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={<CheckCircle2 />} title="موجودی همه کالاها کافی است" />
          )}
        </Card>
        <Card title="کارهای امروز" padded={false}>
          <ul className="divide-y divide-line text-sm">
            <li className="flex items-center justify-between px-4 py-2.5">
              <span className="flex items-center gap-2">
                <Clock3 className="size-4 text-ink-3" /> شیفت‌های باز
              </span>
              <Link to="/shifts" className="font-semibold">
                {fa(d.openShifts)}
              </Link>
            </li>
            <li className="flex items-center justify-between px-4 py-2.5">
              <span className="flex items-center gap-2">
                <PackageOpen className="size-4 text-ink-3" /> سفارش‌های در انتظار تأیید
              </span>
              <Link to="/orders" className="font-semibold">
                {fa(d.pendingOrders)}
              </Link>
            </li>
            <li className="flex items-center justify-between px-4 py-2.5">
              <span className="text-ink-2">موجودی نقد و بانک</span>
              <Amount rial={whole(d.cash)} className="font-semibold" />
            </li>
            {d.chequesDue.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="min-w-0">
                  <Badge tone={c.direction === 'received' ? 'info' : 'warn'}>
                    {c.direction === 'received' ? 'چک دریافتی' : 'چک پرداختی'}
                  </Badge>{' '}
                  <span className="truncate">{c.partyName}</span>
                  <span className="block text-xs text-ink-3">
                    سررسید <JDate iso={c.dueDate} />
                  </span>
                </span>
                <Amount rial={whole(c.amount)} className="font-medium" />
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
