import { describe, expect, it } from 'vitest';
import type { DailyRow } from '#contracts/reports.ts';
import { change, formatFigure, previousRange, series, toneOf, totals } from './figures.ts';
import { parseFormula } from './formula.ts';

const day = (date: string, sales: number, receipts: number): DailyRow => ({
  date,
  sales,
  profit: sales / 4,
  receipts,
  returns: 0,
  purchases: 0,
  expenses: 0,
});
// 2026-12-19 is a Saturday.
const rows = [day('2026-12-18', 100_000, 4), day('2026-12-19', 300_000, 6), day('2026-12-20', 200_000, 10)];

describe('a custom widget’s figures', () => {
  it('adds the days up, with their count and the balances as of now', () => {
    expect(totals(rows, { cash: 9, receivables: 8, payables: 7 })).toMatchObject({
      sales: 600_000,
      receipts: 20,
      days: 3,
      cash: 9,
    });
  });

  it('works the formula out over each day or week, oldest first', () => {
    const basket = parseFormula('فروش / رسید');
    expect(series(basket, rows, 'day').map((p) => p.value)).toEqual([25_000, 50_000, 20_000]);
    const weeks = series(basket, rows, 'week');
    expect(weeks.map((p) => p.key)).toEqual(['2026-12-12', '2026-12-19']);
    expect(weeks[1]!.value).toBe(31_250);
  });

  it('compares with the period of the same length just before', () => {
    expect(previousRange({ from: '2026-12-11', to: '2026-12-20' })).toEqual({
      from: '2026-12-01',
      to: '2026-12-10',
    });
    expect(change(150, 100)).toBe(50);
    expect(change(-50, -100)).toBe(50);
    expect(change(5, 0)).toBeNull();
  });

  it('reads as Toman, percent or a number, and its rules give a tone in the units shown', () => {
    expect(formatFigure(125_000, 'money')).toBe('۱۲,۵۰۰');
    expect(formatFigure(24.56, 'percent')).toBe('۲۴٫۶٪');
    expect(formatFigure(null, 'number')).toBe('—');
    const rules = [
      { op: 'lt' as const, value: 10_000, tone: 'bad' as const },
      { op: 'gt' as const, value: 50_000, tone: 'good' as const },
    ];
    expect(toneOf(90_000, 'money', rules)).toBe('bad');
    expect(toneOf(600_000, 'money', rules)).toBe('good');
    expect(toneOf(300_000, 'money', rules)).toBeNull();
  });
});
