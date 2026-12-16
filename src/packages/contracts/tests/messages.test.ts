// Validation messages reach cashiers and accountants verbatim: they must be Persian, with Persian digits.

import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { ProductInput } from '#contracts/catalog.ts';
import { id, isoDate, ListQuery, requiredText } from '#contracts/common.ts';
import { ChequeFields } from '#contracts/treasury.ts';

const messages = (schema: z.ZodType, input: unknown) =>
  Object.fromEntries((schema.safeParse(input).error?.issues ?? []).map((i) => [i.path.join('.'), i.message]));

describe('Persian validation messages', () => {
  test('a missing labelled field names itself; other missing fields say they are required', () => {
    expect(messages(ProductInput, {})).toMatchObject({
      name: 'نام کالا الزامی است',
      unitId: 'این فیلد الزامی است',
    });
  });

  test('wrong types, bounds and options', () => {
    const schema = z.object({
      qty: id,
      note: z.string().max(5),
      tags: z.array(z.string()).min(2),
      kind: z.enum(['a', 'b']),
    });
    expect(messages(schema, { qty: 'x', note: 'too long', tags: [], kind: 'c' })).toEqual({
      qty: 'باید عدد باشد',
      note: 'حداکثر ۵ نویسه',
      tags: 'حداقل ۲ ردیف لازم است',
      kind: 'گزینه انتخاب‌شده معتبر نیست',
    });
    expect(messages(z.object({ n: id }), { n: 0 })).toEqual({ n: 'باید بیشتر از ۰ باشد' });
    expect(messages(ListQuery, { pageSize: '1000' })).toEqual({ pageSize: 'باید حداکثر ۵۰۰ باشد' });
  });

  test("a schema's own message wins", () => {
    expect(messages(z.object({ t: requiredText('عنوان') }), { t: '   ' })).toEqual({ t: 'عنوان الزامی است' });
    const ascii = /[A-Za-z]/;
    for (const m of Object.values(messages(ProductInput, { name: 1, salePrice: -1, unitId: 1.5 })))
      expect(m).not.toMatch(ascii);
  });
});

test('dates must be real calendar days', () => {
  expect(isoDate.safeParse('2026-12-16').success).toBe(true);
  expect(isoDate.safeParse('2024-02-29').success).toBe(true);
  for (const bad of ['2026-13-01', '2026-02-30', '2025-02-29', '0001-01-01', '2026-1-1'])
    expect(isoDate.safeParse(bad).error?.issues[0]?.message, bad).toBe('تاریخ نامعتبر است');
});

test('required text has a length limit, said in Persian digits', () => {
  expect(messages(z.object({ t: requiredText('عنوان', 5) }), { t: 'abcdef' })).toEqual({
    t: 'عنوان حداکثر ۵ نویسه است',
  });
});

test('a Sayad cheque id typed with Persian digits and dashes is accepted and stored in Latin digits', () => {
  const base = { serialNo: '123', bankName: 'ملت', dueDate: '2026-12-30', amount: 10 };
  expect(ChequeFields.parse({ ...base, sayadId: '۱۲۳۴-۵۶۷۸-۹۰۱۲-۳۴۵۶' }).sayadId).toBe('1234567890123456');
  expect(ChequeFields.parse({ ...base, sayadId: '' }).sayadId).toBeNull();
  expect(messages(ChequeFields, { ...base, sayadId: '۱۲۳' })).toEqual({ sayadId: 'شناسه صیادی ۱۶ رقم است' });
});
