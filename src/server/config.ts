/**
 * Server configuration from environment variables (documented in .env.example). Parsed once at
 * start-up: a bad value stops the server with a message naming the variable, instead of failing later.
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';

const flag = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'], { error: 'use true or false' })
  .transform((v) => v === 'true' || v === '1' || v === 'yes');

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, 'must start with postgres://')
    .optional(),
  DATA_DIR: z.string().default('./data/db'),
  ADMIN_PASSWORD: z.string().min(6, 'at least 6 characters').default('admin1234'),
  SEED_DEMO: flag.default(false),
  BACKUP_DIR: z.string().default('./backups'),
  BACKUP_KEEP: z.coerce.number().int().min(1).default(14),
  WEB_ROOT: z.string().optional(),
  SECURE_COOKIES: flag.default(false),
});

export type Config = {
  port: number;
  host: string;
  /** PostgreSQL server; when absent the embedded database in `dataDir` is used. */
  databaseUrl: string | null;
  dataDir: string;
  adminPassword: string;
  seedDemo: boolean;
  backupDir: string;
  backupKeep: number;
  /** Built web app to serve, or null when it is not built (development: Vite serves it). */
  webRoot: string | null;
  secureCookies: boolean;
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
    databaseUrl: e.DATABASE_URL ?? null,
    dataDir: resolve(cwd, e.DATA_DIR),
    adminPassword: e.ADMIN_PASSWORD,
    seedDemo: e.SEED_DEMO,
    backupDir: resolve(cwd, e.BACKUP_DIR),
    backupKeep: e.BACKUP_KEEP,
    webRoot: existsSync(join(webRoot, 'index.html')) ? webRoot : null,
    secureCookies: e.SECURE_COOKIES,
  };
}
