// A new store's «شروع کار» checklist: each step is done by doing it, in any order.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestSystem, type TestSystem } from '#system/testing.ts';

let s: TestSystem;
beforeAll(async () => {
  s = await createTestSystem();
});
afterAll(() => s.close());

describe('first-start steps', () => {
  it('a fresh store has done none (the defaults made on first start do not count)', async () => {
    expect(await s.setupProgress()).toEqual({
      store: false,
      bank: false,
      users: false,
      products: false,
      parties: false,
      stock: false,
      sale: false,
    });
  });

  it('each step turns done by itself', async () => {
    const settings = await s.settings.get();
    await s.settings.update(s.admin, { ...settings, store: { ...settings.store, name: 'سوپر آفتاب' } });
    await s.parties.create(s.admin, { name: 'پخش البرز', isSupplier: true });
    const progress = await s.setupProgress();
    expect(progress).toMatchObject({ store: true, parties: true, products: false, users: false });
  });

  it('a store one person runs has no staff to add', async () => {
    const settings = await s.settings.get();
    await s.settings.update(s.admin, { ...settings, features: { ...settings.features, staff: false } });
    expect(await s.setupProgress()).toMatchObject({ users: true });
  });
});
