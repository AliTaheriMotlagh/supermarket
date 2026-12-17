/**
 * The HTTP application: JSON API under /api (session cookie auth, permission per route, Persian error
 * messages) and, in production, the built web app with SPA fallback. Routes are thin adapters over
 * the modules of `System`; all rules live in the modules.
 */
import { join } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { setCookie } from 'hono/cookie';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { Database } from '#db/client.ts';
import { toErrorResponse } from '#platform/errors.ts';
import type { System } from '#system/index.ts';
import { authenticate, body, type Env, SESSION_COOKIE } from './http.ts';
import { createLiveHub, eventsRoute, idempotency, publishWrites } from './live.ts';
import { payPages } from './pay-pages.ts';
import { accountingRoutes } from './routes/accounting.ts';
import { authRoutes } from './routes/auth.ts';
import { catalogRoutes } from './routes/catalog.ts';
import { clubRoutes } from './routes/club.ts';
import { inventoryRoutes } from './routes/inventory.ts';
import { moadianRoutes } from './routes/moadian.ts';
import { onlineRoutes } from './routes/online.ts';
import { partyRoutes } from './routes/parties.ts';
import { purchasingRoutes } from './routes/purchasing.ts';
import { reportRoutes } from './routes/reports.ts';
import { salesRoutes } from './routes/sales.ts';
import { systemRoutes } from './routes/system.ts';
import { treasuryRoutes } from './routes/treasury.ts';
import { visitorRoutes } from './routes/visitors.ts';

export type AppOptions = {
  /** Directory of the built web app (dist/web); omit to serve the API only. */
  webRoot?: string | null;
  /** The HTTPS port once it listens (phones open it for the camera), or null. */
  httpsPort?: () => number | null;
  /** Mark the session cookie Secure (behind HTTPS). */
  secureCookies?: boolean;
  database?: Pick<Database, 'kind' | 'dump'>;
  log?: (message: string, error?: unknown) => void;
};

export function createApp(system: System, opts: AppOptions = {}) {
  const log = opts.log ?? ((m, e) => console.error(m, e));
  const app = new Hono<Env>();

  app.use(
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        // WebAssembly (the camera's barcode reader) may compile; JavaScript eval stays forbidden.
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        // The register prints receipts through a hidden same-origin frame; other sites may not frame us.
        frameAncestors: ["'self'"],
      },
    }),
  );
  app.use('/api/*', compress(), csrf());

  const api = new Hono<Env>();
  // Public: the desktop app uses it to find the store server on the network and show the store's name.
  api.get('/health', async (c) => {
    const settings = await system.settings.get();
    return c.json({
      ok: true,
      app: 'supermarket',
      store: settings.store.name,
      // The login page of a demo store offers one-tap sign-in as each demo user.
      demo: settings.demo,
      db: opts.database?.kind ?? null,
      httpsPort: opts.httpsPort?.() ?? null,
    });
  });
  api.post('/auth/login', async (c) => {
    const session = await system.auth.login(await body(c), {
      ip: c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      userAgent: c.req.header('user-agent') ?? null,
    });
    setCookie(c, SESSION_COOKIE, session.token, {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      secure: opts.secureCookies ?? false,
      maxAge: session.maxAgeSec,
    });
    const me = await system.auth.resolve(session.token);
    return c.json(await system.auth.me(me!));
  });
  api.use('*', authenticate(system.auth));
  // Live updates for the other screens, and writes that are safe to resend (live.ts).
  const hub = createLiveHub();
  api.get('/events', eventsRoute(hub));
  // An order from the marketplace: «online-order» rings the shop's screens, «online-cancel» tells
  // them a customer cancelled one, «online» refreshes them.
  const ONLINE_TOPIC = {
    'new-order': 'online-order',
    cancelled: 'online-cancel',
    changed: 'online',
  } as const;
  system.online.subscribe((e) => hub.publish({ topic: ONLINE_TOPIC[e.kind], by: null }));
  api.use('*', publishWrites(hub));
  api.use('*', idempotency());
  api.use('*', async (c, next) => {
    await next();
    if (!c.res.headers.has('cache-control')) c.header('cache-control', 'no-store');
  });
  for (const routes of [
    authRoutes(system, { secureCookies: opts.secureCookies }),
    catalogRoutes(system),
    partyRoutes(system),
    inventoryRoutes(system),
    treasuryRoutes(system),
    salesRoutes(system),
    purchasingRoutes(system),
    visitorRoutes(system),
    accountingRoutes(system),
    reportRoutes(system),
    moadianRoutes(system),
    onlineRoutes(system),
    clubRoutes(system),
    systemRoutes(system, opts.database),
  ])
    api.route('/', routes);
  api.all('*', (c) => c.json({ error: { code: 'NOT_FOUND', message: 'مسیر درخواست‌شده وجود ندارد' } }, 404));
  app.route('/api', api);
  // Pages a customer's phone opens for a QR payment, without signing in.
  app.route('/', payPages(system));

  // The built web app; its assets are gzipped at build time (vite.config.ts), never per request.
  // Only the hashed files under /assets may be cached: every other file, the pages above all, is
  // asked for again each time, or after an update a cached page would load the previous version's
  // code, whose files are gone. A missing asset is a 404, never the page (a browser would refuse
  // HTML as a script, and the app recovers from a failed load by reloading the page).
  if (opts.webRoot) {
    const root = opts.webRoot;
    const fresh = (_p: string, c: { header: (k: string, v: string) => void }) =>
      c.header('cache-control', 'no-cache');
    app.use(
      '/assets/*',
      serveStatic({
        root,
        precompressed: true,
        onFound: (_p, c) => c.header('cache-control', 'public, max-age=31536000, immutable'),
      }),
    );
    app.all('/assets/*', (c) => c.text('Not Found', 404, { 'cache-control': 'no-store' }));
    app.use('/*', serveStatic({ root, precompressed: true, onFound: fresh }));
    app.get('*', serveStatic({ path: join(root, 'index.html'), precompressed: true, onFound: fresh }));
  }

  app.onError((e, c) => {
    if (e instanceof HTTPException) return e.getResponse();
    const { status, body: payload } = toErrorResponse(e);
    if (status >= 500) log(`${c.req.method} ${c.req.path} failed`, e);
    return c.json(payload, status as ContentfulStatusCode);
  });
  return app;
}

export type App = ReturnType<typeof createApp>;
