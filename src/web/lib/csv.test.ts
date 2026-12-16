import { describe, expect, it } from 'vitest';
import { toCsv, toman } from './csv.ts';

describe('toCsv', () => {
  it('quotes separators and quotes, and keeps Persian text as is', () => {
    expect(
      toCsv([
        ['نام', 'مبلغ'],
        ['شیر، پرچرب', 12_500],
        ['شیر, کم‌چرب', 1],
        ['"ویژه"', null],
      ]),
    ).toBe('نام,مبلغ\r\nشیر، پرچرب,12500\r\n"شیر, کم‌چرب",1\r\n"""ویژه""",');
  });
  it('neutralises formula text but leaves negative numbers alone', () => {
    expect(toCsv([['=HYPERLINK("x")', -5, '-3', '@a']])).toBe(`"'=HYPERLINK(""x"")",-5,'-3,'@a`);
  });
  it('converts Rial to Toman', () => {
    expect(toman(125_000)).toBe(12_500);
    expect(toman(null)).toBeNull();
  });
});
