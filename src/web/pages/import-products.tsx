// Products from a file: another program's export or a supplier's price list. Pick the file, check
// which column is which (guessed from the headings), check, then bring the products in.
import { CircleCheck, FileSpreadsheet, TriangleAlert, Upload } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { ProductImportResult, ProductImportRow } from '#contracts/catalog.ts';
import { searchKey } from '#iran/text.ts';
import {
  Amount,
  Button,
  Card,
  Checkbox,
  cx,
  DataTable,
  EmptyState,
  Field,
  fa,
  PageHeader,
  Select,
  useFeedback,
} from '#ui/index.ts';
import { BackLink } from '../components/page.tsx';
import { WarehouseSelect } from '../components/pickers.tsx';
import { api } from '../lib/api.ts';
import { downloadCsv } from '../lib/csv.ts';
import { useSession } from '../lib/session.tsx';
import { ENCODINGS, parseNumber, parseYesNo, readTableFile, type TextEncoding } from '../lib/table-file.ts';

type Target = Exclude<keyof ProductImportRow, 'row'>;

/** What the file may hold, and the headings other programs give it. */
const FIELDS: { key: Target; label: string; kind: 'text' | 'money' | 'qty' | 'yesno'; names: string[] }[] = [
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
  { key: 'barcode', label: 'بارکد', kind: 'text', names: ['بارکد', 'barcode', 'ean', 'gtin', 'کد بارکد'] },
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

const key = (s: string) => searchKey(s).replace(/[\s‌_\-.:()]+/g, '');

/** For each field, the column whose heading matches best (exact first, then «contains»). */
function guess(headers: string[]): Partial<Record<Target, number>> {
  const out: Partial<Record<Target, number>> = {};
  const used = new Set<number>();
  const keys = headers.map(key);
  for (const exact of [true, false])
    for (const f of FIELDS) {
      if (out[f.key] !== undefined) continue;
      for (const name of f.names.map(key)) {
        const i = keys.findIndex((h, j) => !used.has(j) && h && (exact ? h === name : h.includes(name)));
        if (i >= 0) {
          out[f.key] = i;
          used.add(i);
          break;
        }
      }
    }
  return out;
}

const CHUNK = 500;

export function ImportProductsPage() {
  const { can } = useSession();
  const { toast } = useFeedback();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [encoding, setEncoding] = useState<TextEncoding>('auto');
  const [table, setTable] = useState<{ rows: string[][]; encoding: string } | null>(null);
  const [hasHeader, setHasHeader] = useState(true);
  const [map, setMap] = useState<Partial<Record<Target, number>>>({});
  const [toman, setToman] = useState(true);
  const [stock, setStock] = useState(false);
  const [warehouseId, setWarehouseId] = useState<number | null>(null);
  const [busy, setBusy] = useState<'check' | 'import' | null>(null);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<(ProductImportResult & { done: boolean }) | null>(null);

  const open = async (f: File, enc: TextEncoding = encoding) => {
    setResult(null);
    try {
      const t = await readTableFile(f, enc);
      if (!t.rows.length) throw new Error('فایل خالی است');
      setFile(f);
      setTable(t);
      setMap(guess(t.rows[0]!));
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const headers = useMemo(
    () => (table ? (hasHeader ? table.rows[0]! : table.rows[0]!.map((_, i) => `ستون ${fa(i + 1)}`)) : []),
    [table, hasHeader],
  );
  const body = useMemo(() => (table ? table.rows.slice(hasHeader ? 1 : 0) : []), [table, hasHeader]);
  const firstRow = hasHeader ? 2 : 1;

  /** The file's rows as the server takes them, with the problems found on this side. */
  const { rows, problems } = useMemo(() => {
    const rows: ProductImportRow[] = [];
    const problems: { row: number; message: string }[] = [];
    body.forEach((cells, i) => {
      const row: ProductImportRow = { row: i + firstRow };
      for (const f of FIELDS) {
        const col = map[f.key];
        if (col === undefined) continue;
        const raw = cells[col] ?? '';
        if (!raw) continue;
        if (f.kind === 'text') (row as Record<string, unknown>)[f.key] = raw;
        else if (f.kind === 'yesno') row.vatExempt = parseYesNo(raw) ?? undefined;
        else {
          const n = parseNumber(raw);
          if (n === null || n < 0) {
            problems.push({ row: row.row, message: `${f.label} «${raw}» عدد نیست` });
            continue;
          }
          (row as Record<string, unknown>)[f.key] =
            f.kind === 'qty' ? Math.round(n * 1000) : Math.round(toman ? n * 10 : n);
        }
      }
      if (!stock || map.qty === undefined) delete row.qty;
      rows.push(row);
    });
    return { rows, problems };
  }, [body, map, toman, stock, firstRow]);

  const send = async (dryRun: boolean) => {
    setBusy(dryRun ? 'check' : 'import');
    setProgress(0);
    const total: ProductImportResult & { done: boolean } = {
      created: 0,
      updated: 0,
      errors: [...problems],
      stock: [],
      done: !dryRun,
    };
    try {
      for (let i = 0; i < rows.length; i += CHUNK) {
        const part = await api.post<ProductImportResult>('/products/import', {
          rows: rows.slice(i, i + CHUNK),
          dryRun,
          warehouseId: stock && map.qty !== undefined ? warehouseId : null,
        });
        total.created += part.created;
        total.updated += part.updated;
        total.errors.push(...part.errors);
        total.stock.push(...part.stock);
        setProgress(Math.min(1, (i + CHUNK) / rows.length));
      }
      total.errors.sort((a, b) => a.row - b.row);
      setResult(total);
      if (!dryRun) toast(`${fa(total.created)} کالای تازه و ${fa(total.updated)} به‌روزرسانی ثبت شد`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const sample = () =>
    downloadCsv('نمونه-ورود-کالا', [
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
    ]);

  if (!can('catalog.write')) return <EmptyState title="دسترسی به ورود کالا ندارید" />;
  const mapped =
    Object.keys(map).length > 0 &&
    (map.name !== undefined || map.barcode !== undefined || map.code !== undefined);

  return (
    <>
      <PageHeader
        back={<BackLink to="/products">کالاها</BackLink>}
        title="ورود کالا از فایل"
        subtitle="از اکسل یا خروجی برنامه‌های دیگر؛ کالای موجود با بارکد یا کد پیدا و به‌روز می‌شود"
        actions={
          <Button variant="secondary" onClick={sample}>
            فایل نمونه
          </Button>
        }
      />
      <div className="flex flex-col gap-4">
        <Card title="۱. فایل">
          <input
            ref={input}
            type="file"
            hidden
            accept=".xlsx,.csv,.tsv,.txt,.xls"
            onChange={(e) => e.target.files?.[0] && void open(e.target.files[0])}
          />
          <button
            type="button"
            onClick={() => input.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files[0];
              if (f) void open(f);
            }}
            className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-line-strong p-8 text-center transition-colors hover:border-primary hover:bg-primary-soft/40"
          >
            {file ? (
              <FileSpreadsheet className="size-8 text-primary" />
            ) : (
              <Upload className="size-8 text-ink-3" />
            )}
            <span className="font-medium">
              {file ? file.name : 'فایل را اینجا رها کنید یا برای انتخاب بزنید'}
            </span>
            <span className="text-sm text-ink-3">
              {table
                ? `${fa(body.length)} ردیف · ${table.encoding === 'xlsx' ? 'اکسل' : (ENCODINGS.find((e) => e.value === table.encoding)?.label ?? table.encoding)}`
                : 'اکسل (xlsx)، CSV یا متنی؛ با هر کدگذاری فارسی'}
            </span>
          </button>
          {table && (
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              {table.encoding !== 'xlsx' && (
                <Field label="کدگذاری متن" hint="اگر نوشته‌ها درهم است، دیگری را امتحان کنید">
                  {(id) => (
                    <Select
                      id={id}
                      value={encoding}
                      onChange={(e) => {
                        const enc = e.target.value as TextEncoding;
                        setEncoding(enc);
                        if (file) void open(file, enc);
                      }}
                    >
                      {ENCODINGS.map((e) => (
                        <option key={e.value} value={e.value}>
                          {e.label}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              )}
              <Field label="مبلغ‌های فایل">
                {(id) => (
                  <Select
                    id={id}
                    value={toman ? 't' : 'r'}
                    onChange={(e) => setToman(e.target.value === 't')}
                  >
                    <option value="t">به تومان</option>
                    <option value="r">به ریال</option>
                  </Select>
                )}
              </Field>
              <div className="self-end pb-2">
                <Checkbox
                  label="ردیف اول عنوان ستون‌هاست"
                  checked={hasHeader}
                  onChange={(v) => {
                    setHasHeader(v);
                    if (table) setMap(v ? guess(table.rows[0]!) : {});
                  }}
                />
              </div>
            </div>
          )}
        </Card>

        {table && (
          <Card title="۲. هر ستون فایل چیست؟">
            <p className="mb-4 text-sm text-ink-2">
              از روی عنوان ستون‌ها حدس زده شد؛ هر جا درست نیست عوض کنید. ستون‌هایی که انتخاب نشوند وارد نمی‌شوند.
            </p>
            <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
              {FIELDS.map((f) => (
                <Field key={f.key} label={f.label}>
                  {(id) => (
                    <Select
                      id={id}
                      value={map[f.key] ?? ''}
                      onChange={(e) =>
                        setMap((m) => {
                          const next = { ...m };
                          if (e.target.value === '') delete next[f.key];
                          else next[f.key] = Number(e.target.value);
                          return next;
                        })
                      }
                    >
                      <option value="">—</option>
                      {headers.map((h, i) => (
                        <option key={`${h}-${i}`} value={i}>
                          {h || `ستون ${fa(i + 1)}`}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              ))}
            </div>
            {map.qty !== undefined && (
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
            )}
          </Card>
        )}

        {table && mapped && (
          <Card title="۳. پیش‌نمایش" padded={false}>
            <DataTable
              rows={rows.slice(0, 8)}
              rowKey={(r) => r.row}
              dense
              columns={[
                {
                  key: 'row',
                  header: 'ردیف',
                  cell: (r) => <span className="num text-ink-3">{fa(r.row)}</span>,
                },
                {
                  key: 'name',
                  header: 'نام کالا',
                  cell: (r) => r.name ?? <span className="text-ink-3">—</span>,
                },
                {
                  key: 'barcode',
                  header: 'بارکد',
                  cell: (r) => <span className="num">{r.barcode ?? r.code ?? ''}</span>,
                },
                {
                  key: 'group',
                  header: 'گروه / برند',
                  cell: (r) => [r.category, r.brand].filter(Boolean).join(' · '),
                },
                { key: 'unit', header: 'واحد', cell: (r) => r.unit ?? '' },
                {
                  key: 'price',
                  header: 'قیمت فروش',
                  align: 'end',
                  cell: (r) => (r.salePrice === undefined ? '' : <Amount rial={r.salePrice} />),
                },
                {
                  key: 'qty',
                  header: 'موجودی',
                  align: 'end',
                  cell: (r) => (r.qty === undefined ? '' : <span className="num">{fa(r.qty / 1000)}</span>),
                },
              ]}
            />
            {rows.length > 8 && (
              <p className="border-t border-line px-4 py-2 text-sm text-ink-3">
                و {fa(rows.length - 8)} ردیف دیگر…
              </p>
            )}
          </Card>
        )}

        {result && <ImportResult result={result} />}

        {table && mapped && !result?.done && (
          <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center justify-end gap-3 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur lg:-mx-6 lg:px-6">
            {busy && (
              <progress className="h-2 w-40 accent-[var(--primary)]" value={progress} aria-label="پیشرفت" />
            )}
            <Button
              variant="secondary"
              loading={busy === 'check'}
              disabled={busy !== null}
              onClick={() => send(true)}
            >
              بررسی بدون ثبت
            </Button>
            <Button
              loading={busy === 'import'}
              disabled={busy !== null || (stock && !warehouseId)}
              icon={<Upload className="size-4.5" />}
              onClick={() => send(false)}
            >
              ورود {fa(rows.length)} ردیف
            </Button>
          </div>
        )}
      </div>
    </>
  );
}

function ImportResult({ result }: { result: ProductImportResult & { done: boolean } }) {
  const ok = result.errors.length === 0;
  return (
    <Card>
      <div className="flex items-start gap-3">
        {ok ? (
          <CircleCheck className="mt-0.5 size-6 shrink-0 text-good" />
        ) : (
          <TriangleAlert className="mt-0.5 size-6 shrink-0 text-warn" />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            {result.done ? 'ورود انجام شد: ' : 'نتیجه بررسی (هنوز چیزی ثبت نشده): '}
            {fa(result.created)} کالای تازه، {fa(result.updated)} به‌روزرسانی
            {result.errors.length > 0 &&
              `، ${fa(result.errors.length)} ردیف با خطا ${result.done ? '(وارد نشد)' : ''}`}
          </p>
          {result.errors.length > 0 && (
            <ul className="mt-2 max-h-64 overflow-y-auto rounded-lg bg-surface-2 p-2 text-sm">
              {result.errors.slice(0, 200).map((e, i) => (
                <li key={`${e.row}-${i}`} className={cx('flex gap-3 px-2 py-1')}>
                  <span className="num w-16 shrink-0 text-ink-3">ردیف {fa(e.row)}</span>
                  <span className="text-bad-ink">{e.message}</span>
                </li>
              ))}
            </ul>
          )}
          {result.done && (
            <Link to="/products" className="mt-3 inline-block text-sm text-primary hover:underline">
              دیدن کالاها
            </Link>
          )}
        </div>
      </div>
    </Card>
  );
}
