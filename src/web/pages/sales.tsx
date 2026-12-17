// Receipts and invoices, one document view (lines, payments, returns, print), the wholesale invoice
// form and the register shifts.

import { FilePlus2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Page } from '#contracts/common.ts';
import { type SaleTaxInfo, TAX_STATUS } from '#contracts/moadian.ts';
import { PAYMENT_METHODS, type SaleDetail, type SaleRow, type ShiftSummary } from '#contracts/sales.ts';
import { todayIso } from '#iran/jalali.ts';
import {
  Amount,
  Badge,
  Button,
  Card,
  type Column,
  DataTable,
  DateInput,
  DateRange,
  DescriptionList,
  Dialog,
  Field,
  fa,
  JDateTime,
  MoneyInput,
  PageHeader,
  Pagination,
  Qty,
  QtyInput,
  SearchBox,
  Select,
  TextInput,
} from '#ui/index.ts';
import { allPages, ExportButton } from '../components/export.tsx';
import {
  type DocLine,
  LinesEditor,
  linesProblem,
  TotalsBox,
  wholesaleOf,
} from '../components/lines-editor.tsx';
import { BackLink, FormSection, PrintButton, Toolbar } from '../components/page.tsx';
import { PartyPicker, WarehouseSelect } from '../components/pickers.tsx';
import { ShareReceiptButton } from '../components/share-receipt.tsx';
import { api } from '../lib/api.ts';
import { useAction, useApi, useListState, useSettings } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';
import { TAX_TONE } from '../lib/tax.ts';

export function SalesPage() {
  const nav = useNavigate();
  const { can } = useSession();
  const wholesale = useSettings()?.features.wholesale ?? true;
  const s = useListState({ kind: '', channel: '', from: null as string | null, to: null as string | null });
  const list = useApi<Page<SaleRow> & { sum: number }>('/sales', s.query);
  const columns: Column<SaleRow>[] = [
    { key: 'n', header: 'شماره', cell: (r) => <span className="num font-medium">{fa(r.number)}</span> },
    { key: 'at', header: 'زمان', cell: (r) => <JDateTime at={r.at} /> },
    {
      key: 'k',
      header: 'نوع',
      cell: (r) => (
        <span className="flex gap-1">
          <Badge tone={r.channel === 'pos' ? 'primary' : 'info'}>
            {r.channel === 'pos' ? 'صندوق' : 'فاکتور'}
          </Badge>
          {r.kind === 'return' && <Badge tone="warn">مرجوعی</Badge>}
        </span>
      ),
    },
    {
      key: 'c',
      header: 'مشتری',
      cell: (r) => r.customerName ?? <span className="text-ink-3">مشتری عمومی</span>,
    },
    { key: 'u', header: 'کاربر', cell: (r) => r.cashierName },
    { key: 'i', header: 'اقلام', align: 'end', cell: (r) => fa(r.itemCount) },
    {
      key: 't',
      header: 'مبلغ',
      align: 'end',
      cell: (r) => <Amount rial={r.kind === 'return' ? -r.total : r.total} />,
      footer: list.data && <Amount rial={list.data.sum} />,
    },
  ];
  return (
    <>
      <PageHeader
        title="رسیدها و فاکتورهای فروش"
        actions={
          <>
            <ExportButton<SaleRow>
              name="فروش"
              rows={() => allPages<SaleRow>('/sales', s.query)}
              columns={[
                { key: 'number', header: 'شماره', kind: 'number', sum: false, value: (r) => r.number },
                { key: 'date', header: 'تاریخ', kind: 'date', value: (r) => r.date },
                { key: 'at', header: 'زمان', kind: 'datetime', optional: true, value: (r) => r.at },
                {
                  key: 'channel',
                  header: 'نوع',
                  value: (r) => (r.channel === 'pos' ? 'صندوق' : 'فاکتور عمده'),
                },
                {
                  key: 'kind',
                  header: 'فروش یا مرجوعی',
                  value: (r) => (r.kind === 'return' ? 'مرجوعی' : 'فروش'),
                },
                { key: 'customer', header: 'مشتری', value: (r) => r.customerName ?? 'مشتری عمومی' },
                { key: 'user', header: 'کاربر', value: (r) => r.cashierName },
                { key: 'items', header: 'اقلام', kind: 'number', value: (r) => r.itemCount },
                {
                  key: 'total',
                  header: 'مبلغ',
                  kind: 'money',
                  value: (r) => (r.kind === 'return' ? -r.total : r.total),
                },
                {
                  key: 'profit',
                  header: 'سود ناخالص',
                  kind: 'money',
                  optional: true,
                  value: (r) => r.profit,
                },
              ]}
            />
            {can('sales.write') && wholesale && (
              <Button icon={<FilePlus2 className="size-4.5" />} onClick={() => nav('/sales/invoice')}>
                فاکتور عمده جدید
              </Button>
            )}
          </>
        }
      />
      <Card padded={false}>
        <Toolbar>
          <SearchBox
            className="w-full sm:w-64"
            value={s.q}
            onChange={s.setQ}
            placeholder="شماره یا نام مشتری…"
          />
          <Select
            className="w-auto"
            value={s.filters.channel}
            onChange={(e) => s.setFilter('channel', e.target.value)}
          >
            <option value="">همه</option>
            <option value="pos">صندوق</option>
            <option value="invoice">فاکتور عمده</option>
          </Select>
          <Select
            className="w-auto"
            value={s.filters.kind}
            onChange={(e) => s.setFilter('kind', e.target.value)}
          >
            <option value="">فروش و مرجوعی</option>
            <option value="sale">فروش</option>
            <option value="return">مرجوعی</option>
          </Select>
          <DateRange
            from={s.filters.from}
            to={s.filters.to}
            onChange={(r) => {
              s.setFilter('from', r.from);
              s.setFilter('to', r.to);
            }}
          />
        </Toolbar>
        <DataTable
          columns={columns}
          rows={list.data?.rows}
          rowKey={(r) => r.id}
          loading={list.isFetching}
          onRowClick={(r) => nav(`/sales/${r.id}`)}
        />
        {list.data && <Pagination page={s.page} pageSize={50} total={list.data.total} onPage={s.setPage} />}
      </Card>
    </>
  );
}

