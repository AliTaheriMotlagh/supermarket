/**
 * Store server: opens the database (embedded in DATA_DIR, or PostgreSQL at DATABASE_URL), migrates,
 * runs the idempotent first-run setup, optionally loads demo data, then serves the API and the web
 * app to every register and back-office PC on the store network. Stops cleanly on Ctrl+C / SIGTERM.
 */
import { createServer as createHttpsServer } from 'node:https';
import { serve } from '@hono/node-server';
import { seedDemo } from '#system/demo.ts';
import { createSystem } from '#system/index.ts';
import { createApp } from './app.ts';
import { ConfigError, loadConfig } from './config.ts';
import { startMaintenance } from './maintenance.ts';
import { lanAddresses } from './network.ts';
import { startOnlineSync } from './online-sync.ts';
import { DatabaseInUseError, openStoreDatabase } from './runtime.ts';
import { storeCertificate } from './tls.ts';

const log = (message: string, error?: unknown) => {
  const line = `${new Date().toISOString()} ${message}`;
  if (error) console.error(line, error);
  else console.log(line);
};

async function main() {
  const config = loadConfig();
  const database = await openStoreDatabase(config, { migrate: true });
  log(`database: ${database.kind === 'pglite' ? `embedded (${config.dataDir})` : 'PostgreSQL'}`);

  const system = createSystem(database.db, { moadian: config.moadian });
  if (config.moadian) log('سامانه مؤدیان: signing key and certificate loaded');
  const { adminCreated } = await system.bootstrap({ adminPassword: config.adminPassword });
  if (adminCreated)
    log('created user "admin" with the password in ADMIN_PASSWORD: change it after the first login');
  if (config.seedDemo) {
    const [first] = await system.auth.listUsers();
    const admin = await system.auth.actorOf(first!.id);
    if (await seedDemo(system, admin!)) log('demo data loaded (staff users have the password "demo1234")');
  }

  // Set once the HTTPS port is listening; the health check tells phones where it is.
  let httpsPort: number | null = null;
  const app = createApp(system, {
    httpsPort: () => httpsPort,
    webRoot: config.webRoot,
    secureCookies: config.secureCookies,
    database,
    log,
  });
  const maintenance = startMaintenance({
    database,
    purgeExpiredSessions: system.auth.purgeExpiredSessions,
    backupDir: config.backupDir,
    backupCopyDir: config.backupCopyDir,
    backupKeep: config.backupKeep,
    log,
  });
  void maintenance.runNow();
  // Electronic invoices go out in the background; a failure only delays them to the next round.
  const taxTimer = setInterval(() => {
    system.moadian.sync().catch((e) => log('سامانه مؤدیان sync failed', e));
  }, 60_000);
  taxTimer.unref();
  // The customer club's expiries and birthday gifts, on start and every few hours (safe to repeat).
  const clubDaily = () => system.loyalty.daily().catch((e) => log('club daily run failed', e));
  void clubDaily();
  const clubTimer = setInterval(clubDaily, 3 * 60 * 60_000);
  clubTimer.unref();
  // A store on the marketplace hears of its orders at once and keeps its prices and stock there current.
  const onlineSync = startOnlineSync(system.online, log);

  const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, () => {
    log(`ready on http://localhost:${config.port}`);
    for (const ip of lanAddresses()) log(`  registers and PCs on the network: http://${ip}:${config.port}`);
    if (!config.webRoot) log('web app not built: run "npm run build", or "npm run dev" for development');
  });
  // HTTPS beside HTTP, for phones' cameras. Optional: if it cannot start, the store still works.
  let secure: ReturnType<typeof serve> | null = null;
  if (config.httpsPort)
    try {
      const tls = storeCertificate(config.tlsDir, lanAddresses());
      secure = serve(
        {
          fetch: app.fetch,
          port: config.httpsPort,
          hostname: config.host,
          createServer: createHttpsServer,
          serverOptions: tls,
        },
        () => {
          httpsPort = config.httpsPort;
          for (const ip of lanAddresses())
            log(`  phones (camera barcode scanning): https://${ip}:${config.httpsPort}`);
        },
      );
      secure.on('error', (e: NodeJS.ErrnoException) => {
        secure = null;
        log(
          `HTTPS port ${config.httpsPort} not available (${e.code ?? e.message}); phones scan by photo instead`,
        );
      });
    } catch (e) {
      log('HTTPS not started', e);
    }
  server.on('error', async (e: NodeJS.ErrnoException) => {
    log(
      e.code === 'EADDRINUSE' ? `port ${config.port} is already in use (set PORT in .env)` : 'server error',
      e,
    );
    await database.close();
    process.exit(1);
  });

  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log(`${signal}: shutting down`);
    maintenance.stop();
    clearInterval(taxTimer);
    clearInterval(clubTimer);
    onlineSync.stop();
    const force = setTimeout(() => process.exit(1), 10_000);
    secure?.close();
    await new Promise<void>((done) => server.close(() => done()));
    await database.close();
    clearTimeout(force);
    process.exit(0);
  };
  process.once('SIGINT', () => void stop('SIGINT'));
  process.once('SIGTERM', () => void stop('SIGTERM'));
  // Run by the desktop app: it holds our stdin open and closes it to stop us (Windows has no SIGTERM),
  // and if the app itself dies, its end of the pipe closes and the database is still shut down cleanly.
  if (process.env.STOP_ON_STDIN_CLOSE === '1') {
    process.stdin.on('end', () => void stop('desktop app closed'));
    process.stdin.on('error', () => void stop('desktop app closed'));
    process.stdin.resume();
  }
}

main().catch((e) => {
  if (e instanceof ConfigError || e instanceof DatabaseInUseError) console.error(e.message);
  else console.error('failed to start', e);
  process.exit(1);
});
