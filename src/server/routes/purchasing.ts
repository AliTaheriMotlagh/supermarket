// Supplier invoices and returns.

import { Hono } from 'hono';
import type { System } from '#system/index.ts';
import { actor, body, type Env, idParam, params, perm } from '../http.ts';

export function purchasingRoutes({ purchasing }: System) {
  return new Hono<Env>()
    .get('/purchases', perm('purchasing.read'), async (c) => c.json(await purchasing.list(params(c))))
    .get('/purchases/:id', perm('purchasing.read'), async (c) => c.json(await purchasing.get(idParam(c))))
    .post('/purchases', perm('purchasing.write'), async (c) =>
      c.json(await purchasing.create(actor(c), await body(c)), 201),
    );
}
