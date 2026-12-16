// The database itself refuses to break accounting and inventory invariants, whatever the caller does.
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type Database, nextNumber, pgErrorOf, rows } from '../client.ts';
import { createTestDatabase } from '../testing.ts';

let database: Database;
const q = (s: ReturnType<typeof sql>) => database.db.execute(s);
/** Resolves to the PostgreSQL error message of a statement that must fail. */
const failure = (p: Promise<unknown>) =>
  p.then(
    () => 'no error',
    (e) => pgErrorOf(e)?.message ?? String(e),
  );

beforeAll(async () => {
  database = await createTestDatabase();
  await q(
    sql`insert into fiscal_years (title, start_date, end_date) values ('1405', '2026-03-21', '2027-03-20')`,
  );
  await q(sql`insert into accounts (code, name, level, type, nature) values
    ('10101', 'صندوق', 3, 'asset', 'debit'), ('60101', 'فروش', 3, 'revenue', 'credit')`);
  await q(sql`insert into units (name) values ('عدد')`);
  await q(sql`insert into warehouses (code, name) values ('1', 'انبار')`);
  await q(sql`insert into products (code, name, search_key, unit_id) values ('1', 'شیر', 'شیر', 1)`);
});
afterAll(() => database.close());

async function voucher(
  status: 'draft' | 'posted',
  lines: [debit: number, credit: number][],
  date = '2026-12-16',
) {
  return database.db.transaction(async (tx) => {
    const [v] = await rows<{ id: number }>(
      tx,
      sql`insert into vouchers (fiscal_year_id, number, date, status) values (1, ${await nextNumber(tx, 'v')}, ${date}, 'draft') returning id`,
    );
    for (const [i, [debit, credit]] of lines.entries())
      await tx.execute(
        sql`insert into voucher_lines (voucher_id, line_no, account_id, debit, credit) values (${v!.id}, ${i + 1}, ${i % 2 ? 2 : 1}, ${debit}, ${credit})`,
      );
    if (status === 'posted') await tx.execute(sql`update vouchers set status = 'posted' where id = ${v!.id}`);
    return v!.id;
  });
}

describe('vouchers', () => {
  test('a balanced voucher posts', async () => {
    await expect(
      voucher('posted', [
        [1000, 0],
        [0, 1000],
      ]),
    ).resolves.toBeGreaterThan(0);
  });

  test('an unbalanced voucher is rejected at commit', async () => {
    expect(
      await failure(
        voucher('posted', [
          [1000, 0],
          [0, 900],
        ]),
      ),
    ).toMatch(/تراز نیست/);
  });

  test('a line is either debit or credit', async () => {
    await expect(voucher('draft', [[1000, 1000]])).rejects.toThrow();
  });

  test('posted vouchers cannot be edited or deleted', async () => {
    const id = await voucher('posted', [
      [500, 0],
      [0, 500],
    ]);
    expect(
      await failure(q(sql`update voucher_lines set debit = 600 where voucher_id = ${id} and debit > 0`)),
    ).toMatch(/قطعی/);
    expect(await failure(q(sql`delete from vouchers where id = ${id}`))).toMatch(/قطعی/);
    expect(await failure(q(sql`update vouchers set status = 'draft' where id = ${id}`))).toMatch(/قطعی/);
  });

  test('drafts may be edited and deleted', async () => {
    const id = await voucher('draft', [
      [500, 0],
      [0, 400],
    ]);
    await q(sql`update voucher_lines set credit = 500 where voucher_id = ${id} and credit > 0`);
    await q(sql`delete from vouchers where id = ${id}`);
    expect(await rows(database.db, sql`select 1 from voucher_lines where voucher_id = ${id}`)).toHaveLength(
      0,
    );
  });

  test('voucher dates stay inside their fiscal year', async () => {
    expect(
      await failure(
        voucher(
          'draft',
          [
            [1, 0],
            [0, 1],
          ],
          '2027-04-01',
        ),
      ),
    ).toMatch(/خارج از سال مالی/);
  });
});

describe('document numbers', () => {
  test('are gapless even when a transaction rolls back', async () => {
    const a = await database.db.transaction((tx) => nextNumber(tx, 'doc'));
    await database.db
      .transaction(async (tx) => {
        await nextNumber(tx, 'doc');
        throw new Error('rollback');
      })
      .catch(() => {});
    const b = await database.db.transaction((tx) => nextNumber(tx, 'doc'));
    expect(b).toBe(a + 1);
  });
});

describe('stock ledger', () => {
  test('stock levels are the running total of moves, and moves are append-only', async () => {
    await q(sql`insert into stock_moves (date, warehouse_id, product_id, qty, value, doc_type, doc_id)
      values ('2026-12-16', 1, 1, 5000, 500000, 'test', 1), ('2026-12-16', 1, 1, -2000, -200000, 'test', 2)`);
    await q(sql`insert into stock_moves (date, warehouse_id, product_id, qty, value, doc_type, doc_id)
      values ('2026-12-16', 1, 1, 1000, 110000, 'test', 3)`);
    const [level] = await rows<{ qty: number; value: number }>(
      database.db,
      sql`select qty, value from stock_levels`,
    );
    expect(level).toEqual({ qty: 4000, value: 410000 });
    expect(await failure(q(sql`delete from stock_moves`))).toMatch(/فقط افزودنی/);
  });

  test('product changes bump the catalog version', async () => {
    const before = await rows<{ version: number }>(
      database.db,
      sql`select version from products where id = 1`,
    );
    await q(sql`update products set sale_price = 10 where id = 1`);
    const after = await rows<{ version: number }>(
      database.db,
      sql`select version from products where id = 1`,
    );
    expect(after[0]!.version).toBeGreaterThan(before[0]!.version);
    await q(sql`update products set last_cost = 7 where id = 1`);
    const costOnly = await rows<{ version: number }>(
      database.db,
      sql`select version from products where id = 1`,
    );
    expect(costOnly[0]!.version).toBe(after[0]!.version);
  });
});

describe('embedded database', () => {
  test('a query on `db` from inside a transaction fails at once instead of hanging', async () => {
    const inner = database.db.transaction(async () => {
      await database.db.execute(sql`select 1`);
    });
    await expect(inner).rejects.toMatchObject({ cause: { message: expect.stringMatching(/use the `tx`/) } });
    expect(await rows<{ ok: number }>(database.db, sql`select 1 as ok`)).toEqual([{ ok: 1 }]);
  });
});
