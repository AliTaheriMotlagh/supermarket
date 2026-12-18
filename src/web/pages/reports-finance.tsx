// Financial reports: receivables and payables by age, cash flow, profit and loss month by month,
// expenses month by month, and the journal. All read the posted books (year-end closing vouchers
// left out), amounts in Toman.

import { HandCoins } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { Page } from '#contracts/common.ts';
import type {
  AgingRow,
  CashFlow,
  CashFlowLine,
  ExpenseRow,
  JournalRow,
  MonthlyPnlRow,
  PersonRow,
} from '#contracts/reports.ts';
import { monthLabel, monthsBetween } from '#iran/jalali.ts';
import { formatMoney } from '#iran/money.ts';
import { searchKey } from '#iran/text.ts';
import {
  Amount,
  BarList,
  Card,
  ChartCard,
  type Column,
  DataTable,
  DateInput,
  fa,
  JDate,
  LineChart,
  Pagination,
  SearchBox,
  Segmented,
  SegmentedBar,
  StatTile,
} from '#ui/index.ts';
import { allPages, ExportButton, type ExportColumn } from '../components/export.tsx';
import { ColumnChooser, ReportPage, share, useChoice, useRange } from '../components/report.tsx';
import { useApi } from '../lib/hooks.ts';
import { useShownColumns } from '../lib/report-prefs.ts';
import { useSession } from '../lib/session.tsx';

const whole = (rial: number) => Math.round(rial / 10) * 10;
const toman = (rial: number) => formatMoney(whole(rial));
const BUCKETS = ['تا ۳۰ روز', '۳۱ تا ۶۰ روز', '۶۱ تا ۹۰ روز', 'بیش از ۹۰ روز'] as const;
const SIDES = ['receivable', 'payable'] as const;

// ── Aging ──────────────────────────────────────────────────────────────────────────────