export function SalePage() {
  const { id } = useParams();
  const { can } = useSession();
  const sale = useApi<SaleDetail>(`/sales/${id}`).data;
  const tax = useApi<SaleTaxInfo | null>(`/sales/${id}/tax`).data;
  const [returning, setReturning] = useState(false);
  if (!sale) return <div className="py-20 text-center text-ink-3">در حال بارگذاری…</div>;
  const title = `${sale.kind === 'return' ? 'مرجوعی' : sale.channel === 'pos' ? 'رسید فروش' : 'فاکتور فروش'} شماره ${fa(sale.number)}`;
  const canReturn =
    sale.kind === 'sale' &&
    sale.channel === 'invoice' &&
    can('sales.write') &&
    sale.lines.some((l) => l.returnedQty < l.qty);
  return (
    <>
      <PageHeader
        back={<BackLink to="/sales">فروش</BackLink>}
        title={title}
        actions={
          <>
            {canReturn && (
              <Button
                variant="secondary"
                icon={<Undo2 className="size-4" />}
                onClick={() => setReturning(true)}
              >
                برگشت از فروش
              </Button>
            )}
            <ShareReceiptButton saleId={sale.id} />
            <PrintButton href={`/print/sale/${sale.id}`} />
          </>
        }
      />
      <Card className="mb-4">
        <DescriptionList
          columns={4}
          items={[
            { label: 'تاریخ', value: <JDateTime at={sale.at} /> },
            { label: 'مشتری', value: sale.customerName ?? 'مشتری عمومی' },
            {
              label: sale.channel === 'pos' ? 'صندوق / صندوقدار' : 'کاربر',
              value: [sale.registerName, sale.cashierName].filter(Boolean).join(' / '),
            },
            { label: 'ویزیتور', value: sale.visitorName },
            {
              label: 'سند حسابداری',
              value: sale.voucherId ? (
                <Link className="text-primary" to={`/vouchers/${sale.voucherId}`}>
                  مشاهده سند
                </Link>
              ) : sale.channel === 'pos' ? (
                'پس از بستن شیفت'
              ) : (
                '—'
              ),
            },
            {
              label: 'فاکتور اصلی',
              value: sale.originalSaleId ? (
                <Link className="text-primary" to={`/sales/${sale.originalSaleId}`}>
                  مشاهده
                </Link>
              ) : null,
            },
            {
              label: 'سامانه مؤدیان',
              value: tax ? (
                <Link to="/moadian" className="inline-flex flex-col gap-0.5">
                  <Badge tone={TAX_TONE[tax.status]}>{TAX_STATUS[tax.status]}</Badge>
                  {!tax.taxid.startsWith('LOCAL') && (
                    <span dir="ltr" className="num text-xs text-ink-2">
                      {tax.taxid}
                    </span>
                  )}
                </Link>
              ) : null,
            },
            { label: 'توضیحات', value: sale.note },
          ]}
        />
      </Card>
      <Card padded={false} className="mb-4">
        <DataTable
          rows={sale.lines}
          rowKey={(l) => l.id}
          columns={[
            { key: 'i', header: '#', cell: (l) => fa(l.lineNo) },
            { key: 'n', header: 'کالا', cell: (l) => l.name },
            { key: 'q', header: 'مقدار', align: 'end', cell: (l) => <Qty milli={l.qty} unit={l.unitName} /> },
            { key: 'p', header: 'قیمت واحد', align: 'end', cell: (l) => <Amount rial={l.unitPrice} /> },
            { key: 'd', header: 'تخفیف', align: 'end', cell: (l) => <Amount rial={l.discount} muted /> },
            { key: 'v', header: 'مالیات', align: 'end', cell: (l) => <Amount rial={l.vat} muted /> },
            { key: 't', header: 'مبلغ', align: 'end', cell: (l) => <Amount rial={l.total} /> },
            {
              key: 'r',
              header: 'مرجوع‌شده',
              align: 'end',
              cell: (l) => (l.returnedQty ? <Qty milli={l.returnedQty} /> : ''),
            },
          ]}
        />
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="پرداخت‌ها">
          {sale.payments.length ? (
            <ul className="text-sm">
              {sale.payments.map((p, i) => (
                <li key={i} className="flex justify-between py-1">
                  <span>{PAYMENT_METHODS[p.method]}</span>
                  <Amount rial={p.amount} />
                </li>
              ))}
              {sale.change > 0 && (
                <li className="flex justify-between py-1 text-ink-2">
                  <span>باقی‌مانده پرداختی به مشتری</span>
                  <Amount rial={sale.change} />
                </li>
              )}
            </ul>
          ) : (
            <p className="text-sm text-ink-3">به حساب مشتری</p>
          )}
        </Card>
        <Card title="جمع">
          <dl className="text-sm">
            {[
              ['جمع کل', sale.gross],
              ['تخفیف', -sale.discount],
              ['مالیات بر ارزش افزوده', sale.vat],
              ['گرد کردن', sale.rounding],
            ].map(([k, v]) => (
              <div key={k as string} className="flex justify-between py-1">
                <dt className="text-ink-2">{k}</dt>
                <dd>
                  <Amount rial={v as number} />
                </dd>
              </div>
            ))}
            <div className="mt-1 flex justify-between border-t border-line pt-2 text-base font-bold">
              <dt>مبلغ نهایی</dt>
              <dd>
                <Amount rial={sale.total} label />
              </dd>
            </div>
          </dl>
        </Card>
      </div>
      {returning && <InvoiceReturnDialog sale={sale} onClose={() => setReturning(false)} />}
    </>
  );
}

