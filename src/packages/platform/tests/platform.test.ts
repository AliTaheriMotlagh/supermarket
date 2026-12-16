import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { LruCache } from '../cache.ts';
import { AppError, rule, toErrorResponse } from '../errors.ts';

describe('LruCache', () => {
  test('evicts the least recently used entry', () => {
    const c = new LruCache<string, number>(2);
    c.set('a', 1);
    c.set('b', 2);
    c.get('a');
    c.set('c', 3);
    expect([c.get('a'), c.get('b'), c.get('c')]).toEqual([1, undefined, 3]);
  });

  test('expires entries', async () => {
    const c = new LruCache<string, number>(10, 5);
    c.set('a', 1);
    await new Promise((r) => setTimeout(r, 15));
    expect(c.get('a')).toBeUndefined();
  });

  test('concurrent loads of one key share a single load', async () => {
    const c = new LruCache<string, number>();
    let loads = 0;
    const load = async () => {
      loads++;
      return 42;
    };
    const values = await Promise.all([
      c.getOrLoad('k', load),
      c.getOrLoad('k', load),
      c.getOrLoad('k', load),
    ]);
    expect(values).toEqual([42, 42, 42]);
    expect(loads).toBe(1);
  });
});

describe('error responses', () => {
  test('business rules are 422 with the Persian message', () => {
    expect(toErrorResponse(rule('موجودی کافی نیست'))).toEqual({
      status: 422,
      body: { error: { code: 'RULE', message: 'موجودی کافی نیست', details: undefined } },
    });
  });

  test('validation errors list field paths', () => {
    const r = z.object({ name: z.string().min(1, 'نام الزامی است') }).safeParse({ name: '' });
    const res = toErrorResponse(r.error);
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([{ path: 'name', message: 'نام الزامی است' }]);
  });

  test('unknown errors never leak internals', () => {
    expect(toErrorResponse(new Error('db password is hunter2')).body.error.message).not.toContain('hunter2');
    expect(new AppError('NOT_FOUND', 'x').status).toBe(404);
  });
});
