import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { type PriceLineInput, priceDocument, settleTender } from '../index.ts';

const VAT = 1_000; // 10%

describe('retail (VAT-inclusive) receipts', () => {
  test('VAT is carved out of the shelf price', () => {
    const doc = priceDocument({
      vatInclusive: true,
      lines: [{ unitPrice: 110_000, qtyMilli: 2_000, vatRateBp: VAT }],
    });
    expect(doc.lines[0]).toMatchObject({
      gross: 220_000,
      base: 200_000,
      vat: 20_000,
      total: 220_000,
      discountEx: 0,
    });
    expect(doc.total).toBe(220_000);
  });

  test('weighed, VAT-exempt goods', () => {
    const doc = priceDocument({
      vatInclusive: true,
      lines: [{ unitPrice: 50_000, qtyMilli: 1_500, vatRateBp: 0 }],
    });
    expect(doc.lines[0]).toMatchObject({ gross: 75_000, vat: 0, total: 75_000 });
  });

  test('invoice discount is spread over lines by their amounts', () => {
    const doc = priceDocument({
      vatInclusive: true,
      invoiceDiscount: 10_000,
      lines: [
        { unitPrice: 110_000, qtyMilli: 2_000, vatRateBp: VAT },
        { unitPrice: 50_000, qtyMilli: 1_500, vatRateBp: 0 },
      ],
    });
    expect(doc.lines.map((l) => l.discount)).toEqual([7_458, 2_542]);
    expect(doc.total).toBe(285_000);
    expect(doc.discount).toBe(10_000);
  });

  test('cash rounding in favour of the customer counts as savings', () => {
    const doc = priceDocument({
      vatInclusive: true,
      rounding: { step: 1_000, mode: 'down' },
      lines: [{ unitPrice: 12_345, qtyMilli: 1_000, vatRateBp: VAT, consumerPrice: 13_000 }],
    });
    expect(doc.total).toBe(12_000);
    expect(doc.rounding).toBe(-345);
    expect(doc.savings).toBe(1_000);
  });
});

describe('invoices (VAT on top)', () => {
  test('percentage discount then VAT', () => {
    const doc = priceDocument({
      vatInclusive: false,
      lines: [{ unitPrice: 100_000, qtyMilli: 3_000, discountBp: 1_000, vatRateBp: VAT }],
    });
    expect(doc.lines[0]).toMatchObject({
      gross: 300_000,
      discount: 30_000,
      base: 270_000,
      vat: 27_000,
      total: 297_000,
    });
  });

  test('a discount never exceeds the line amount', () => {
    const doc = priceDocument({
      vatInclusive: false,
      lines: [{ unitPrice: 1_000, qtyMilli: 1_000, discount: 5_000, vatRateBp: VAT }],
    });
    expect(doc.lines[0]).toMatchObject({ discount: 1_000, base: 0, vat: 0, total: 0 });
  });
});

const line = fc.record<PriceLineInput>({
  unitPrice: fc.integer({ min: 0, max: 50_000_000 }),
  qtyMilli: fc.integer({ min: 1, max: 100_000 }),
  discount: fc.option(fc.integer({ min: 0, max: 5_000_000 }), { nil: undefined }),
  vatRateBp: fc.constantFrom(0, 900, 1_000, 1_200),
  consumerPrice: fc.option(fc.integer({ min: 0, max: 60_000_000 }), { nil: undefined }),
});

describe('pricing invariants', () => {
  test('totals add up on every line and on the document', () => {
    fc.assert(
      fc.property(
        fc.array(line, { minLength: 1, maxLength: 25 }),
        fc.boolean(),
        fc.integer({ min: 0, max: 10_000_000 }),
        fc.constantFrom(1, 1_000, 10_000),
        (lines, vatInclusive, invoiceDiscount, step) => {
          const doc = priceDocument({
            lines,
            vatInclusive,
            invoiceDiscount,
            rounding: { step, mode: 'down' },
          });
          for (const l of doc.lines) {
            expect(l.total).toBe(l.base + l.vat);
            expect(l.base).toBe(l.grossEx - l.discountEx);
            expect(l.discountEx).toBeGreaterThanOrEqual(0);
            expect(l.vat).toBeGreaterThanOrEqual(0);
            expect(l.discount).toBeLessThanOrEqual(l.gross);
            if (vatInclusive) expect(l.total).toBe(l.gross - l.discount);
          }
          expect(doc.total).toBe(doc.lines.reduce((a, l) => a + l.total, 0) + doc.rounding);
          expect(doc.rounding).toBeLessThanOrEqual(0);
          expect(-doc.rounding).toBeLessThan(step);
        },
      ),
    );
  });

  test('no discounts, inclusive: VAT never adds to what the shopper pays', () => {
    fc.assert(
      fc.property(
        fc.array(
          line.map((l) => ({ ...l, discount: undefined })),
          { minLength: 1, maxLength: 10 },
        ),
        (lines) => {
          const doc = priceDocument({ lines, vatInclusive: true });
          expect(doc.total).toBe(doc.gross);
          expect(doc.discountEx).toBe(0);
        },
      ),
    );
  });
});

describe('tender', () => {
  test('cash over the amount due becomes change', () => {
    expect(settleTender({ total: 437_000, cashTendered: 500_000, nonCash: 0 })).toEqual({
      cash: 437_000,
      change: 63_000,
      remaining: 0,
    });
  });

  test('split cash and card', () => {
    expect(settleTender({ total: 437_000, cashTendered: 200_000, nonCash: 237_000 })).toEqual({
      cash: 200_000,
      change: 0,
      remaining: 0,
    });
    expect(settleTender({ total: 437_000, cashTendered: 100_000, nonCash: 237_000 })).toEqual({
      cash: 100_000,
      change: 0,
      remaining: 100_000,
    });
  });
});
