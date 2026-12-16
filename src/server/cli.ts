/**
 * Operator commands: `npm run cli -- <command>`. Run them with the server stopped (embedded mode
 * allows one process on the database; the lock file says which process holds it).
 */
import { existsSync, readdirSync, renameSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { ZodError } from 'zod';
import { todayIso } from '#iran/jalali.ts';
import { DEMO_PASSWORD, seedDemo } from '#system/demo.ts';
import { createSystem } from '#system/index.ts';
import { type Config, loadConfig } from './config.ts';
import { writeBackup } from './maintenance.ts';
import { openStoreDatabase } from './runtime.ts';

const HELP = `Usage: npm run cli -- <command>

  migrate                          apply database migrations
  setup                            migrate and create the admin user, chart of accounts, defaults
  seed-demo                        setup, then load demo data into an empty catalog
  backup [file]                    back up the embedded database (default: BACKUP_DIR)
  restore <file> [--force]         restore the embedded database from a backup;
                                   --force moves the current database aside first
  reset-password <user> <password> set a password, re-enable the user, lift a login lock
`;

type Command = (config: Config, args: string[]) => Promise<void>;

const commands: Record<string, Command> = {
  async migrate(config) {
    const database = await openStoreDatabase(config, { migrate: true });
    await database.close();
    console.log('migrations applied');
  },

  async setup(config) {
    const database = await openStoreDatabase(config, { migrate: true });
    try {
      const { adminCreated } = await createSystem(database.db).bootstrap({
        adminPassword: config.adminPassword,
      });
      console.log(
        adminCreated ? 'setup done; user "admin" has the password in ADMIN_PASSWORD' : 'setup done',
      );
    } finally {
      await database.close();
    }
  },

  async 'seed-demo'(config) {
    const database = await openStoreDatabase(config, { migrate: true });
    try {
      const system = createSystem(database.db);
      await system.bootstrap({ adminPassword: config.adminPassword });
      const [first] = await system.auth.listUsers();
      const loaded = await seedDemo(system, (await system.auth.actorOf(first!.id))!);
      console.log(
        loaded
          ? `demo data loaded; staff password "${DEMO_PASSWORD}"`
          : 'catalog is not empty: demo data skipped',
      );
    } finally {
      await database.close();
    }
  },

  async backup(config, [file]) {
    if (config.databaseUrl) throw new Error('PostgreSQL: back up with pg_dump (see docs/operations.md)');
    const target = resolve(
      file ?? join(config.backupDir, `backup-${todayIso()}-manual-${Date.now()}.tar.gz`),
    );
    const database = await openStoreDatabase(config);
    try {
      const bytes = await writeBackup(database, target);
      console.log(`backup written: ${target} (${(bytes / 1_048_576).toFixed(1)} MB)`);
    } finally {
      await database.close();
    }
  },

  async restore(config, args) {
    if (config.databaseUrl)
      throw new Error('PostgreSQL: restore with pg_restore / psql (see docs/operations.md)');
    const file = args.find((a) => !a.startsWith('--'));
    if (!file) throw new Error('restore needs the backup file');
    const blob = new Blob([await readFile(resolve(file))]);
    if (existsSync(config.dataDir) && readdirSync(config.dataDir).length > 0) {
      if (!args.includes('--force'))
        throw new Error(
          `${config.dataDir} already holds a database; add --force to move it aside and restore`,
        );
      const aside = `${config.dataDir}.before-restore-${Date.now()}`;
      renameSync(config.dataDir, aside);
      console.log(`current database moved to ${aside}`);
    }
    const database = await openStoreDatabase(config, { loadFrom: blob, migrate: true });
    await database.close();
    console.log(`restored ${file} into ${config.dataDir}`);
  },

  async 'reset-password'(config, [username, password]) {
    if (!username || !password) throw new Error('usage: reset-password <user> <password>');
    const database = await openStoreDatabase(config);
    try {
      await createSystem(database.db).auth.resetPassword(username, password);
      console.log(`password of "${username}" changed; the user is active and unlocked`);
    } finally {
      await database.close();
    }
  },
};

const [name, ...args] = process.argv.slice(2);
const command = name ? commands[name] : undefined;
if (!command) {
  console.log(HELP);
  process.exit(name && name !== 'help' ? 1 : 0);
}
try {
  await command(loadConfig(), args);
} catch (e) {
  if (e instanceof ZodError) console.error(e.issues.map((i) => i.message).join('\n'));
  else console.error(e instanceof Error ? e.message : e);
  if (process.env.DEBUG) console.error(e);
  process.exit(1);
}
