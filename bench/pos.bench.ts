// The register's hot paths at hypermarket scale: 50,000 products held in memory by every terminal.
// Budget: a scan resolves and the cart re-prices well inside one 16 ms frame.

import { expect, test } from 'vitest';
import { DEFAULT_SCALE_FORMAT } from '#barcode/index.ts';
import type { PosItem } from '#contracts/catalog.ts';
import { searchKey } from '#iran/text.ts';
import { indexCatalog, priceCart, resolveScan } from '#pricing/cart.ts';
import { searchItems } from '../src/web/pos/cart.ts';

const WORDS = [
  'شیر',
  'ماست',
  'پنیر',
  'کره',
  'نان',
  'برنج',
  'روغن',
  'چای',
  'قند',
  'شکر',
  'ماکارونی',
  'رب',
  'تن ماهی',
  'بیسکویت',
  'شامپو',
];
const BRANDS = ['پگاه', 'میهن', 'کاله', 'دامداران', 'طبیعت', 'اویلا', 'گلستان', 'مهرام', 'زر', 'تبرک'];

const items: PosItem[] = Array.from({ length: 50_000 }, (_, i) => {
  const name = `${WORDS[i % WORDS.length]} ${BRANDS[i % BRANDS.length]} ${i}`;
  const code = String(100_000 + i);
  const price = 10_000 + (i % 500) * 1_000;
  return {
    id: i + 1,
    code,
    name,
    key: searchKey(`${name} ${code}`),
    unitId: 1,
    unit: 'عدد',
    decimal: false,
    price,
    consumerPrice: price + 2_000,
    vatRateBp: i % 7 === 0 ? 0 : 1_000,
    scaleCode: i < 300 ? i + 1 : null,
    units: i % 4 === 0 ? [{ unitId: 2, name: 'کارتن', factor: 12_000, price: 11 * price }] : [],
    barcodes: [[`626${String(i).padStart(9, '0')}`, null]],
    active: true,
  };
});
const index = indexCatalog(items);
const cart = Array.from({ length: 120 }, (_, i) => ({
  productId: ((i * 397) % 50_000) + 1,
  unitId: null,
  qty: 1_000 + (i % 3) * 1_000,
}));
const itemOf = (id: number) => index.byId.get(id)!;

test('building the lookup index for 50,000 products stays under 150 ms', async ({ bench }) => {
  const r = await bench('index 50k', () => void indexCatalog(items)).run({ iterations: 20 });
  expect(r.latency.mean).toBeLessThan(150);
});

test('a barcode scan resolves in microseconds', async ({ bench }) => {
  expect(resolveScan(index, '626000031234', DEFAULT_SCALE_FORMAT)?.item.id).toBe(31_235);
  const r = await bench('scan', () => void resolveScan(index, '626000031234', DEFAULT_SCALE_FORMAT)).run();
  expect(r.latency.mean).toBeLessThan(0.05);
});

test('searching 50,000 names by two words fits in a frame', async ({ bench }) => {
  expect(searchItems(items, 'شیر پگاه', 12)).toHaveLength(12);
  const r = await bench('search', () => void searchItems(items, 'پنیر کاله', 12)).run();
  expect(r.latency.mean).toBeLessThan(16);
});

test('re-pricing a 120-line cart takes well under a millisecond or two', async ({ bench }) => {
  const r = await bench(
    'price cart',
    () => void priceCart(cart, itemOf, { invoiceDiscount: 50_000, rounding: { step: 1_000, mode: 'down' } }),
  ).run();
  expect(r.latency.mean).toBeLessThan(2);
});

test('the worst search, a word nothing matches, still scans 50,000 names inside a frame', async ({
  bench,
}) => {
  expect(searchItems(items, 'زعفران', 12)).toEqual([]);
  const r = await bench('search miss', () => void searchItems(items, 'زعفران', 12)).run();
  expect(r.latency.mean).toBeLessThan(16);
});
