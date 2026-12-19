// Product lines of a document (purchase, wholesale invoice, stock document, visitor order): pick a
// product, choose its unit, enter quantity, price and discount; totals priced exactly like the server.

import { Trash2 } from 'lucide-react';
import type { Product, Unit } from '#contracts/catalog.ts';
import { lineAmount } from '#iran/money.ts';
import { documentProblem, type PriceDocInput, priceDocument } from '#pricing/index.ts';
import { Amount, cx, fa, IconButton, MoneyInput, QtyInput, Select } from '#ui/index.ts';
import { useApi } from '../lib/hooks.ts';
import { loadProduct, ProductPicker } from './pickers.tsx';

export type DocLine = {
  key: string;
  product: Product;
  unitId: number;
  qty: number | null;
  price: number | null;
  discount: number | null;
};

export type LinesConfig = {
  /** Price of one `unitId` of the product when a line is added or its unit changes. */
  priceOf: (p: Product, unitId: number) => number;
  priceLabel?: string;
  /** Show and edit the price column (false: stock documents without cost, visitor orders). */
  price?: 'edit' | 'show' | 'none';
  discount?: boolean;
  units?: boolean;
  /** VAT on top of the lines (invoices and purchases); null hides the tax row. */
  vatRateBp?: number | null;
  pickerPrice?: 'salePrice' | 'wholesalePrice' | 'lastCost';
};

export const factorOf = (p: Product, unitId: number) =>
  unitId === p.unitId ? 1000 : (p.units.find((u) => u.unitId === unitId)?.factor ?? 1000);
export const wholesaleOf = (p: Product, unitId: number) => lineAmount(p.wholesalePrice, factorOf(p, unitId));
export const costOf = (p: Product, unitId: number) => lineAmount(p.lastCost, factorOf(p, unitId));

let seq = 0;
export const newLine = (p: Product, cfg: LinesConfig): DocLine => ({
  key: `l${++seq}`,
  product: p,
  unitId: p.unitId,
  qty: 1000,
  price: cfg.priceOf(p, p.unitId),
  discount: null,
});

const linesDocument = (lines: DocLine[], cfg: LinesConfig, invoiceDiscount = 0): PriceDocInput => ({
  lines: lines.map((l) => ({
    unitPrice: l.price ?? 0,
    qtyMilli: l.qty ?? 0,
    discount: l.discount ?? 0,
    vatRateBp: cfg.vatRateBp == null || l.product.vatExempt ? 0 : cfg.vatRateBp,
  })),
  vatInclusive: false,
  invoiceDiscount,
});

export function linesTotals(lines: DocLine[], cfg: LinesConfig, invoiceDiscount = 0) {
  return priceDocument(linesDocument(lines, cfg, invoiceDiscount));
}

/** What the server would refuse in these lines' discounts (the same message), or null. */
export function linesProblem(lines: DocLine[], cfg: LinesConfig, invoiceDiscount = 0): string | null {
  return documentProblem(linesDocument(lines, cfg, invoiceDiscount));
}

/** A line whose discount is more than its amount. */
const discountTooBig = (l: DocLine) => (l.discount ?? 0) > lineAmount(l.price ?? 0, l.qty ?? 0);

