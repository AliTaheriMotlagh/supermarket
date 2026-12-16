// Store settings and maintenance (backup download).

import { Hono } from 'hono';
import type { Database } from '#db/client.ts';
import { todayIso } from '#iran/jalali.ts';
import { rule } from '#platform/errors.ts';
import type { System } from '#system/index.ts';
import { actor, body, type Env, perm } from '../http.ts';
import { lanAddresses } from '../network.ts';

export function systemRoutes(system: System, database?: Pick<Database, 'kind' | 'dump'>) {
  const { settings } = system;
  return (
    new Hono<Env>()
      .get('/settings', async (c) => c.json(await settings.get()))
      .put('/settings', perm('settings.manage'), async (c) =>
        c.json(await settings.update(actor(c), await body(c))),
      )
      // The dashboard's «شروع کار» checklist for a new store.
      .get('/system/setup', perm('reports.read'), async (c) => c.json(await system.setupProgress()))
      // Where registers and other PCs reach this server (shown in settings, and by the desktop app).
      .get('/system/addresses', async (c) => {
        const port = new URL(c.req.url).port || '80';
        return c.json({ urls: lanAddresses().map((ip) => `http://${ip}${port === '80' ? '' : `:${port}`}`) });
      })
      .get('/system/backup', perm('settings.manage'), async (c) => {
        if (!database?.dump) throw rule('پشتیبان‌گیری پایگاه‌داده PostgreSQL با ابزار pg_dump انجام می‌شود');
        const blob = await database.dump();
        return c.body(await blob.arrayBuffer(), 200, {
          'content-type': 'application/gzip',
          'content-disposition': `attachment; filename="backup-${todayIso()}.tar.gz"`,
        });
      })
  );
}
