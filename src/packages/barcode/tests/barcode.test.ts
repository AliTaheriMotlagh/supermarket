import { describe, expect, test } from 'vitest';
import {
  DEFAULT_SCALE_FORMAT,
  gtinCheckDigit,
  internalEan13,
  isValidGtin,
  normalizeBarcode,
  parseScaleBarcode,
} from '../index.ts';
import { barcodeModules, barcodeSvg } from '../svg.ts';

describe('GTIN', () => {
  test('validates published examples', () => {
    expect(isValidGtin('4006381333931')).toBe(true); // EAN-13
    expect(isValidGtin('96385074')).toBe(true); // EAN-8
    expect(isValidGtin('036000291452')).toBe(true); // UPC-A
    expect(isValidGtin('4006381333932')).toBe(false);
    expect(isValidGtin('12345')).toBe(false);
    expect(gtinCheckDigit('400638133393')).toBe(1);
  });

  test('normalizes scanner and keyboard input', () => {
    expect(normalizeBarcode(' ۶۲۶۰۱۰۰ 700017 ')).toBe('6260100700017');
  });

  test('internal EAN-13 uses an in-store prefix and a valid check digit', () => {
    expect(internalEan13('200', 42)).toBe('2000000000428');
    expect(() => internalEan13('626', 1)).toThrow();
  });
});

describe('scale barcodes', () => {
  test('decode item code and weight', () => {
    expect(parseScaleBarcode('2100123012503', DEFAULT_SCALE_FORMAT)).toEqual({
      itemCode: 123,
      weightMilli: 1250,
    });
  });

  test('decode embedded price in Toman', () => {
    const fmt = { ...DEFAULT_SCALE_FORMAT, valueKind: 'price' as const, priceUnit: 'toman' as const };
    expect(parseScaleBarcode('2100123012503', fmt)).toEqual({ itemCode: 123, priceRial: 12_500 });
  });

  test('reject non-scale codes', () => {
    expect(parseScaleBarcode('2100123012504', DEFAULT_SCALE_FORMAT)).toBeNull(); // bad check digit
    expect(parseScaleBarcode('4006381333931', DEFAULT_SCALE_FORMAT)).toBeNull(); // manufacturer code
  });
});

describe('rendering', () => {
  test('EAN-13 modules follow the GS1 parity tables', () => {
    const { kind, modules } = barcodeModules('4006381333931');
    expect(kind).toBe('ean13');
    expect(modules).toBe(
      '101' +
        '0001101' +
        '0100111' +
        '0101111' +
        '0111101' +
        '0001001' +
        '0110011' + // 0 0 6 3 8 1 (LGLLGG)
        '01010' +
        '1000010' +
        '1000010' +
        '1000010' +
        '1110100' +
        '1000010' +
        '1100110' + // 3 3 3 9 3 1
        '101',
    );
  });

  // Code 128: every symbol is 11 modules = 3 bars + 3 spaces with an even number of bar modules;
  // the stop symbol is 13 modules. `chunks` splits an encoding into its symbols.
  const chunks = (m: string) => [...m.slice(0, -13).matchAll(/.{11}/g)].map((x) => x[0]);

  test('Code 128 symbols are well formed and distinct', () => {
    const printable = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
    const { kind, modules } = barcodeModules(printable);
    expect(kind).toBe('code128');
    expect(modules.endsWith('1100011101011')).toBe(true); // STOP
    const symbols = chunks(modules);
    expect(symbols).toHaveLength(1 + 95 + 1); // start, data, checksum
    for (const s of symbols) {
      expect(s.match(/1+/g)).toHaveLength(3);
      expect(s.match(/0+/g)).toHaveLength(3);
      expect(s.replace(/0/g, '').length % 2).toBe(0);
    }
    expect(new Set(symbols.slice(1, 96)).size).toBe(95);
  });

  test('Code 128 checksum (weighted sum mod 103)', () => {
    // "Wikipedia" in set B: (104 + Σ value×position) mod 103 = 88, the symbol of 'x' (120 − 32).
    expect(chunks(barcodeModules('Wikipedia').modules).at(-1)).toBe(chunks(barcodeModules('x').modules)[1]);
    // "123456" in set C: (105 + 12 + 34·2 + 56·3) mod 103 = 44, the symbol of the digit pair "44".
    expect(chunks(barcodeModules('123456').modules).at(-1)).toBe(chunks(barcodeModules('4444').modules)[1]);
  });

  test('SVG output', () => {
    const svg = barcodeSvg('2000000000428');
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('2000000000428');
    expect(barcodeModules('ABC-123').kind).toBe('code128');
  });

  test('the human-readable text is escaped, so a code cannot inject markup', () => {
    const svg = barcodeSvg('<script>"&\'');
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;&quot;&amp;&#39;');
  });
});