function InvoiceReturnDialog({ sale, onClose }: { sale: SaleDetail; onClose: () => void }) {
  const nav = useNavigate();
  const [qty, setQty] = useState<Record<number, number | null>>({});
  const [date, setDate] = useState<string | null>(todayIso());
  const lines = Object.entries(qty)
    .filter(([, q]) => q && q > 0)
    .map(([id, q]) => ({ saleLineId: Number(id), qty: q! }));
  const save = useAction(
    () => api.post<SaleDetail>('/invoice-returns', { originalSaleId: sale.id, date, lines }),
    {
      success: 'برگشت از فروش ثبت شد',
      onSuccess: (r) => {
        onClose();
        nav(`/sales/${r.id}`);
      },
    },
  );
  return (
    <Dialog
      open
      size="lg"
      onClose={onClose}
      title={`برگشت از فاکتور ${fa(sale.number)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            انصراف
          </Button>
          <Button loading={save.isPending} disabled={!lines.length} onClick={() => save.mutate(undefined)}>
            ثبت برگشت
          </Button>
        </>
      }
    >
      <div className="mb-4 w-44">
        <Field label="تاریخ">{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field>
      </div>
      <DataTable
        rows={sale.lines.filter((l) => l.returnedQty < l.qty)}
        rowKey={(l) => l.id}
        columns={[
          { key: 'n', header: 'کالا', cell: (l) => l.name },
          {
            key: 's',
            header: 'فروخته / مرجوع‌شده',
            cell: (l) => (
              <span className="num">
                {<Qty milli={l.qty} />} / {<Qty milli={l.returnedQty} />}
              </span>
            ),
          },
          {
            key: 'q',
            header: 'مقدار برگشتی',
            cell: (l) => (
              <QtyInput
                value={qty[l.id] ?? null}
                onChange={(v) => setQty({ ...qty, [l.id]: v })}
                unit={l.unitName}
              />
            ),
          },
        ]}
      />
    </Dialog>
  );
}

const invoiceConfig = (vatRateBp: number) => ({
  priceOf: wholesaleOf,
  discount: true,
  vatRateBp,
  pickerPrice: 'wholesalePrice' as const,
  priceLabel: 'قیمت عمده واحد',
});

export function InvoicePage() {
  const nav = useNavigate();
  const settings = useSettings();
  const [customer, setCustomer] = useState<{ id: number; label: string } | null>(null);
  const [warehouseId, setWarehouseId] = useState<number | null>(null);
  const [date, setDate] = useState<string | null>(todayIso());
  const [lines, setLines] = useState<DocLine[]>([]);
  const [invoiceDiscount, setInvoiceDiscount] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const config = invoiceConfig(settings?.tax.vatRateBp ?? 1000);
  const problem = linesProblem(lines, config, invoiceDiscount ?? 0);
  const save = useAction(
    () =>
      api.post<SaleDetail>('/invoices', {
        date,
        customerId: customer?.id,
        warehouseId,
        invoiceDiscount: invoiceDiscount ?? undefined,
        note: note || undefined,
        lines: lines.map((l) => ({
          productId: l.product.id,
          unitId: l.unitId,
          qty: l.qty ?? 0,
          unitPrice: l.price ?? 0,
          discount: l.discount ?? undefined,
        })),
      }),
    {
      success: (r) => `فاکتور ${fa(r.number)} صادر شد`,
      onSuccess: (r) => nav(`/sales/${r.id}`),
      onError: (e) => setErrors(e.fields),
    },
  );
  return (
    <>
      <PageHeader
        back={<BackLink to="/sales">فروش</BackLink>}
        title="فاکتور فروش عمده"
        subtitle="قیمت‌ها بدون مالیات؛ مالیات بر ارزش افزوده به جمع اضافه می‌شود و مبلغ به حساب مشتری می‌رود"
      />
      <div className="flex flex-col gap-4">
        <FormSection title="مشخصات فاکتور">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Field label="مشتری" required error={errors.customerId}>
              {() => (
                <PartyPicker
                  partyRole="customer"
                  value={customer}
                  onPick={setCustomer}
                  invalid={!!errors.customerId}
                  autoFocus
                />
              )}
            </Field>
            <Field label="انبار" required>
              {(id) => <WarehouseSelect id={id} value={warehouseId} onChange={setWarehouseId} />}
            </Field>
            <Field label="تاریخ">{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field>
          </div>
        </FormSection>
        <LinesEditor lines={lines} onChange={setLines} config={config} errors={errors} autoFocus={false} />
        <div className="flex flex-col-reverse items-start justify-between gap-4 md:flex-row">
          <div className="grid w-full max-w-md grid-cols-1 gap-4">
            <Field label="تخفیف کل فاکتور" error={problem ?? undefined}>
              {(id) => (
                <MoneyInput
                  id={id}
                  value={invoiceDiscount}
                  invalid={!!problem}
                  onChange={setInvoiceDiscount}
                />
              )}
            </Field>
            <Field label="توضیحات">
              {(id) => <TextInput id={id} value={note} onChange={(e) => setNote(e.target.value)} />}
            </Field>
          </div>
          <Card className="w-full max-w-sm">
            <TotalsBox
              lines={lines}
              config={config}
              invoiceDiscount={invoiceDiscount ?? 0}
              className="max-w-none"
            />
            <Button
              className="mt-4 w-full"
              size="lg"
              loading={save.isPending}
              disabled={!!problem || !lines.length || !customer}
              onClick={() => save.mutate(undefined)}
            >
              صدور فاکتور
            </Button>
          </Card>
        </div>
      </div>
    </>
  );
}

export function ShiftsPage() {
  const s = useListState({ status: '', from: null as string | null, to: null as string | null });
  const list = useApi<Page<ShiftSummary>>('/shifts', s.query);
  const [open, setOpen] = useState<ShiftSummary | null>(null);
  return (
    <>
      <PageHeader
        title="شیفت‌های صندوق"
        subtitle="هر شیفت هنگام بستن، یک سند حسابداری تجمیعی می‌سازد"
        actions={
          <ExportButton<ShiftSummary>
            name="شیفت‌ها"
            rows={() => allPages<ShiftSummary>('/shifts', s.query)}
            columns={[
              { key: 'id', header: 'شیفت', kind: 'number', sum: false, value: (r) => r.id },
              { key: 'register', header: 'صندوق', value: (r) => r.registerName },
              { key: 'user', header: 'صندوقدار', value: (r) => r.userName },
              { key: 'opened', header: 'شروع', kind: 'datetime', value: (r) => r.openedAt },
              { key: 'closed', header: 'پایان', kind: 'datetime', value: (r) => r.closedAt },
              { key: 'status', header: 'وضعیت', value: (r) => (r.status === 'open' ? 'باز' : 'بسته') },
              { key: 'count', header: 'رسید', kind: 'number', value: (r) => r.salesCount },
              {
                key: 'returns',
                header: 'مرجوعی',
                kind: 'number',
                optional: true,
                value: (r) => r.returnsCount,
              },
              {
                key: 'sales',
                header: 'فروش خالص',
                kind: 'money',
                value: (r) => r.salesTotal - r.returnsTotal,
              },
              ...(Object.keys(PAYMENT_METHODS) as (keyof typeof PAYMENT_METHODS)[]).map((m) => ({
                key: m,
                header: PAYMENT_METHODS[m],
                kind: 'money' as const,
                optional: true,
                value: (r: ShiftSummary) => r.byMethod[m] ?? 0,
              })),
              {
                key: 'opening',
                header: 'موجودی اول',
                kind: 'money',
                optional: true,
                value: (r) => r.openingCash,
              },
              { key: 'expected', header: 'نقد مورد انتظار', kind: 'money', value: (r) => r.expectedCash },
              { key: 'counted', header: 'نقد شمرده‌شده', kind: 'money', value: (r) => r.countedCash },
              { key: 'variance', header: 'کسری / اضافه', kind: 'money', value: (r) => r.variance },
            ]}
          />
        }
      />
      <Card padded={false}>
        <Toolbar>
          <Select
            className="w-auto"
            value={s.filters.status}
            onChange={(e) => s.setFilter('status', e.target.value)}
          >
            <option value="">همه</option>
            <option value="open">باز</option>
            <option value="closed">بسته</option>
          </Select>
          <DateRange
            from={s.filters.from}
            to={s.filters.to}
            onChange={(r) => {
              s.setFilter('from', r.from);
              s.setFilter('to', r.to);
            }}
          />
        </Toolbar>
        <DataTable
          rows={list.data?.rows}
          rowKey={(r) => r.id}
          loading={list.isFetching}
          onRowClick={setOpen}
          columns={[
            { key: 'id', header: 'شیفت', cell: (r) => <span className="num">{fa(r.id)}</span> },
            { key: 'r', header: 'صندوق', cell: (r) => r.registerName },
            { key: 'u', header: 'صندوقدار', cell: (r) => r.userName },
            { key: 'o', header: 'شروع', cell: (r) => <JDateTime at={r.openedAt} /> },
            {
              key: 'st',
              header: 'وضعیت',
              cell: (r) => (r.status === 'open' ? <Badge tone="good">باز</Badge> : <Badge>بسته</Badge>),
            },
            { key: 'n', header: 'رسید', align: 'end', cell: (r) => fa(r.salesCount) },
            {
              key: 's',
              header: 'فروش',
              align: 'end',
              cell: (r) => <Amount rial={r.salesTotal - r.returnsTotal} />,
            },
            {
              key: 'v',
              header: 'کسری / اضافه',
              align: 'end',
              cell: (r) =>
                r.variance === null ? (
                  '—'
                ) : (
                  <Amount
                    rial={r.variance}
                    className={r.variance < 0 ? 'text-bad-ink' : r.variance > 0 ? 'text-good-ink' : undefined}
                  />
                ),
            },
          ]}
        />
        {list.data && <Pagination page={s.page} pageSize={50} total={list.data.total} onPage={s.setPage} />}
      </Card>
      {open && (
        <Dialog open onClose={() => setOpen(null)} title={`شیفت ${fa(open.id)} — ${open.registerName}`}>
          <ShiftReport shift={open} />
        </Dialog>
      )}
    </>
  );
}

/** Z-report figures of a shift (also printed at the register when the shift closes). */
export function ShiftReport({ shift }: { shift: ShiftSummary }) {
  const rows: [string, number | null][] = [
    ['موجودی اول شیفت', shift.openingCash],
    ...Object.entries(shift.byMethod)
      // Cash always; other methods only when the shift used them.
      .filter(([m, v]) => m === 'cash' || v !== 0)
      .map(
        ([m, v]) => [`دریافت ${PAYMENT_METHODS[m as keyof typeof PAYMENT_METHODS]}`, v] as [string, number],
      ),
    ['مرجوعی‌ها', -shift.returnsTotal],
    ['نقد مورد انتظار در صندوق', shift.expectedCash],
    ['نقد شمارش‌شده', shift.countedCash],
    ['کسری / اضافه صندوق', shift.variance],
  ];
  return (
    <div className="text-sm">
      <p className="mb-3 text-ink-2">
        {shift.userName} · <JDateTime at={shift.openedAt} /> تا{' '}
        {shift.closedAt ? <JDateTime at={shift.closedAt} /> : 'اکنون'} · {fa(shift.salesCount)} رسید
      </p>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between border-b border-line py-1.5">
            <dt className="text-ink-2">{k}</dt>
            <dd>{v === null ? '—' : <Amount rial={v} />}</dd>
          </div>
        ))}
      </dl>
      {shift.voucherId && (
        <Link to={`/vouchers/${shift.voucherId}`} className="mt-3 inline-block text-primary">
          سند حسابداری شیفت
        </Link>
      )}
    </div>
  );
}
