// Turning requested lines into priced lines: unit conversion, catalog prices, consumer prices, VAT
// rates, and return lines taken in proportion from the original sale.
import { type DocProduct, unitFactor } from '#catalog/index.ts';
import { lineAmount, mulDiv } from '#iran/money.ts';
import { ensure } from '#platform/errors.ts';
import {
  documentProblem,
  type PriceDocInput,
  type PricedDoc,
  type PricedLine,
  priceDocument,
} from '#pricing/index.ts';

export type LineRequest = {
  productId: number;
  unitId?: number | null;
  qty: number;
  unitPrice?: number;
  discount?: number;
};

export type ResolvedLine = {
  productId: number;
  unitId: number;
  unitFactor: number;
  /** Thousandths of the sold unit. */
  qty: number;
  /** Thousandths of the base unit (what leaves the warehouse). */
  baseQty: number;
  unitPrice: number;
  catalogPrice: number;
  consumerPrice: number;
  vatRateBp: number;
  discount: number;
};

/** `basis`: retail prices include VAT (POS); wholesale prices exclude it (invoices). */
export function resolveLines(
  lines: LineRequest[],
  products: Map<number, DocProduct>,
  opts: { basis: 'retail' | 'wholesale'; vatRateBp: number },
): ResolvedLine[] {
  return lines.map((l) => {
    const p = products.get(l.productId)!;
    ensure(p.isActive, `کالای «${p.name}» غیرفعال است`);
    const unitId = l.unitId ?? p.unitId;
    const factor = unitFactor(p, unitId, l.qty);
    const base = opts.basis === 'retail' ? p.salePrice : p.wholesalePrice;
    const packPrice = opts.basis === 'retail' ? p.unitPrices.get(unitId) : null;
    const catalogPrice = unitId === p.unitId ? base : (packPrice ?? lineAmount(base, factor));
    return {
      productId: p.id,
      unitId,
      unitFactor: factor,
      qty: l.qty,
      baseQty: mulDiv(l.qty, factor, 1000),
      unitPrice: l.unitPrice ?? catalogPrice,
      catalogPrice,
      consumerPrice: lineAmount(p.consumerPrice, factor),
      vatRateBp: p.vatExempt ? 0 : opts.vatRateBp,
      discount: l.discount ?? 0,
    };
  });
}

export function price(
  lines: ResolvedLine[],
  opts: {
    vatInclusive: boolean;
    invoiceDiscount?: number;
    rounding?: { step: number; mode: 'none' | 'down' | 'up' | 'nearest' };
    /** The register's discount cap, basis points of the gross. */
    maxDiscountBp?: number;
  },
): PricedDoc {
  const doc: PriceDocInput = {
    lines: lines.map((l) => ({
      unitPrice: l.unitPrice,
      qtyMilli: l.qty,
      discount: l.discount,
      vatRateBp: l.vatRateBp,
      consumerPrice: l.consumerPrice,
    })),
    vatInclusive: opts.vatInclusive,
    invoiceDiscount: opts.invoiceDiscount,
    rounding: opts.rounding,
  };
  const problem = documentProblem(doc, { maxBp: opts.maxDiscountBp });
  ensure(!problem, problem ?? '');
  return priceDocument(doc);
}

/**
 * The amounts that returning `qty` more of an original line carries back. Computed as the difference of
 * cumulative shares, so returning a line in several parts gives back exactly its full amounts.
 */
export function returnShare(
  original: Pick<PricedLine, 'gross' | 'discount' | 'grossEx' | 'discountEx' | 'vat'> & {
    qty: number;
    cost: number;
    returnedQty: number;
  },
  qty: number,
): Pick<PricedLine, 'gross' | 'discount' | 'grossEx' | 'discountEx' | 'vat' | 'total'> & { cost: number } {
  const upTo = (amount: number, q: number) => mulDiv(amount, q, original.qty);
  const part = (amount: number) =>
    upTo(amount, original.returnedQty + qty) - upTo(amount, original.returnedQty);
  const grossEx = part(original.grossEx);
  const discountEx = part(original.discountEx);
  const vat = part(original.vat);
  return {
    gross: part(original.gross),
    discount: part(original.discount),
    grossEx,
    discountEx,
    vat,
    total: grossEx - discountEx + vat,
    cost: part(original.cost),
  };
}
