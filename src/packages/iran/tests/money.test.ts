import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  allocate,
  formatMoney,
  lineAmount,
  mulDiv,
  parseMoney,
  percentOf,
  roundTo,
  toman,
} from '../money.ts';
import { formatQty, parseQty } from '../quantity.ts';

describe('money', () => {
  test('formats Rial as Toman with Persian digits and commas', () => {
    expect(formatMoney(12_500_000)).toBe('۱,۲۵۰,۰۰۰ تومان');
    expect(formatMoney(12_345)).toBe('۱,۲۳۴٫۵ تومان');
    expect(formatMoney(12_500_000, { unit: 'rial', digits: 'en' })).toBe('12,500,000 ریال');
    expect(formatMoney(-5_000, { label: false })).toBe('-۵۰۰');
    expect(formatMoney(0)).toBe('۰ تومان');
  });

  test('parses what cashiers type', () => {
    expect(parseMoney('۱,۲۵۰,۰۰۰')).toBe(12_500_000);
    expect(parseMoney('1250000', 'rial')).toBe(1_250_000);
    expect(parseMoney('۱۲٫۵')).toBe(125);
    expect(parseMoney('')).toBeNull();
    expect(parseMoney('-10')).toBeNull();
    expect(parseMoney('abc')).toBeNull();
  });

  test('round-trips through format and parse', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10 ** 13 }), (tomans) => {
        const rial = toman(tomans);
        expect(parseMoney(formatMoney(rial, { label: false }))).toBe(rial);
      }),
    );
  });

  test('line amounts and percentages round half away from zero', () => {
    expect(lineAmount(45_000, 1_500)).toBe(67_500);
    expect(lineAmount(1_235, 500)).toBe(618);
    expect(percentOf(1_000_005, 1_000)).toBe(100_001); // 100000.5 → 100001
    expect(percentOf(-15, 1_000)).toBe(-2);
  });

  test('rounds invoice totals to a cash step', () => {
    expect(roundTo(1_234_567, 1_000, 'down')).toBe(1_234_000);
    expect(roundTo(1_234_567, 1_000, 'up')).toBe(1_235_000);
    expect(roundTo(1_234_500, 1_000, 'nearest')).toBe(1_235_000);
    expect(roundTo(1_234_567, 1_000, 'none')).toBe(1_234_567);
  });

  test('mulDiv rounds half away from zero without losing precision', () => {
    expect(mulDiv(1_000, 1, 3)).toBe(333);
    expect(mulDiv(2, 1, 4)).toBe(1);
    expect(mulDiv(-2, 1, 4)).toBe(-1);
    expect(mulDiv(2, -1, 4)).toBe(-1);
    expect(mulDiv(9_007_199_254_740_991, 3_000, 3_000)).toBe(9_007_199_254_740_991);
  });

  test('allocate splits exactly, proportionally', () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(1_000, [300, 700])).toEqual([300, 700]);
    expect(allocate(10, [0, 0])).toEqual([5, 5]);
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10 ** 9 }),
        fc.array(fc.integer({ min: 0, max: 10 ** 9 }), { minLength: 1, maxLength: 30 }),
        (total, weights) => {
          const parts = allocate(total, weights);
          expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
          const wsum = weights.reduce((a, b) => a + b, 0);
          parts.forEach((p, i) => {
            expect(p).toBeGreaterThanOrEqual(0);
            if (wsum > 0) expect(Math.abs(p - (total * (weights[i] ?? 0)) / wsum)).toBeLessThan(1.0001);
          });
        },
      ),
    );
  });
});

describe('quantity', () => {
  test('thousandths format and parse', () => {
    expect(formatQty(1_250)).toBe('۱٫۲۵');
    expect(formatQty(12_000)).toBe('۱۲');
    expect(parseQty('۱٫۲۵')).toBe(1_250);
    expect(parseQty('2')).toBe(2_000);
    expect(parseQty('-1')).toBeNull();
  });
});