export function AgingPage() {
  const { can } = useSession();
  const [side, setSide] = useChoice('side', SIDES, 'receivable');
  const [asOf, setAsOf] = useState<string | null>(null);
  const data = useApi<AgingRow[]>('/reports/aging', { side, asOf: asOf ?? undefined });
  const rows = data.data ?? [];
  const total = rows.reduce((a, r) => a + r.total, 0);
  const buckets = BUCKETS.map((_, i) => rows.reduce((a, r) => a + r.buckets[i]!, 0));
  const receivable = side === 'receivable';
  const settle = receivable ? 'receipt' : 'payment';
  const columns: Column<AgingRow>[] = [
    {
      key: 'n',
      header: receivable ? 'مشتری' : 'تأمین‌کننده',
      cell: (r) => (
        <Link className="hover:text-primary" to={`/parties/${r.partyId}`}>
          {r.name}
          {r.mobile && <span className="num block text-xs text-ink-3">{fa(r.mobile)}</span>}
        </Link>
      ),
      footer: 'جمع',
    },
    ...BUCKETS.map(
      (b, i): Column<AgingRow> => ({
        key: `b${i}`,
        header: b,
        align: 'end',
        cell: (r) =>
          r.buckets[i] ? (
            <Amount whole rial={r.buckets[i]} className={i === 3 ? 'font-semibold text-bad-ink' : ''} />
          ) : (
            <span className="text-ink-3">—</span>
          ),
        footer: <Amount whole rial={buckets[i]!} />,
      }),
    ),
    {
      key: 't',
      header: 'جمع',
      align: 'end',
      cell: (r) => <Amount whole rial={r.total} className="font-semibold" />,
      footer: <Amount whole rial={total} />,
    },
    { key: 'o', header: 'قدیمی‌ترین', mobile: 'hide', cell: (r) => <JDate iso={r.oldest} /> },
    ...(can('treasury.write')
      ? [
          {
            key: 'a',
            header: <span className="sr-only">کار</span>,
            align: 'end' as const,
            cell: (r: AgingRow) => (
              <Link
                to={`/treasury/new?kind=${settle}&party=${r.partyId}`}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-primary hover:bg-primary-soft"
              >
                <HandCoins className="size-3.5" aria-hidden />
                {receivable ? 'دریافت' : 'پرداخت'}
              </Link>
            ),
          },
        ]
      : []),
  ];
  return (
    <ReportPage
      title={receivable ? 'سن مطالبات' : 'سن بدهی‌ها'}
      subtitle={
        receivable
          ? 'بدهی هر مشتری به تفکیک قدمت؛ پرداخت‌ها اول قدیمی‌ترین بدهی را تسویه می‌کنند'
          : 'طلب هر تأمین‌کننده به تفکیک قدمت؛ پرداخت‌ها اول قدیمی‌ترین طلب را تسویه می‌کنند'
      }
      filters={
        <>
          <Segmented
            label="کدام حساب"
            value={side}
            onChange={setSide}
            options={[
              { value: 'receivable', label: 'مطالبات از مشتریان' },
              { value: 'payable', label: 'بدهی به تأمین‌کنندگان' },
            ]}
          />
          <div className="flex items-center gap-2">
            <span className="text-sm text-ink-2">تا تاریخ</span>
            <div className="w-36">
              <DateInput value={asOf} onChange={setAsOf} clearable placeholder="امروز" />
            </div>
          </div>
          <span className="grow" />
          <ExportButton<AgingRow>
            name={receivable ? 'سن مطالبات' : 'سن بدهی‌ها'}
            rows={rows}
            columns={[
              { key: 'name', header: 'نام', value: (r) => r.name },
              { key: 'mobile', header: 'موبایل', value: (r) => r.mobile },
              ...BUCKETS.map((b, i) => ({
                key: `b${i}`,
                header: b,
                kind: 'money' as const,
                value: (r: AgingRow) => r.buckets[i],
              })),
              { key: 'total', header: 'جمع', kind: 'money', value: (r) => r.total },
              { key: 'oldest', header: 'قدیمی‌ترین', kind: 'date', value: (r) => r.oldest },
            ]}
          />
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatTile label={receivable ? 'کل مطالبات' : 'کل بدهی'} value={<Amount whole rial={total} />} />
        <StatTile label="بیش از ۹۰ روز" value={<Amount whole rial={buckets[3]!} />} />
        <StatTile label={receivable ? 'تعداد بدهکار' : 'تعداد بستانکار'} value={fa(rows.length)} />
        <StatTile label="سهم بیش از ۶۰ روز" value={share(buckets[2]! + buckets[3]!, total)} />
      </div>
      {total > 0 && (
        <ChartCard
          title="سهم هر دوره از کل"
          subtitle="به ترتیب قدمت"
          table={{
            columns: [
              { key: 'b', header: 'دوره', cell: (r) => r.label },
              { key: 'a', header: 'مبلغ', align: 'end', cell: (r) => <Amount whole rial={r.value} /> },
              { key: 's', header: 'سهم', align: 'end', cell: (r) => share(r.value, total) },
            ],
            rows: BUCKETS.map((label, i) => ({ label, value: buckets[i]! })),
            rowKey: (r) => r.label,
          }}
        >
          <SegmentedBar
            parts={BUCKETS.map((label, i) => ({ key: i, label, value: buckets[i]! }))}
            format={toman}
          />
        </ChartCard>
      )}
      <Card padded={false}>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => r.partyId}
          loading={data.isFetching}
          dense
          empty={receivable ? 'هیچ مشتری بدهکار نیست' : 'به هیچ تأمین‌کننده‌ای بدهی نیست'}
        />
      </Card>
    </ReportPage>
  );
}

// ── Cash flow ──────────────────────────────────────────────────────────────────────────

