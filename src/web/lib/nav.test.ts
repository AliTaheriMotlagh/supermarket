// Where each kind of user lands after signing in: always a screen the app has.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { Permission } from '#contracts/permissions.ts';
import { homeFor } from './nav.ts';

const routes = new Set(
  [...readFileSync(new URL('../app.tsx', import.meta.url), 'utf8').matchAll(/path: '([^']+)'/g)].map((m) =>
    m[1]!.startsWith('/') ? m[1]! : `/${m[1]}`,
  ),
);
const with_ =
  (...perms: Permission[]) =>
  (p: Permission) =>
    perms.includes(p);

describe('home after sign-in', () => {
  test('each kind of user lands on a screen the app has', () => {
    expect(homeFor(with_('reports.read', 'pos.sell'))).toBe('/dashboard');
    expect(homeFor(with_('pos.sell'))).toBe('/pos');
    expect(homeFor(with_('visitor.orders'))).toBe('/visitor');
    expect(homeFor(with_('inventory.read'))).toBe('/stock');
    for (const perms of [
      [],
      ['pos.sell'],
      ['visitor.orders'],
      ['accounting.read'],
      ['users.manage'],
    ] as Permission[][])
      expect(routes.has(homeFor(with_(...perms))), perms.join()).toBe(true);
  });

  test('a user whose roles give no screen is told so, not shown «page not found»', () => {
    expect(homeFor(with_())).toBe('/no-access');
  });
});
