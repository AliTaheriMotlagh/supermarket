// سامانه مؤدیان: status, the electronic invoices and their fate, retry, and a configuration check.

import { Hono } from 'hono';
import type { System } from '#system/index.ts';
import { actor, type Env, idParam, params, perm } from '../http.ts';

export function moadianRoutes({ moadian }: System) {
  return new Hono<Env>()
    .get('/moadian/status', perm('accounting.read'), async (c) => c.json(await moadian.status()))
    .get('/moadian/invoices', perm('accounting.read'), async (c) => c.json(await moadian.list(params(c))))
    .post('/moadian/invoices/:id/retry', perm('accounting.write'), async (c) => {
      await moadian.retry(actor(c), idParam(c));
      return c.json({ ok: true });
    })
    .post('/moadian/sync', perm('accounting.write'), async (c) => c.json(await moadian.sync()))
    .post('/moadian/check', perm('settings.manage'), async (c) => c.json(await moadian.check()))
    .get('/sales/:id/tax', perm('pos.sell'), async (c) => c.json(await moadian.forSale(idParam(c))));
}