export function CashFlowPage() {
  const [range, setRange] = useRange();
  const data = useApi<CashFlow>('/reports/cash-flow', range);
  const f = data.data;
  const inflow = f?.inflows.reduce((a, l) => a + l.amount, 0) ?? 0;
  const outflow = f?.outflows.reduce((a, l) => a + l.amount, 0) ?? 0;
  const lines = (list: CashFlowLine[], total: number, title: string) => (
    <Card title={title} padded={false}>
      <DataTable
        rows={list}
        rowKey={(l) => l.key}
        dense
        empty={title === 'ورود پول' ? 'در این دوره پولی وارد نشد' : 'در این دوره پولی خارج نشد'}
        columns={[
          { key: 'l', header: 'منبع', cell: (l) => l.label, footer: 'جمع' },
          {
            key: 's',
            header: 'سهم',
            align: 'end',
            cell: (l) => <span className="num text-ink-2">{share(l.amount, total)}</span>,
          },
          {
            key: 'a',
            header: 'مبلغ',
            align: 'end',
            cell: (l) => <Amount whole rial={l.amount} />,
            footer: <Amount whole rial={total} />,
          },
        ]}
      />
    </Card>
  );
  type Line = { kind: string; label: string; amount: number };
  return (
    <ReportPage
      title="جریان وجوه نقد"
      subtitle="پولی که به صندوق‌ها و حساب‌های بانکی آمد و از آن‌ها رفت؛ جابه‌جایی میان آن‌ها حساب نمی‌شود"
      range={range}
      onRange={setRange}
      filters={
        f && (
          <>
            <span className="grow" />
            <ExportButton<Line>
              name="جریان وجوه نقد"
              rows={[
                { kind: 'مانده ابتدای دوره', label: '', amount: f.opening },
                ...f.inflows.map((l) => ({ kind: 'ورود', label: l.label, amount: l.amount })),
                ...f.outflows.map((l) => ({ kind: 'خروج', label: l.label, amount: -l.amount })),
                { kind: 'مانده پایان دوره', label: '', amount: f.closing },
              ]}
              defaults={{ totals: false }}
              columns={[
                { key: 'kind', header: 'نوع', value: (r) => r.kind },
                { key: 'label', header: 'منبع', value: (r) => r.label },
                { key: 'amount', header: 'مبلغ', kind: 'money', value: (r) => r.amount },
              ]}
            />
          </>
        )
      }
    >
      {f && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatTile label="مانده ابتدای دوره" value={<Amount whole rial={f.opening} />} />
            <StatTile label="ورود پول" value={<Amount whole rial={inflow} />} />
            <StatTile label="خروج پول" value={<Amount whole rial={outflow} />} />
            <StatTile label="مانده پایان دوره" value={<Amount whole rial={f.closing} />} />
          </div>
          {f.months.length > 1 && (
            <ChartCard
              title="ورود و خروج پول ماه به ماه"
              subtitle="تومان"
              table={{
                columns: [
                  { key: 'm', header: 'ماه', cell: (m) => m.label },
                  { key: 'i', header: 'ورود', align: 'end', cell: (m) => <Amount whole rial={m.inflow} /> },
                  { key: 'o', header: 'خروج', align: 'end', cell: (m) => <Amount whole rial={m.outflow} /> },
                  {
                    key: 'n',
                    header: 'خالص',
                    align: 'end',
                    cell: (m) => <Amount whole rial={m.inflow - m.outflow} />,
                  },
                ],
                rows: f.months,
                rowKey: (m) => m.month,
              }}
            >
              <LineChart
                labels={f.months.map((m) => m.label)}
                series={[
                  { name: 'ورود', values: f.months.map((m) => m.inflow) },
                  { name: 'خروج', values: f.months.map((m) => m.outflow) },
                ]}
                valueLabel={toman}
              />
            </ChartCard>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            {lines(f.inflows, inflow, 'ورود پول')}
            {lines(f.outflows, outflow, 'خروج پول')}
          </div>
        </>
      )}
    </ReportPage>
  );
}

// ── Profit and loss by month ───────────────────────────────────────────────────────────

export function PnlMonthlyPage() {
  const [range, setRange] = useRange('year');
  const data = useApi<MonthlyPnlRow[]>('/reports/pnl-monthly', range);
  const rows = data.data ?? [];
  const sum = (f: (r: MonthlyPnlRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  const money = (
    f: (r: MonthlyPnlRow) => number,
    header: string,
    key: string,
    strong?: boolean,
  ): Column<MonthlyPnlRow> => ({
    key,
    header,
    align: 'end',
    cell: (r) => <Amount whole rial={f(r)} className={strong ? 'font-semibold' : ''} />,
    footer: <Amount whole rial={sum(f)} />,
  });
  const columns: Column<MonthlyPnlRow>[] = [
    { key: 'm', header: 'ماه', cell: (r) => r.label, footer: 'جمع' },
    money((r) => r.revenue, 'فروش خالص و درآمد', 'r'),
    money((r) => r.cogs, 'بهای تمام‌شده', 'c'),
    money((r) => r.grossProfit, 'سود ناخالص', 'g'),
    money((r) => r.expenses, 'هزینه‌ها', 'e'),
    money((r) => r.netProfit, 'سود (زیان) خالص', 'n', true),
    {
      key: 'p',
      header: 'حاشیه خالص',
      align: 'end',
      cell: (r) => <span className="num text-ink-2">{share(r.netProfit, r.revenue)}</span>,
      footer: share(
        sum((r) => r.netProfit),
        sum((r) => r.revenue),
      ),
    },
  ];
  const net = sum((r) => r.netProfit);
  return (
    <ReportPage
      title="سود و زیان ماه به ماه"
      subtitle="از روی اسناد قطعی: درآمدها منهای بهای تمام‌شده و هزینه‌ها؛ سند بستن سال حساب نمی‌شود"
      range={range}
      onRange={setRange}
      filters={
        <>
          <span className="grow" />
          <ExportButton<MonthlyPnlRow>
            name="سود و زیان ماهانه"
            rows={rows}
            columns={[
              { key: 'month', header: 'ماه', value: (r) => r.label },
              { key: 'revenue', header: 'فروش خالص و درآمد', kind: 'money', value: (r) => r.revenue },
              { key: 'cogs', header: 'بهای تمام‌شده', kind: 'money', value: (r) => r.cogs },
              { key: 'gross', header: 'سود ناخالص', kind: 'money', value: (r) => r.grossProfit },
              { key: 'expenses', header: 'هزینه‌ها', kind: 'money', value: (r) => r.expenses },
              { key: 'net', header: 'سود (زیان) خالص', kind: 'money', value: (r) => r.netProfit },
            ]}
          />
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatTile label="فروش خالص و درآمد" value={<Amount whole rial={sum((r) => r.revenue)} />} />
        <StatTile label="سود ناخالص" value={<Amount whole rial={sum((r) => r.grossProfit)} />} />
        <StatTile label="هزینه‌ها" value={<Amount whole rial={sum((r) => r.expenses)} />} />
        <StatTile label={net < 0 ? 'زیان خالص' : 'سود خالص'} value={<Amount whole rial={net} />} />
      </div>
      {rows.length > 1 && (
        <ChartCard
          title="درآمد، هزینه و سود خالص"
          subtitle="تومان"
          table={{ columns, rows, rowKey: (r) => r.month }}
        >
          <LineChart
            labels={rows.map((r) => r.label)}
            series={[
              { name: 'فروش خالص و درآمد', values: rows.map((r) => r.revenue) },
              { name: 'هزینه‌ها', values: rows.map((r) => r.expenses) },
              { name: 'سود خالص', values: rows.map((r) => r.netProfit) },
            ]}
            valueLabel={toman}
          />
        </ChartCard>
      )}
      <Card padded={false}>
        <DataTable columns={columns} rows={rows} rowKey={(r) => r.month} loading={data.isFetching} dense />
      </Card>
    </ReportPage>
  );
}

// ── Expenses by month ──────────────────────────────────────────────────────────────────

export function ExpensesReportPage() {
  const [range, setRange] = useRange('year');
  const data = useApi<ExpenseRow[]>('/reports/expenses', range);
  const rows = data.data ?? [];
  const months = range.from && range.to ? monthsBetween(range.from, range.to) : [];
  const total = rows.reduce((a, r) => a + r.total, 0);
  const columns: Column<ExpenseRow>[] = [
    {
      key: 'a',
      header: 'حساب هزینه',
      cell: (r) => (
        <Link className="hover:text-primary" to={`/ledger?accountId=${r.accountId}`}>
          <span className="num text-ink-3">{fa(r.code)}</span> {r.name}
        </Link>
      ),
      footer: 'جمع',
    },
    ...months.map(
      (m): Column<ExpenseRow> => ({
        key: m,
        header: monthLabel(m),
        align: 'end',
        cell: (r) =>
          r.months[m] ? <Amount whole rial={r.months[m]} /> : <span className="text-ink-3">—</span>,
        footer: <Amount whole rial={rows.reduce((a, r) => a + (r.months[m] ?? 0), 0)} />,
      }),
    ),
    {
      key: 't',
      header: 'جمع',
      align: 'end',
      cell: (r) => <Amount whole rial={r.total} className="font-semibold" />,
      footer: <Amount whole rial={total} />,
    },
  ];
  return (
    <ReportPage
      title="هزینه‌ها ماه به ماه"
      subtitle="هر حساب هزینه در هر ماه، از روی اسناد قطعی"
      range={range}
      onRange={setRange}
      filters={
        <>
          <span className="grow" />
          <ExportButton<ExpenseRow>
            name="هزینه‌ها ماه به ماه"
            rows={rows}
            columns={[
              { key: 'code', header: 'کد حساب', value: (r) => r.code },
              { key: 'name', header: 'حساب هزینه', value: (r) => r.name },
              ...months.map((m) => ({
                key: m,
                header: monthLabel(m),
                kind: 'money' as const,
                value: (r: ExpenseRow) => r.months[m] ?? 0,
              })),
              { key: 'total', header: 'جمع', kind: 'money', value: (r) => r.total },
            ]}
          />
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <StatTile label="جمع هزینه‌ها" value={<Amount whole rial={total} />} />
        <StatTile
          label="میانگین ماهانه"
          value={<Amount whole rial={months.length ? total / months.length : 0} />}
        />
      </div>
      {rows.length > 0 && (
        <ChartCard
          title="بیشترین هزینه‌ها"
          subtitle="تومان"
          table={{ columns, rows, rowKey: (r) => r.accountId }}
        >
          <BarList
            rows={rows
              .slice(0, 10)
              .map((r) => ({ key: r.accountId, label: r.name, value: Math.max(r.total, 0) }))}
            value={(v) => <Amount whole rial={v} />}
          />
        </ChartCard>
      )}
      <Card padded={false}>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => r.accountId}
          loading={data.isFetching}
          dense
          empty="در این دوره هزینه‌ای ثبت نشده"
        />
      </Card>
    </ReportPage>
  );
}

// ── Journal ────────────────────────────────────────────────────────────────────────────

type Journal = Page<JournalRow> & { debit: number; credit: number };

export function JournalPage() {
  const [range, setRange] = useRange();
  const [page, setPage] = useState(1);
  const query = { ...range, page, pageSize: 100 };
  const data = useApi<Journal>('/reports/journal', query);
  const j = data.data;
  return (
    <ReportPage
      title="دفتر روزنامه"
      subtitle="سطرهای همه اسناد قطعی به ترتیب تاریخ و شماره سند"
      range={range}
      onRange={(r) => {
        setPage(1);
        setRange(r);
      }}
      filters={
        <>
          <span className="grow" />
          <ExportButton<JournalRow>
            name="دفتر روزنامه"
            rows={() => allPages<JournalRow>('/reports/journal', range)}
            columns={[
              { key: 'date', header: 'تاریخ', kind: 'date', value: (r) => r.date },
              { key: 'number', header: 'شماره سند', value: (r) => r.number },
              { key: 'description', header: 'شرح سند', value: (r) => r.description },
              { key: 'code', header: 'کد حساب', value: (r) => r.accountCode },
              { key: 'account', header: 'نام حساب', value: (r) => r.accountName },
              { key: 'detail', header: 'تفصیلی', value: (r) => r.detailName },
              { key: 'line', header: 'شرح ردیف', value: (r) => r.lineDescription },
              { key: 'debit', header: 'بدهکار', kind: 'money', value: (r) => r.debit },
              { key: 'credit', header: 'بستانکار', kind: 'money', value: (r) => r.credit },
            ]}
          />
        </>
      }
    >
      {j && (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
          <StatTile label="جمع بدهکار" value={<Amount rial={j.debit} />} />
          <StatTile label="جمع بستانکار" value={<Amount rial={j.credit} />} />
          <StatTile label="تعداد سطر" value={fa(j.total)} />
        </div>
      )}
      <Card padded={false}>
        <DataTable
          rows={j?.rows}
          rowKey={(r) => `${r.voucherId}-${r.lineNo}`}
          loading={data.isFetching}
          dense
          empty="در این دوره سندی ثبت نشده"
          columns={[
            { key: 'd', header: 'تاریخ', cell: (r) => <JDate iso={r.date} /> },
            {
              key: 'n',
              header: 'سند',
              cell: (r) => (
                <Link className="num hover:text-primary" to={`/vouchers/${r.voucherId}`}>
                  {fa(r.number)}
                </Link>
              ),
            },
            {
              key: 'a',
              header: 'حساب',
              cell: (r) => (
                <span>
                  <span className="num text-ink-3">{fa(r.accountCode)}</span> {r.accountName}
                  {r.detailName && <span className="block text-xs text-ink-3">{r.detailName}</span>}
                </span>
              ),
            },
            {
              key: 's',
              header: 'شرح',
              cell: (r) => <span className="text-ink-2">{fa(r.lineDescription || r.description)}</span>,
            },
            {
              key: 'b',
              header: 'بدهکار',
              align: 'end',
              cell: (r) => (r.debit ? <Amount rial={r.debit} /> : ''),
            },
            {
              key: 'c',
              header: 'بستانکار',
              align: 'end',
              cell: (r) => (r.credit ? <Amount rial={r.credit} /> : ''),
            },
          ]}
        />
        {j && <Pagination page={page} pageSize={100} total={j.total} onPage={setPage} />}
      </Card>
    </ReportPage>
  );
}

// ── People ─────────────────────────────────────────────────────────────────────────────

const ROLES = ['all', 'customer', 'supplier'] as const;
const ACTIVE = ['1', '0'] as const;

/**
 * گزارش اشخاص: for each customer and supplier, what they bought and sold in the period, what they
 * paid and were paid, and where their account stands today. The user picks the columns.
 */
export function PeopleReportPage() {
  const [range, setRange] = useRange();
  const [role, setRole] = useChoice('role', ROLES, 'all');
  const [active, setActive] = useChoice('active', ACTIVE, '1');
  const [q, setQ] = useState('');
  const data = useApi<PersonRow[]>('/reports/people', { ...range, role, active });
  const key = searchKey(q);
  const rows = (data.data ?? []).filter(
    (r) => !key || searchKey(`${r.name} ${r.mobile ?? ''}`).includes(key),
  );
  const sum = (f: (r: PersonRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  const money = (k: keyof PersonRow & string, header: string, mobile?: 'hide'): Column<PersonRow> => ({
    key: k,
    header,
    align: 'end',
    mobile,
    cell: (r) => (r[k] ? <Amount whole rial={r[k] as number} /> : <span className="text-ink-3">—</span>),
    footer: <Amount whole rial={sum((r) => r[k] as number)} />,
  });
  const all: Column<PersonRow>[] = [
    {
      key: 'name',
      header: 'شخص',
      cell: (r) => (
        <Link className="hover:text-primary" to={`/parties/${r.partyId}`}>
          {r.name}
          <span className="block text-xs text-ink-3">
            {[r.isCustomer && 'مشتری', r.isSupplier && 'تأمین‌کننده'].filter(Boolean).join(' و ')}
          </span>
        </Link>
      ),
      footer: `جمع ${fa(rows.length)} نفر`,
    },
    {
      key: 'mobile',
      header: 'موبایل',
      mobile: 'hide',
      cell: (r) => (r.mobile ? <span className="num">{fa(r.mobile)}</span> : ''),
    },
    money('sales', 'فروش خالص'),
    money('profit', 'سود فروش', 'hide'),
    {
      key: 'receipts',
      header: 'تعداد خرید از ما',
      align: 'end',
      mobile: 'hide',
      cell: (r) => <span className="num">{r.receipts ? fa(r.receipts) : '—'}</span>,
    },
    money('purchases', 'خرید خالص از او'),
    money('received', 'دریافتی', 'hide'),
    money('paid', 'پرداختی', 'hide'),
    {
      key: 'balance',
      header: 'مانده امروز',
      align: 'end',
      cell: (r) =>
        r.balance === 0 ? (
          <span className="text-ink-3">تسویه</span>
        ) : (
          <span className="flex flex-col items-end">
            <Amount whole rial={Math.abs(r.balance)} />
            <span className="text-xs text-ink-3">{r.balance > 0 ? 'بدهکار به ما' : 'طلبکار از ما'}</span>
          </span>
        ),
    },
    { key: 'last', header: 'آخرین گردش', mobile: 'hide', cell: (r) => <JDate iso={r.last} /> },
  ];
  const { shown, hidden, setHidden } = useShownColumns('people', all);
  const owed = sum((r) => Math.max(r.balance, 0));
  const owing = sum((r) => Math.max(-r.balance, 0));
  return (
    <ReportPage
      title="گزارش اشخاص"
      subtitle="خرید و فروش، دریافت و پرداخت هر شخص در دوره، و مانده حسابش امروز؛ مبالغ بدون مالیات"
      range={range}
      onRange={setRange}
      filters={
        <>
          <Segmented
            label="کدام اشخاص"
            value={role}
            onChange={setRole}
            options={[
              { value: 'all', label: 'همه' },
              { value: 'customer', label: 'مشتریان' },
              { value: 'supplier', label: 'تأمین‌کنندگان' },
            ]}
          />
          <Segmented
            label="گردش"
            value={active}
            onChange={setActive}
            options={[
              { value: '1', label: 'با گردش در دوره' },
              { value: '0', label: 'همه اشخاص' },
            ]}
          />
          <SearchBox className="w-full sm:w-56" value={q} onChange={setQ} placeholder="نام یا موبایل…" />
          <span className="grow" />
          <ColumnChooser columns={all} hidden={hidden} onChange={setHidden} />
          <ExportButton<PersonRow>
            name="گزارش اشخاص"
            rows={rows}
            columns={(
              [
                { key: 'name', header: 'شخص', value: (r) => r.name },
                { key: 'mobile', header: 'موبایل', value: (r) => r.mobile },
                { key: 'sales', header: 'فروش خالص', kind: 'money', value: (r) => r.sales },
                { key: 'profit', header: 'سود فروش', kind: 'money', value: (r) => r.profit },
                { key: 'receipts', header: 'تعداد خرید از ما', kind: 'number', value: (r) => r.receipts },
                { key: 'purchases', header: 'خرید خالص از او', kind: 'money', value: (r) => r.purchases },
                { key: 'received', header: 'دریافتی', kind: 'money', value: (r) => r.received },
                { key: 'paid', header: 'پرداختی', kind: 'money', value: (r) => r.paid },
                { key: 'balance', header: 'مانده (بدهکار +)', kind: 'money', value: (r) => r.balance },
                { key: 'last', header: 'آخرین گردش', kind: 'date', value: (r) => r.last },
              ] satisfies ExportColumn<PersonRow>[]
            ).filter((c) => !hidden.has(c.key))}
          />
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        <StatTile label="فروش خالص" value={<Amount whole rial={sum((r) => r.sales)} />} />
        <StatTile label="خرید خالص" value={<Amount whole rial={sum((r) => r.purchases)} />} />
        <StatTile label="بدهی اشخاص به ما" value={<Amount whole rial={owed} />} />
        <StatTile label="طلب اشخاص از ما" value={<Amount whole rial={owing} />} />
      </div>
      <Card padded={false}>
        <DataTable
          columns={shown}
          rows={rows}
          rowKey={(r) => r.partyId}
          loading={data.isFetching}
          dense
          empty={active === '1' ? 'در این دوره شخصی گردش نداشته' : 'شخصی پیدا نشد'}
        />
      </Card>
    </ReportPage>
  );
}
