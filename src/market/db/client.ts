/**
 * Opens the marketplace database: embedded PostgreSQL (PGlite) in a directory or in memory, or a
 * PostgreSQL server at `url` for a real deployment. Migrations run on open.
 */
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import pg from 'pg';
import * as schema from './schema.ts';

export type MarketDb = PgDatabase<PgQueryResultHKT, typeof schema>;
export type MarketDatabase = { db: MarketDb; close(): Promise<void> };

const MIGRATIONS = fileURLToPath(new URL('./migrations', import.meta.url));
const INT8 = 20;
const NUMERIC = 1700;

export async function openMarketDatabase(
  opts: { url?: string; dataDir?: string } = {},
): Promise<MarketDatabase> {
  if (opts.url) {
    pg.types.setTypeParser(INT8, Number);
    pg.types.setTypeParser(NUMERIC, Number);
    const pool = new pg.Pool({ connectionString: opts.url, max: 20 });
    const db = drizzlePg(pool, { schema, casing: 'snake_case' }) as unknown as MarketDb;
    await migratePg(db as never, { migrationsFolder: MIGRATIONS });
    return { db, close: () => pool.end() };
  }
  const client = await PGlite.create({
    dataDir: opts.dataDir,
    parsers: { [INT8]: Number, [NUMERIC]: Number },
  });
  const db = drizzlePglite(client, { schema, casing: 'snake_case' }) as unknown as MarketDb;
  await migratePglite(db as never, { migrationsFolder: MIGRATIONS });
  return { db, close: () => client.close() };
}
