/**
 * Test databases: a fresh, fully migrated in-memory PostgreSQL (PGlite) per call. The first call in a
 * process migrates once and snapshots the result; later calls start from the snapshot.
 */
import { type Database, openDatabase } from './client.ts';

let template: Promise<Blob> | undefined;

async function migratedTemplate(): Promise<Blob> {
  const fresh = await openDatabase();
  await fresh.migrate();
  const blob = await (fresh.dump as NonNullable<Database['dump']>)();
  await fresh.close();
  return blob;
}

export async function createTestDatabase(): Promise<Database> {
  template ??= migratedTemplate();
  return openDatabase({ loadFrom: await template });
}
