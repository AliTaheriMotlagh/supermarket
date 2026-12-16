import { describe, expect, test, vi } from 'vitest';
import { type FreshLoadEnv, freshLoad } from './fresh-load.ts';

function env(start = 1_000_000) {
  const store = new Map<string, string>();
  let now = start;
  const e = {
    storage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    },
    reload: vi.fn(),
    now: () => now,
  } satisfies FreshLoadEnv;
  return { e, advance: (ms: number) => (now += ms) };
}

const tick = () => new Promise((r) => setTimeout(r));
const stale = () => Promise.reject(new TypeError('Importing a module script failed.'));

describe('loading a screen after an update', () => {
  test('a screen that loads is returned as is', async () => {
    const { e } = env();
    await expect(freshLoad(async () => ({ Page: 1 }), e)()).resolves.toEqual({ Page: 1 });
    expect(e.reload).not.toHaveBeenCalled();
  });

  test('code missing after an update reloads the page once instead of showing an error', async () => {
    const { e } = env();
    const pending = freshLoad(stale, e)();
    const settled = await Promise.race([
      pending.then(() => 'settled'),
      new Promise((r) => setTimeout(r, 20)),
    ]);
    expect(e.reload).toHaveBeenCalledTimes(1);
    expect(settled).toBeUndefined();
  });

  test('a fresh page that still cannot load shows the error, without reloading forever', async () => {
    const { e, advance } = env();
    void freshLoad(stale, e)();
    await tick();
    advance(2_000);
    await expect(freshLoad(stale, e)()).rejects.toThrow('Importing');
    expect(e.reload).toHaveBeenCalledTimes(1);
  });

  test('a later update, long after the last reload, reloads again', async () => {
    const { e, advance } = env();
    void freshLoad(stale, e)();
    await tick();
    advance(10 * 60_000);
    void freshLoad(stale, e)();
    await tick();
    expect(e.reload).toHaveBeenCalledTimes(2);
  });
});
