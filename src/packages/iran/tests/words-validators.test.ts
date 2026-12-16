import { describe, expect, test } from 'vitest';
import {
  bankOfCard,
  bankOfIban,
  isValidCardNumber,
  isValidIban,
  isValidLegalId,
  isValidNationalCode,
  isValidSayadId,
  normalizeMobile,
} from '../validators.ts';
import { amountToWords, numberToWords } from '../words.ts';

describe('numbers in words', () => {
  test.each([
    [0, 'صفر'],
    [5, 'پنج'],
    [15, 'پانزده'],
    [21, 'بیست و یک'],
    [101, 'صد و یک'],
    [999, 'نهصد و نود و نه'],
    [1_000, 'یک هزار'],
    [1_001, 'یک هزار و یک'],
    [1_250_000, 'یک میلیون و دویست و پنجاه هزار'],
    [2_000_000_000, 'دو میلیارد'],
    [-12, 'منفی دوازده'],
  ])('%d → %s', (n, words) => {
    expect(numberToWords(n)).toBe(words);
  });

  test('amounts in Toman, with leftover Rial', () => {
    expect(amountToWords(12_500_000)).toBe('یک میلیون و دویست و پنجاه هزار تومان');
    expect(amountToWords(12_345)).toBe('یک هزار و دویست و سی و چهار تومان و پنج ریال');
    expect(amountToWords(5_000, 'rial')).toBe('پنج هزار ریال');
  });
});

describe('Iranian identifiers', () => {
  test('national code (کد ملی)', () => {
    expect(isValidNationalCode('0499370899')).toBe(true);
    expect(isValidNationalCode('۱۲۳۴۵۶۷۸۹۱')).toBe(true);
    expect(isValidNationalCode('1234567890')).toBe(false);
    expect(isValidNationalCode('1111111111')).toBe(false);
    expect(isValidNationalCode('12345')).toBe(false);
  });

  test('legal entity id (شناسه ملی)', () => {
    expect(isValidLegalId('10380284790')).toBe(true);
    expect(isValidLegalId('10380284791')).toBe(false);
  });

  test('IBAN (شبا) and bank detection', () => {
    expect(isValidIban('IR820540102680020817909002')).toBe(true);
    expect(isValidIban('IR82 0540 1026 8002 0817 9090 02')).toBe(true);
    expect(isValidIban('IR820540102680020817909003')).toBe(false);
    expect(bankOfIban('IR820540102680020817909002')).toBe('پارسیان');
  });

  test('bank card (Luhn) and issuer', () => {
    expect(isValidCardNumber('6219-8610-3452-9007')).toBe(true);
    expect(isValidCardNumber('6219861034529008')).toBe(false);
    expect(bankOfCard('6219861034529007')).toBe('سامان');
  });

  test('mobile numbers normalize to 09…', () => {
    expect(normalizeMobile('+989121234567')).toBe('09121234567');
    expect(normalizeMobile('۰۹۱۲ ۱۲۳ ۴۵۶۷')).toBe('09121234567');
    expect(normalizeMobile('9121234567')).toBe('09121234567');
    expect(normalizeMobile('0912123456')).toBeNull();
  });

  test('Sayad cheque id', () => {
    expect(isValidSayadId('1234567890123456')).toBe(true);
    expect(isValidSayadId('123')).toBe(false);
  });
});
