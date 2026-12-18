import { describe, expect, it } from 'vitest';
import type { PosItem } from '#contracts/catalog.ts';
import { searchKey } from '#iran/text.ts';
import {
  addItem,
  emptyCart,
  mergeCatalog,
  moveSelection,
  parseMultiplier,
  paymentsOf,
  qtyProblem,
  quickTenders,
  removeLine,
  searchItems,
  showSuggestions,
  stepQty,
} from './cart.ts';

const item = (id: number, name: string, extra: Partial<PosItem> = {}): PosItem => ({
  id,
  code: String(1000 + id),
  name,
  key: searchKey(`${name} ${1000 + id}`),
  unitId: 1,
  unit: 'عدد',
  decimal: false,
  price: 100_000,
  consumerPrice: 120_000,
  vatRateBp: 1000,
  scaleCode: null,
  units: [{ unitId: 2, name: 'کارتن', factor: 12_000, price: 1_100_000 }],
  barcodes: [],
  active: true,
  ...extra,
});

describe('catalog sync', () => {
  const v1 = { version: 1, vatRateBp: 1000, items: [item(1, 'شیر'), item(2, 'ماست')] };
  it('replaces on a full response and upserts a delta', () => {
    expect(
      mergeCatalog(null, { version: 1, full: false, vatRateBp: 1000, items: v1.items }).items,
    ).toHaveLength(2);
    const changed = mergeCatalog(v1, {
      version: 2,
      full: false,
      vatRateBp: 1000,
      items: [item(2, 'ماست پرچرب'), item(3, 'پنیر')],
    });
    expect(changed.version).toBe(2);
    expect(changed.items.map((i) => i.name).sort()).toEqual(['پنیر', 'شیر', 'ماست پرچرب'].sort());
    expect(
      mergeCatalog(changed, { version: 3, full: true, vatRateBp: 900, items: [item(9, 'نان')] }).items.map(
        (i) => i.id,
      ),
    ).toEqual([9]);
  });
  it('keeps the same object when nothing changed', () => {
    expect(mergeCatalog(v1, { version: 1, full: false, vatRateBp: 1000, items: [] })).toBe(v1);
  });
});

describe('search', () => {
  const items = [
    item(1, 'شیر کم چرب پگاه'),
    item(2, 'شير پرچرب'),
    item(3, 'ماست', { active: false }),
    item(40, 'پنیر'),
  ];
  it('matches every word, folding Arabic letters and digits', () => {
    expect(searchItems(items, 'شیر').map((i) => i.id)).toEqual([1, 2]);
    expect(searchItems(items, 'پگاه شیر').map((i) => i.id)).toEqual([1]);
    expect(searchItems(items, 'ماست')).toEqual([]);
  });
  it('puts code matches first, in Persian digits too', () => {
    expect(searchItems(items, '۱۰۴۰').map((i) => i.id)).toEqual([40]);
  });
});

describe('multiplier', () => {
  it('reads «n*code» in either digit set', () => {
    expect(parseMultiplier('3*6260001')).toEqual({ times: 3, code: '6260001' });
    expect(parseMultiplier('۲×۱۰۰۱')).toEqual({ times: 2, code: '1001' });
    expect(parseMultiplier('6260001')).toEqual({ times: 1, code: '6260001' });
  });
});

describe('cart', () => {
  const milk = item(1, 'شیر');
  const cheese = item(2, 'پنیر', { decimal: true, unit: 'کیلوگرم' });
  it('merges repeated scans of the same unit, keeps packs and weighed items apart', () => {
    let c = addItem(emptyCart(), milk, null, null);
    c = addItem(c, milk, 1, null, 2);
    c = addItem(c, milk, 2, null);
    c = addItem(c, cheese, null, 350);
    c = addItem(c, cheese, null, 350);
    expect(c.lines.map((l) => [l.productId, l.unitId, l.qty])).toEqual([
      [1, null, 3000],
      [1, 2, 1000],
      [2, null, 350],
      [2, null, 350],
    ]);
    expect(c.selected).toBe(c.lines[3]!.key);
  });
  it('steps, removes and moves the selection', () => {
    let c = addItem(addItem(emptyCart(), milk, null, null), cheese, null, null);
    const [a, b] = c.lines;
    c = stepQty(c, a!.key, 1);
    expect(c.lines[0]!.qty).toBe(2000);
    c = stepQty(stepQty(c, a!.key, -1), a!.key, -1);
    expect(c.lines.map((l) => l.key)).toEqual([b!.key]);
    c = removeLine(c, b!.key);
    expect(c.selected).toBeNull();
    expect(moveSelection(c, 1)).toBe(c);
  });
  it('rejects fractions of counted units', () => {
    expect(qtyProblem(milk, null, 1500)).toMatch(/عدد صحیح/);
    expect(qtyProblem(milk, 2, 500)).toMatch(/کارتن/);
    expect(qtyProblem(cheese, null, 1250)).toBeNull();
    expect(qtyProblem(cheese, null, 0)).toMatch(/بیشتر از صفر/);
  });
});

describe('payment', () => {
  it('splits the total and computes change', () => {
    expect(paymentsOf(1_080_000, { card: 0, transfer: 0, credit: 0, tendered: 1_100_000 })).toMatchObject({
      cash: 1_080_000,
      change: 20_000,
      problem: null,
      payments: [{ method: 'cash', amount: 1_080_000 }],
    });
    expect(
      paymentsOf(1_000_000, { card: 600_000, transfer: 0, credit: 400_000, tendered: 0 }).payments,
    ).toEqual([
      { method: 'card', amount: 600_000 },
      { method: 'credit', amount: 400_000 },
    ]);
    expect(paymentsOf(1_000, { card: 2_000, transfer: 0, credit: 0, tendered: 0 }).problem).toMatch(/بیشتر/);
    expect(paymentsOf(1_000, { card: 0, transfer: 0, credit: 0, tendered: 500 }).problem).toMatch(/کمتر/);
  });
  it('suggests the bills a customer hands over', () => {
    expect(quickTenders(1_080_000)).toEqual([1_080_000, 1_100_000, 1_500_000, 2_000_000, 5_000_000]);
    expect(quickTenders(0)).toEqual([]);
  });
});

describe('suggestions while a product is typed', () => {
  it('lists them for a name, and for a product code typed by hand in Persian or Latin digits', () => {
    expect(showSuggestions('شی')).toBe(true);
    expect(showSuggestions('۱۲')).toBe(true);
    expect(showSuggestions('105')).toBe(true);
    expect(showSuggestions('ن')).toBe(false);
    expect(showSuggestions('1')).toBe(false);
  });
  it('lists none while a barcode is being scanned', () => {
    expect(showSuggestions('6260100')).toBe(false);
    expect(showSuggestions('۶۲۶۰۱۰۰۱۲۳۴۵۶')).toBe(false);
  });
});
