/**
 * Persian text: digits, normalization for storage and search, number formatting and parsing.
 * Formatting uses Latin commas for thousands (۱,۲۵۰,۰۰۰) and the Persian decimal mark (۱٫۵).
 */
export type Digits = 'fa' | 'en';

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** ۱۲۳ / ١٢٣ → 123 */
export function toEnDigits(input: string): string {
  return input.replace(/[۰-۹٠-٩]/g, (d) => {
    const code = d.charCodeAt(0);
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
  });
}

/** 123 → ۱۲۳ */
export function toFaDigits(input: string | number): string {
  return String(input).replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)] as string);
}

const ARABIC_TO_PERSIAN: Record<string, string> = { ي: 'ی', ى: 'ی', ك: 'ک' };
const DIACRITICS = /[ً-ٰٟـ]/g; // tashkeel + tatweel

/** Canonical form for storing names: Persian ی/ک, no diacritics or tatweel, single spaces. Keeps ZWNJ. */
export function normalizeFa(input: string): string {
  return input
    .replace(/[يىك]/g, (c) => ARABIC_TO_PERSIAN[c] as string)
    .replace(DIACRITICS, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const SEARCH_FOLD: Record<string, string> = { آ: 'ا', أ: 'ا', إ: 'ا', ۀ: 'ه', ة: 'ه', ؤ: 'و', ئ: 'ی' };

/**
 * Key used for matching: folds letter variants, Latin digits, lowercase, drops ZWNJ (so «می‌شود»
 * matches «میشود»), punctuation becomes space. Store it next to the name and compare keys.
 */
export function searchKey(input: string): string {
  return toEnDigits(normalizeFa(input))
    .toLowerCase()
    .replace(/[آأإۀةؤئ]/g, (c) => SEARCH_FOLD[c] as string)
    .replace(/[‌‍]/g, '')
    .replace(/[.,;:!?()[\]{}"'«»،؛٫٬/\\\-_*+#|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when every word of the query appears in the (already computed) search key. */
export function matchesSearch(key: string, query: string): boolean {
  const q = searchKey(query);
  if (!q) return true;
  return q.split(' ').every((token) => key.includes(token));
}

/** 1250000 → «۱,۲۵۰,۰۰۰»; 1.5 → «۱٫۵». Trailing fraction zeros are trimmed. */
export function formatNumber(value: number, opts: { maxDecimals?: number; digits?: Digits } = {}): string {
  const { maxDecimals = 3, digits = 'fa' } = opts;
  const fixed = Math.abs(value).toFixed(maxDecimals);
  const [int = '0', frac = ''] = fixed.split('.');
  const trimmed = frac.replace(/0+$/, '');
  const sign = value < 0 && Number(fixed) !== 0 ? '-' : '';
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const text = `${sign}${grouped}${trimmed ? `.${trimmed}` : ''}`;
  return digits === 'fa' ? toFaDigits(text).replace('.', '٫') : text;
}

/** Accepts Persian/Arabic/Latin digits, thousands separators and «٫» or «/» as decimal mark. */
export function parseNumber(input: string): number | null {
  const s = toEnDigits(input)
    .replace(/[,٬\s_]/g, '')
    .replace(/[٫/]/g, '.');
  // «12.» is 12: the user is about to type the fraction.
  if (!/^-?\d+(\.\d*)?$/.test(s)) return null;
  return Number(s);
}
