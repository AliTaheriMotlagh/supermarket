// The register and the customer display in two windows: the display follows every state, and a
// display opened late gets the current one at once.
import { afterEach, describe, expect, it } from 'vitest';
import { type DisplayState, displayPublisher, sendDisplay, subscribeDisplay } from './customer-display.ts';

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

function watch() {
  const seen: DisplayState[] = [];
  cleanups.push(subscribeDisplay((s) => seen.push(s)));
  return seen;
}
const until = async (check: () => boolean) => {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(check()).toBe(true);
};

const cart: DisplayState = {
  kind: 'cart',
  lines: [{ key: 'a', name: 'شیر', qty: 2000, unit: 'عدد', total: 300_000 }],
  discount: 0,
  savings: 20_000,
  total: 300_000,
};

describe('the customer display channel', () => {
  it('shows each state the register sends', async () => {
    const register = displayPublisher();
    cleanups.push(register.close);
    const seen = watch();
    await new Promise((r) => setTimeout(r, 20));
    register.show(cart);
    register.show({ kind: 'paid', total: 300_000, change: 200_000 });
    await until(() => seen.some((s) => s.kind === 'paid'));
    expect(seen).toContainEqual(cart);
  });

  it('answers a display opened in the middle of a sale with the cart', async () => {
    const register = displayPublisher();
    cleanups.push(register.close);
    register.show(cart);
    const seen = watch();
    await until(() => seen.length > 0);
    expect(seen.at(-1)).toEqual(cart);
  });

  it('takes the device check test card without a register open', async () => {
    const seen = watch();
    sendDisplay({ kind: 'test', at: 1 });
    await until(() => seen.length > 0);
    expect(seen[0]).toEqual({ kind: 'test', at: 1 });
  });
});
