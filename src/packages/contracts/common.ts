/** Shared primitives for request schemas and response shapes. Amounts are Rial, quantities thousandths. */

import { z } from 'zod';
import { toFaDigits } from '#iran/text.ts';

/**
 * Persian validation messages everywhere (server responses and browser forms): schemas that name
 * their own message keep it; the common cases get plain Persian here; the rest fall back to zod's
 * Persian locale. Installed once, by whichever contract is imported first.
 */
z.config({
  ...z.locales.fa(),
  customError(issue) {
    const n = (v: number | bigint) => toFaDigits(String(v));
    switch (issue.code) {
      case 'invalid_type':
        if (issue.input === undefined || issue.input === null) return 'این فیلد الزامی است';
        if (issue.expected === 'number' || issue.expected === 'int') return 'باید عدد باشد';
        if (issue.expected === 'string') return 'باید متن باشد';
        return 'مقدار نامعتبر است';
      case 'too_small':
        if (issue.origin === 'string')
          return Number(issue.minimum) <= 1 ? 'این فیلد الزامی است' : `حداقل ${n(issue.minimum)} نویسه`;
        if (issue.origin === 'array') return `حداقل ${n(issue.minimum)} ردیف لازم است`;
        return `باید ${issue.inclusive === false ? 'بیشتر از' : 'حداقل'} ${n(issue.minimum)} باشد`;
      case 'too_big':
        if (issue.origin === 'string') return `حداکثر ${n(issue.maximum)} نویسه`;
        if (issue.origin === 'array') return `حداکثر ${n(issue.maximum)} ردیف`;
        return `باید ${issue.inclusive === false ? 'کمتر از' : 'حداکثر'} ${n(issue.maximum)} باشد`;
      case 'invalid_value':
        return 'گزینه انتخاب‌شده معتبر نیست';
      case 'invalid_format':
        return 'قالب وارد‌شده معتبر نیست';
      case 'unrecognized_keys':
        return 'فیلد ناشناخته در درخواست';
      default:
        return undefined;
    }
  },
});

export const id = z.number().int().positive();
export const optionalId = id.nullable().optional();
/** Largest amount one field may hold: 10,000 billion Toman. Keeps every sum exact in a JS number. */
export const MAX_RIAL = 100_000_000_000_000;
/** Largest quantity on one line: a million units. */
export const MAX_QTY_MILLI = 1_000_000_000;
export const rial = z
  .number()
  .int()
  .min(0, 'مبلغ نمی‌تواند منفی باشد')
  .max(MAX_RIAL, 'مبلغ بیش از حد مجاز است');
export const positiveRial = z
  .number()
  .int()
  .positive('مبلغ باید بیشتر از صفر باشد')
  .max(MAX_RIAL, 'مبلغ بیش از حد مجاز است');
export const qtyMilli = z
  .number()
  .int()
  .positive('مقدار باید بیشتر از صفر باشد')
  .max(MAX_QTY_MILLI, 'مقدار بیش از حد مجاز است (حداکثر یک میلیون)');
/** A real calendar day between 1900 and 2100, as YYYY-MM-DD («2026-13-45» is refused). */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'تاریخ نامعتبر است')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    const y = d.getUTCFullYear();
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v) && y >= 1900 && y <= 2100;
  }, 'تاریخ نامعتبر است');
export const requiredText = (label: string, max = 200) =>
  z
    .string({ error: `${label} الزامی است` })
    .trim()
    .min(1, `${label} الزامی است`)
    .max(max, `${label} حداکثر ${toFaDigits(String(max))} نویسه است`);
export const optionalText = z.string().trim().max(1000).optional().nullable();

const queryInt = z.coerce.number().int();
export const queryId = queryInt.positive().optional();

export const ListQuery = z.object({
  q: z.string().trim().optional(),
  page: queryInt.min(1).default(1),
  pageSize: queryInt.min(1).max(500).default(50),
});
export type ListQuery = z.infer<typeof ListQuery>;

export const DateRangeQuery = z.object({ from: isoDate.optional(), to: isoDate.optional() });

export type Page<T> = { rows: T[]; total: number; page: number; pageSize: number };

/** Body of every non-2xx response. `message` is Persian and safe to show to the user. */
export type ApiError = { error: { code: string; message: string; details?: unknown } };

export type Option = { id: number; name: string };
