/**
 * Quantities are integers in thousandths of a unit ("milli"): 1 piece = 1000, 1.250 kg = 1250.
 * Exact for weighed goods without floating point. See docs/adr/0003-quantities-in-thousandths.md.
 */
import { type Digits, formatNumber, parseNumber } from './text.ts';

export const QTY_SCALE = 1000;

/** 1.25 → 1250 */
export function toMilli(units: number): number {
  return Math.round(units * QTY_SCALE);
}

/** 1250 → «۱٫۲۵» */
export function formatQty(milli: number, digits: Digits = 'fa'): string {
  return formatNumber(milli / QTY_SCALE, { maxDecimals: 3, digits });
}

/** «۱٫۲۵» → 1250. Null for malformed or negative input. */
export function parseQty(input: string): number | null {
  const n = parseNumber(input);
  return n === null || n < 0 ? null : Math.round(n * QTY_SCALE);
}
