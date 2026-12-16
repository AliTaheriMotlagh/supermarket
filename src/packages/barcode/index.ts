/**
 * Barcode rules for retail: GTIN validation (EAN-13, EAN-8, UPC-A, GTIN-14), in-store scale barcodes
 * with embedded weight or price, and internal EAN-13 codes for products without a manufacturer barcode.
 * Rendering lives in ./svg.ts.
 */

/** Trim, Persian/Arabic digits → Latin, drop spaces. Scanners and keyboards both feed through this. */
export function normalizeBarcode(raw: string): string {
  return raw
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/\s+/g, '')
    .toUpperCase();
}

/** GS1 mod-10 check digit for a GTIN body of any length (weights 3,1,3… from the right). */
export function gtinCheckDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const digit = Number(body[body.length - 1 - i]);
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

/** EAN-8, UPC-A, EAN-13 or GTIN-14 with a correct check digit. */
export function isValidGtin(code: string): boolean {
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return false;
  return gtinCheckDigit(code.slice(0, -1)) === Number(code.at(-1));
}

/**
 * An EAN-13 in a restricted-circulation range (GS1 prefixes 20–29 are for in-store use).
 * `prefix` is 2-4 digits, `serial` fills the rest of the 12-digit body.
 */
export function internalEan13(prefix: string, serial: number): string {
  const width = 12 - prefix.length;
  const s = String(serial);
  if (!/^2\d{1,3}$/.test(prefix) || s.length > width)
    throw new RangeError(`cannot build EAN-13 from ${prefix}/${serial}`);
  const body = prefix + s.padStart(width, '0');
  return body + gtinCheckDigit(body);
}

/**
 * Label format printed by the store's scales: [prefix][item code][value][check digit].
 * Example (default): 21 00123 01250 3 → item 123, 1.250 kg.
 */
export type ScaleFormat = {
  prefixes: string[];
  itemDigits: number;
  valueDigits: number;
  /** 'weight' = grams (thousandths of a kilogram); 'price' = amount in `priceUnit`. */
  valueKind: 'weight' | 'price';
  priceUnit?: 'rial' | 'toman';
};

export const DEFAULT_SCALE_FORMAT: ScaleFormat = {
  prefixes: ['21', '22', '23', '24', '25', '26', '27', '28', '29'],
  itemDigits: 5,
  valueDigits: 5,
  valueKind: 'weight',
};

export type ScaleReading =
  { itemCode: number; weightMilli: number } | { itemCode: number; priceRial: number };

/** Decodes a scale label, or null when the code is not one (wrong prefix, length or check digit). */
export function parseScaleBarcode(code: string, format: ScaleFormat): ScaleReading | null {
  if (!/^\d{13}$/.test(code) || !isValidGtin(code)) return null;
  const prefix = format.prefixes.find((p) => code.startsWith(p));
  if (!prefix || prefix.length + format.itemDigits + format.valueDigits !== 12) return null;
  const itemCode = Number(code.slice(prefix.length, prefix.length + format.itemDigits));
  const value = Number(code.slice(prefix.length + format.itemDigits, 12));
  if (format.valueKind === 'weight') return { itemCode, weightMilli: value };
  return { itemCode, priceRial: format.priceUnit === 'toman' ? value * 10 : value };
}