export function LinesEditor({
  lines,
  onChange,
  config,
  errors = {},
  autoFocus,
}: {
  lines: DocLine[];
  onChange: (lines: DocLine[]) => void;
  config: LinesConfig;
  errors?: Record<string, string>;
  /** Focus «add a product» when the page opens; by default when there are no lines yet. A form that
   * starts at its customer passes false, so one field has the focus and keeps what is typed. */
  autoFocus?: boolean;
}) {
  const units = useApi<Unit[]>('/units', undefined, { staleTime: 5 * 60_000 }).data ?? [];
  const decimal = (unitId: number) => units.find((u) => u.id === unitId)?.isDecimal ?? false;
  const price = config.price ?? 'edit';
  const update = (key: string, patch: Partial<DocLine>) =>
    onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const add = async (id: number) => {
    const existing = lines.find((l) => l.product.id === id);
    if (existing) return update(existing.key, { qty: (existing.qty ?? 0) + 1000 });
    onChange([...lines, newLine(await loadProduct(id), config)]);
  };
  const priced = linesTotals(lines, config);

  return (
    <div className="overflow-x-auto rounded-xl border border-line">
      {/* On phones each line is a card of labelled fields (table-stack in the design system). */}
      <table className="table-stack w-full text-sm sm:min-w-[720px]">
        <thead className="bg-surface-2 text-ink-2">
          <tr>
            <th className="w-10 px-3 py-2 text-start font-medium">#</th>
            <th className="px-3 py-2 text-start font-medium">کالا</th>
            {config.units !== false && <th className="w-36 px-3 py-2 text-start font-medium">واحد</th>}
            <th className="w-32 px-3 py-2 text-start font-medium">مقدار</th>
            {price !== 'none' && (
              <th className="w-40 px-3 py-2 text-start font-medium">{config.priceLabel ?? 'قیمت واحد'}</th>
            )}
            {config.discount && <th className="w-36 px-3 py-2 text-start font-medium">تخفیف</th>}
            {price !== 'none' && <th className="w-36 px-3 py-2 text-end font-medium">مبلغ</th>}
            <th className="w-12" />
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={l.key} className="border-t border-line align-top">
              <td className="num px-3 py-3 text-ink-3" data-label="ردیف">
                {fa(i + 1)}
              </td>
              <td className="px-3 py-3" data-label="کالا">
                <div className="font-medium">{l.product.name}</div>
                <div className="num text-xs text-ink-3">{fa(l.product.code)}</div>
                {errors[`lines.${i}.productId`] && (
                  <p className="text-xs text-bad-ink">{errors[`lines.${i}.productId`]}</p>
                )}
              </td>
              {config.units !== false && (
                <td className="px-3 py-2" data-label="واحد">
                  <Select
                    value={l.unitId}
                    onChange={(e) => {
                      const unitId = Number(e.target.value);
                      update(l.key, {
                        unitId,
                        price: config.priceOf(l.product, unitId),
                        qty: decimal(unitId) ? l.qty : Math.max(1000, Math.round((l.qty ?? 0) / 1000) * 1000),
                      });
                    }}
                  >
                    <option value={l.product.unitId}>{l.product.unitName}</option>
                    {l.product.units.map((u) => (
                      <option key={u.unitId} value={u.unitId}>
                        {u.unitName} ({(u.factor / 1000).toLocaleString('fa-IR')} {l.product.unitName})
                      </option>
                    ))}
                  </Select>
                </td>
              )}
              <td className="px-3 py-2" data-label="مقدار">
                <QtyInput
                  value={l.qty}
                  decimal={decimal(l.unitId)}
                  invalid={!!errors[`lines.${i}.qty`]}
                  onChange={(qty) => update(l.key, { qty })}
                  aria-label="مقدار"
                />
              </td>
              {price !== 'none' && (
                <td className="px-3 py-2" data-label={config.priceLabel ?? 'قیمت واحد'}>
                  {price === 'edit' ? (
                    <MoneyInput
                      words={false}
                      value={l.price}
                      invalid={!!errors[`lines.${i}.unitCost`] || !!errors[`lines.${i}.unitPrice`]}
                      onChange={(p) => update(l.key, { price: p })}
                      aria-label="قیمت"
                    />
                  ) : (
                    <div className="py-2.5">
                      <Amount rial={l.price} />
                    </div>
                  )}
                </td>
              )}
              {config.discount && (
                <td className="px-3 py-2" data-label="تخفیف">
                  <MoneyInput
                    words={false}
                    value={l.discount}
                    invalid={discountTooBig(l)}
                    onChange={(d) => update(l.key, { discount: d })}
                    aria-label="تخفیف"
                  />
                  {discountTooBig(l) && <p className="mt-1 text-xs text-bad-ink">بیشتر از مبلغ ردیف</p>}
                </td>
              )}
              {price !== 'none' && (
                <td className="px-3 py-3 text-end font-medium" data-label="مبلغ">
                  <Amount rial={priced.lines[i]!.gross - priced.lines[i]!.discount} />
                </td>
              )}
              <td className="px-2 py-2" data-label="">
                <IconButton label="حذف ردیف" onClick={() => onChange(lines.filter((x) => x.key !== l.key))}>
                  <Trash2 className="size-4" />
                </IconButton>
              </td>
            </tr>
          ))}
          <tr className="border-t border-line bg-surface-2/40">
            <td className="px-3 py-2 text-ink-3" data-mobile="hide">
              +
            </td>
            <td className="px-3 py-2" colSpan={2}>
              <ProductPicker
                value={null}
                price={config.pickerPrice}
                onPick={(p) => p && add(p.id)}
                autoFocus={autoFocus ?? lines.length === 0}
                placeholder="افزودن کالا: نام، کد یا اسکن بارکد…"
              />
            </td>
            <td colSpan={5} />
          </tr>
        </tbody>
      </table>
      {errors.lines && <p className="px-3 py-2 text-sm text-bad-ink">{errors.lines}</p>}
    </div>
  );
}

/** Gross, discount, VAT and payable under the lines. */
export function TotalsBox({
  lines,
  config,
  invoiceDiscount = 0,
  className,
}: {
  lines: DocLine[];
  config: LinesConfig;
  invoiceDiscount?: number;
  className?: string;
}) {
  const t = linesTotals(lines, config, invoiceDiscount);
  const row = (label: string, rial: number, strong?: boolean) => (
    <div
      className={cx(
        'flex items-center justify-between gap-6 py-1',
        strong && 'border-t border-line pt-2 text-base font-bold',
      )}
    >
      <span className={strong ? undefined : 'text-ink-2'}>{label}</span>
      <Amount rial={rial} label={strong} />
    </div>
  );
  return (
    <div className={cx('w-full max-w-xs text-sm', className)}>
      {row('جمع ردیف‌ها', t.gross)}
      {t.discount > 0 && row('تخفیف', -t.discount)}
      {config.vatRateBp != null && row('مالیات بر ارزش افزوده', t.vat)}
      {row('مبلغ قابل پرداخت', t.total, true)}
    </div>
  );
}
