import { describe, expect, it } from 'vitest';
import { evaluate, isDaily, parseFormula, tryParse, variablesOf } from './formula.ts';

const values = { sales: 1_000_000, profit: 250_000, receipts: 40, returns: 20_000, cash: 5_000_000 };
const calc = (f: string) => evaluate(parseFormula(f), values);

describe('formulas of custom widgets', () => {
  it('works out the figures by their Persian or English names, in the usual order of operations', () => {
    expect(calc('فروش / رسید')).toBe(25_000);
    expect(calc('sales - profit * 2')).toBe(500_000);
    expect(calc('(فروش - سود) * 2')).toBe(1_500_000);
    expect(calc('سود ÷ فروش × ۱۰۰')).toBe(25);
    expect(calc('-مرجوعی + 10%')).toBeCloseTo(-19_999.9);
    expect(calc('round(فروش / ۳)')).toBe(333_333);
    expect(calc('بیشینه(سود، مرجوعی)')).toBe(250_000);
  });

  it('gives no figure for a division by zero or a figure it does not have', () => {
    expect(calc('فروش / (رسید - ۴۰)')).toBeNull();
    expect(calc('هزینه + ۱')).toBeNull();
  });

  it('says in Persian what is wrong', () => {
    expect(tryParse('فروش +').error).toBe('فرمول ناتمام است');
    expect(tryParse('(فروش').error).toBe('پرانتز بسته نشده');
    expect(tryParse('فروشش').error).toBe('«فروشش» شناخته نشد');
    expect(tryParse('فروش $ ۲').error).toContain('$');
    expect(tryParse('').error).toBe('فرمول خالی است');
    expect(tryParse('فروش سود').error).toContain('اضافه است');
  });

  it('knows which figures it uses, and whether it can be drawn day by day', () => {
    expect([...variablesOf(parseFormula('سود / فروش'))].sort()).toEqual(['profit', 'sales']);
    expect(isDaily(parseFormula('سود / فروش'))).toBe(true);
    expect(isDaily(parseFormula('نقد - بدهی'))).toBe(false);
  });
});
