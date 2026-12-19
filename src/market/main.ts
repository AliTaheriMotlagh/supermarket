/**
 * The marketplace server (`npm run market`). One per marketplace, on a host with a public address;
 * stores' servers connect to it (docs/adr/0012). Configuration is read from the environment:
 *
 *   MARKET_URL              public address, e.g. https://bazar.example.ir (links, sitemap, payments)
 *   MARKET_NAME             the name customers see (default «بازارچه»)
 *   MARKET_ADMIN_PASSWORD   the operator's password for /admin (no operator pages without it)
 *   MARKET_PORT, MARKET_HOST  where to listen (default 3400 on all interfaces)
 *   MARKET_DATABASE_URL     PostgreSQL; or MARKET_DATA_DIR for the embedded database (default data/market)
 *   KAVENEGAR_API_KEY, KAVENEGAR_TEMPLATE  login codes by SMS (without them codes are printed here)
 *   MARKET_DEMO_LOGIN      phone:code, one number with a fixed login code for demos
 *   MARKET_TRUST_PROXY=true behind nginx or another proxy: visitors' addresses from X-Forwarded-For
 *   MARKET_DEMO=true        fill an empty marketplace with demo shops (training, screenshots)
 */
import { mkdirSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { normalizeMobile } from '#iran/validators.ts';
import { createMarketApp } from './app.ts';
import { openMarketDatabase } from './db/client.ts';
import { seedMarketDemo } from './demo.ts';
import { consoleSms, kavenegarSms } from './lib/sms.ts';
import { createMarket } from './market.ts';

const log = (message: string, error?: unknown) => {
  const line = `${new Date().toISOString()} ${message}`;
  if (error) console.error(line, error);
  else console.log(line);
};

async function main() {
  const env = process.env;
  const port = Number(env.MARKET_PORT ?? 3400);
  const base = (env.MARKET_URL ?? `http://localhost:${port}`).replace(/\/$/, '');
  const dataDir = env.MARKET_DATA_DIR ?? 'data/market';
  if (!env.MARKET_DATABASE_URL) mkdirSync(dataDir, { recursive: true });
  const database = await openMarketDatabase(
    env.MARKET_DATABASE_URL ? { url: env.MARKET_DATABASE_URL } : { dataDir },
  );
  const sms =
    env.KAVENEGAR_API_KEY && env.KAVENEGAR_TEMPLATE
      ? kavenegarSms({ apiKey: env.KAVENEGAR_API_KEY, template: env.KAVENEGAR_TEMPLATE })
      : consoleSms((line) => log(line));
  if (!env.KAVENEGAR_API_KEY)
    log('SMS: not configured, login codes are printed here (set KAVENEGAR_API_KEY)');
  if (!env.MARKET_ADMIN_PASSWORD) log('operator pages are off: set MARKET_ADMIN_PASSWORD to register stores');
  const [demoPhone, demoCode] = (env.MARKET_DEMO_LOGIN ?? '').split(':').map((v) => v.trim());
  const demoLogin =
    demoPhone && demoCode ? { phone: normalizeMobile(demoPhone) ?? '', code: demoCode } : null;
  if (demoLogin?.phone) log('demo login: one phone number has a fixed login code (MARKET_DEMO_LOGIN)');
  const market = createMarket({
    db: database.db,
    sms,
    demoLogin: demoLogin?.phone ? demoLogin : null,
    base,
    name: env.MARKET_NAME ?? 'بازارچه',
    operatorPassword: env.MARKET_ADMIN_PASSWORD ?? '',
  });
  await market.ensureDemoCustomer();
  if (env.MARKET_DEMO === 'true') {
    await seedMarketDemo(market);
    log('demo stores loaded (MARKET_DEMO=true); login codes are printed here');
  }
  const app = createMarketApp(market, { log, trustProxy: env.MARKET_TRUST_PROXY === 'true' });
  const purge = setInterval(() => market.purge().catch((e) => log('purge failed', e)), 6 * 3600_000);
  purge.unref();
  const server = serve({ fetch: app.fetch, port, hostname: env.MARKET_HOST ?? '0.0.0.0' }, () =>
    log(`marketplace ready on ${base} (port ${port})`),
  );
  const stop = async () => {
    clearInterval(purge);
    await new Promise<void>((done) => server.close(() => done()));
    await database.close();
    process.exit(0);
  };
  process.once('SIGINT', () => void stop());
  process.once('SIGTERM', () => void stop());
}

main().catch((e) => {
  console.error('marketplace failed to start', e);
  process.exit(1);
});
