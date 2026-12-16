// Validation messages reach cashiers and accountants verbatim: they must be Persian, with Persian digits.

import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { ProductInput } from '#contracts/catalog.ts';
import { id, ListQuery, requiredText } from '#contracts/common.ts';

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
