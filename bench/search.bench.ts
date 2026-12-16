// Back-office product search over a hypermarket-sized catalog (50,000 products) on the embedded
// database: the products page and every product picker search as the user types.

import { sql } from 'drizzle-orm';
import { afterAll, expect, test } from 'vitest';
import { searchKey } from '#iran/text.ts';
import { createTestSystem } from '#system/testing.ts';

const s = await createTestSystem();
afterAll(() => s.close());

const WORDS = ['شیر', 'ماست', 'پنیر', 'کره', 'دوغ', 'برنج', 'روغن', 'چای', 'قند', 'نمک', 'رب', 'ماکارونی'];
const BRANDS = ['کاله', 'میهن', 'دامداران', 'پگاه', 'لادن', 'گلستان', 'طبیعت', 'بهروز', 'مهرام', 'زر'];

test('searching 50,000 products by words stays under 10 ms (was 17 ms with an EXISTS in the OR)', async ({
  bench,
}) => {
  const unit = (await s.catalog.listUnits())[0]!.id;
  // Insert directly: the catalog API would take minutes for 50k products.
  // Like a real catalog: a few hundred kinds of goods, each from a few brands, in several sizes.
  const kinds = Array.from({ length: 400 }, (_, k) => `${WORDS[k % WORDS.length]} نوع${k}`);
  const names = Array.from(
    { length: 50_000 },
    (_, i) => `${kinds[i % kinds.length]} ${BRANDS[(i * 7) % BRANDS.length]} ${(i % 9) + 1}00 گرمی`,
  );
  for (let i = 0; i < names.length; i += 5_000) {
    const chunk = names.slice(i, i + 5_000).map((name, j) => ({ name, code: String(900_000 + i + j) }));
    await s.db.execute(sql`insert into products (code, name, search_key, unit_id, sale_price)
      select x.code, x.name, x.key, ${unit}, 100000
      from json_to_recordset(${JSON.stringify(chunk.map((c) => ({ ...c, key: searchKey(c.name) })))}::json)
        as x(code text, name text, key text)`);
  }
  await s.db.execute(sql`analyze products`);
  expect((await s.catalog.list({ q: 'پنیر نوع14 مهرام', pageSize: 20 })).total).toBeGreaterThan(0);
  const r = await bench('search 50k', async () => {
    await s.catalog.list({ q: 'پنیر نوع14 مهرام', pageSize: 20 });
  }).run({ iterations: 50, time: 0 });
  expect(r.latency.mean).toBeLessThan(10);
});
