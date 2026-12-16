// Warehouses, stock, kardex, stock documents and stocktakes.

import { Hono } from 'hono';
import type { System } from '#system/index.ts';
import { actor, body, type Env, idParam, params, perm } from '../http.ts';

export function inventoryRoutes({ inventory }: System) {
  return new Hono<Env>()
    .get('/warehouses', async (c) => c.json(await inventory.listWarehouses()))
    .post('/warehouses', perm('inventory.write'), async (c) =>
      c.json(await inventory.createWarehouse(actor(c), await body(c)), 201),
    )
    .put('/warehouses/:id', perm('inventory.write'), async (c) => {
      await inventory.updateWarehouse(actor(c), idParam(c), await body(c));
      return c.json({ ok: true });
    })
    .get('/stock', perm('inventory.read'), async (c) => c.json(await inventory.stock(params(c))))
    .get('/stock/kardex', perm('inventory.read'), async (c) => c.json(await inventory.kardex(params(c))))
    .get('/stock-docs', perm('inventory.read'), async (c) => c.json(await inventory.listDocs(params(c))))
    .get('/stock-docs/:id', perm('inventory.read'), async (c) => c.json(await inventory.getDoc(idParam(c))))
    .post('/stock-docs', perm('inventory.write'), async (c) =>
      c.json(await inventory.createDoc(actor(c), await body(c)), 201),
    )
    .post('/stocktakes', perm('inventory.write'), async (c) =>
      c.json(await inventory.startStocktake(actor(c), await body(c)), 201),
    )
    .get('/stocktakes/:id/sheet', perm('inventory.read'), async (c) => {
      const q = params(c);
      return c.json(
        await inventory.stocktakeSheet(idParam(c), {
          categoryId: q.categoryId ? Number(q.categoryId) : undefined,
          q: q.q,
        }),
      );
    })
    .post('/stocktakes/:id/counts', perm('inventory.write'), async (c) => {
      await inventory.countStocktake(actor(c), idParam(c), await body(c));
      return c.json({ ok: true });
    })
    .post('/stocktakes/:id/finish', perm('inventory.write'), async (c) =>
      c.json(await inventory.finishStocktake(actor(c), idParam(c))),
    )
    .delete('/stocktakes/:id', perm('inventory.write'), async (c) => {
      await inventory.cancelStocktake(actor(c), idParam(c));
      return c.json({ ok: true });
    });
}
