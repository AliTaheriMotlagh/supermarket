/**
 * Jalali (Solar Hijri) calendar. Dates are stored as Gregorian ISO strings ('YYYY-MM-DD') and shown
 * as Jalali ('۱۴۰۵/۰۹/۲۵'). The business day follows Tehran time, whatever the server's zone.
 * See docs/adr/0004-gregorian-storage-jalali-display.md.
 */
import { d2g, d2j, g2d, j2d, jalCal } from './lib/jalali-core.ts';
import { type Digits, toEnDigits, toFaDigits } from './text.ts';

export type IsoDate = string;
export type JalaliDate = { jy: number; jm: number; jd: number };

export const JALALI_MONTHS = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
] as const;
/** Index 0 is Saturday (شنبه), the first day of the Iranian week. */
export const WEEKDAYS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'] as const;
export const TEHRAN = 'Asia/Tehran';

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

function isoToJdn(iso: IsoDate): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) throw new RangeError(`not an ISO date: ${iso}`);
  return g2d(Number(m[1]), Number(m[2]), Number(m[3]));
}

function jdnToIso(jdn: number): IsoDate {
  const { gy, gm, gd } = d2g(jdn);
  return `${pad(gy, 4)}-${pad(gm)}-${pad(gd)}`;
}

export function isoToJalali(iso: IsoDate): JalaliDate {
  return d2j(isoToJdn(iso));
}

export function jalaliToIso(jy: number, jm: number, jd: number): IsoDate {
  return jdnToIso(j2d(jy, jm, jd));
}

export function isLeapJalaliYear(jy: number): boolean {
  return jalCal(jy).leap === 0;
}

export function jalaliMonthLength(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isLeapJalaliYear(jy) ? 30 : 29;
}

export function isValidJalali(jy: number, jm: number, jd: number): boolean {
  return (
    Number.isInteger(jy) &&
    jy >= 1 &&
    jy <= 3000 &&
    jm >= 1 &&
    jm <= 12 &&
    jd >= 1 &&
    jd <= jalaliMonthLength(jy, jm)
  );
}

const tehranDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: TEHRAN,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const tehranTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: TEHRAN,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** The Gregorian ISO date of an instant in Tehran. */
export function tehranIsoDate(instant: Date): IsoDate {
  return tehranDate.format(instant);
}

/** Today's business date (Tehran). */
export function todayIso(now: Date = new Date()): IsoDate {
  return tehranIsoDate(now);
}

/** «۱۴:۳۰» in Tehran time. */
export function formatTime(instant: Date | string, digits: Digits = 'fa'): string {
  const t = tehranTime.format(typeof instant === 'string' ? new Date(instant) : instant);
  return digits === 'fa' ? toFaDigits(t) : t;
}

/** Hour of day (0-23) in Tehran. */
export function tehranHour(instant: Date): number {
  return Number(tehranTime.format(instant).slice(0, 2));
}

/** '2026-12-16' → «۱۴۰۵/۰۹/۲۵» ('numeric') or «۲۵ آذر ۱۴۰۵» ('long'). Accepts a Date (Tehran day). */
export function formatJalali(
  date: IsoDate | Date,
  style: 'numeric' | 'long' = 'numeric',
  digits: Digits = 'fa',
): string {
  const iso = typeof date === 'string' ? date : tehranIsoDate(date);
  const { jy, jm, jd } = isoToJalali(iso);
  const text = style === 'long' ? `${jd} ${JALALI_MONTHS[jm - 1]} ${jy}` : `${jy}/${pad(jm)}/${pad(jd)}`;
  return digits === 'fa' ? toFaDigits(text) : text;
}

/** Instant → «۱۴۰۵/۰۹/۲۵ ۱۴:۳۰» (Tehran). */
export function formatJalaliDateTime(instant: Date | string, digits: Digits = 'fa'): string {
  const d = typeof instant === 'string' ? new Date(instant) : instant;
  return `${formatJalali(d, 'numeric', digits)} ${formatTime(d, digits)}`;
}

/** «۱۴۰۵/۹/۲۵», «1405-09-25» or «14050925» → '2026-12-16'. Null when not a real Jalali date. */
export function parseJalali(input: string): IsoDate | null {
  const s = toEnDigits(input).trim();
  const m = /^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/.exec(s) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (!m) return null;
  const [jy, jm, jd] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return isValidJalali(jy, jm, jd) ? jalaliToIso(jy, jm, jd) : null;
}

export function addDays(iso: IsoDate, days: number): IsoDate {
  return jdnToIso(isoToJdn(iso) + days);
}

/** Days from `a` to `b` (positive when b is later). */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  return isoToJdn(b) - isoToJdn(a);
}

/** 0 = شنبه … 6 = جمعه */
export function weekdayOf(iso: IsoDate): number {
  return (isoToJdn(iso) + 2) % 7;
}

/** First and last Gregorian dates of a Jalali year (an Iranian fiscal year by default). */
export function jalaliYearBounds(jy: number): { start: IsoDate; end: IsoDate } {
  return { start: jalaliToIso(jy, 1, 1), end: jalaliToIso(jy, 12, jalaliMonthLength(jy, 12)) };
}

export function jalaliMonthBounds(jy: number, jm: number): { start: IsoDate; end: IsoDate } {
  return { start: jalaliToIso(jy, jm, 1), end: jalaliToIso(jy, jm, jalaliMonthLength(jy, jm)) };
}

/** «1405-09» for a date: the key of its Jalali month, which sorts in calendar order. */
export function monthKey(iso: IsoDate): string {
  const j = isoToJalali(iso);
  return `${j.jy}-${String(j.jm).padStart(2, '0')}`;
}

/** «آذر ۱۴۰۵» for «1405-09». */
export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number) as [number, number];
  return `${JALALI_MONTHS[m - 1]} ${toFaDigits(y)}`;
}

/** Every month key from `from` to `to`, in order, so months with nothing still show as zero. */
export function monthsBetween(from: IsoDate, to: IsoDate): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const k = monthKey(d);
    if (out.at(-1) !== k) out.push(k);
    // Jump close to the month's end: a year is about twenty-four steps, not 365.
    const j = isoToJalali(d);
    if (j.jd < 25) d = addDays(d, 25 - j.jd);
  }
  return out;
}
