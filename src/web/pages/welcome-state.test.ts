import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '#contracts/settings.ts';
import { needsWelcome } from './welcome-state.ts';

const named = { ...DEFAULT_SETTINGS, store: { ...DEFAULT_SETTINGS.store, name: 'سوپرمارکت آفتاب' } };

describe('who starts in the setup wizard', () => {
  it('the owner of a store without a name', () => {
    expect(needsWelcome(true, DEFAULT_SETTINGS, false)).toBe(true);
  });
  it('not staff, not a named store, not the demo, not after «بعداً»', () => {
    expect(needsWelcome(false, DEFAULT_SETTINGS, false)).toBe(false);
    expect(needsWelcome(true, named, false)).toBe(false);
    expect(needsWelcome(true, { ...DEFAULT_SETTINGS, demo: true }, false)).toBe(false);
    expect(needsWelcome(true, DEFAULT_SETTINGS, true)).toBe(false);
  });
});
