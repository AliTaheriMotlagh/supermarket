/**
 * A complete system over a fresh in-memory database, bootstrapped and with an admin actor ready.
 * Use it in tests of any module: `const s = await createTestSystem(); … await s.close();`
 */

import type { Db } from '#db/client.ts';
import { createTestDatabase } from '#db/testing.ts';
import type { Actor } from '#platform/actor.ts';
import { createSystem, type System, type SystemOptions } from './index.ts';

/** `db`: the database itself, for tests that must set up a state no module offers (e.g. time passing). */
export type TestSystem = System & { admin: Actor; db: Db; close: () => Promise<void> };

export async function createTestSystem(opts: SystemOptions = {}): Promise<TestSystem> {
  const database = await createTestDatabase();
  const system = createSystem(database.db, opts);
  await system.bootstrap({ adminPassword: 'admin1234' });
  const [admin] = await system.auth.listUsers();
  const actor = await system.auth.actorOf(admin!.id);
  return { ...system, admin: actor!, db: database.db, close: database.close };
}
