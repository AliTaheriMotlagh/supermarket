/**
 * Opens the store database: an embedded PostgreSQL (PGlite) on disk or in memory, or a PostgreSQL
 * server when `url` is given. Both speak the same SQL, run the same migrations and return the same
 * JS types (BIGINT/NUMERIC → number, DATE → 'YYYY-MM-DD', typed TIMESTAMPTZ → Date).
 * See docs/adr/0001-postgresql-with-embedded-pglite.md.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { and, type SQL, type SQLWrapper, sql } from 'drizzle-orm';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import pg from 'pg';
import { searchKey, toEnDigits } from '#iran/text.ts';
import * as schema from './schema.ts';

export type Schema = typeof schema;
/** A database or an open transaction: both expose the same query API. */
export type Db = PgDatabase<PgQueryResultHKT, Schema>;

export type Database = {
  db: Db;
  kind: 'pglite' | 'postgres';
  migrate(): Promise<void>;
  close(): Promise<void>;
  /** Embedded mode only: a gzipped tarball of the whole database directory. */
  dump?(): Promise<Blob>;
};

const MIGRATIONS = fileURLToPath(new URL('./migrations', import.meta.url));
const INT8 = 20;
const NUMERIC = 1700;

export type OpenOptions = {
  /** postgres://… — use a PostgreSQL server. */
  url?: string;
  /** Embedded mode: directory to persist to; omit for an in-memory database. */
  dataDir?: string;
  /** Embedded mode: start from a dump (restore or test template). */
  loadFrom?: Blob;
};

export async function openDatabase(opts: OpenOptions = {}): Promise<Database> {
  if (opts.url) {
    pg.types.setTypeParser(INT8, Number);
    pg.types.setTypeParser(NUMERIC, Number);
    const pool = new pg.Pool({ connectionString: opts.url, max: 20 });
    const db = drizzlePg(pool, { schema, casing: 'snake_case' }) as unknown as Db;
    return {
      db,
      kind: 'postgres',
      migrate: () => migratePg(db as never, { migrationsFolder: MIGRATIONS }),
      close: () => pool.end(),
    };
  }
  const client = await PGlite.create({
    dataDir: opts.dataDir,
    loadDataDir: opts.loadFrom,
    extensions: { pg_trgm },
    parsers: { [INT8]: Number, [NUMERIC]: Number },
  });
  failFastOnNestedUse(client);
  const db = drizzlePglite(client, { schema, casing: 'snake_case' }) as unknown as Db;
  return {
    db,
    kind: 'pglite',
    migrate: () => migratePglite(db as never, { migrationsFolder: MIGRATIONS }),
    close: () => client.close(),
    dump: () => client.dumpDataDir('gzip'),
  };
}

const insideTransaction = new AsyncLocalStorage<true>();

/**
 * PGlite has a single connection: a query on `db` issued from inside `db.transaction(tx => …)` waits for
 * that same transaction and hangs forever. Make that mistake throw at once with a clear message instead.
 * (On a PostgreSQL pool it would not hang but would silently read outside the transaction: still a bug.)
 */
function failFastOnNestedUse(client: PGlite): void {
  const { query, exec, transaction } = client;
  const check = () => {
    if (insideTransaction.getStore())
      throw new Error(
        'Query on `db` inside a transaction: pass and use the `tx` of the open transaction instead.',
      );
  };
  client.query = async function (this: PGlite, ...args: Parameters<PGlite['query']>) {
    check();
    return query.apply(this, args);
  } as PGlite['query'];
  client.exec = async function (this: PGlite, ...args: Parameters<PGlite['exec']>) {
    check();
    return exec.apply(this, args);
  };
  client.transaction = async function (this: PGlite, fn: Parameters<PGlite['transaction']>[0]) {
    check();
    return transaction.call(this, (tx) => insideTransaction.run(true, () => fn(tx)));
  } as PGlite['transaction'];
}

/** Raw SQL rows, typed by the caller. */
export async function rows<T>(db: Db, query: SQL): Promise<T[]> {
  const r = (await db.execute(query)) as unknown as { rows: T[] };
  return r.rows;
}

/** Next gapless number for a document series, e.g. nextNumber(tx, 'sale'). Call inside the posting transaction. */
export async function nextNumber(tx: Db, key: string): Promise<number> {
  const [r] = await rows<{ n: number }>(tx, sql`select next_doc_number(${key}) as n`);
  return Number(r?.n);
}

/** The PostgreSQL error behind a failed query (drizzle wraps it), or null for other errors. */
export function pgErrorOf(e: unknown): { code: string; message: string; constraint?: string } | null {
  for (
    let cur = e as { code?: unknown; message?: unknown; cause?: unknown } | undefined;
    cur;
    cur = cur.cause as typeof cur
  ) {
    if (typeof cur.code === 'string' && /^[0-9A-Z]{5}$/.test(cur.code))
      return {
        code: cur.code,
        message: String(cur.message),
        constraint: (cur as { constraint?: string }).constraint,
      };
  }
  return null;
}

/** A TIMESTAMPTZ column as an ISO-8601 UTC string (raw SQL returns driver text otherwise). */
export function isoTs(column: SQLWrapper): SQL<string> {
  return sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
}

/**
 * Every word of `query` must occur in `column` (a search_key column): «شیر کم» finds «شیر کم‌چرب پگاه».
 * Served by the pg_trgm GIN index. Returns undefined for a blank query so it drops out of `and()`.
 */
export function searchWords(column: SQLWrapper, query: string | undefined): SQL | undefined {
  const words = searchKey(query ?? '')
    .split(' ')
    .filter(Boolean);
  if (words.length === 0) return undefined;
  return and(...words.map((w) => sql`${column} like ${`%${w.replace(/[\\%_]/g, '\\$&')}%`}`));
}

/** `%text%` for ILIKE from user input, with LIKE wildcards escaped. */
export const containing = (text: string) => `%${text.trim().replace(/[\\%_]/g, '\\$&')}%`;

/**
 * A document list's search box: the document number (typed in Persian or Latin digits), or every
 * word in a search_key column, or any `extra` condition. `true` for a blank query.
 */
export function numberOrWords(
  query: string | undefined,
  numberColumn: SQL,
  searchKeyColumn: SQL,
  extra: SQL[] = [],
): SQL {
  const q = query?.trim();
  if (!q) return sql`true`;
  const digits = toEnDigits(q);
  const parts: SQL[] = [];
  if (/^\d{1,9}$/.test(digits)) parts.push(sql`${numberColumn} = ${Number(digits)}`);
  const words = searchWords(searchKeyColumn, q);
  if (words) parts.push(words);
  parts.push(...extra);
  return parts.length ? sql`(${sql.join(parts, sql` or `)})` : sql`false`;
}

export { schema };
