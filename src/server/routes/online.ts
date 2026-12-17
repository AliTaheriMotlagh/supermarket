// فروشگاه اینترنتی: the connection to the marketplace, what is published there, and the orders it
// sends. Setting up needs online.manage; answering orders needs online.orders. A receipt is shared
// as a link (and by SMS) by whoever may see the sale.

import { Hono } from 'hono';
import type { System } from '#system/index.ts';
import { actor, body, type Env, idParam, params, perm } from '../http.ts';

const picture = (img: { mime: string; bytes: Uint8Array } | null) =>
  img
    ? new Response(img.bytes as Uint8Array<ArrayBuffer>, {
        headers: { 'content-type': img.mime, 'cache-control': 'private, no-cache' },
      })
    : new Response(null, { status: 404 });

export function onlineRoutes({ online }: System) {
  return (
    new Hono<Env>()
      .get('/online/status', perm('online.orders'), async (c) => c.json(await online.status()))
      .post('/online/connect', perm('online.manage'), async (c) =>
        c.json(await online.connect(actor(c), await body(c))),
      )
      .post('/online/disconnect', perm('online.manage'), async (c) => {
        await online.disconnect(actor(c));
        return c.json({ ok: true });
      })
      .put('/online/config', perm('online.manage'), async (c) =>
        c.json(await online.saveConfig(actor(c), await body(c))),
      )
      .post('/online/sync', perm('online.manage'), async (c) => {
        await online.push();
        await online.pull(0);
        return c.json(await online.status());
      })
      .get('/online/cover', perm('online.orders'), async () => picture(await online.cover()))
      .put('/online/cover', perm('online.manage'), async (c) => {
        await online.setCover(actor(c), new Uint8Array(await c.req.arrayBuffer()));
        return c.json({ ok: true });
      })
      .delete('/online/cover', perm('online.manage'), async (c) => {
        await online.setCover(actor(c), null);
        return c.json({ ok: true });
      })
      // Products: which are for sale online, with a description and a photo of their own.
      .get('/online/products', perm('online.manage'), async (c) => c.json(await online.products(params(c))))
      .post('/online/products/publish', perm('online.manage'), async (c) =>
        c.json(await online.publish(actor(c), await body(c))),
      )
      .put('/online/products/:id', perm('online.manage'), async (c) => {
        await online.setProduct(actor(c), idParam(c), await body(c));
        return c.json({ ok: true });
      })
      .get('/online/products/:id/photo', perm('online.manage'), async (c) =>
        picture(await online.photo(idParam(c))),
      )
      .put('/online/products/:id/photo', perm('online.manage'), async (c) => {
        await online.setPhoto(actor(c), idParam(c), new Uint8Array(await c.req.arrayBuffer()));
        return c.json({ ok: true });
      })
      .delete('/online/products/:id/photo', perm('online.manage'), async (c) => {
        await online.setPhoto(actor(c), idParam(c), null);
        return c.json({ ok: true });
      })
      // Orders.
      .get('/online/orders', perm('online.orders'), async (c) => c.json(await online.orders(params(c))))
      .get('/online/orders/:id', perm('online.orders'), async (c) =>
        c.json(await online.order(c.req.param('id'))),
      )
      .post('/online/orders/:id/decide', perm('online.orders'), async (c) =>
        c.json(await online.decide(actor(c), c.req.param('id'), await body(c))),
      )
      .post('/online/orders/:id/invoice', perm('online.orders'), async (c) => {
        const saleId = await online.invoice(actor(c), c.req.param('id'));
        return c.json({ saleId });
      })
      // A receipt as a link on the marketplace, and by SMS.
      .get('/sales/:id/share', perm('pos.sell'), async (c) => c.json(await online.sharedReceipt(idParam(c))))
      .post('/sales/:id/share', perm('pos.sell'), async (c) =>
        c.json(await online.shareReceipt(actor(c), { ...(await body(c)), saleId: idParam(c) })),
      )
  );
}
