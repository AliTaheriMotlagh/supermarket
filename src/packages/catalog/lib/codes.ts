// Corporate coding (کدینگ کالا): categories nest two digits per level (01 → 0103 → 010307) and a
// product's code is its category code plus a four-digit serial (0103 + 0012 → 01030012). Products
// without a category use the reserved prefix 00. Serials are gapless per category.

import { eq } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { type Db, nextNumber } from '#db/client.ts';
import { categories, products } from '#db/schema.ts';
import { rule } from '#platform/errors.ts';

const UNCATEGORIZED = '00';

/** Next free code from a serial: skips codes already taken by hand-entered ones. */
async function nextFree(
  tx: Db,
  series: string,
  format: (n: number) => string,
  column: PgColumn,
): Promise<string> {
  const table = column === categories.code ? categories : products;
  for (let tries = 0; tries < 1000; tries++) {
    const code = format(await nextNumber(tx, series));
    const [taken] = await tx.select({ id: table.id }).from(table).where(eq(column, code)).limit(1);
    if (!taken) return code;
  }
  throw rule(`کد آزاد در سری ${series} پیدا نشد`);
}

export function nextCategoryCode(tx: Db, parent: { id: number; code: string } | null): Promise<string> {
  return nextFree(
    tx,
    parent ? `category:${parent.id}` : 'category:root',
    (n) => (parent?.code ?? '') + String(n).padStart(2, '0'),
    categories.code,
  );
}

export function nextProductCode(tx: Db, category: { id: number; code: string } | null): Promise<string> {
  return nextFree(
    tx,
    category ? `product:${category.id}` : 'product:none',
    (n) => (category?.code ?? UNCATEGORIZED) + String(n).padStart(4, '0'),
    products.code,
  );
}
