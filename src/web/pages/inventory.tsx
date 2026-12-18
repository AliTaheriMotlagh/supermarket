// Stock on hand and its value, the kardex of one product, stock documents (opening, surplus, waste,
// transfer), stocktaking with a scanner, and warehouses.

import { ClipboardCheck, FilePlus2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Page } from '#contracts/common.ts';
import {
  type KardexRow,
  STOCK_DOC_KINDS,
  type StockDoc,
  type StockDocKind,
  type StockRow,
  type Warehouse,
} from '#contracts/inventory.ts';
import { todayIso } from '#iran/jalali.ts';
import {
  Amount,
  Badge,
  Button,
  Card,
  Checkbox,
  type Column,
  DataTable,
  DateInput,
  DateRange,
  DescriptionList,
  Dialog,
  Field,
  fa,
  JDate,
  JDateTime,
  PageHeader,
  Pagination,
  type PickerOption,
  Qty,
  QtyInput,
  SearchBox,
  Select,
  TextInput,
  useFeedback,
} from '#ui/index.ts';
import { CameraScanButton } from '../components/camera-scan.tsx';
import { EntityPage } from '../components/crud.tsx';
import { allPages, ExportButton } from '../components/export.tsx';
import { costOf, type DocLine, LinesEditor } from '../components/lines-editor.tsx';
import { BackLink, FormSection, Toolbar } from '../components/page.tsx';
import { ProductPicker, WarehouseSelect } from '../components/pickers.tsx';
import { useAfterCreate, useFreshKey } from '../lib/after-create.ts';
import { api } from '../lib/api.ts';
import { useAction, useApi, useListState } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';
import { useCategoryOptions } from './catalog.tsx';

