/**
 * Numbers in Persian words, as printed on invoices and cheques («مبلغ به حروف»).
 */
import { CURRENCY_LABEL, type CurrencyUnit, RIAL_PER_TOMAN, type Rial } from './money.ts';

const ONES = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'];
const TEENS = ['ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده'];
const TENS = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
const HUNDREDS = ['', 'صد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'];
const SCALES = ['', 'هزار', 'میلیون', 'میلیارد', 'هزار میلیارد'];
const AND = ' و ';

function underThousand(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) parts.push(HUNDREDS[h] as string);
  if (rest >= 10 && rest < 20) parts.push(TEENS[rest - 10] as string);
  else {
    const t = Math.floor(rest / 10);
    const o = rest % 10;
    if (t) parts.push(TENS[t] as string);
    if (o) parts.push(ONES[o] as string);
  }
  return parts.join(AND);
}

/** 1_250_000 → «یک میلیون و دویست و پنجاه هزار». Integers up to 999 thousand billion. */
export function numberToWords(value: number): string {
  if (!Number.isSafeInteger(value)) throw new RangeError(`not a safe integer: ${value}`);
  if (value === 0) return 'صفر';
  if (value < 0) return `منفی ${numberToWords(-value)}`;
  const groups: string[] = [];
  let n = value;
  for (let scale = 0; n > 0; scale++) {
    const chunk = n % 1000;
    if (chunk) {
      if (scale >= SCALES.length) throw new RangeError(`too large: ${value}`);
      const scaleWord = SCALES[scale] as string;
      groups.unshift(scaleWord ? `${underThousand(chunk)} ${scaleWord}` : underThousand(chunk));
    }
    n = Math.floor(n / 1000);
  }
  return groups.join(AND);
}

/** 12_500_000 Rial → «یک میلیون و دویست و پنجاه هزار تومان» (leftover Rial appended for half-toman amounts). */
export function amountToWords(rial: Rial, unit: CurrencyUnit = 'toman'): string {
  if (unit === 'rial') return `${numberToWords(rial)} ${CURRENCY_LABEL.rial}`;
  const tomans = Math.trunc(rial / RIAL_PER_TOMAN);
  const rest = rial % RIAL_PER_TOMAN;
  const main = `${numberToWords(tomans)} ${CURRENCY_LABEL.toman}`;
  return rest ? `${main}${AND}${numberToWords(Math.abs(rest))} ${CURRENCY_LABEL.rial}` : main;
}
