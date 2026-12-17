import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { MarketHours } from '#contracts/market.ts';
import { tehranIsoDate } from '#iran/jalali.ts';
import { toEnDigits } from '#iran/text.ts';

export const sha256 = (text: string | Uint8Array) => createHash('sha256').update(text).digest('hex');

/** A random secret, URL-safe: session tokens, store keys, order ids. */
export const token = (bytes = 24) => randomBytes(bytes).toString('base64url');

/** Digits only, easy to read aloud and type on a phone: connect codes, login codes. */
export const digits = (n: number) => Array.from({ length: n }, () => randomInt(10)).join('');

export const sameSecret = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * A page address from a Persian or Latin name: letters and digits of either script, joined by
 * hyphens («سوپرمارکت نمونه» → «سوپرمارکت-نمونه»). Search engines and people both read it.
 */
export function slugify(name: string): string {
  const s = toEnDigits(name)
    .normalize('NFKC')
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return s || 'store';
}

export type Clock = () => Date;

/** Minutes since midnight in Tehran, and the day of the week counted from Saturday (0) to Friday (6). */
export function tehranNow(at: Date): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tehran',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  const iso = tehranIsoDate(at);
  // getUTCDay: Sunday = 0 … Saturday = 6; Iranian week: Saturday = 0 … Friday = 6.
  const day = (new Date(`${iso}T00:00:00Z`).getUTCDay() + 1) % 7;
  return { day, minutes: h * 60 + m };
}

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Open at this moment by the store's weekly hours; no hours given means always open. */
export function withinHours(hours: MarketHours[], at: Date): boolean {
  if (hours.length === 0) return true;
  const { day, minutes } = tehranNow(at);
  return hours.some((h) => {
    const from = minutesOf(h.from);
    const to = minutesOf(h.to);
    if (from <= to) return h.day === day && minutes >= from && minutes < to;
    // Past midnight (e.g. 18:00–02:00): the evening of its day, or the early hours of the next.
    return (h.day === day && minutes >= from) || ((h.day + 1) % 7 === day && minutes < to);
  });
}

/** Persian text of today's hours, for the store page («امروز ۹:۰۰ تا ۲۳:۰۰»). */
export function hoursToday(hours: MarketHours[], at: Date): MarketHours[] {
  const { day } = tehranNow(at);
  return hours.filter((h) => h.day === day);
}
