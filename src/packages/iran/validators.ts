/**
 * Validators for Iranian identifiers. All accept Persian/Arabic digits and surrounding spaces.
 */
import { toEnDigits } from './text.ts';

const clean = (s: string) => toEnDigits(s).replace(/[\s-]/g, '');

/** کد ملی: 10 digits with a mod-11 check digit. */
export function isValidNationalCode(input: string): boolean {
  const code = clean(input);
  if (!/^\d{10}$/.test(code) || /^(\d)\1{9}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(code[i]) * (10 - i);
  const r = sum % 11;
  const check = Number(code[9]);
  return r < 2 ? check === r : check === 11 - r;
}

/** شناسه ملی اشخاص حقوقی: 11 digits. */
export function isValidLegalId(input: string): boolean {
  const id = clean(input);
  if (!/^\d{11}$/.test(id)) return false;
  const coefficients = [29, 27, 23, 19, 17, 29, 27, 23, 19, 17];
  const d = Number(id[9]) + 2;
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (d + Number(id[i])) * (coefficients[i] as number);
  const r = sum % 11 === 10 ? 0 : sum % 11;
  return r === Number(id[10]);
}

/** شماره شبا: IR + 24 digits, ISO 13616 mod-97 check. */
export function isValidIban(input: string): boolean {
  const iban = clean(input).toUpperCase();
  if (!/^IR\d{24}$/.test(iban)) return false;
  const rearranged = `${iban.slice(4)}1827${iban.slice(2, 4)}`; // I=18, R=27
  let r = 0;
  for (const ch of rearranged) r = (r * 10 + Number(ch)) % 97;
  return r === 1;
}

/** شماره کارت بانکی: 16 digits, Luhn check. */
export function isValidCardNumber(input: string): boolean {
  const card = clean(input);
  if (!/^\d{16}$/.test(card)) return false;
  let sum = 0;
  for (let i = 0; i < 16; i++) {
    let d = Number(card[15 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/** Any common mobile spelling (+98…, 0098…, 98…, 9…, 09…) → «09xxxxxxxxx», or null. */
export function normalizeMobile(input: string): string | null {
  const s = clean(input).replace(/^\+/, '');
  const m = /^(?:0098|98|0)?(9\d{9})$/.exec(s);
  return m ? `0${m[1]}` : null;
}

/** کد پستی: 10 digits. */
export function isValidPostalCode(input: string): boolean {
  return /^\d{10}$/.test(clean(input));
}

/** شناسه صیادی چک: 16 digits. */
export function isValidSayadId(input: string): boolean {
  return /^\d{16}$/.test(clean(input));
}

const CARD_BINS: Record<string, string> = {
  '603799': 'ملی',
  '589210': 'سپه',
  '627648': 'توسعه صادرات',
  '627961': 'صنعت و معدن',
  '603770': 'کشاورزی',
  '639217': 'کشاورزی',
  '628023': 'مسکن',
  '627760': 'پست بانک',
  '502908': 'توسعه تعاون',
  '627412': 'اقتصاد نوین',
  '622106': 'پارسیان',
  '639194': 'پارسیان',
  '502229': 'پاسارگاد',
  '639347': 'پاسارگاد',
  '627488': 'کارآفرین',
  '621986': 'سامان',
  '639346': 'سینا',
  '639607': 'سرمایه',
  '636214': 'آینده',
  '502806': 'شهر',
  '502938': 'دی',
  '603769': 'صادرات',
  '610433': 'ملت',
  '991975': 'ملت',
  '627353': 'تجارت',
  '585983': 'تجارت',
  '589463': 'رفاه',
  '505785': 'ایران زمین',
  '504172': 'رسالت',
  '606373': 'مهر ایران',
  '505416': 'گردشگری',
  '636795': 'مرکزی',
  '507677': 'نور',
  '505801': 'کوثر',
};

/** Bank name from the first six digits of a card, if known. */
export function bankOfCard(input: string): string | null {
  return CARD_BINS[clean(input).slice(0, 6)] ?? null;
}

const IBAN_BANKS: Record<string, string> = {
  '010': 'مرکزی',
  '011': 'صنعت و معدن',
  '012': 'ملت',
  '013': 'رفاه',
  '014': 'مسکن',
  '015': 'سپه',
  '016': 'کشاورزی',
  '017': 'ملی',
  '018': 'تجارت',
  '019': 'صادرات',
  '020': 'توسعه صادرات',
  '021': 'پست بانک',
  '022': 'توسعه تعاون',
  '053': 'کارآفرین',
  '054': 'پارسیان',
  '055': 'اقتصاد نوین',
  '056': 'سامان',
  '057': 'پاسارگاد',
  '058': 'سرمایه',
  '059': 'سینا',
  '060': 'مهر ایران',
  '061': 'شهر',
  '062': 'آینده',
  '064': 'گردشگری',
  '066': 'دی',
  '069': 'ایران زمین',
  '070': 'رسالت',
  '078': 'خاورمیانه',
};

/** Bank name from an IBAN's bank code, if known. */
export function bankOfIban(input: string): string | null {
  return IBAN_BANKS[clean(input).toUpperCase().slice(4, 7)] ?? null;
}

/** Names of Iran's banks, for choosing the bank of a cheque. */
export const BANK_NAMES: readonly string[] = [
  ...new Set([...Object.values(IBAN_BANKS), ...Object.values(CARD_BINS)]),
].sort((a, b) => a.localeCompare(b, 'fa'));
