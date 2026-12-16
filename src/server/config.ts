/**
 * Server configuration from environment variables (documented in .env.example). Parsed once at
 * start-up: a bad value stops the server with a message naming the variable, instead of failing later.
 */
import { createPrivateKey, X509Certificate } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';

const flag = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'], { error: 'use true or false' })
  .transform((v) => v === 'true' || v === '1' || v === 'yes');

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  HOST: z.string().default('0.0.0.0'),
  HTTPS_PORT: z.coerce.number().int().min(0).max(65_535).default(3443),
  TLS_DIR: z.string().optional(),
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, 'must start with postgres://')
    .optional(),
  DATA_DIR: z.string().default('./data/db'),
  ADMIN_PASSWORD: z.string().min(6, 'at least 6 characters').default('admin1234'),
  SEED_DEMO: flag.default(false),
  BACKUP_DIR: z.string().default('./backups'),
  BACKUP_KEEP: z.coerce.number().int().min(1).default(14),
  BACKUP_COPY_DIR: z.string().optional(),
  WEB_ROOT: z.string().optional(),
  SECURE_COOKIES: flag.default(false),
  MOADIAN_PRIVATE_KEY_FILE: z.string().optional(),
  MOADIAN_CERTIFICATE_FILE: z.string().optional(),
  MOADIAN_URL: z.url().optional(),
});

export type Config = {
  port: number;
  host: string;
  /** Second port, HTTPS with the server's own certificate (phones' cameras need it); 0 = off. */
  httpsPort: number;
  /** Where that certificate is kept: beside the database folder unless set. */
  tlsDir: string;
  /** PostgreSQL server; when absent the embedded database in `dataDir` is used. */
  databaseUrl: string | null;
  dataDir: string;
  adminPassword: string;
  seedDemo: boolean;
  backupDir: string;
  backupKeep: number;
  /** A second folder for copies of the daily backups (another drive or a flash disk), or null. */
  backupCopyDir: string | null;
  /** Built web app to serve, or null when it is not built (development: Vite serves it). */
  webRoot: string | null;
  secureCookies: boolean;
  /** Signing key and certificate for سامانه مؤدیان, read from the files named in the environment. */
  moadian: { privateKey: string; certificate: string; baseUrl?: string } | null;
};

export class ConfigError extends Error {}

export function loadConfig(
  env: Record<string, string | undefined> = process.env,
  cwd = process.cwd(),
): Config {
  // An empty variable (`DATABASE_URL=` in .env) means "not set".
  const present = Object.fromEntries(
    Object.entries(env).filter(([, v]) => v !== undefined && v.trim() !== ''),
  );
  const parsed = EnvSchema.safeParse(present);
  if (!parsed.success)
    throw new ConfigError(
      `Invalid configuration:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`,
    );
  const e = parsed.data;
  const webRoot = resolve(cwd, e.WEB_ROOT ?? 'dist/web');
  return {
    port: e.PORT,
    host: e.HOST,
    httpsPort: e.HTTPS_PORT,
    tlsDir: resolve(cwd, e.TLS_DIR ?? join(e.DATA_DIR, '..', 'tls')),
    databaseUrl: e.DATABASE_URL ?? null,
    dataDir: resolve(cwd, e.DATA_DIR),
    adminPassword: e.ADMIN_PASSWORD,
    seedDemo: e.SEED_DEMO,
    backupDir: resolve(cwd, e.BACKUP_DIR),
    backupKeep: e.BACKUP_KEEP,
    backupCopyDir: e.BACKUP_COPY_DIR ? resolve(cwd, e.BACKUP_COPY_DIR) : null,
    webRoot: existsSync(join(webRoot, 'index.html')) ? webRoot : null,
    secureCookies: e.SECURE_COOKIES,
    moadian: moadianCredentials(e, cwd),
  };
}

function moadianCredentials(e: z.infer<typeof EnvSchema>, cwd: string): Config['moadian'] {
  const keyFile = e.MOADIAN_PRIVATE_KEY_FILE;
  const certFile = e.MOADIAN_CERTIFICATE_FILE;
  if (!keyFile && !certFile) return null;
  if (!keyFile || !certFile)
    throw new ConfigError(
      'Invalid configuration: set both MOADIAN_PRIVATE_KEY_FILE and MOADIAN_CERTIFICATE_FILE',
    );
  const read = (name: string, file: string) => {
    const path = resolve(cwd, file);
    if (!existsSync(path)) throw new ConfigError(`Invalid configuration: ${name}: file not found (${path})`);
    return readFileSync(path, 'utf8');
  };
  const privateKey = read('MOADIAN_PRIVATE_KEY_FILE', keyFile);
  const certificate = read('MOADIAN_CERTIFICATE_FILE', certFile);
  try {
    createPrivateKey(privateKey);
  } catch {
    throw new ConfigError('Invalid configuration: MOADIAN_PRIVATE_KEY_FILE is not a PEM private key');
  }
  if (certificate.includes('BEGIN CERTIFICATE'))
    try {
      new X509Certificate(certificate);
    } catch {
      throw new ConfigError('Invalid configuration: MOADIAN_CERTIFICATE_FILE is not a valid certificate');
    }
  return { privateKey, certificate, baseUrl: e.MOADIAN_URL };
}
