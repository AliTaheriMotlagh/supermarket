// Products from a file: another program's export or a supplier's price list.
import { useCallback, useState } from 'react';
import type { ProductImportResult } from '#contracts/catalog.ts';
import { Amount, Checkbox, EmptyState, fa } from '#ui/index.ts';
import { type ImportField, type ImportRow, ImportWizard } from '../components/import-wizard.tsx';
import { WarehouseSelect } from '../components/pickers.tsx';
import { useSession } from '../lib/session.tsx';

export const PRODUCT_FIELDS: ImportField[] = [
  {
    key: 'name',
    label: 'نام کالا',
    kind: 'text',
    names: [
      'نام کالا',
      'نام',
      'شرح کالا',
      'شرح',
      'عنوان کالا',
      'عنوان',
      'کالا',
      'name',
      'product',
      'description',
    ],
  },
  {
    key: 'barcode',
    label: 'بارکد',
    kind: 'text',
    names: ['بارکد', 'barcode', 'ean', 'gtin', 'کد بارکد'],
    looksLike: /^\d{8}$|^\d{12,14}$/,
  },
  { key: 'code', label: 'کد کالا', kind: 'text', names: ['کد کالا', 'کد', 'code', 'sku', 'شماره کالا'] },
  {
    key: 'category',
    label: 'گروه',
    kind: 'text',
    names: ['گروه کالا', 'گروه', 'دسته', 'دسته بندی', 'category', 'group'],
  },
  { key: 'brand', label: 'برند', kind: 'text', names: ['برند', 'نام تجاری', 'مارک', 'تولیدکننده', 'brand'] },
  { key: 'unit', label: 'واحد', kind: 'text', names: ['واحد', 'واحد اصلی', 'واحد شمارش', 'unit'] },
  {
    key: 'salePrice',
    label: 'قیمت فروش',
    kind: 'money',
    names: ['قیمت فروش', 'فی فروش', 'نرخ فروش', 'قیمت', 'price', 'sale price'],
  },
  {
    key: 'wholesalePrice',
    label: 'قیمت عمده',
    kind: 'money',
    names: ['قیمت عمده', 'فی عمده', 'قیمت همکار', 'wholesale'],
  },
  {
    key: 'consumerPrice',
    label: 'قیمت مصرف‌کننده',
    kind: 'money',
    names: ['قیمت مصرف کننده', 'مصرف کننده', 'قیمت درج شده', 'consumer price'],
  },
  {
    key: 'purchasePrice',
    label: 'قیمت خرید',
    kind: 'money',
    names: ['قیمت خرید', 'فی خرید', 'بهای خرید', 'نرخ خرید', 'cost'],
  },
  {
    key: 'qty',
    label: 'موجودی',
    kind: 'qty',
    names: ['موجودی', 'تعداد', 'مقدار', 'qty', 'quantity', 'stock'],
  },
  {
    key: 'taxId',
    label: 'شناسه کالا (مؤدیان)',
    kind: 'text',
    names: ['شناسه کالا', 'شناسه مالیاتی', 'شناسه عمومی'],
  },
  {
    key: 'vatExempt',
    label: 'معاف از مالیات',
    kind: 'yesno',
    names: ['معاف', 'معاف از مالیات', 'vat exempt'],
  },
];

const SAMPLE = [
  [
    'نام کالا',
    'بارکد',
    'کد کالا',
    'گروه',
    'برند',
    'واحد',
    'قیمت فروش',
    'قیمت مصرف‌کننده',
    'قیمت خرید',
    'موجودی',
  ],
  ['شیر کم‌چرب ۱ لیتری', '6260100079199', '', 'لبنیات', 'پگاه', 'عدد', '52000', '55000', '45000', '24'],
  ['برنج هاشمی', '', '', 'خواربار', '', 'کیلوگرم', '180000', '', '150000', '50.5'],
];

export function ImportProductsPage() {
  const { can } = useSession();
  const [stock, setStock] = useState(false);
  const [warehouseId, setWarehouseId] = useState<number | null>(null);
  const transform = useCallback(
    (row: ImportRow) => {
      if (!stock) delete row.qty;
      return row;
    },
    [stock],
  );
  if (!can('catalog.write')) return <EmptyState title="دسترسی به ورود کالا ندارید" />;
  return (
    <ImportWizard<ProductImportResult>
      title="ورود کالا از فایل"
      subtitle="از اکسل یا خروجی برنامه‌های دیگر؛ کالای موجود با بارکد یا کد پیدا و به‌روز می‌شود"
      back={{ to: '/products', label: 'کالاها' }}
      fields={PRODUCT_FIELDS}
      required={['name', 'barcode', 'code']}
      sample={SAMPLE}
      endpoint="/products/import"
      transform={transform}
      body={(map) => ({ warehouseId: stock && map.qty !== undefined ? warehouseId : null })}
      ready={!stock || warehouseId !== null}
      options={(map) =>
        map.qty !== undefined && (
          <div className="mt-4 flex flex-wrap items-end gap-4 rounded-lg bg-surface-2 p-3">
            <Checkbox
              label="موجودی را به‌عنوان موجودی اول دوره ثبت کن"
              hint="به موجودی فعلی انبار اضافه می‌شود؛ یک بار ثبت کنید"
              checked={stock}
              onChange={setStock}
              disabled={!can('inventory.write')}
            />
            {stock && (
              <div className="w-56">
                <WarehouseSelect value={warehouseId} onChange={setWarehouseId} />
              </div>
            )}
          </div>
        )
      }
      preview={[
        {
          key: 'name',
          header: 'نام کالا',
          cell: (r) => (r.name as string) ?? <span className="text-ink-3">—</span>,
        },
        {
          key: 'barcode',
          header: 'بارکد / کد',
          cell: (r) => <span className="num">{String(r.barcode ?? r.code ?? '')}</span>,
        },
        {
          key: 'group',
          header: 'گروه / برند',
          cell: (r) => [r.category, r.brand].filter(Boolean).join(' · '),
        },
        { key: 'unit', header: 'واحد', cell: (r) => String(r.unit ?? '') },
        {
          key: 'price',
          header: 'قیمت فروش',
          align: 'end',
          cell: (r) => (typeof r.salePrice === 'number' ? <Amount rial={r.salePrice} /> : ''),
        },
        {
          key: 'qty',
          header: 'موجودی',
          align: 'end',
          cell: (r) => (typeof r.qty === 'number' ? <span className="num">{fa(r.qty / 1000)}</span> : ''),
        },
      ]}
      summary={(r) => `${fa(r.created)} کالای تازه، ${fa(r.updated)} به‌روزرسانی`}
    />
  );
}
