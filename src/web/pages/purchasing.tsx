// Purchase invoices from suppliers and returns to them: stock in at cost, VAT receivable, payable.

import { FilePlus2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Page } from '#contracts/common.ts';
import type { Purchase, PurchaseRow } from '#contracts/purchasing.ts';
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
  Field,
  fa,
  JDate,
  MoneyInput,
  PageHeader,
  Pagination,
  Qty,
  SearchBox,
  Select,
  TextInput,
} from '#ui/index.ts';
import { allPages, ExportButton } from '../components/export.tsx';
import { costOf, type DocLine, LinesEditor, linesProblem, TotalsBox } from '../components/lines-editor.tsx';
import { BackLink, FormSection, PrintButton, Toolbar } from '../components/page.tsx';
import { PartyPicker, WarehouseSelect } from '../components/pickers.tsx';
import { useAfterCreate, useFreshKey } from '../lib/after-create.ts';
import { api } from '../lib/api.ts';
import { useAction, useApi, useListState, useSettings } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';

/** A return to the supplier counts against purchases. */
const sign = (r: PurchaseRow) => (r.kind === 'return' ? -1 : 1);

export function PurchasesPage() {
  const nav = useNavigate();
  const { can } = useSession();
  const s = useListState({ kind: '', from: null as string | null, to: null as string | null });
  const list = useApi<Page<PurchaseRow> & { sum: number }>('/purchases', s.query);
  const columns: Column<PurchaseRow>[] = [
    { key: 'n', header: 'شماره', cell: (r) => <span className="num font-medium">{fa(r.number)}</span> },
    { key: 'd', header: 'تاریخ', cell: (r) => <JDate iso={r.date} /> },
    {
      key: 'k',
      header: 'نوع',
      cell: (r) =>
        r.kind === 'return' ? <Badge tone="warn">برگشت از خرید</Badge> : <Badge tone="primary">خرید</Badge>,
    },
    { key: 's', header: 'تأمین‌کننده', cell: (r) => r.supplierName },
    {
      key: 'r',
      header: 'شماره فاکتور فروشنده',
      cell: (r) => <span className="num">{r.supplierRef ? fa(r.supplierRef) : '—'}</span>,
    },
    { key: 'w', header: 'انبار', cell: (r) => r.warehouseName },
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
        title="فاکتورهای خرید"
        actions={
          <>
            <ExportButton<PurchaseRow>
              name="خرید"
              rows={() => allPages<PurchaseRow>('/purchases', s.query)}
              columns={[
                { key: 'number', header: 'شماره', kind: 'number', sum: false, value: (r) => r.number },
                { key: 'date', header: 'تاریخ', kind: 'date', value: (r) => r.date },
                {
                  key: 'kind',
                  header: 'نوع',
                  value: (r) => (r.kind === 'return' ? 'برگشت از خرید' : 'خرید'),
                },
                { key: 'supplier', header: 'تأمین‌کننده', value: (r) => r.supplierName },
                { key: 'ref', header: 'شماره فاکتور فروشنده', value: (r) => r.supplierRef },
                { key: 'warehouse', header: 'انبار', value: (r) => r.warehouseName },
                { key: 'items', header: 'اقلام', kind: 'number', optional: true, value: (r) => r.itemCount },
                {
                  key: 'gross',
                  header: 'مبلغ کالا',
                  kind: 'money',
                  optional: true,
                  value: (r) => sign(r) * r.gross,
                },
                {
                  key: 'discount',
                  header: 'تخفیف',
                  kind: 'money',
                  optional: true,
                  value: (r) => sign(r) * r.discount,
                },
                { key: 'vat', header: 'مالیات بر ارزش افزوده', kind: 'money', value: (r) => sign(r) * r.vat },
                { key: 'total', header: 'مبلغ', kind: 'money', value: (r) => sign(r) * r.total },
                { key: 'note', header: 'یادداشت', optional: true, value: (r) => r.note },
              ]}
            />
            {can('purchasing.write') && (
              <Button icon={<FilePlus2 className="size-4.5" />} onClick={() => nav('/purchases/new')}>
                ثبت خرید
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
            placeholder="شماره یا نام تأمین‌کننده…"
          />
          <Select
            className="w-auto"
            value={s.filters.kind}
            onChange={(e) => s.setFilter('kind', e.target.value)}
          >
            <option value="">خرید و برگشت</option>
            <option value="purchase">خرید</option>
            <option value="return">برگشت از خرید</option>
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
          onRowClick={(r) => nav(`/purchases/${r.id}`)}
        />
        {list.data && <Pagination page={s.page} pageSize={50} total={list.data.total} onPage={s.setPage} />}
      </Card>
    </>
  );
}

export function PurchasePage() {
  const { id } = useParams();
  const fresh = useFreshKey();
  if (id === 'new') return <PurchaseForm key={fresh} />;
  return <PurchaseView id={Number(id)} />;
}

function PurchaseView({ id }: { id: number }) {
  const nav = useNavigate();
  const { can } = useSession();
  const p = useApi<Purchase>(`/purchases/${id}`).data;
  if (!p) return <div className="py-20 text-center text-ink-3">در حال بارگذاری…</div>;
  return (
    <>
      <PageHeader
        back={<BackLink to="/purchases">خریدها</BackLink>}
        title={`${p.kind === 'return' ? 'برگشت از خرید' : 'فاکتور خرید'} شماره ${fa(p.number)}`}
        actions={
          <>
            {p.kind === 'purchase' && can('purchasing.write') && (
              <Button
                variant="secondary"
                icon={<Undo2 className="size-4" />}
                onClick={() => nav(`/purchases/new?returnOf=${p.id}`)}
              >
                برگشت از این خرید
              </Button>
            )}
            <PrintButton href={`/print/purchase/${p.id}`} />
          </>
        }
      />
      <Card className="mb-4">
        <DescriptionList
          columns={4}
          items={[
            { label: 'تاریخ', value: <JDate iso={p.date} /> },
            {
              label: 'تأمین‌کننده',
              value: (
                <Link className="text-primary" to={`/parties/${p.supplierId}`}>
                  {p.supplierName}
                </Link>
              ),
            },
            { label: 'انبار', value: p.warehouseName },
            { label: 'شماره فاکتور فروشنده', value: p.supplierRef },
            {
              label: 'سند حسابداری',
              value: p.voucherId ? (
                <Link className="text-primary" to={`/vouchers/${p.voucherId}`}>
                  مشاهده سند
                </Link>
              ) : (
                '—'
              ),
            },
            { label: 'توضیحات', value: p.note },
          ]}
        />
      </Card>
      <Card padded={false}>
        <DataTable
          rows={p.lines}
          rowKey={(l) => l.lineNo}
          columns={[
            { key: 'i', header: '#', cell: (l) => fa(l.lineNo) },
            { key: 'n', header: 'کالا', cell: (l) => l.name },
            { key: 'q', header: 'مقدار', align: 'end', cell: (l) => <Qty milli={l.qty} unit={l.unitName} /> },
            { key: 'c', header: 'بهای واحد', align: 'end', cell: (l) => <Amount rial={l.unitCost} /> },
            { key: 'd', header: 'تخفیف', align: 'end', cell: (l) => <Amount rial={l.discount} muted /> },
            { key: 'v', header: 'مالیات', align: 'end', cell: (l) => <Amount rial={l.vat} muted /> },
            {
              key: 't',
              header: 'مبلغ',
              align: 'end',
              cell: (l) => <Amount rial={l.total} />,
              footer: <Amount rial={p.total} label />,
            },
          ]}
        />
      </Card>
    </>
  );
}

function PurchaseForm() {
  const settings = useSettings();
  const returnOf = Number(new URLSearchParams(location.search).get('returnOf')) || null;
  const original = useApi<Purchase>(returnOf ? `/purchases/${returnOf}` : null).data;
  const [supplier, setSupplier] = useState<{ id: number; label: string } | null>(null);
  const [warehouseId, setWarehouseId] = useState<number | null>(null);
  const [date, setDate] = useState<string | null>(todayIso());
  const [supplierRef, setSupplierRef] = useState('');
  const [lines, setLines] = useState<DocLine[]>([]);
  const [invoiceDiscount, setInvoiceDiscount] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const config = {
    priceOf: costOf,
    discount: true,
    vatRateBp: settings?.tax.vatRateBp ?? 1000,
    pickerPrice: 'lastCost' as const,
    priceLabel: 'بهای خرید واحد',
  };
  const supplierOption =
    supplier ?? (original ? { id: original.supplierId, label: original.supplierName } : null);
  const problem = linesProblem(lines, config, invoiceDiscount ?? 0);
  const created = useAfterCreate();
  const save = useAction(
    () =>
      api.post<{ id: number }>('/purchases', {
        kind: returnOf ? 'return' : 'purchase',
        originalId: returnOf ?? undefined,
        date,
        supplierId: supplierOption?.id,
        warehouseId: warehouseId ?? original?.warehouseId,
        supplierRef: supplierRef || undefined,
        invoiceDiscount: invoiceDiscount ?? undefined,
        lines: lines.map((l) => ({
          productId: l.product.id,
          unitId: l.unitId,
          qty: l.qty ?? 0,
          unitCost: l.price ?? 0,
          discount: l.discount ?? undefined,
        })),
      }),
    {
      onSuccess: (r) =>
        created({
          noun: returnOf ? 'برگشت از خرید' : 'فاکتور خرید',
          list: '/purchases',
          open: `/purchases/${r.id}`,
        }),
      onError: (e) => setErrors(e.fields),
    },
  );
  return (
    <>
      <PageHeader
        back={<BackLink to="/purchases">خریدها</BackLink>}
        title={returnOf ? `برگشت از خرید شماره ${fa(original?.number ?? '')}` : 'ثبت فاکتور خرید'}
        subtitle="بهای خرید بدون مالیات وارد می‌شود؛ میانگین بهای کالا و آخرین قیمت خرید به‌روز می‌شود"
      />
      <div className="flex flex-col gap-4">
        <FormSection title="مشخصات">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <Field label="تأمین‌کننده" required error={errors.supplierId}>
              {() => (
                <PartyPicker
                  partyRole="supplier"
                  value={supplierOption}
                  onPick={setSupplier}
                  invalid={!!errors.supplierId}
                />
              )}
            </Field>
            <Field label="انبار" required>
              {(id) => (
                <WarehouseSelect
                  id={id}
                  value={warehouseId ?? original?.warehouseId ?? null}
                  onChange={setWarehouseId}
                />
              )}
            </Field>
            <Field label="تاریخ">{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field>
            <Field label="شماره فاکتور فروشنده">
              {(id) => (
                <TextInput
                  id={id}
                  dir="ltr"
                  value={supplierRef}
                  onChange={(e) => setSupplierRef(e.target.value)}
                />
              )}
            </Field>
          </div>
        </FormSection>
        <LinesEditor lines={lines} onChange={setLines} config={config} errors={errors} />
        <div className="flex flex-col-reverse items-start justify-between gap-4 md:flex-row">
          <div className="w-full max-w-xs">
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
              disabled={!!problem || !lines.length}
              onClick={() => save.mutate(undefined)}
            >
              {returnOf ? 'ثبت برگشت از خرید' : 'ثبت خرید'}
            </Button>
          </Card>
        </div>
      </div>
    </>
  );
}
