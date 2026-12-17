// Quotes (پیش‌فاکتور): the list, one quote (print, edit, issue the invoice, cancel) and the form. A quote
// is priced like the wholesale invoice it becomes and posts nothing until the customer accepts.

import { useQuery } from '@tanstack/react-query';
import { Ban, FileCheck2, FilePlus2, Pencil } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Page } from '#contracts/common.ts';
import { QUOTE_STATUS, type Quote, type QuoteRow, type QuoteStatus } from '#contracts/sales.ts';
import { addDays, todayIso } from '#iran/jalali.ts';
import { lineAmount } from '#iran/money.ts';
import {
  Alert,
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
  JDate,
  MoneyInput,
  PageHeader,
  PageSkeleton,
  Pagination,
  Qty,
  SearchBox,
  Select,
  TextInput,
  type Tone,
  useFeedback,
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
import { loadProduct, PartyPicker, WarehouseSelect } from '../components/pickers.tsx';
import { api } from '../lib/api.ts';
import { useAction, useApi, useListState, useSettings } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';

const TONE: Record<QuoteStatus, Tone> = { open: 'info', invoiced: 'good', cancelled: 'neutral' };

/** An open quote whose prices no longer hold. */
export const expired = (q: Pick<Quote, 'status' | 'validUntil'>, today = todayIso()) =>
  q.status === 'open' && !!q.validUntil && q.validUntil < today;

function StatusBadge({ quote }: { quote: Pick<Quote, 'status' | 'validUntil'> }) {
  if (expired(quote))
    return (
      <Badge tone="warn" dot>
        اعتبار گذشته
      </Badge>
    );
  return (
    <Badge tone={TONE[quote.status]} dot>
      {QUOTE_STATUS[quote.status]}
    </Badge>
  );
}

export function QuotesPage() {
  const nav = useNavigate();
  const { can } = useSession();
  const s = useListState({ status: '', from: null as string | null, to: null as string | null });
  const list = useApi<Page<QuoteRow>>('/quotes', s.query);
  const columns: Column<QuoteRow>[] = [
    { key: 'n', header: 'شماره', cell: (r) => <span className="num font-medium">{fa(r.number)}</span> },
    { key: 'd', header: 'تاریخ', cell: (r) => <JDate iso={r.date} /> },
    { key: 'c', header: 'مشتری', cell: (r) => r.customerName },
    {
      key: 'v',
      header: 'اعتبار تا',
      cell: (r) => (r.validUntil ? <JDate iso={r.validUntil} /> : <span className="text-ink-3">—</span>),
    },
    { key: 'i', header: 'اقلام', align: 'end', cell: (r) => fa(r.itemCount) },
    { key: 't', header: 'مبلغ', align: 'end', cell: (r) => <Amount rial={r.total} /> },
    {
      key: 's',
      header: 'وضعیت',
      cell: (r) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <StatusBadge quote={r} />
          {r.saleNumber && <span className="num text-xs text-ink-2">فاکتور {fa(r.saleNumber)}</span>}
        </span>
      ),
    },
  ];
  return (
    <>
      <PageHeader
        title="پیش‌فاکتورها"
        subtitle="قیمت پیشنهادی به مشتری؛ با پذیرش مشتری، با یک دکمه فاکتور فروش می‌شود"
        actions={
          <>
            <ExportButton<QuoteRow>
              name="پیش‌فاکتورها"
              rows={() => allPages<QuoteRow>('/quotes', s.query)}
              columns={[
                { key: 'number', header: 'شماره', kind: 'number', sum: false, value: (r) => r.number },
                { key: 'date', header: 'تاریخ', kind: 'date', value: (r) => r.date },
                { key: 'customer', header: 'مشتری', value: (r) => r.customerName },
                { key: 'valid', header: 'اعتبار تا', kind: 'date', value: (r) => r.validUntil },
                { key: 'items', header: 'اقلام', kind: 'number', optional: true, value: (r) => r.itemCount },
                { key: 'total', header: 'مبلغ', kind: 'money', value: (r) => r.total },
                {
                  key: 'status',
                  header: 'وضعیت',
                  value: (r) => (expired(r) ? 'اعتبار گذشته' : QUOTE_STATUS[r.status]),
                },
                {
                  key: 'sale',
                  header: 'شماره فاکتور',
                  kind: 'number',
                  sum: false,
                  optional: true,
                  value: (r) => r.saleNumber,
                },
              ]}
            />
            {can('sales.write') && (
              <Button icon={<FilePlus2 className="size-4.5" />} onClick={() => nav('/quotes/new')}>
                پیش‌فاکتور جدید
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
            aria-label="وضعیت"
            value={s.filters.status}
            onChange={(e) => s.setFilter('status', e.target.value)}
          >
            <option value="">همه وضعیت‌ها</option>
            {(Object.keys(QUOTE_STATUS) as QuoteStatus[]).map((k) => (
              <option key={k} value={k}>
                {QUOTE_STATUS[k]}
              </option>
            ))}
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
          onRowClick={(r) => nav(`/quotes/${r.id}`)}
          empty="هنوز پیش‌فاکتوری ثبت نشده است"
        />
        {list.data && <Pagination page={s.page} pageSize={50} total={list.data.total} onPage={s.setPage} />}
      </Card>
    </>
  );
}

/** Gross, discount (lines and the whole quote), VAT and the payable amount, as stored. */
export function quoteTotals(q: Pick<Quote, 'lines' | 'base' | 'vat' | 'total'>) {
  const gross = q.lines.reduce((a, l) => a + lineAmount(l.unitPrice, l.qty), 0);
  return { gross, discount: gross - q.base, vat: q.vat, total: q.total };
}

export function QuotePage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useSession();
  const { confirm } = useFeedback();
  const quote = useApi<Quote>(`/quotes/${id}`).data;
  const [invoicing, setInvoicing] = useState(false);
  const cancel = useAction(() => api.post<Quote>(`/quotes/${id}/cancel`), { success: 'پیش‌فاکتور لغو شد' });
  if (!quote || String(quote.id) !== id) return <PageSkeleton />;
  const editable = quote.status === 'open' && can('sales.write');
  const t = quoteTotals(quote);
  return (
    <>
      <PageHeader
        back={<BackLink to="/quotes">پیش‌فاکتورها</BackLink>}
        title={`پیش‌فاکتور شماره ${fa(quote.number)}`}
        actions={
          <>
            {editable && (
              <Button
                variant="ghost"
                icon={<Ban className="size-4" />}
                loading={cancel.isPending}
                onClick={async () => {
                  if (
                    await confirm({
                      title: 'لغو پیش‌فاکتور',
                      message: `پیش‌فاکتور ${fa(quote.number)} لغو می‌شود و دیگر فاکتور نمی‌شود. ادامه می‌دهید؟`,
                      confirmLabel: 'لغو پیش‌فاکتور',
                      danger: true,
                    })
                  )
                    cancel.mutate(undefined);
                }}
              >
                لغو
              </Button>
            )}
            {editable && (
              <Button
                variant="secondary"
                icon={<Pencil className="size-4" />}
                onClick={() => nav(`/quotes/${quote.id}/edit`)}
              >
                ویرایش
              </Button>
            )}
            <PrintButton href={`/print/quote/${quote.id}`} />
            {editable && (
              <Button icon={<FileCheck2 className="size-4.5" />} onClick={() => setInvoicing(true)}>
                صدور فاکتور
              </Button>
            )}
          </>
        }
      />
      <div className="flex flex-col gap-4">
        {expired(quote) && (
          <Alert tone="warn" title="اعتبار این پیش‌فاکتور گذشته است">
            پیش از صدور فاکتور، قیمت‌ها را با «ویرایش» به‌روز کنید یا اعتبار را تمدید کنید.
          </Alert>
        )}
        <Card>
          <DescriptionList
            columns={4}
            items={[
              {
                label: 'مشتری',
                value: can('parties.read') ? (
                  <Link className="text-primary" to={`/parties/${quote.customerId}`}>
                    {quote.customerName}
                  </Link>
                ) : (
                  quote.customerName
                ),
              },
              { label: 'تاریخ', value: <JDate iso={quote.date} /> },
              {
                label: 'اعتبار تا',
                value: quote.validUntil ? <JDate iso={quote.validUntil} /> : 'بدون تاریخ',
              },
              { label: 'وضعیت', value: <StatusBadge quote={quote} /> },
              {
                label: 'فاکتور فروش',
                value: quote.saleId ? (
                  <Link className="text-primary" to={`/sales/${quote.saleId}`}>
                    فاکتور {fa(quote.saleNumber ?? 0)}
                  </Link>
                ) : null,
              },
              { label: 'توضیحات', value: quote.note },
            ]}
          />
        </Card>
        <Card padded={false}>
          <DataTable
            rows={quote.lines}
            rowKey={(_, i) => i}
            columns={[
              { key: 'n', header: 'کالا', cell: (l) => l.productName },
              {
                key: 'q',
                header: 'مقدار',
                align: 'end',
                cell: (l) => <Qty milli={l.qty} unit={l.unitName} />,
              },
              { key: 'p', header: 'قیمت واحد', align: 'end', cell: (l) => <Amount rial={l.unitPrice} /> },
              { key: 'd', header: 'تخفیف', align: 'end', cell: (l) => <Amount rial={l.discount} muted /> },
              { key: 'v', header: 'مالیات', align: 'end', cell: (l) => <Amount rial={l.vat} muted /> },
              { key: 't', header: 'مبلغ', align: 'end', cell: (l) => <Amount rial={l.total} /> },
            ]}
          />
        </Card>
        <Card className="w-full max-w-sm self-end" title="جمع">
          <dl className="text-sm">
            {(
              [
                ['جمع ردیف‌ها', t.gross],
                ['تخفیف', -t.discount],
                ['مالیات بر ارزش افزوده', t.vat],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="flex justify-between py-1">
                <dt className="text-ink-2">{k}</dt>
                <dd>
                  <Amount rial={v} />
                </dd>
              </div>
            ))}
            <div className="mt-1 flex justify-between border-t border-line pt-2 text-base font-bold">
              <dt>مبلغ قابل پرداخت</dt>
              <dd>
                <Amount rial={t.total} label />
              </dd>
            </div>
          </dl>
        </Card>
      </div>
      {invoicing && <InvoiceQuoteDialog quote={quote} onClose={() => setInvoicing(false)} />}
    </>
  );
}

function InvoiceQuoteDialog({ quote, onClose }: { quote: Quote; onClose: () => void }) {
  const nav = useNavigate();
  const [warehouseId, setWarehouseId] = useState<number | null>(null);
  const [date, setDate] = useState<string | null>(todayIso());
  const save = useAction(
    () => api.post<Quote>(`/quotes/${quote.id}/invoice`, { warehouseId, date: date ?? undefined }),
    {
      success: (q) => `فاکتور ${fa(q.saleNumber ?? 0)} صادر شد`,
      onSuccess: (q) => {
        onClose();
        if (q.saleId) nav(`/sales/${q.saleId}`);
      },
    },
  );
  return (
    <Dialog
      open
      onClose={onClose}
      title={`صدور فاکتور از پیش‌فاکتور ${fa(quote.number)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            انصراف
          </Button>
          <Button loading={save.isPending} disabled={!warehouseId} onClick={() => save.mutate(undefined)}>
            صدور فاکتور
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm leading-6 text-ink-2">
        فاکتور فروش با همان قیمت‌ها و تخفیف‌ها صادر می‌شود: کالا از انبار کم و{' '}
        <Amount rial={quote.total} label /> به حساب {quote.customerName} بدهکار می‌شود.
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="انبار" required>
          {(id) => <WarehouseSelect id={id} value={warehouseId} onChange={setWarehouseId} />}
        </Field>
        <Field label="تاریخ فاکتور">{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field>
      </div>
    </Dialog>
  );
}

const quoteConfig = (vatRateBp: number) => ({
  priceOf: wholesaleOf,
  discount: true,
  vatRateBp,
  pickerPrice: 'wholesalePrice' as const,
  priceLabel: 'قیمت عمده واحد',
});

/** A new quote, or an open one to change (`/quotes/:id/edit`). */
export function QuoteFormPage() {
  const { id } = useParams();
  const quote = useApi<Quote>(id ? `/quotes/${id}` : null).data;
  const current = quote && String(quote.id) === id ? quote : undefined;
  // The quote's products as they are now (units, VAT exemption), to edit its lines.
  const lines = useQuery({
    queryKey: ['quote-lines', id],
    enabled: !!current,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async (): Promise<DocLine[]> => {
      const products = await Promise.all(current!.lines.map((l) => loadProduct(l.productId)));
      return current!.lines.map((l, i) => ({
        key: `q${i}`,
        product: products[i]!,
        unitId: l.unitId ?? products[i]!.unitId,
        qty: l.qty,
        price: l.unitPrice,
        discount: l.discount || null,
      }));
    },
  });
  if (!id) return <QuoteForm />;
  if (!current || !lines.data) return <PageSkeleton />;
  return <QuoteForm key={current.id} quote={current} initialLines={lines.data} />;
}

function QuoteForm({ quote, initialLines = [] }: { quote?: Quote; initialLines?: DocLine[] }) {
  const nav = useNavigate();
  const settings = useSettings();
  const today = todayIso();
  const [customer, setCustomer] = useState<{ id: number; label: string } | null>(
    quote ? { id: quote.customerId, label: quote.customerName } : null,
  );
  const [date, setDate] = useState<string | null>(quote?.date ?? today);
  const [validUntil, setValidUntil] = useState<string | null>(quote ? quote.validUntil : addDays(today, 7));
  const [lines, setLines] = useState<DocLine[]>(initialLines);
  const [invoiceDiscount, setInvoiceDiscount] = useState<number | null>(quote?.invoiceDiscount || null);
  const [note, setNote] = useState(quote?.note ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const config = quoteConfig(settings?.tax.vatRateBp ?? 1000);
  const problem = linesProblem(lines, config, invoiceDiscount ?? 0);
  const body = () => ({
    date: date ?? undefined,
    validUntil,
    customerId: customer?.id,
    invoiceDiscount: invoiceDiscount ?? undefined,
    note: note || undefined,
    lines: lines.map((l) => ({
      productId: l.product.id,
      unitId: l.unitId,
      qty: l.qty ?? 0,
      unitPrice: l.price ?? 0,
      discount: l.discount ?? undefined,
    })),
  });
  const save = useAction(
    () => (quote ? api.put<Quote>(`/quotes/${quote.id}`, body()) : api.post<Quote>('/quotes', body())),
    {
      success: (q) => (quote ? 'پیش‌فاکتور ذخیره شد' : `پیش‌فاکتور ${fa(q.number)} ثبت شد`),
      onSuccess: (q) => nav(`/quotes/${q.id}`, { replace: !!quote }),
      onError: (e) => setErrors(e.fields),
    },
  );
  return (
    <>
      <PageHeader
        back={
          <BackLink to={quote ? `/quotes/${quote.id}` : '/quotes'}>
            {quote ? `پیش‌فاکتور ${fa(quote.number)}` : 'پیش‌فاکتورها'}
          </BackLink>
        }
        title={quote ? `ویرایش پیش‌فاکتور ${fa(quote.number)}` : 'پیش‌فاکتور جدید'}
        subtitle="قیمت‌ها بدون مالیات؛ مالیات بر ارزش افزوده به جمع اضافه می‌شود. تا فاکتور نشود، سندی نمی‌خورد و از انبار کم نمی‌شود"
      />
      <div className="flex flex-col gap-4">
        <FormSection title="مشخصات پیش‌فاکتور">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Field label="مشتری" required error={errors.customerId}>
              {() => (
                <PartyPicker
                  partyRole="customer"
                  value={customer}
                  onPick={setCustomer}
                  invalid={!!errors.customerId}
                  autoFocus={!quote}
                />
              )}
            </Field>
            <Field label="تاریخ" error={errors.date}>
              {(id) => <DateInput id={id} value={date} onChange={setDate} />}
            </Field>
            <Field label="اعتبار تا" hint="خالی: بدون تاریخ" error={errors.validUntil}>
              {(id) => <DateInput id={id} value={validUntil} onChange={setValidUntil} />}
            </Field>
          </div>
        </FormSection>
        <LinesEditor lines={lines} onChange={setLines} config={config} errors={errors} autoFocus={false} />
        <div className="flex flex-col-reverse items-start justify-between gap-4 md:flex-row">
          <div className="grid w-full max-w-md grid-cols-1 gap-4">
            <Field label="تخفیف کل پیش‌فاکتور" error={problem ?? undefined}>
              {(id) => (
                <MoneyInput
                  id={id}
                  value={invoiceDiscount}
                  invalid={!!problem}
                  onChange={setInvoiceDiscount}
                />
              )}
            </Field>
            <Field label="توضیحات" hint="روی پیش‌فاکتور چاپ می‌شود؛ مثلاً شرایط پرداخت یا زمان تحویل">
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
              {quote ? 'ذخیره تغییرات' : 'ثبت پیش‌فاکتور'}
            </Button>
          </Card>
        </div>
      </div>
    </>
  );
}
