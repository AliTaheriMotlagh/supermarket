import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toErrorResponse } from '#platform/errors.ts';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;
const outcome = (p: Promise<unknown>) =>
  p.then(
    () => 'signed in',
    (e) => toErrorResponse(e).body.error.message,
  );
const WRONG = 'نام کاربری یا رمز عبور اشتباه است';
const LOCKED = 'به دلیل تلاش‌های ناموفق، یک دقیقه دیگر دوباره تلاش کنید';

beforeAll(async () => {
  s = await createTestSystem();
  for (const username of ['one', 'two'])
    await s.auth.createUser(s.admin, {
      username,
      fullName: username,
      roleId: await s.auth.roleIdByCode('cashier'),
      password: 'right-pass',
    });
});
afterAll(() => s.close());

describe('signing in', () => {
  it('five wrong passwords lock the name for a minute, even the right one', async () => {
    for (let i = 0; i < 5; i++)
      expect(await outcome(s.auth.login({ username: 'one', password: 'x' }))).toBe(WRONG);
    expect(await outcome(s.auth.login({ username: 'ONE', password: 'right-pass' }))).toBe(LOCKED);
  });

  it('guesses sent all at once are counted too', async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        outcome(s.auth.login({ username: 'two', password: `guess-${i}` })),
      ),
    );
    expect(results.filter((r) => r === WRONG)).toHaveLength(5);
    expect(results.filter((r) => r === LOCKED)).toHaveLength(15);
  });

  it('a right password clears the count', async () => {
    const t = await createTestSystem();
    for (let i = 0; i < 4; i++) await outcome(t.auth.login({ username: 'admin', password: 'x' }));
    expect(await outcome(t.auth.login({ username: 'admin', password: 'admin1234' }))).toBe('signed in');
    for (let i = 0; i < 4; i++)
      expect(await outcome(t.auth.login({ username: 'admin', password: 'x' }))).toBe(WRONG);
    await t.close();
  });
});
