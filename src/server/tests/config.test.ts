import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { ConfigError, loadConfig } from '../config.ts';

describe('server configuration', () => {
  test('defaults: embedded database under ./data, port 3000, no demo, API only until the web app is built', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'cfg-'));
    const c = loadConfig({}, cwd);
    expect(c).toMatchObject({
      port: 3000,
      host: '0.0.0.0',
      databaseUrl: null,
      seedDemo: false,
      backupKeep: 14,
      webRoot: null,
    });
    expect(c.dataDir).toBe(join(cwd, 'data/db'));
    mkdirSync(join(cwd, 'dist/web'), { recursive: true });
    writeFileSync(join(cwd, 'dist/web/index.html'), '');
    expect(loadConfig({}, cwd).webRoot).toBe(join(cwd, 'dist/web'));
  });

  test('values from the environment; empty means unset', () => {
    const c = loadConfig(
      { PORT: '8080', SEED_DEMO: 'true', DATABASE_URL: '', SECURE_COOKIES: '1', BACKUP_KEEP: '30' },
      '/srv',
    );
    expect(c).toMatchObject({
      port: 8080,
      seedDemo: true,
      databaseUrl: null,
      secureCookies: true,
      backupKeep: 30,
    });
    expect(loadConfig({ DATABASE_URL: 'postgres://u:p@db/sm' }).databaseUrl).toBe('postgres://u:p@db/sm');
  });

  test('a bad value stops start-up and names the variable', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(ConfigError);
    expect(() => loadConfig({ PORT: 'abc', ADMIN_PASSWORD: '123', DATABASE_URL: 'mysql://x' })).toThrow(
      /PORT[\s\S]*DATABASE_URL[\s\S]*ADMIN_PASSWORD|PORT[\s\S]*ADMIN_PASSWORD/,
    );
    expect(() => loadConfig({ SEED_DEMO: 'maybe' })).toThrow(/SEED_DEMO/);
  });
});
