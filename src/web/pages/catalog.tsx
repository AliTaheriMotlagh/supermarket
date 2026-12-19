// Products (list, form with units, barcodes and price history), categories and coding, brands and
// units, bulk repricing, and label printing.

import { FolderTree, ListPlus, Plus, Printer, Tag, Trash2, Upload } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { Brand, Category, PriceChange, Product, ProductRow, Unit } from '#contracts/catalog.ts';
import type { Page } from '#contracts/common.ts';
import { todayIso } from '#iran/jalali.ts';
import { formatMoney } from '#iran/money.ts';
import {
  Amount,
  Badge,
  Barcode,
  Button,
  Card,
  Checkbox,
  type Column,
  CountInput,
  DataTable,
  DateInput,
  Dialog,
  Field,
  fa,
  IconButton,
  JDateTime,
  MoneyInput,
  PageHeader,
  Pagination,
  PercentInput,
  Qty,
  QtyInput,
  SearchBox,
  Select,
  Tabs,
  TextInput,
  useFeedback,
} from '#ui/index.ts';
import { CameraScanButton } from '../components/camera-scan.tsx';
import { EntityPage } from '../components/crud.tsx';
import { allPages, ExportButton } from '../components/export.tsx';
import { BackLink, FormSection, SaveButtons, Toolbar } from '../components/page.tsx';
import { ProductPicker } from '../components/pickers.tsx';
import { QuickRows } from '../components/quick-rows.tsx';
import { useAfterCreate, useFreshKey } from '../lib/after-create.ts';
import { api } from '../lib/api.ts';
import { printDocument } from '../lib/desktop.ts';
import { useAction, useApi, useForm, useListState } from '../lib/hooks.ts';
import {
  LABEL_JOB,
  LABEL_SIZES,
  type LabelItem,
  type LabelJob,
  type LabelKind,
  type LabelSize,
  labelItem,
  savedLabelSize,
  saveLabelSize,
} from '../lib/labels.ts';
import { useSession } from '../lib/session.tsx';

