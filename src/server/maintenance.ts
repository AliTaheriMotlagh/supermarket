/**
 * Upkeep of a running store server: one backup of the embedded database per day (kept for
 * `keep` days), copied to a second folder when one is set (another drive or a flash disk, so a failed
 * disk does not take the backups with the data), and removal of expired sessions. `startMaintenance` runs it hourly, so a server that
 * was off at night still makes today's backup when it starts.
 */
import { copyFile, mkdir, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Database } from '#db/client.ts';
import { todayIso } from '#iran/jalali.ts';

const DAILY = /^backup-\d{4}-\d{2}-\d{2}\.tar\.gz$/;

/** Writes a full backup to `file` (via a temporary name, so a crash never leaves half a backup). */
export async function writeBackup(database: Pick<Database, 'dump'>, file: string): Promise<number> {
  if (!database.dump)
    throw new Error('Only the embedded database can be backed up this way; use pg_dump for PostgreSQL');
  const bytes = Buffer.from(await (await database.dump()).arrayBuffer());
  await writeFile(`${file}.partial`, bytes);
  await rename(`${file}.partial`, file);
  return bytes.length;
}

/**
 * Makes today's backup (`backup-YYYY-MM-DD.tar.gz`, Tehran date) unless it exists, then deletes all
 * but the newest `keep` daily backups. Returns the file written, or null.
 */
export async function dailyBackup(
  database: Pick<Database, 'dump'>,
  dir: string,
  keep: number,
  today = todayIso(),
): Promise<string | null> {
  if (!database.dump) return null;
  await mkdir(dir, { recursive: true });
  const name = `backup-${today}.tar.gz`;
  const files = (await readdir(dir)).filter((f) => DAILY.test(f));
  let written: string | null = null;
  if (!files.includes(name)) {
    written = join(dir, name);
    await writeBackup(database, written);
    files.push(name);
  }
  files.sort();
  for (const old of files.slice(0, Math.max(0, files.length - keep))) await unlink(join(dir, old));
  return written;
}

/**
 * Copies the daily backups of `from` that `to` lacks, then keeps the newest `keep` there. Returns how
 * many were copied.
 */
export async function copyBackups(from: string, to: string, keep: number): Promise<number> {
  await mkdir(to, { recursive: true });
  const present = new Set((await readdir(to)).filter((f) => DAILY.test(f)));
  const wanted = (await readdir(from))
    .filter((f) => DAILY.test(f))
    .sort()
    .slice(-keep);
  let copied = 0;
  for (const name of wanted) {
    if (present.has(name)) continue;
    await copyFile(join(from, name), join(to, `${name}.partial`));
    await rename(join(to, `${name}.partial`), join(to, name));
    present.add(name);
    copied++;
  }
  const all = [...present].sort();
  for (const old of all.slice(0, Math.max(0, all.length - keep))) await unlink(join(to, old));
  return copied;
}

export type Maintenance = { stop(): void; runNow(): Promise<void> };

export function startMaintenance(opts: {
  database: Pick<Database, 'dump'>;
  purgeExpiredSessions: () => Promise<void>;
  backupDir: string;
  /** A second folder that receives a copy of each daily backup. */
  backupCopyDir?: string | null;
  backupKeep: number;
  log: (message: string, error?: unknown) => void;
  everyMs?: number;
}): Maintenance {
  let running: Promise<void> | null = null;
  const run = () => {
    running ??= (async () => {
      try {
        await opts.purgeExpiredSessions();
        const file = await dailyBackup(opts.database, opts.backupDir, opts.backupKeep);
        if (file) opts.log(`backup written: ${file}`);
      } catch (e) {
        opts.log('maintenance failed', e);
      }
      if (opts.backupCopyDir) {
        try {
          const copied = await copyBackups(opts.backupDir, opts.backupCopyDir, opts.backupKeep);
          if (copied) opts.log(`backups copied to ${opts.backupCopyDir}: ${copied}`);
        } catch (e) {
          opts.log('backup copy failed', e);
        }
      }
      running = null;
    })();
    return running;
  };
  const timer = setInterval(run, opts.everyMs ?? 3_600_000);
  timer.unref();
  return { stop: () => clearInterval(timer), runNow: run };
}
