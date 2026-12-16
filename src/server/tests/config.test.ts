import { generateKeyPairSync } from 'node:crypto';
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
    // HTTPS for phones' cameras, its certificate beside the database.
    expect(c.httpsPort).toBe(3443);
    expect(c.tlsDir).toBe(join(cwd, 'data/tls'));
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

  test('سامانه مؤدیان credentials: both files, readable, a real private key', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'cfg-'));
    const key = generateKeyPairSync('rsa', { modulusLength: 2048 })
      .privateKey.export({ format: 'pem', type: 'pkcs8' })
      .toString();
    writeFileSync(join(cwd, 'key.pem'), key);
    writeFileSync(join(cwd, 'cert.txt'), 'MIIB');
    writeFileSync(join(cwd, 'bad.pem'), 'not a key');
    expect(loadConfig({}, cwd).moadian).toBeNull();
    expect(
      loadConfig({ MOADIAN_PRIVATE_KEY_FILE: 'key.pem', MOADIAN_CERTIFICATE_FILE: 'cert.txt' }, cwd).moadian,
    ).toMatchObject({ privateKey: key, certificate: 'MIIB' });
    expect(() => loadConfig({ MOADIAN_PRIVATE_KEY_FILE: 'key.pem' }, cwd)).toThrow(/set both/);
    expect(() =>
      loadConfig({ MOADIAN_PRIVATE_KEY_FILE: 'nope.pem', MOADIAN_CERTIFICATE_FILE: 'cert.txt' }, cwd),
    ).toThrow(/file not found/);
    expect(() =>
      loadConfig({ MOADIAN_PRIVATE_KEY_FILE: 'bad.pem', MOADIAN_CERTIFICATE_FILE: 'cert.txt' }, cwd),
    ).toThrow(/not a PEM private key/);
  });
});
