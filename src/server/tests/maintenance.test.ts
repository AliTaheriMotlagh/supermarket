import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { dailyBackup, startMaintenance } from '../maintenance.ts';

const fakeDb = (content = 'db') => ({ dump: vi.fn(async () => new Blob([content])) });

describe('daily backups', () => {
  test('one backup per day, the newest `keep` are kept, other files are left alone', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bak-'));
    writeFileSync(join(dir, 'notes.txt'), 'keep me');
    const db = fakeDb();
    for (const day of ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04'])
      expect(await dailyBackup(db, dir, 3, day)).toBe(join(dir, `backup-${day}.tar.gz`));
    expect(await dailyBackup(db, dir, 3, '2026-01-04')).toBeNull();
    expect(db.dump).toHaveBeenCalledTimes(4);
    expect(readdirSync(dir).sort()).toEqual([
      'backup-2026-01-02.tar.gz',
      'backup-2026-01-03.tar.gz',
      'backup-2026-01-04.tar.gz',
      'notes.txt',
    ]);
    expect(readFileSync(join(dir, 'backup-2026-01-04.tar.gz'), 'utf8')).toBe('db');
  });

  test('PostgreSQL (no dump) is skipped; a failing run is logged, not thrown', async () => {
    expect(await dailyBackup({}, '/nonexistent', 3)).toBeNull();
    const log = vi.fn();
    const m = startMaintenance({
      database: { dump: async () => Promise.reject(new Error('disk full')) },
      purgeExpiredSessions: async () => {},
      backupDir: mkdtempSync(join(tmpdir(), 'bak-')),
      backupKeep: 3,
      log,
    });
    await m.runNow();
    m.stop();
    expect(log).toHaveBeenCalledWith('maintenance failed', expect.any(Error));
  });
});