/** Categories as an indented list (tree order). */
export function useCategoryOptions() {
  const list = useApi<Category[]>('/categories').data ?? [];
  return useMemo(() => {
    const out: { value: number; label: string; code: string }[] = [];
    const walk = (parent: number | null, depth: number) => {
      for (const c of list
        .filter((x) => x.parentId === parent)
        .sort((a, b) => a.code.localeCompare(b.code))) {
        out.push({ value: c.id, label: `${'— '.repeat(depth)}${c.name} (${fa(c.code)})`, code: c.code });
        walk(c.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [list]);
}

export function ProductsPage() {
  const nav = useNavigate();
  const { can } = useSession();
  const s = useListState({ categoryId: null as number | null, status: 'active' });
  const categories = useCategoryOptions();
  const list = useApi<Page<ProductRow>>('/products', s.query);
  const [bulk, setBulk] = useState(false);
  const columns: Column<ProductRow>[] = [
    { key: 'code', header: 'کد', cell: (p) => <span className="num text-ink-2">{fa(p.code)}</span> },
    {
      key: 'name',
      header: 'نام کالا',
      cell: (p) => (
        <div>
          <div className="font-medium">{p.name}</div>
          <div className="text-xs text-ink-3">
            {[p.categoryName, p.brandName].filter(Boolean).join(' · ')}
          </div>
        </div>
      ),
    },
    {
      key: 'barcode',
      header: 'بارکد',
      cell: (p) => <span className="num text-xs text-ink-2">{p.barcode ? fa(p.barcode) : '—'}</span>,
    },
    {
      key: 'stock',
      header: 'موجودی',
      align: 'end',
      cell: (p) => (
        <Qty
          milli={p.stock}
          unit={p.unitName}
          className={p.stock < p.minStock ? 'text-bad-ink' : undefined}
        />
      ),
    },
    { key: 'price', header: 'قیمت فروش', align: 'end', cell: (p) => <Amount rial={p.salePrice} /> },
    {
      key: 'wholesale',
      header: 'قیمت عمده',
      align: 'end',
      cell: (p) => <Amount rial={p.wholesalePrice} muted />,
    },
    {
      key: 'flags',
      header: '',
      cell: (p) => (
        <span className="flex gap-1">
          {!p.isActive && <Badge>غیرفعال</Badge>}
          {p.isWeighable && <Badge tone="info">وزنی</Badge>}
          {p.vatExempt && <Badge tone="neutral">معاف</Badge>}
        </span>
      ),
    },
  ];
  return (
    <>
      <PageHeader
        title="کالاها"
        subtitle="جستجو با نام، کد کالا یا اسکن بارکد"
        actions={
          can('catalog.write') && (
            <>
              <ExportButton<ProductRow>
                name="کالاها"
                rows={() => allPages<ProductRow>('/products', s.query)}
                defaults={{ totals: false }}
                columns={[
                  { key: 'code', header: 'کد کالا', value: (p) => p.code },
                  { key: 'name', header: 'نام کالا', value: (p) => p.name },
                  { key: 'barcode', header: 'بارکد', value: (p) => p.barcode },
                  { key: 'category', header: 'گروه', value: (p) => p.categoryName },
                  { key: 'brand', header: 'برند', value: (p) => p.brandName },
                  { key: 'unit', header: 'واحد', value: (p) => p.unitName },
                  { key: 'sale', header: 'قیمت فروش', kind: 'money', value: (p) => p.salePrice },
                  { key: 'wholesale', header: 'قیمت عمده', kind: 'money', value: (p) => p.wholesalePrice },
                  { key: 'consumer', header: 'قیمت مصرف‌کننده', kind: 'money', value: (p) => p.consumerPrice },
                  { key: 'cost', header: 'قیمت خرید', kind: 'money', value: (p) => p.lastCost },
                  { key: 'stock', header: 'موجودی', kind: 'qty', value: (p) => p.stock },
                  { key: 'taxId', header: 'شناسه کالا', value: (p) => p.taxId },
                  { key: 'exempt', header: 'معاف', value: (p) => p.vatExempt },
                ]}
              />
              <Button
                variant="secondary"
                icon={<Upload className="size-4.5" />}
                onClick={() => nav('/products/import')}
              >
                ورود از اکسل
              </Button>
              <Button
                variant="secondary"
                icon={<ListPlus className="size-4.5" />}
                onClick={() => setBulk(true)}
              >
                تعریف چندتایی
              </Button>
              <Button icon={<Plus className="size-4.5" />} onClick={() => nav('/products/new')}>
                کالای جدید
              </Button>
            </>
          )
        }
      />
      <QuickRows
        open={bulk}
        onClose={() => setBulk(false)}
        title="تعریف چند کالا با هم"
        noun="کالا"
        endpoint="/products/import"
        columns={[
          { key: 'name', label: 'نام کالا', required: true, width: 'min-w-48' },
          { key: 'barcode', label: 'بارکد', kind: 'ltr' },
          { key: 'salePrice', label: 'قیمت فروش (تومان)', kind: 'toman' },
          { key: 'consumerPrice', label: 'قیمت مصرف‌کننده (تومان)', kind: 'toman' },
          { key: 'unit', label: 'واحد (خالی: واحد پیش‌فرض)' },
          { key: 'category', label: 'گروه' },
        ]}
      />
      <Card padded={false}>
        <Toolbar>
          <SearchBox
            className="w-full sm:w-80"
            value={s.q}
            onChange={s.setQ}
            placeholder="نام، کد یا بارکد…"
            autoFocus
          />
          <CameraScanButton
            onCode={(code) => {
              s.setQ(code);
              return { ok: true, text: code };
            }}
          />
          <Select
            className="w-auto min-w-48"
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
          <Select
            className="w-auto"
            value={s.filters.status}
            onChange={(e) => s.setFilter('status', e.target.value)}
          >
            <option value="active">فعال</option>
            <option value="inactive">غیرفعال</option>
            <option value="all">همه</option>
          </Select>
        </Toolbar>
        <DataTable
          columns={columns}
          rows={list.data?.rows}
          rowKey={(p) => p.id}
          loading={list.isFetching}
          onRowClick={(p) => nav(`/products/${p.id}`)}
        />
        {list.data && <Pagination page={s.page} pageSize={50} total={list.data.total} onPage={s.setPage} />}
      </Card>
    </>
  );
}

type ProductForm = {
  name: string;
  code: string;
  categoryId: number | null;
  brandId: number | null;
  unitId: number | null;
  vatExempt: boolean;
  salePrice: number | null;
  wholesalePrice: number | null;
  consumerPrice: number | null;
  minStock: number | null;
  isWeighable: boolean;
  scaleCode: number | null;
  taxId: string;
  isActive: boolean;
  units: { unitId: number | null; factor: number | null; salePrice: number | null }[];
  barcodes: { code: string; unitId: number | null }[];
  generateBarcode: boolean;
};

const BLANK: ProductForm = {
  name: '',
  code: '',
  categoryId: null,
  brandId: null,
  unitId: null,
  vatExempt: false,
  salePrice: null,
  wholesalePrice: null,
  consumerPrice: null,
  minStock: null,
  isWeighable: false,
  scaleCode: null,
  taxId: '',
  isActive: true,
  units: [],
  barcodes: [],
  generateBarcode: false,
};

const toForm = (p: Product): ProductForm => ({
  ...BLANK,
  ...p,
  taxId: p.taxId ?? '',
  units: p.units.map((u) => ({ unitId: u.unitId, factor: u.factor, salePrice: u.salePrice })),
  barcodes: p.barcodes.map((b) => ({ code: b.code, unitId: b.unitId })),
});

export function ProductPage() {
  const { id } = useParams();
  const isNew = id === 'new';
  const fresh = useFreshKey();
  const product = useApi<Product>(isNew ? null : `/products/${id}`);
  if (!isNew && !product.data) return <div className="py-20 text-center text-ink-3">در حال بارگذاری…</div>;
  return <ProductEditor key={product.data?.id ?? fresh} product={product.data ?? null} />;
}

function ProductEditor({ product }: { product: Product | null }) {
  const { can } = useSession();
  const [tab, setTab] = useState<'main' | 'units' | 'prices'>('main');
  const form = useForm<ProductForm>(product ? toForm(product) : BLANK);
  const v = form.values;
  const e = form.errors;
  const units = useApi<Unit[]>('/units').data ?? [];
  const brands = useApi<Brand[]>('/brands').data ?? [];
  const categories = useCategoryOptions();
  const history = useApi<PriceChange[]>(product ? `/products/${product.id}/prices` : null);
  const readOnly = !can('catalog.write');
  const created = useAfterCreate();
  const save = useAction(
    (_again: boolean) => {
      const body = {
        ...v,
        code: v.code || undefined,
        taxId: v.taxId || null,
        minStock: v.minStock ?? 0,
        wholesalePrice: v.wholesalePrice ?? 0,
        consumerPrice: v.consumerPrice ?? 0,
      };
      return product
        ? api.put(`/products/${product.id}`, body).then(() => product)
        : api.post<{ id: number }>('/products', body);
    },
    {
      success: product ? 'کالا ذخیره شد' : undefined,
      onError: form.fail,
      onSuccess: (r, again) =>
        !product &&
        created(
          { noun: 'کالا', name: v.name, list: '/products', open: `/products/${r.id}` },
          again ? 'new' : undefined,
        ),
    },
  );
  const baseUnit = units.find((u) => u.id === v.unitId);
  const unitName = (uid: number | null) => units.find((u) => u.id === uid)?.name ?? '';

  return (
    <>
      <PageHeader
        back={<BackLink to="/products">کالاها</BackLink>}
        title={product ? product.name : 'کالای جدید'}
        subtitle={
          product && (
            <span className="num">
              کد {fa(product.code)} · موجودی <Qty milli={product.stock} unit={product.unitName} />
            </span>
          )
        }
        actions={
          !readOnly && (
            <SaveButtons creating={!product} busy={save.isPending} save={(again) => save.mutate(again)} />
          )
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'main', label: 'مشخصات و قیمت' },
          { value: 'units', label: 'واحدها و بارکدها', count: v.barcodes.length },
          ...(product ? [{ value: 'prices' as const, label: 'سابقه قیمت' }] : []),
        ]}
      />
      <fieldset disabled={readOnly} className="flex flex-col gap-4">
        {tab === 'main' && (
          <>
            <FormSection title="مشخصات">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <Field label="نام کالا" required error={e.name} className="md:col-span-2">
                  {(id) => (
                    <TextInput
                      id={id}
                      value={v.name}
                      invalid={!!e.name}
                      onChange={(x) => form.set('name', x.target.value)}
                      autoFocus={!product}
                    />
                  )}
                </Field>
                <Field
                  label="کد کالا"
                  error={e.code}
                  hint={product ? undefined : 'خالی بگذارید تا از کدینگ گروه ساخته شود'}
                >
                  {(id) => (
                    <TextInput
                      id={id}
                      dir="ltr"
                      value={v.code}
                      onChange={(x) => form.set('code', x.target.value)}
                    />
                  )}
                </Field>
                <Field label="گروه کالا" error={e.categoryId}>
                  {(id) => (
                    <Select
                      id={id}
                      value={v.categoryId ?? ''}
                      onChange={(x) => form.set('categoryId', x.target.value ? Number(x.target.value) : null)}
                    >
                      <option value="">بدون گروه</option>
                      {categories.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="برند">
                  {(id) => (
                    <Select
                      id={id}
                      value={v.brandId ?? ''}
                      onChange={(x) => form.set('brandId', x.target.value ? Number(x.target.value) : null)}
                    >
                      <option value="">—</option>
                      {brands.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="واحد اصلی" required error={e.unitId}>
                  {(id) => (
                    <Select
                      id={id}
                      value={v.unitId ?? ''}
                      invalid={!!e.unitId}
                      onChange={(x) => form.set('unitId', Number(x.target.value))}
                    >
                      <option value="" disabled>
                        انتخاب واحد
                      </option>
                      {units.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="شناسه کالا (سامانه مؤدیان)" error={e.taxId}>
                  {(id) => (
                    <TextInput
                      id={id}
                      dir="ltr"
                      value={v.taxId}
                      onChange={(x) => form.set('taxId', x.target.value)}
                    />
                  )}
                </Field>
                <Field label="حداقل موجودی" hint="برای هشدار کمبود">
                  {(id) => (
                    <QtyInput
                      id={id}
                      value={v.minStock}
                      unit={baseUnit?.name}
                      decimal={baseUnit?.isDecimal}
                      onChange={(x) => form.set('minStock', x)}
                    />
                  )}
                </Field>
                <div className="flex flex-col justify-end gap-2">
                  <Checkbox label="فعال" checked={v.isActive} onChange={(x) => form.set('isActive', x)} />
                  <Checkbox
                    label="معاف از مالیات بر ارزش افزوده"
                    checked={v.vatExempt}
                    onChange={(x) => form.set('vatExempt', x)}
                  />
                </div>
              </div>
            </FormSection>
            <FormSection
              title="قیمت‌ها"
              description="قیمت فروش در صندوق و فاکتور؛ قیمت مصرف‌کننده روی برچسب می‌آید."
            >
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <Field
                  label="قیمت فروش (با مالیات)"
                  required
                  error={e.salePrice}
                  hint={baseUnit ? `هر ${baseUnit.name}` : undefined}
                >
                  {(id) => (
                    <MoneyInput
                      id={id}
                      words
                      value={v.salePrice}
                      invalid={!!e.salePrice}
                      onChange={(x) => form.set('salePrice', x)}
                    />
                  )}
                </Field>
                <Field label="قیمت عمده (بدون مالیات)" error={e.wholesalePrice}>
                  {(id) => (
                    <MoneyInput
                      id={id}
                      value={v.wholesalePrice}
                      onChange={(x) => form.set('wholesalePrice', x)}
                    />
                  )}
                </Field>
                <Field label="قیمت مصرف‌کننده (درج‌شده روی کالا)" error={e.consumerPrice}>
                  {(id) => (
                    <MoneyInput
                      id={id}
                      value={v.consumerPrice}
                      onChange={(x) => form.set('consumerPrice', x)}
                    />
                  )}
                </Field>
              </div>
              {product && (
                <p className="mt-3 text-xs text-ink-3">
                  آخرین قیمت خرید: <Amount rial={product.lastCost} label />{' '}
                  {product.lastCost > 0 && v.salePrice ? (
                    <>
                      · حاشیه سود تقریبی{' '}
                      {fa(Math.round(((v.salePrice / 1.1 - product.lastCost) / (v.salePrice / 1.1)) * 100))}٪
                    </>
                  ) : null}
                </p>
              )}
            </FormSection>
            <FormSection
              title="کالای وزنی و ترازو"
              description="برای کالایی که با ترازو وزن و برچسب می‌خورد، مثل میوه و پنیر."
              optional={v.isWeighable ? 'open' : true}
              error={!!e.scaleCode}
            >
              <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-3">
                <Checkbox
                  label="کالای وزنی (فروش با ترازو)"
                  hint="واحد اصلی باید اعشاری باشد، مثل کیلوگرم"
                  checked={v.isWeighable}
                  onChange={(x) => form.set('isWeighable', x)}
                />
                <Field
                  label="شماره کالا در ترازو"
                  error={e.scaleCode}
                  hint="همان شماره‌ای که روی ترازوی بارکدزن برای این کالا تعریف شده"
                >
                  {(id) => (
                    <CountInput
                      id={id}
                      disabled={!v.isWeighable}
                      value={v.scaleCode ?? null}
                      onChange={(n) => form.set('scaleCode', n)}
                    />
                  )}
                </Field>
              </div>
            </FormSection>
          </>
        )}
        {tab === 'units' && (
          <>
            <FormSection
              title="واحدهای فرعی (بسته، کارتن…)"
              actions={
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Plus className="size-4" />}
                  onClick={() =>
                    form.set('units', [...v.units, { unitId: null, factor: null, salePrice: null }])
                  }
                >
                  افزودن واحد
                </Button>
              }
            >
              {v.units.length === 0 && (
                <p className="text-sm text-ink-3">این کالا فقط با واحد اصلی فروخته می‌شود.</p>
              )}
              <div className="flex flex-col gap-3">
                {v.units.map((u, i) => (
                  <div key={i} className="grid grid-cols-1 items-end gap-3 md:grid-cols-[1fr_1fr_1fr_auto]">
                    <Field label="واحد" error={e[`units.${i}.unitId`]}>
                      {(id) => (
                        <Select
                          id={id}
                          value={u.unitId ?? ''}
                          onChange={(x) =>
                            form.set(
                              'units',
                              v.units.map((y, j) => (j === i ? { ...y, unitId: Number(x.target.value) } : y)),
                            )
                          }
                        >
                          <option value="" disabled>
                            انتخاب
                          </option>
                          {units
                            .filter((x) => x.id !== v.unitId)
                            .map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.name}
                              </option>
                            ))}
                        </Select>
                      )}
                    </Field>
                    <Field
                      label={`هر واحد چند ${baseUnit?.name ?? 'واحد اصلی'}؟`}
                      error={e[`units.${i}.factor`]}
                    >
                      {(id) => (
                        <QtyInput
                          id={id}
                          value={u.factor}
                          onChange={(x) =>
                            form.set(
                              'units',
                              v.units.map((y, j) => (j === i ? { ...y, factor: x } : y)),
                            )
                          }
                        />
                      )}
                    </Field>
                    <Field
                      label="قیمت فروش این واحد"
                      hint="خالی: ضریب × قیمت واحد اصلی"
                      error={e[`units.${i}.salePrice`]}
                    >
                      {(id) => (
                        <MoneyInput
                          id={id}
                          value={u.salePrice}
                          onChange={(x) =>
                            form.set(
                              'units',
                              v.units.map((y, j) => (j === i ? { ...y, salePrice: x } : y)),
                            )
                          }
                        />
                      )}
                    </Field>
                    <IconButton
                      label="حذف واحد"
                      onClick={() =>
                        form.set(
                          'units',
                          v.units.filter((_, j) => j !== i),
                        )
                      }
                    >
                      <Trash2 className="size-4" />
                    </IconButton>
                  </div>
                ))}
              </div>
            </FormSection>
            <FormSection
              title="بارکدها"
              actions={
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Plus className="size-4" />}
                  onClick={() => form.set('barcodes', [...v.barcodes, { code: '', unitId: null }])}
                >
                  افزودن بارکد
                </Button>
              }
            >
              <div className="flex flex-col gap-3">
                {v.barcodes.map((b, i) => (
                  <div
                    key={i}
                    className="grid grid-cols-1 items-start gap-3 md:grid-cols-[1.4fr_1fr_auto_auto]"
                  >
                    <Field label="بارکد" error={e[`barcodes.${i}.code`] ?? e.barcodes}>
                      {(id) => (
                        <div className="flex items-center gap-1">
                          <TextInput
                            id={id}
                            dir="ltr"
                            className="num"
                            placeholder="اسکن یا تایپ کنید"
                            // The scanner's Enter ends the barcode; it must not save the form half filled.
                            onKeyDown={(x) => x.key === 'Enter' && x.preventDefault()}
                            value={b.code}
                            onChange={(x) =>
                              form.set(
                                'barcodes',
                                v.barcodes.map((y, j) => (j === i ? { ...y, code: x.target.value } : y)),
                              )
                            }
                          />
                          <CameraScanButton
                            onCode={(code) => {
                              form.set(
                                'barcodes',
                                v.barcodes.map((y, j) => (j === i ? { ...y, code } : y)),
                              );
                              return { ok: true, text: code };
                            }}
                          />
                        </div>
                      )}
                    </Field>
                    <Field label="برای واحد">
                      {(id) => (
                        <Select
                          id={id}
                          value={b.unitId ?? ''}
                          onChange={(x) =>
                            form.set(
                              'barcodes',
                              v.barcodes.map((y, j) =>
                                j === i
                                  ? { ...y, unitId: x.target.value ? Number(x.target.value) : null }
                                  : y,
                              ),
                            )
                          }
                        >
                          <option value="">{unitName(v.unitId) || 'واحد اصلی'}</option>
                          {v.units
                            .filter((u) => u.unitId)
                            .map((u) => (
                              <option key={u.unitId} value={u.unitId!}>
                                {unitName(u.unitId)}
                              </option>
                            ))}
                        </Select>
                      )}
                    </Field>
                    <div className="pt-6">
                      {b.code && <Barcode code={b.code} height={28} moduleWidth={1} />}
                    </div>
                    <IconButton
                      label="حذف بارکد"
                      className="mt-6"
                      onClick={() =>
                        form.set(
                          'barcodes',
                          v.barcodes.filter((_, j) => j !== i),
                        )
                      }
                    >
                      <Trash2 className="size-4" />
                    </IconButton>
                  </div>
                ))}
                {v.barcodes.length === 0 && (
                  <Checkbox
                    label="صدور بارکد داخلی (EAN-13) برای این کالا"
                    hint="برای کالاهای بدون بارکد کارخانه؛ پس از ذخیره ساخته می‌شود"
                    checked={v.generateBarcode}
                    onChange={(x) => form.set('generateBarcode', x)}
                  />
                )}
              </div>
            </FormSection>
          </>
        )}
      </fieldset>
      {tab === 'prices' && (
        <Card padded={false}>
          <DataTable
            rows={history.data}
            rowKey={(_, i) => i}
            loading={history.isFetching}
            empty="قیمت این کالا تاکنون تغییر نکرده است"
            columns={[
              { key: 'at', header: 'زمان', cell: (r) => <JDateTime at={r.at} /> },
              { key: 'f', header: 'قیمت', cell: (r) => (r.field === 'salePrice' ? 'فروش' : 'عمده') },
              { key: 'o', header: 'قیمت قبلی', align: 'end', cell: (r) => <Amount rial={r.oldValue} /> },
              { key: 'n', header: 'قیمت جدید', align: 'end', cell: (r) => <Amount rial={r.newValue} /> },
              { key: 'u', header: 'کاربر', cell: (r) => r.userName ?? '—' },
            ]}
          />
        </Card>
      )}
    </>
  );
}

export function CategoriesPage() {
  const { can } = useSession();
  const list = useApi<Category[]>('/categories').data;
  const [editing, setEditing] = useState<{
    id?: number;
    parentId: number | null;
    name: string;
    isActive: boolean;
  } | null>(null);
  const save = useAction(
    (c: NonNullable<typeof editing>) =>
      c.id ? api.put(`/categories/${c.id}`, c) : api.post('/categories', c),
    { success: 'گروه ذخیره شد', onSuccess: () => setEditing(null) },
  );
  const children = (parent: number | null) =>
    (list ?? []).filter((c) => c.parentId === parent).sort((a, b) => a.code.localeCompare(b.code));
  const render = (parent: number | null, depth: number): ReactNode =>
    children(parent).map((c) => (
      <div key={c.id}>
        <div
          className="flex items-center justify-between gap-3 border-b border-line py-2"
          style={{ paddingInlineStart: depth * 24 + 12 }}
        >
          <span className="flex items-center gap-2">
            <FolderTree className="size-4 text-ink-3" />
            <span className={c.isActive ? 'font-medium' : 'text-ink-3 line-through'}>{c.name}</span>
            <span className="num text-xs text-ink-3">{fa(c.code)}</span>
          </span>
          {can('catalog.write') && (
            <span className="flex gap-1 pe-2">
              {depth < 3 && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setEditing({ parentId: c.id, name: '', isActive: true })}
                >
                  زیرگروه
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setEditing({ id: c.id, parentId: c.parentId, name: c.name, isActive: c.isActive })
                }
              >
                ویرایش
              </Button>
            </span>
          )}
        </div>
        {render(c.id, depth + 1)}
      </div>
    ));
  return (
    <>
      <PageHeader
        title="گروه‌های کالا و کدینگ"
        subtitle="کد هر گروه دو رقم به کد گروه والد اضافه می‌کند؛ کد کالا = کد گروه + چهار رقم"
        actions={
          can('catalog.write') && (
            <Button
              icon={<Plus className="size-4.5" />}
              onClick={() => setEditing({ parentId: null, name: '', isActive: true })}
            >
              گروه اصلی جدید
            </Button>
          )
        }
      />
      <Card padded={false}>
        {list?.length ? (
          render(null, 0)
        ) : (
          <p className="p-6 text-center text-sm text-ink-3">هنوز گروهی تعریف نشده</p>
        )}
      </Card>
      {editing && (
        <CategoryDialog
          value={editing}
          onClose={() => setEditing(null)}
          onSave={(c) => save.mutate(c)}
          saving={save.isPending}
        />
      )}
    </>
  );
}

function CategoryDialog({
  value,
  onClose,
  onSave,
  saving,
}: {
  value: { id?: number; parentId: number | null; name: string; isActive: boolean };
  onClose: () => void;
  onSave: (v: typeof value) => void;
  saving: boolean;
}) {
  const [v, setV] = useState(value);
  return (
    <SimpleDialog
      title={v.id ? 'ویرایش گروه' : 'گروه جدید'}
      onClose={onClose}
      onSave={() => onSave(v)}
      saving={saving}
    >
      <Field label="نام گروه" required>
        {(id) => (
          <TextInput
            id={id}
            autoFocus
            value={v.name}
            onChange={(e) => setV({ ...v, name: e.target.value })}
          />
        )}
      </Field>
      {v.id && <Checkbox label="فعال" checked={v.isActive} onChange={(x) => setV({ ...v, isActive: x })} />}
    </SimpleDialog>
  );
}

function SimpleDialog({
  title,
  children,
  onClose,
  onSave,
  saving,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  onSave: () => void;
  saving: boolean;
}) {
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            انصراف
          </Button>
          <Button loading={saving} onClick={onSave}>
            ذخیره
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSave();
        }}
      >
        {children}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

export function CatalogSetupPage() {
  return (
    <>
      <PageHeader title="برندها و واحدها" subtitle="برند کالاها و واحدهای اندازه‌گیری (عدد، کیلوگرم، بسته…)" />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div>
          <EntityPage<Brand & { isActive?: boolean }>
            section
            title="برندها"
            path="/brands"
            noun="برند"
            columns={[
              { key: 'name', header: 'نام برند', cell: (b) => b.name },
              { key: 'isActive', header: '', cell: () => null },
            ]}
            fields={[{ name: 'name', label: 'نام برند', required: true }]}
            blank={{ name: '' }}
          />
        </div>
        <div>
          <EntityPage<Unit & { isActive?: boolean }>
            section
            title="واحدهای اندازه‌گیری"
            path="/units"
            noun="واحد"
            columns={[
              { key: 'name', header: 'نام واحد', cell: (u) => u.name },
              {
                key: 'isActive',
                header: 'نوع',
                cell: (u) =>
                  u.isDecimal ? <Badge tone="info">اعشاری (وزن، حجم)</Badge> : <Badge>شمارشی</Badge>,
              },
              {
                key: 'tax',
                header: 'کد مؤدیان',
                cell: (u) => <span className="num text-ink-2">{u.taxCode ? fa(u.taxCode) : '—'}</span>,
              },
            ]}
            fields={[
              { name: 'name', label: 'نام واحد', required: true },
              {
                name: 'taxCode',
                label: 'کد واحد در سامانه مؤدیان',
                type: 'ltr',
                hint: 'از جدول واحدهای اندازه‌گیری سامانه؛ مثلاً ۱۶۲۷ برای عدد',
              },
              { name: 'isDecimal', label: 'اعشاری (کیلوگرم، لیتر، متر)', type: 'checkbox' },
            ]}
            blank={{ name: '', isDecimal: false, taxCode: '' }}
          />
        </div>
      </div>
    </>
  );
}

export function BulkPricePage() {
  const categories = useCategoryOptions();
  const brands = useApi<Brand[]>('/brands').data ?? [];
  const { confirm } = useFeedback();
  const [v, setV] = useState({
    categoryId: null as number | null,
    brandId: null as number | null,
    field: 'salePrice' as 'salePrice' | 'wholesalePrice',
    mode: 'percent' as 'percent' | 'amount',
    percent: null as number | null,
    amount: null as number | null,
    decrease: false,
    roundTo: 10_000,
  });
  const run = useAction(
    () =>
      api.post<{ changed: number; cappedAtConsumerPrice: number }>('/products/bulk-price', {
        categoryId: v.categoryId,
        brandId: v.brandId,
        field: v.field,
        mode: v.mode,
        value: (v.decrease ? -1 : 1) * (v.mode === 'percent' ? (v.percent ?? 0) : (v.amount ?? 0)),
        roundTo: v.roundTo,
      }),
    {
      success: (r) =>
        `قیمت ${fa(r.changed)} کالا به‌روز شد${r.cappedAtConsumerPrice ? `؛ ${fa(r.cappedAtConsumerPrice)} کالا در قیمت مصرف‌کننده متوقف شد` : ''}`,
    },
  );
  const scope = [
    categories.find((c) => c.value === v.categoryId)?.label.replace(/^[— ]+/, ''),
    brands.find((b) => b.id === v.brandId)?.name,
  ]
    .filter(Boolean)
    .join(' / ');
  const change = v.mode === 'percent' ? v.percent : v.amount;
  const changeError =
    v.mode === 'percent' && v.decrease && (v.percent ?? 0) >= 10_000
      ? 'درصد کاهش باید کمتر از ۱۰۰٪ باشد'
      : v.mode === 'percent' && (v.percent ?? 0) > 100_000
        ? 'درصد افزایش حداکثر ۱۰۰۰٪ است'
        : null;
  const changeText = v.mode === 'percent' ? `${fa((v.percent ?? 0) / 100)}٪` : formatMoney(v.amount ?? 0);
  return (
    <>
      <PageHeader
        title="تغییر گروهی قیمت"
        subtitle="افزایش یا کاهش قیمت همه کالاهای یک گروه یا برند، با گرد کردن"
      />
      <Card className="max-w-2xl">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="گروه کالا">
            {(id) => (
              <Select
                id={id}
                value={v.categoryId ?? ''}
                onChange={(e) => setV({ ...v, categoryId: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">—</option>
                {categories.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="برند">
            {(id) => (
              <Select
                id={id}
                value={v.brandId ?? ''}
                onChange={(e) => setV({ ...v, brandId: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">—</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="کدام قیمت">
            {(id) => (
              <Select
                id={id}
                value={v.field}
                onChange={(e) => setV({ ...v, field: e.target.value as typeof v.field })}
              >
                <option value="salePrice">قیمت فروش</option>
                <option value="wholesalePrice">قیمت عمده</option>
              </Select>
            )}
          </Field>
          <Field label="روش">
            {(id) => (
              <Select
                id={id}
                value={v.mode}
                onChange={(e) => setV({ ...v, mode: e.target.value as typeof v.mode })}
              >
                <option value="percent">درصدی</option>
                <option value="amount">مبلغ ثابت</option>
              </Select>
            )}
          </Field>
          <Field
            label={v.mode === 'percent' ? 'درصد تغییر' : 'مبلغ تغییر'}
            required
            error={changeError ?? undefined}
          >
            {(id) =>
              v.mode === 'percent' ? (
                <PercentInput id={id} value={v.percent} onChange={(x) => setV({ ...v, percent: x })} />
              ) : (
                <MoneyInput id={id} value={v.amount} onChange={(x) => setV({ ...v, amount: x })} />
              )
            }
          </Field>
          <Field label="گرد کردن قیمت جدید به">
            {(id) => (
              <Select
                id={id}
                value={v.roundTo}
                onChange={(e) => setV({ ...v, roundTo: Number(e.target.value) })}
              >
                {[10, 1_000, 10_000, 50_000, 100_000].map((r) => (
                  <option key={r} value={r}>
                    {formatMoney(r)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Checkbox
            label="کاهش قیمت (به‌جای افزایش)"
            checked={v.decrease}
            onChange={(x) => setV({ ...v, decrease: x })}
          />
        </div>
        <div className="mt-5 flex justify-end">
          <Button
            icon={<Tag className="size-4.5" />}
            loading={run.isPending}
            disabled={(!v.categoryId && !v.brandId) || !change || !!changeError}
            onClick={async () => {
              if (
                await confirm({
                  title: 'تغییر قیمت گروهی',
                  message: `${v.field === 'salePrice' ? 'قیمت فروش' : 'قیمت عمده'} همه کالاهای «${scope}» ${changeText} ${v.decrease ? 'کاهش' : 'افزایش'} می‌یابد، به ${formatMoney(v.roundTo)} گرد می‌شود و در سابقه قیمت ثبت می‌شود.${v.field === 'salePrice' && !v.decrease ? ' قیمت فروش از قیمت مصرف‌کننده بالاتر نمی‌رود.' : ''} ادامه می‌دهید؟`,
                  confirmLabel: 'اعمال تغییر',
                })
              )
                run.mutate(undefined);
            }}
          >
            اعمال
          </Button>
        </div>
      </Card>
    </>
  );
}

export function LabelsPage() {
  const { toast } = useFeedback();
  const categories = useCategoryOptions();
  const [kind, setKind] = useState<LabelKind>('shelf');
  const [size, setSize] = useState<LabelSize>(savedLabelSize);
  const [items, setItems] = useState<LabelItem[]>([]);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [since, setSince] = useState<string | null>(todayIso());
  const [adding, setAdding] = useState(false);
  const total = items.reduce((a, i) => a + i.copies, 0);
  const add = (more: LabelItem[]) =>
    setItems((list) => [...list, ...more.filter((m) => !list.some((i) => i.code === m.code))]);
  /** Adds a whole category, or every product whose price changed since a day (reprint shelf labels). */
  const addMany = async (query: Record<string, unknown>, none: string) => {
    setAdding(true);
    try {
      const page = await api.get<Page<ProductRow>>('/products', { ...query, pageSize: 500 });
      if (!page.rows.length) toast(none, 'info');
      add(page.rows.map(labelItem));
    } finally {
      setAdding(false);
    }
  };
  const setCopies = (code: string, copies: number) =>
    setItems((list) => list.map((x) => (x.code === code ? { ...x, copies } : x)));
  return (
    <>
      <PageHeader
        title="چاپ برچسب"
        subtitle="برچسب بارکد برای کالاها یا برچسب قیمت قفسه؛ روی برگه A4 یا رول لیبل‌پرینتر"
        actions={
          <Button
            icon={<Printer className="size-4.5" />}
            disabled={total === 0}
            onClick={() => {
              saveLabelSize(size);
              localStorage.setItem(LABEL_JOB, JSON.stringify({ kind, size, items } satisfies LabelJob));
              printDocument('/print/labels');
            }}
          >
            چاپ {fa(total)} برچسب
          </Button>
        }
      />
      <Tabs
        value={kind}
        onChange={setKind}
        items={[
          { value: 'shelf', label: 'برچسب قیمت قفسه' },
          { value: 'barcode', label: 'برچسب بارکد' },
        ]}
      />
      <Card className="mb-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Field label="کاغذ یا رول برچسب" hint="برای همین رایانه به خاطر سپرده می‌شود">
            {(id) => (
              <Select id={id} value={size} onChange={(e) => setSize(e.target.value as LabelSize)}>
                {Object.entries(LABEL_SIZES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="افزودن همه کالاهای یک گروه">
            {(id) => (
              <div className="flex gap-2">
                <Select
                  id={id}
                  value={categoryId ?? ''}
                  onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : null)}
                >
                  <option value="">انتخاب گروه</option>
                  {categories.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </Select>
                <Button
                  variant="secondary"
                  disabled={!categoryId}
                  loading={adding}
                  onClick={() => addMany({ categoryId }, 'این گروه کالای فعالی ندارد')}
                >
                  افزودن
                </Button>
              </div>
            )}
          </Field>
          <Field
            label="کالاهایی که قیمتشان عوض شده، از تاریخ"
            hint="برای عوض کردن برچسب قفسه پس از تغییر قیمت"
          >
            {(id) => (
              <div className="flex gap-2">
                <DateInput id={id} value={since} onChange={setSince} />
                <Button
                  variant="secondary"
                  disabled={!since}
                  loading={adding}
                  onClick={() =>
                    addMany({ priceChangedSince: since }, 'از این تاریخ قیمت کالایی تغییر نکرده است')
                  }
                >
                  افزودن
                </Button>
              </div>
            )}
          </Field>
        </div>
      </Card>
      <Card padded={false}>
        <div className="flex items-center gap-2 border-b border-line p-3">
          <div className="grow">
            <ProductPicker value={null} onPick={(p) => p && add([labelItem(p.product)])} />
          </div>
          {items.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setItems([])}>
              پاک کردن فهرست
            </Button>
          )}
        </div>
        <DataTable
          rows={items}
          rowKey={(i) => i.code}
          empty="کالاهای موردنظر را جستجو و اضافه کنید"
          columns={[
            { key: 'n', header: 'کالا', cell: (i) => i.name },
            {
              key: 'b',
              header: 'بارکد',
              cell: (i) =>
                i.barcode ? (
                  <span className="num">{fa(i.barcode)}</span>
                ) : (
                  <span className="text-xs text-ink-2">کد کالا چاپ می‌شود</span>
                ),
            },
            { key: 'p', header: 'قیمت', align: 'end', cell: (i) => <Amount rial={i.price} /> },
            {
              key: 'c',
              header: 'تعداد برچسب',
              cell: (i) => (
                <QtyInput
                  className="w-24"
                  aria-label={`تعداد برچسب ${i.name}`}
                  value={i.copies ? i.copies * 1000 : null}
                  onChange={(q) => setCopies(i.code, Math.min(500, Math.round((q ?? 0) / 1000)))}
                  invalid={i.copies < 1}
                />
              ),
            },
            {
              key: 'x',
              header: '',
              cell: (i) => (
                <IconButton label="حذف" onClick={() => setItems(items.filter((x) => x.code !== i.code))}>
                  <Trash2 className="size-4" />
                </IconButton>
              ),
            },
          ]}
        />
      </Card>
    </>
  );
}
