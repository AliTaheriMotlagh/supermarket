/**
 * A complete system over a fresh in-memory database, bootstrapped and with an admin actor ready.
 * Use it in tests of any module: `const s = await createTestSystem(); … await s.close();`
 */
import { createTestDatabase } from '#db/testing.ts';
import type { Actor } from '#platform/actor.ts';
import { createSystem, type System, type SystemOptions } from './index.ts';

export type TestSystem = System & { admin: Actor; close: () => Promise<void> };

export async function createTestSystem(opts: SystemOptions = {}): Promise<TestSystem> {
  const database = await createTestDatabase();
  const system = createSystem(database.db, opts);
  await system.bootstrap({ adminPassword: 'admin1234' });
  const [admin] = await system.auth.listUsers();
  const actor = await system.auth.actorOf(admin!.id);
  return { ...system, admin: actor!, close: database.close };
}
