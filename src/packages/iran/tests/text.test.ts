import { describe, expect, test } from 'vitest';
import {
  formatNumber,
  matchesSearch,
  normalizeFa,
  parseNumber,
  searchKey,
  toEnDigits,
  toFaDigits,
} from '../text.ts';

describe('Persian text', () => {
  test('digit conversion', () => {
    expect(toEnDigits('۱۲۳٤٥')).toBe('12345');
    expect(toFaDigits(2026)).toBe('۲۰۲۶');
  });

  test('normalizes Arabic letters for storage, keeping ZWNJ', () => {
    expect(normalizeFa('  كيك   شكلاتي ')).toBe('کیک شکلاتی');
    expect(normalizeFa('نوشابه‌ی خانواده')).toBe('نوشابه‌ی خانواده');
  });

  test('search keys fold spelling variants', () => {
    expect(searchKey('آب‌معدنی ۱٫۵ لیتری')).toBe('ابمعدنی 1 5 لیتری');
    expect(searchKey('KALEH كاله')).toBe('kaleh کاله');
  });

  test('search matches every query word, in any order', () => {
    const key = searchKey('شیر پرچرب کاله ۱ لیتری');
    expect(matchesSearch(key, 'کاله شیر')).toBe(true);
    expect(matchesSearch(key, 'شير')).toBe(true); // Arabic yeh typed
    expect(matchesSearch(key, 'ماست')).toBe(false);
    expect(matchesSearch(key, '')).toBe(true);
  });

  test('number formatting and parsing', () => {
    expect(formatNumber(1_250_000)).toBe('۱,۲۵۰,۰۰۰');
    expect(formatNumber(1.5, { digits: 'en' })).toBe('1.5');
    expect(formatNumber(-0.0001)).toBe('۰');
    expect(parseNumber('۱٬۲۵۰٬۰۰۰')).toBe(1_250_000);
    expect(parseNumber('۲/۵')).toBe(2.5);
    expect(parseNumber('1,2a')).toBeNull();
  });
});
