/**
 * Opening the store database for the server and the CLI. The embedded database (PGlite) allows one
 * process at a time: a lock file next to the data directory stops a second server, or a CLI backup,
 * from opening it while the server runs.
 */
import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from 'node:fs';
import { dirname } from 'node:path';
import { type Database, openDatabase } from '#db/client.ts';
import type { Config } from './config.ts';

export type OpenStoreOptions = {
  /** Apply pending migrations (the server always does; a backup must not). */
  migrate?: boolean;
  /** Embedded mode: initialise the (absent) data directory from a backup. */
  loadFrom?: Blob;
};

export async function openStoreDatabase(
  config: Pick<Config, 'databaseUrl' | 'dataDir'>,
  opts: OpenStoreOptions = {},
): Promise<Database> {
  if (config.databaseUrl) {
    const database = await openDatabase({ url: config.databaseUrl });
    if (opts.migrate) await database.migrate();
    return database;
  }
  mkdirSync(dirname(config.dataDir), { recursive: true });
  const release = acquireLock(`${config.dataDir}.lock`);
  try {
    const database = await openDatabase({ dataDir: config.dataDir, loadFrom: opts.loadFrom });
    if (opts.migrate) await database.migrate();
    return {
      ...database,
      async close() {
        await database.close();
        release();
      },
    };
  } catch (e) {
    release();
    throw e;
  }
}

export class DatabaseInUseError extends Error {}

/** Creates `path` holding our pid; a lock left by a process that no longer runs is taken over. */
function acquireLock(path: string): () => void {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(path, 'wx');
      writeSync(fd, String(process.pid));
      closeSync(fd);
      const release = () => {
        try {
          if (readFileSync(path, 'utf8') === String(process.pid)) unlinkSync(path);
        } catch {
          // already gone
        }
      };
      process.once('exit', release);
      return release;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      const pid = Number(readFileSync(path, 'utf8'));
      if (Number.isSafeInteger(pid) && pid > 0 && isRunning(pid))
        throw new DatabaseInUseError(
          `The database is in use by process ${pid} (lock file ${path}). Stop the server first; ` +
            'a running server makes its own daily backups and offers one under Settings → Backup.',
        );
      unlinkSync(path);
    }
  }
  throw new DatabaseInUseError(`Could not lock the database (${path})`);
}

function isRunning(pid: number): boolean {
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}