export function StockPage() {
  const s = useListState({
    warehouseId: null as number | null,
    categoryId: null as number | null,
    belowMin: '',
  });
  const list = useApi<Page<StockRow> & { totalValue: number }>('/stock', s.query);
  const warehouses = useApi<Warehouse[]>('/warehouses').data ?? [];
  const categories = useCategoryOptions();
  const columns: Column<StockRow>[] = [
    { key: 'c', header: 'کد', cell: (r) => <span className="num text-ink-2">{fa(r.code)}</span> },
    {
      key: 'n',
      header: 'کالا',
      cell: (r) => (
        <Link to={`/kardex?productId=${r.productId}`} className="hover:text-primary">
          {r.name}
        </Link>
      ),
    },
    { key: 'g', header: 'گروه', cell: (r) => <span className="text-ink-2">{r.categoryName ?? '—'}</span> },
    {
      key: 'q',
      header: 'موجودی',
      align: 'end',
      cell: (r) => (
        <Qty
          milli={r.qty}
          unit={r.unitName}
          className={r.qty < r.minStock ? 'font-semibold text-bad-ink' : undefined}
        />
      ),
    },
    { key: 'a', header: 'میانگین بها', align: 'end', cell: (r) => <Amount rial={r.avgCost} /> },
    {
      key: 'v',
      header: 'ارزش موجودی',
      align: 'end',
      cell: (r) => <Amount rial={r.value} />,
      footer: list.data && <Amount rial={list.data.totalValue} label />,
    },
  ];
  return (
    <>
      <PageHeader
        title="موجودی کالا"
        subtitle="ارزش‌گذاری به روش میانگین موزون متحرک"
        actions={
          <ExportButton<StockRow>
            name="موجودی کالا"
            rows={() => allPages<StockRow>('/stock', s.query)}
            columns={[
              { key: 'code', header: 'کد', value: (r) => r.code },
              { key: 'name', header: 'کالا', value: (r) => r.name },
              { key: 'category', header: 'گروه', value: (r) => r.categoryName },
              { key: 'qty', header: 'موجودی', kind: 'qty', value: (r) => r.qty },
              { key: 'unit', header: 'واحد', value: (r) => r.unitName },
              {
                key: 'min',
                header: 'حداقل موجودی',
                kind: 'qty',
                optional: true,
                sum: false,
                value: (r) => r.minStock,
              },
              { key: 'avg', header: 'میانگین بها', kind: 'money', sum: false, value: (r) => r.avgCost },
              { key: 'value', header: 'ارزش موجودی', kind: 'money', value: (r) => r.value },
            ]}
          />
        }
      />
      <Card padded={false}>
        <Toolbar>
          <SearchBox className="w-full sm:w-64" value={s.q} onChange={s.setQ} placeholder="نام یا کد کالا…" />
          <Select
            className="w-auto"
            value={s.filters.warehouseId ?? ''}
            onChange={(e) => s.setFilter('warehouseId', e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">همه انبارها</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </Select>
          <Select
            className="w-auto min-w-44"
            value={s.filters.categoryId ?? ''}
            onChange={(e) => s.setFilter('categoryId', e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">همه گروه‌ها</option>
            {categories.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
          <Checkbox
            label="فقط کمتر از حداقل"
            checked={s.filters.belowMin === 'true'}
            onChange={(v) => s.setFilter('belowMin', v ? 'true' : '')}
          />
        </Toolbar>
        <DataTable
          columns={columns}
          rows={list.data?.rows}
          rowKey={(r) => r.productId}
          loading={list.isFetching}
        />
        {list.data && <Pagination page={s.page} pageSize={50} total={list.data.total} onPage={s.setPage} />}
      </Card>
    </>
  );
}

const DOC_LABEL: Record<string, string> = {
  ...STOCK_DOC_KINDS,
  sale: 'فروش',
  sale_return: 'مرجوعی فروش',
  purchase: 'خرید',
  purchase_return: 'برگشت از خرید',
};
const docLink = (r: KardexRow) =>
  r.docType === 'sale' || r.docType === 'sale_return'
    ? `/sales/${r.docId}`
    : r.docType.startsWith('purchase')
      ? `/purchases/${r.docId}`
      : `/stock-docs/${r.docId}`;

export function KardexPage() {
  const initial = Number(new URLSearchParams(location.search).get('productId')) || null;
  const [product, setProduct] = useState<PickerOption | null>(initial ? { id: initial, label: '' } : null);
  const [warehouseId, setWarehouseId] = useState<number | null>(null);
  const [range, setRange] = useState<{ from: string | null; to: string | null }>({ from: null, to: null });
  const warehouses = useApi<Warehouse[]>('/warehouses').data ?? [];
  const data = useApi<{ opening: { qty: number; value: number }; rows: KardexRow[] }>(
    product ? '/stock/kardex' : null,
    { productId: product?.id, warehouseId, ...range },
  );
  const name = useApi<{ name: string; unitName: string }>(product ? `/products/${product.id}` : null).data;
  return (
    <>
      <PageHeader
        title="کاردکس کالا"
        subtitle={name ? `${name.name} — هر ورود و خروج با مانده تعداد و ارزش` : 'گردش یک کالا در انبار'}
        actions={
          data.data &&
          name && (
            <ExportButton<KardexRow | null>
              name={`کاردکس ${name.name}`}
              // The first row is the balance brought forward from before the period.
              rows={[null, ...data.data.rows]}
              defaults={{ totals: false }}
              columns={[
                { key: 'date', header: 'تاریخ', kind: 'date', value: (r) => r?.date ?? range.from },
                { key: 'at', header: 'زمان', kind: 'datetime', optional: true, value: (r) => r?.at ?? null },
                {
                  key: 'doc',
                  header: 'سند',
                  value: (r) => (r ? `${DOC_LABEL[r.docType] ?? r.docType} ${r.docId}` : 'مانده ابتدای دوره'),
                },
                { key: 'warehouse', header: 'انبار', value: (r) => r?.warehouseName ?? '' },
                { key: 'in', header: 'وارده', kind: 'qty', value: (r) => (r && r.qty > 0 ? r.qty : null) },
                { key: 'out', header: 'صادره', kind: 'qty', value: (r) => (r && r.qty < 0 ? -r.qty : null) },
                { key: 'value', header: 'مبلغ', kind: 'money', value: (r) => (r ? Math.abs(r.value) : null) },
                {
                  key: 'balanceQty',
                  header: 'مانده',
                  kind: 'qty',
                  sum: false,
                  value: (r) => (r ? r.balanceQty : data.data!.opening.qty),
                },
                {
                  key: 'balanceValue',
                  header: 'ارزش مانده',
                  kind: 'money',
                  sum: false,
                  value: (r) => (r ? r.balanceValue : data.data!.opening.value),
                },
              ]}
            />
          )
        }
      />
      <Card padded={false}>
        <Toolbar>
          <div className="w-full sm:w-80">
            <ProductPicker
              value={product && name ? { id: product.id, label: name.name } : product}
              onPick={(p) => p && setProduct(p)}
              autoFocus={!initial}
            />
          </div>
          <Select
            className="w-auto"
            value={warehouseId ?? ''}
            onChange={(e) => setWarehouseId(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">همه انبارها</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </Select>
          <DateRange from={range.from} to={range.to} onChange={setRange} />
          {data.data && (
            <span className="mr-auto text-sm text-ink-2">
              مانده ابتدای دوره: <Qty milli={data.data.opening.qty} unit={name?.unitName} /> ·{' '}
              <Amount rial={data.data.opening.value} />
            </span>
          )}
        </Toolbar>
        <DataTable
          rows={data.data?.rows}
          rowKey={(r) => r.id}
          loading={data.isFetching}
          empty={product ? 'گردشی در این دوره نیست' : 'کالا را انتخاب کنید'}
          columns={[
            { key: 'at', header: 'زمان', cell: (r) => <JDateTime at={r.at} /> },
            {
              key: 'd',
              header: 'سند',
              cell: (r) => (
                <Link to={docLink(r)} className="text-primary">
                  {DOC_LABEL[r.docType] ?? r.docType}
                </Link>
              ),
            },
            { key: 'w', header: 'انبار', cell: (r) => r.warehouseName },
            {
              key: 'in',
              header: 'وارده',
              align: 'end',
              cell: (r) => (r.qty > 0 ? <Qty milli={r.qty} /> : ''),
            },
            {
              key: 'out',
              header: 'صادره',
              align: 'end',
              cell: (r) => (r.qty < 0 ? <Qty milli={-r.qty} /> : ''),
            },
            { key: 'v', header: 'مبلغ', align: 'end', cell: (r) => <Amount rial={Math.abs(r.value)} /> },
            { key: 'bq', header: 'مانده', align: 'end', cell: (r) => <Qty milli={r.balanceQty} /> },
            { key: 'bv', header: 'ارزش مانده', align: 'end', cell: (r) => <Amount rial={r.balanceValue} /> },
          ]}
        />
      </Card>
    </>
  );
}

type DocRow = Omit<StockDoc, 'lines'> & { lineCount: number; totalValue: number };

export function StockDocsPage() {
  const nav = useNavigate();
  const { can } = useSession();
  const s = useListState({ kind: '', from: null as string | null, to: null as string | null });
  const list = useApi<Page<DocRow>>('/stock-docs', s.query);
  return (
    <>
      <PageHeader
        title="اسناد انبار"
        actions={
          <>
            <ExportButton<DocRow>
              name="اسناد انبار"
              rows={() => allPages<DocRow>('/stock-docs', s.query)}
              columns={[
                { key: 'number', header: 'شماره', kind: 'number', sum: false, value: (r) => r.number },
                { key: 'date', header: 'تاریخ', kind: 'date', value: (r) => r.date },
                { key: 'kind', header: 'نوع', value: (r) => STOCK_DOC_KINDS[r.kind] },
                { key: 'warehouse', header: 'انبار', value: (r) => r.warehouseName },
                { key: 'to', header: 'به انبار', optional: true, value: (r) => r.toWarehouseName },
                {
                  key: 'status',
                  header: 'وضعیت',
                  value: (r) => (r.status === 'draft' ? 'در جریان' : 'ثبت شده'),
                },
                { key: 'lines', header: 'اقلام', kind: 'number', value: (r) => r.lineCount },
                { key: 'value', header: 'ارزش', kind: 'money', value: (r) => r.totalValue },
                { key: 'note', header: 'یادداشت', optional: true, value: (r) => r.note },
              ]}
            />
            {can('inventory.write') && (
              <Button icon={<FilePlus2 className="size-4.5" />} onClick={() => nav('/stock-docs/new')}>
                سند جدید
              </Button>
            )}
          </>
        }
      />
      <Card padded={false}>
        <Toolbar>
          <Select
            className="w-auto"
            value={s.filters.kind}
            onChange={(e) => s.setFilter('kind', e.target.value)}
          >
            <option value="">همه انواع</option>
            {Object.entries(STOCK_DOC_KINDS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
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
          rows={list.data?.rows}
          rowKey={(r) => r.id}
          loading={list.isFetching}
          onRowClick={(r) =>
            nav(
              r.kind === 'stocktake' && r.status === 'draft'
                ? `/stocktakes?id=${r.id}`
                : `/stock-docs/${r.id}`,
            )
          }
          columns={[
            {
              key: 'n',
              header: 'شماره',
              cell: (r) => <span className="num font-medium">{fa(r.number)}</span>,
            },
            { key: 'd', header: 'تاریخ', cell: (r) => <JDate iso={r.date} /> },
            { key: 'k', header: 'نوع', cell: (r) => STOCK_DOC_KINDS[r.kind] },
            {
              key: 'w',
              header: 'انبار',
              cell: (r) =>
                r.toWarehouseName ? `${r.warehouseName} ← ${r.toWarehouseName}` : r.warehouseName,
            },
            {
              key: 's',
              header: 'وضعیت',
              cell: (r) =>
                r.status === 'draft' ? (
                  <Badge tone="warn">در جریان</Badge>
                ) : (
                  <Badge tone="good">ثبت شده</Badge>
                ),
            },
            { key: 'c', header: 'اقلام', align: 'end', cell: (r) => fa(r.lineCount) },
            { key: 'v', header: 'ارزش', align: 'end', cell: (r) => <Amount rial={r.totalValue} /> },
          ]}
        />
        {list.data && <Pagination page={s.page} pageSize={50} total={list.data.total} onPage={s.setPage} />}
      </Card>
    </>
  );
}

export function StockDocPage() {
  const { id } = useParams();
  const fresh = useFreshKey();
  if (id === 'new') return <StockDocForm key={fresh} />;
  return <StockDocView id={Number(id)} />;
}

function StockDocView({ id }: { id: number }) {
  const doc = useApi<StockDoc>(`/stock-docs/${id}`).data;
  if (!doc) return <div className="py-20 text-center text-ink-3">در حال بارگذاری…</div>;
  return (
    <>
      <PageHeader
        back={<BackLink to="/stock-docs">اسناد انبار</BackLink>}
        title={`${STOCK_DOC_KINDS[doc.kind]} شماره ${fa(doc.number)}`}
      />
      <Card className="mb-4">
        <DescriptionList
          columns={4}
          items={[
            { label: 'تاریخ', value: <JDate iso={doc.date} /> },
            {
              label: 'انبار',
              value: doc.toWarehouseName
                ? `${doc.warehouseName} ← ${doc.toWarehouseName}`
                : doc.warehouseName,
            },
            {
              label: 'سند حسابداری',
              value: doc.voucherId ? (
                <Link className="text-primary" to={`/vouchers/${doc.voucherId}`}>
                  مشاهده سند
                </Link>
              ) : (
                '—'
              ),
            },
            { label: 'توضیحات', value: doc.note || null },
          ]}
        />
      </Card>
      <Card padded={false}>
        <DataTable
          rows={doc.lines}
          rowKey={(l) => l.productId}
          columns={[
            { key: 'c', header: 'کد', cell: (l) => <span className="num text-ink-2">{fa(l.code)}</span> },
            { key: 'n', header: 'کالا', cell: (l) => l.name },
            ...(doc.kind === 'stocktake'
              ? [
                  {
                    key: 'sys',
                    header: 'موجودی دفتری',
                    align: 'end' as const,
                    cell: (l: StockDoc['lines'][number]) =>
                      l.systemQty === null ? '—' : <Qty milli={l.systemQty} />,
                  },
                ]
              : []),
            {
              key: 'q',
              header: doc.kind === 'stocktake' ? 'شمارش' : 'مقدار',
              align: 'end',
              cell: (l) => <Qty milli={l.qty} unit={l.unitName} />,
            },
            { key: 'u', header: 'بهای واحد', align: 'end', cell: (l) => <Amount rial={l.unitCost} /> },
            { key: 'v', header: 'ارزش', align: 'end', cell: (l) => <Amount rial={l.value} /> },
          ]}
        />
      </Card>
    </>
  );
}

function StockDocForm() {
  const [kind, setKind] = useState<Exclude<StockDocKind, 'stocktake'>>('adjust_out');
  const [warehouseId, setWarehouseId] = useState<number | null>(null);
  const [toWarehouseId, setToWarehouseId] = useState<number | null>(null);
  const [date, setDate] = useState<string | null>(todayIso());
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<DocLine[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const withCost = kind === 'opening' || kind === 'adjust_in';
  const config = {
    priceOf: costOf,
    price: withCost ? ('edit' as const) : ('none' as const),
    units: false,
    vatRateBp: null,
    priceLabel: 'بهای واحد',
    pickerPrice: 'lastCost' as const,
  };
  const created = useAfterCreate();
  const save = useAction(
    () =>
      api.post<{ id: number }>('/stock-docs', {
        kind,
        date,
        warehouseId,
        toWarehouseId: kind === 'transfer' ? toWarehouseId : undefined,
        note,
        lines: lines.map((l) => ({
          productId: l.product.id,
          qty: l.qty ?? 0,
          unitCost: withCost ? (l.price ?? 0) : undefined,
        })),
      }),
    {
      onSuccess: (r) => created({ noun: 'سند انبار', list: '/stock-docs', open: `/stock-docs/${r.id}` }),
      onError: (e) => setErrors(e.fields),
    },
  );
  const hint = {
    opening: 'موجودی ابتدای کار با بهای هر واحد؛ در مقابل حساب سرمایه ثبت می‌شود',
    adjust_in: 'کالای اضافه‌آمده؛ در مقابل حساب کسری و اضافات انبار',
    adjust_out: 'ضایعات، تاریخ‌گذشته یا کسری؛ به بهای میانگین از انبار خارج می‌شود',
    transfer: 'جابجایی بین دو انبار به بهای میانگین؛ سند حسابداری ندارد',
  }[kind];
  return (
    <>
      <PageHeader
        back={<BackLink to="/stock-docs">اسناد انبار</BackLink>}
        title="سند انبار جدید"
        subtitle={hint}
      />
      <div className="flex flex-col gap-4">
        <FormSection title="مشخصات">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <Field label="نوع سند">
              {(id) => (
                <Select id={id} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
                  {(['adjust_out', 'adjust_in', 'transfer', 'opening'] as const).map((k) => (
                    <option key={k} value={k}>
                      {STOCK_DOC_KINDS[k]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={kind === 'transfer' ? 'از انبار' : 'انبار'}>
              {(id) => <WarehouseSelect id={id} value={warehouseId} onChange={setWarehouseId} />}
            </Field>
            {kind === 'transfer' && (
              <Field label="به انبار" error={errors.toWarehouseId}>
                {(id) => (
                  <WarehouseSelect
                    id={id}
                    value={toWarehouseId}
                    onChange={setToWarehouseId}
                    exclude={warehouseId}
                  />
                )}
              </Field>
            )}
            <Field label="تاریخ">{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field>
            <Field label="توضیحات" className="md:col-span-2">
              {(id) => <TextInput id={id} value={note} onChange={(e) => setNote(e.target.value)} />}
            </Field>
          </div>
        </FormSection>
        <LinesEditor lines={lines} onChange={setLines} config={config} errors={errors} />
        <div className="flex justify-end">
          <Button
            size="lg"
            loading={save.isPending}
            disabled={!lines.length || !warehouseId}
            onClick={() => save.mutate(undefined)}
          >
            ثبت سند
          </Button>
        </div>
      </div>
    </>
  );
}

type SheetRow = {
  productId: number;
  code: string;
  name: string;
  unitName: string;
  bookQty: number;
  counted: number | null;
};

export function StocktakesPage() {
  const openId = Number(new URLSearchParams(location.search).get('id')) || null;
  const drafts =
    useApi<Page<DocRow>>('/stock-docs', { kind: 'stocktake', pageSize: 20 }).data?.rows.filter(
      (d) => d.status === 'draft',
    ) ?? [];
  const [active, setActive] = useState<number | null>(openId);
  const [starting, setStarting] = useState(false);
  const current = active ?? drafts[0]?.id ?? null;
  return (
    <>
      <PageHeader
        title="انبارگردانی"
        subtitle="شمارش کالاها (با اسکنر یا جستجو)؛ با پایان انبارگردانی، کسری و اضافه به حساب‌ها ثبت می‌شود"
        actions={
          <Button icon={<ClipboardCheck className="size-4.5" />} onClick={() => setStarting(true)}>
            شروع انبارگردانی
          </Button>
        }
      />
      {drafts.length > 1 && (
        <div className="mb-3 flex gap-2">
          {drafts.map((d) => (
            <Button
              key={d.id}
              size="sm"
              variant={d.id === current ? 'primary' : 'secondary'}
              onClick={() => setActive(d.id)}
            >
              {d.warehouseName} · <JDate iso={d.date} />
            </Button>
          ))}
        </div>
      )}
      {current ? (
        <CountSheet key={current} id={current} onDone={() => setActive(null)} />
      ) : (
        <Card>
          <p className="py-10 text-center text-sm text-ink-3">انبارگردانی بازی وجود ندارد</p>
        </Card>
      )}
      {starting && <StartStocktake onClose={() => setStarting(false)} onStarted={(id) => setActive(id)} />}
    </>
  );
}

function StartStocktake({ onClose, onStarted }: { onClose: () => void; onStarted: (id: number) => void }) {
  const [warehouseId, setWarehouseId] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const start = useAction(() => api.post<{ id: number }>('/stocktakes', { warehouseId, note }), {
    success: 'انبارگردانی شروع شد',
    onSuccess: (r) => {
      onStarted(r.id);
      onClose();
    },
  });
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="شروع انبارگردانی"
      footer={
        <Button loading={start.isPending} onClick={() => start.mutate(undefined)}>
          شروع
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="انبار">
          {(id) => <WarehouseSelect id={id} value={warehouseId} onChange={setWarehouseId} />}
        </Field>
        <Field label="توضیحات">
          {(id) => <TextInput id={id} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </div>
    </Dialog>
  );
}

function CountSheet({ id, onDone }: { id: number; onDone: () => void }) {
  const { confirm } = useFeedback();
  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const categories = useCategoryOptions();
  const sheet = useApi<SheetRow[]>(`/stocktakes/${id}/sheet`, { q, categoryId });
  const [edits, setEdits] = useState<Record<number, number | null>>({});
  const pending = Object.entries(edits).filter(([, v]) => v !== null) as [string, number][];
  const saveCounts = useAction(
    () =>
      api.post(`/stocktakes/${id}/counts`, {
        counts: pending.map(([p, c]) => ({ productId: Number(p), counted: c })),
      }),
    { success: 'شمارش‌ها ذخیره شد', onSuccess: () => setEdits({}) },
  );
  const finish = useAction(
    () => api.post<{ surplus: number; shortage: number }>(`/stocktakes/${id}/finish`),
    { success: 'انبارگردانی ثبت شد و مغایرت‌ها به حساب‌ها رفت', onSuccess: onDone },
  );
  const cancel = useAction(() => api.del(`/stocktakes/${id}`), {
    success: 'انبارگردانی لغو شد',
    onSuccess: onDone,
  });
  const rows = sheet.data ?? [];
  const counted = rows.filter((r) => r.counted !== null).length;
  return (
    <Card padded={false}>
      <Toolbar>
        <SearchBox
          className="w-full sm:w-72"
          value={q}
          onChange={setQ}
          placeholder="اسکن بارکد، کد یا نام کالا…"
          autoFocus
        />
        <CameraScanButton
          onCode={(code) => {
            setQ(code);
            return { ok: true, text: code };
          }}
        />
        <Select
          className="w-auto min-w-44"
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
        <span className="text-sm text-ink-2">{fa(counted)} کالا شمارش شده</span>
        <div className="mr-auto flex gap-2">
          <Button
            variant="secondary"
            disabled={!pending.length}
            loading={saveCounts.isPending}
            onClick={() => saveCounts.mutate(undefined)}
          >
            ذخیره شمارش ({fa(pending.length)})
          </Button>
          <Button
            variant="ghost"
            onClick={async () => {
              if (
                await confirm({
                  title: 'لغو انبارگردانی',
                  message: 'شمارش‌های ثبت‌شده حذف می‌شوند.',
                  danger: true,
                  confirmLabel: 'لغو انبارگردانی',
                })
              )
                cancel.mutate(undefined);
            }}
          >
            لغو
          </Button>
          <Button
            loading={finish.isPending}
            disabled={pending.length > 0 || counted === 0}
            onClick={async () => {
              if (
                await confirm({
                  title: 'پایان انبارگردانی',
                  message:
                    'موجودی کالاهای شمارش‌شده با شمارش برابر می‌شود و کسری/اضافه سند حسابداری می‌خورد. کالاهای شمارش‌نشده تغییری نمی‌کنند.',
                  confirmLabel: 'ثبت نهایی',
                })
              )
                finish.mutate(undefined);
            }}
          >
            پایان و ثبت
          </Button>
        </div>
      </Toolbar>
      <DataTable
        rows={rows}
        rowKey={(r) => r.productId}
        loading={sheet.isFetching}
        dense
        columns={[
          { key: 'c', header: 'کد', cell: (r) => <span className="num text-ink-2">{fa(r.code)}</span> },
          { key: 'n', header: 'کالا', cell: (r) => r.name },
          {
            key: 'b',
            header: 'موجودی دفتری',
            align: 'end',
            cell: (r) => <Qty milli={r.bookQty} unit={r.unitName} />,
          },
          {
            key: 'q',
            header: 'شمارش',
            cell: (r) => (
              <div className="w-36">
                <QtyInput
                  value={edits[r.productId] !== undefined ? edits[r.productId]! : r.counted}
                  onChange={(v) => setEdits({ ...edits, [r.productId]: v })}
                  aria-label={`شمارش ${r.name}`}
                />
              </div>
            ),
          },
          {
            key: 'd',
            header: 'مغایرت',
            align: 'end',
            cell: (r) => {
              const c = edits[r.productId] ?? r.counted;
              if (c === null || c === undefined) return '';
              const diff = c - r.bookQty;
              return diff === 0 ? (
                <Badge tone="good">برابر</Badge>
              ) : (
                <Qty milli={diff} className={diff < 0 ? 'text-bad-ink' : 'text-good-ink'} />
              );
            },
          },
        ]}
      />
    </Card>
  );
}

export function WarehousesPage() {
  return (
    <EntityPage<Warehouse>
      title="انبارها"
      path="/warehouses"
      noun="انبار"
      columns={[
        { key: 'code', header: 'کد', cell: (w) => <span className="num">{fa(w.code)}</span> },
        { key: 'name', header: 'نام انبار', cell: (w) => w.name },
      ]}
      fields={[
        { name: 'code', label: 'کد انبار', type: 'ltr', required: true },
        { name: 'name', label: 'نام انبار', required: true },
        { name: 'isActive', label: 'فعال', type: 'checkbox' },
      ]}
      blank={{ code: '', name: '', isActive: true }}
    />
  );
}
