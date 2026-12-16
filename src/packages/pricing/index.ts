/**
 * Prices a sales or purchase document: line amounts, discounts, VAT and cash rounding.
 * Runs on the POS (instant totals while scanning) and on the server (the authoritative figures),
 * so both always agree to the Rial.
 *
 * Retail prices include VAT (`vatInclusive: true`); invoices and purchases add VAT on top.
 * Every line carries both views: `gross`/`discount` on the document's basis (what is printed) and
 * `grossEx`/`discountEx`/`base`/`vat` excluding VAT (what the ledger records).
 */
import {
  allocate,
  divRound,
  lineAmount,
  percentOf,
  type Rial,
  type RoundingMode,
  roundTo,
} from '#iran/money.ts';

export type PriceLineInput = {
  /** Price of one sold unit, on the document's VAT basis. */
  unitPrice: Rial;
  /** Quantity in thousandths of the sold unit. */
  qtyMilli: number;
  /** Absolute line discount (takes precedence over discountBp). */
  discount?: Rial;
  /** Line discount as basis points of the line amount (1000 = 10%). */
  discountBp?: number;
  /** VAT rate in basis points; 0 for exempt goods. */
  vatRateBp: number;
  /** Printed consumer price per unit (قیمت مصرف‌کننده), VAT included. */
  consumerPrice?: Rial;
};

export type PriceDocInput = {
  lines: readonly PriceLineInput[];
  vatInclusive: boolean;
  invoiceDiscount?: Rial;
  invoiceDiscountBp?: number;
  rounding?: { step: Rial; mode: RoundingMode };
};

export type PricedLine = {
  gross: Rial;
  /** Line discount plus this line's share of the invoice discount. */
  discount: Rial;
  grossEx: Rial;
  discountEx: Rial;
  /** Taxable amount: grossEx − discountEx. */
  base: Rial;
  vat: Rial;
  /** base + vat */
  total: Rial;
  /** Consumer-price total minus what is paid for the line (never negative). */
  savings: Rial;
};

export type PricedDoc = {
  lines: PricedLine[];
  gross: Rial;
  discount: Rial;
  grossEx: Rial;
  discountEx: Rial;
  base: Rial;
  vat: Rial;
  /** Signed cash-rounding adjustment; total = Σ line totals + rounding. */
  rounding: Rial;
  total: Rial;
  savings: Rial;
};

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);

export function priceDocument(input: PriceDocInput): PricedDoc {
  const first = input.lines.map((l) => {
    const gross = lineAmount(l.unitPrice, l.qtyMilli);
    const requested = l.discount ?? (l.discountBp ? percentOf(gross, l.discountBp) : 0);
    const lineDiscount = clamp(requested, 0, gross);
    return { gross, lineDiscount, net: gross - lineDiscount };
  });
  const netSum = first.reduce((a, f) => a + f.net, 0);
  const requestedInvoice =
    input.invoiceDiscount ?? (input.invoiceDiscountBp ? percentOf(netSum, input.invoiceDiscountBp) : 0);
  const shares = allocate(
    clamp(requestedInvoice, 0, netSum),
    first.map((f) => f.net),
  );

  const lines = input.lines.map((l, i): PricedLine => {
    const { gross, lineDiscount } = first[i] as (typeof first)[number];
    const discount = lineDiscount + (shares[i] as number);
    const net = gross - discount;
    const r = l.vatRateBp;
    const vatOf = (x: number) => divRound(x * r, 10_000 + r);
    const grossEx = input.vatInclusive ? gross - vatOf(gross) : gross;
    const base = input.vatInclusive ? net - vatOf(net) : net;
    const vat = input.vatInclusive ? net - base : percentOf(base, r);
    const total = base + vat;
    const consumer = l.consumerPrice ? lineAmount(l.consumerPrice, l.qtyMilli) : 0;
    return {
      gross,
      discount,
      grossEx,
      discountEx: grossEx - base,
      base,
      vat,
      total,
      savings: Math.max(0, consumer - total),
    };
  });

  const sum = (k: keyof Omit<PricedLine, never>) => lines.reduce((a, l) => a + l[k], 0);
  const beforeRounding = sum('total');
  const total = input.rounding
    ? roundTo(beforeRounding, input.rounding.step, input.rounding.mode)
    : beforeRounding;
  const rounding = total - beforeRounding;
  return {
    lines,
    gross: sum('gross'),
    discount: sum('discount'),
    grossEx: sum('grossEx'),
    discountEx: sum('discountEx'),
    base: sum('base'),
    vat: sum('vat'),
    rounding,
    total,
    savings: Math.max(0, sum('savings') - rounding),
  };
}

/**
 * Splits the payable amount into cash, card, … and computes change. Payments must cover the total
 * exactly once cash is capped: overpaid cash becomes change; any other overpayment is an error.
 */
export type TenderInput = { total: Rial; cashTendered: Rial; nonCash: Rial };
export type TenderResult = { cash: Rial; change: Rial; remaining: Rial };

export function settleTender({ total, cashTendered, nonCash }: TenderInput): TenderResult {
  const dueInCash = Math.max(0, total - nonCash);
  const cash = Math.min(cashTendered, dueInCash);
  return { cash, change: cashTendered - cash, remaining: Math.max(0, total - nonCash - cash) };
}
