import { describe, expect, it, vi } from 'vitest';
import { prefetchScreens } from './prefetch.ts';

describe('prefetchScreens', () => {
  it('loads one screen per idle moment, shrugs off a failure, and stops when asked', () => {
    const queue: (() => void)[] = [];
    const idle = (run: () => void) => queue.push(run);
    const a = vi.fn(() => Promise.resolve());
    const b = vi.fn(() => Promise.reject(new Error('offline')));
    const c = vi.fn(() => Promise.resolve());
    const stop = prefetchScreens([a, b, c], idle);
    expect(a).not.toHaveBeenCalled();
    queue.shift()!();
    expect(a).toHaveBeenCalledOnce();
    expect(b).not.toHaveBeenCalled();
    queue.shift()!();
    expect(b).toHaveBeenCalledOnce();
    stop();
    queue.shift()!();
    expect(c).not.toHaveBeenCalled();
  });
});
