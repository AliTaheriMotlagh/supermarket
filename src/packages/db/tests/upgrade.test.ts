// A store made by an earlier version: what migration 0008 does to its data when it starts on 0.9.0.
import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { DEFAULT_ROLES } from '#contracts/permissions.ts';
import { type Database, rows } from '../client.ts';
import { createTestDatabase } from '../testing.ts';

const NEW = ['online.orders', 'online.manage', 'club.read', 'club.manage'];
let database: Database;

beforeAll(async () => {
  database = await createTestDatabase();
});
afterAll(() => database.close());

test('the built-in roles of an older store get the permissions of 0.9.0, once, and custom roles do not', async () => {
  // The roles as 0.8.0 made them: today's defaults without the new permissions.
  for (const r of DEFAULT_ROLES)
    await database.db.execute(
      sql`insert into roles (code, name, permissions, is_system)
          values (${r.code}, ${r.name}, ${`{${r.permissions.filter((p) => !NEW.includes(p)).join(',')}}`}::text[], true)`,
    );
  await database.db.execute(
    sql`insert into roles (code, name, permissions, is_system) values ('night', 'شیفت شب', '{pos.sell}', false)`,
  );
  const backfill = readFileSync(new URL('../migrations/0008_customer_club.sql', import.meta.url), 'utf8')
    .split('--> statement-breakpoint')
    .filter((part) => /^\s*(--.*\n)*\s*UPDATE roles/m.test(part));
  expect(backfill).toHaveLength(3);
  // Run twice: a second run changes nothing.
  for (let i = 0; i < 2; i++) for (const statement of backfill) await database.db.execute(sql.raw(statement));
  const roles = await rows<{ code: string; permissions: string[] }>(
    database.db,
    sql`select code, permissions from roles order by code`,
  );
  const of = (code: string) => new Set(roles.find((r) => r.code === code)!.permissions);
  // Each built-in role now has exactly what a new store gives it.
  for (const r of DEFAULT_ROLES) expect(of(r.code)).toEqual(new Set(r.permissions));
  expect(of('night')).toEqual(new Set(['pos.sell']));
});
