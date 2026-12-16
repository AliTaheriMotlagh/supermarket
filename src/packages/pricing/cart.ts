/**
 * The register's cart, priced from the POS catalog exactly as the server prices the receipt (same
 * unit prices, unit factors, VAT rates, consumer prices and cash rounding), so the amount the cashier
 * collects is the amount the server accepts. Also: finding what a scanned code means.
 */
import { normalizeBarcode, parseScaleBarcode, type ScaleFormat } from '#barcode/index.ts';
import type { PosItem } from '#contracts/catalog.ts';
import { lineAmount, type Rial, type RoundingMode } from '#iran/money.ts';
import { documentProblem, type PriceDocInput, type PricedDoc, priceDocument } from './index.ts';

export type CartLine = {
  productId: number;
  /** null = the product's base unit */
  unitId: number | null;
  /** Thousandths of the sold unit. */
  qty: number;
  /** Price override (needs the pos.price permission). */
  unitPrice?: Rial;
  discount?: Rial;
};

export type SoldUnit = { unitId: number; name: string; factor: number; price: Rial };

/** The unit a line is sold in, with its price; the base unit has factor 1000. */
export function soldUnit(item: PosItem, unitId: number | null): SoldUnit {
  if (unitId === null || unitId === item.unitId)
    return { unitId: item.unitId, name: item.unit, factor: 1000, price: item.price };
  const unit = item.units.find((u) => u.unitId === unitId);
  if (!unit) throw new Error(`unit ${unitId} is not defined for product ${item.id}`);
  return unit;
}

export type CartOptions = {
  invoiceDiscount?: Rial;
  rounding: { step: Rial; mode: RoundingMode };
  /** The store's register discount cap, basis points of the gross (settings.pos.maxDiscountBp). */
  maxDiscountBp?: number;
};

export function priceCart(
  lines: readonly CartLine[],
  itemOf: (productId: number) => PosItem,
  opts: CartOptions,
): PricedDoc {
  return priceDocument(cartDocument(lines, itemOf, opts));
}

/** Why the server would refuse this cart's discounts (the same message), or null. */
export function cartProblem(
  lines: readonly CartLine[],
  itemOf: (productId: number) => PosItem,
  opts: CartOptions,
): string | null {
  return documentProblem(cartDocument(lines, itemOf, opts), { maxBp: opts.maxDiscountBp });
}

function cartDocument(
  lines: readonly CartLine[],
  itemOf: (productId: number) => PosItem,
  opts: CartOptions,
): PriceDocInput {
  return {
    lines: lines.map((l) => {
      const item = itemOf(l.productId);
      const unit = soldUnit(item, l.unitId);
      return {
        unitPrice: l.unitPrice ?? unit.price,
        qtyMilli: l.qty,
        discount: l.discount ?? 0,
        vatRateBp: item.vatRateBp,
        consumerPrice: lineAmount(item.consumerPrice, unit.factor),
      };
    }),
    vatInclusive: true,
    invoiceDiscount: opts.invoiceDiscount,
    rounding: opts.rounding,
  };
}

/** Lookup tables over the POS catalog: barcode, product code and scale (PLU) code. */
export type CatalogIndex = {
  byId: Map<number, PosItem>;
  byBarcode: Map<string, { id: number; unitId: number | null }>;
  byCode: Map<string, number>;
  byScaleCode: Map<number, number>;
};

export function indexCatalog(items: Iterable<PosItem>): CatalogIndex {
  const index: CatalogIndex = {
    byId: new Map(),
    byBarcode: new Map(),
    byCode: new Map(),
    byScaleCode: new Map(),
  };
  for (const item of items) {
    index.byId.set(item.id, item);
    if (!item.active) continue;
    index.byCode.set(item.code, item.id);
    if (item.scaleCode !== null) index.byScaleCode.set(item.scaleCode, item.id);
    for (const [code, unitId] of item.barcodes) index.byBarcode.set(code, { id: item.id, unitId });
  }
  return index;
}

export type ScanResult = { item: PosItem; unitId: number | null; qty: number | null };

/**
 * What a scanned or typed code means: a barcode (of the base unit or a pack), a product code, or a
 * scale label (weight, or price turned into weight at the current price). `qty` is set only by scale
 * labels. Null when nothing matches.
 */
export function resolveScan(index: CatalogIndex, raw: string, scale: ScaleFormat): ScanResult | null {
  const code = raw.trim();
  // Barcodes are stored as normalizeBarcode leaves them (upper case): Caps Lock must not matter.
  const barcode = index.byBarcode.get(code) ?? index.byBarcode.get(normalizeBarcode(code));
  if (barcode) return { item: index.byId.get(barcode.id)!, unitId: barcode.unitId, qty: null };
  const byCode = index.byCode.get(code);
  if (byCode !== undefined) return { item: index.byId.get(byCode)!, unitId: null, qty: null };
  const reading = parseScaleBarcode(code, scale);
  const id = reading && index.byScaleCode.get(reading.itemCode);
  if (!reading || id === undefined || id === null) return null;
  const item = index.byId.get(id)!;
  if ('weightMilli' in reading) return { item, unitId: null, qty: reading.weightMilli };
  if (item.price <= 0) return null;
  return { item, unitId: null, qty: Math.max(1, Math.round((reading.priceRial * 1000) / item.price)) };
}
