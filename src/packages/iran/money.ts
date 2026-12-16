/**
 * Money is an integer number of Iranian Rial (IRR). Toman (= 10 Rial) is the display unit.
 * Every amount in the system — database, API, domain — is Rial; convert only at the edges.
 * See docs/adr/0002-money-in-integer-rial.md.
 */
import { type Digits, formatNumber, parseNumber } from './text.ts';

export type Rial = number;
export type CurrencyUnit = 'toman' | 'rial';
export type RoundingMode = 'none' | 'down' | 'up' | 'nearest';

export const RIAL_PER_TOMAN = 10;
export const CURRENCY_LABEL: Record<CurrencyUnit, string> = { toman: 'تومان', rial: 'ریال' };

/** Toman → Rial. `toman(1250)` is 12,500 Rial. */
export function toman(amount: number): Rial {
  return Math.round(amount * RIAL_PER_TOMAN);
}

/** 12_500_000 → «۱,۲۵۰,۰۰۰ تومان». Half-toman amounts keep one decimal («۱۲٫۵ تومان»). */
export function formatMoney(
  rial: Rial,
  opts: { unit?: CurrencyUnit; digits?: Digits; label?: boolean } = {},
): string {
  const unit = opts.unit ?? 'toman';
  const value = unit === 'toman' ? rial / RIAL_PER_TOMAN : rial;
  const text = formatNumber(value, { maxDecimals: unit === 'toman' ? 1 : 0, digits: opts.digits });
  return opts.label === false ? text : `${text} ${CURRENCY_LABEL[unit]}`;
}

/** «۱,۲۵۰,۰۰۰» typed in `unit` → Rial. Null for empty, malformed or negative input. */
export function parseMoney(input: string, unit: CurrencyUnit = 'toman'): Rial | null {
  const n = parseNumber(input);
  if (n === null || n < 0) return null;
  return Math.round(unit === 'toman' ? n * RIAL_PER_TOMAN : n);
}

/** Integer division rounded half away from zero (exact for safe integers). */
export function divRound(numerator: number, denominator: number): number {
  const q = Math.floor((Math.abs(numerator) * 2 + Math.abs(denominator)) / (Math.abs(denominator) * 2));
  return Math.sign(numerator) * Math.sign(denominator) * q;
}

/** a × b ÷ c rounded half away from zero; exact even when a × b exceeds 2^53 (BigInt inside). */
export function mulDiv(a: number, b: number, c: number): number {
  const n = BigInt(a) * BigInt(b);
  const d = BigInt(c);
  const negative = n < 0n !== d < 0n;
  const an = n < 0n ? -n : n;
  const ad = d < 0n ? -d : d;
  const q = (an * 2n + ad) / (ad * 2n);
  return Number(negative ? -q : q);
}

/** a × b ÷ c rounded half away from zero: plain arithmetic while a × b is exact, BigInt past 2^53. */
function scaled(a: number, b: number, c: number): number {
  const product = a * b;
  return Number.isSafeInteger(product) ? divRound(product, c) : mulDiv(a, b, c);
}

/** Unit price × quantity in thousandths of a unit, rounded to the Rial. */
export function lineAmount(unitPrice: Rial, qtyMilli: number): Rial {
  return scaled(unitPrice, qtyMilli, 1000);
}

/** `basisPoints` of an amount: 1000 bp = 10%. */
export function percentOf(amount: Rial, basisPoints: number): Rial {
  return scaled(amount, basisPoints, 10_000);
}

/** Rounds an amount to a multiple of `step` (e.g. 1,000 Rial = 100 Toman). */
export function roundTo(amount: Rial, step: Rial, mode: RoundingMode): Rial {
  if (mode === 'none' || step <= 1) return amount;
  if (mode === 'down') return Math.floor(amount / step) * step;
  if (mode === 'up') return Math.ceil(amount / step) * step;
  return divRound(amount, step) * step;
}

/**
 * Splits `total` across `weights` proportionally (largest remainder), so the parts are integers
 * and sum exactly to `total`. Used to spread an invoice-level discount over its lines.
 */
export function allocate(total: Rial, weights: readonly number[]): Rial[] {
  if (weights.length === 0) return [];
  const sum = weights.reduce((a, w) => a + w, 0);
  const ws = sum > 0 ? weights : weights.map(() => 1);
  const big = BigInt(total);
  const wsum = BigInt(ws.reduce((a, w) => a + w, 0));
  const parts = ws.map((w) => (big * BigInt(w)) / wsum);
  const rems = ws.map((w, i) => ({ i, rem: big * BigInt(w) - (parts[i] as bigint) * wsum }));
  let left = big - parts.reduce((a, p) => a + p, 0n);
  rems.sort((a, b) => (b.rem > a.rem ? 1 : b.rem < a.rem ? -1 : a.i - b.i));
  for (const r of rems) {
    if (left <= 0n) break;
    parts[r.i] = (parts[r.i] as bigint) + 1n;
    left -= 1n;
  }
  return parts.map(Number);
}
