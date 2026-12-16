// Units, brands, categories, products, barcode lookup, price history, bulk repricing, labels.

import { Hono } from 'hono';
import { barcodeSvg } from '#barcode/svg.ts';
import { AppError } from '#platform/errors.ts';
import type { System } from '#system/index.ts';
import { actor, body, type Env, idParam, params, perm } from '../http.ts';

export function catalogRoutes({ catalog }: System) {
  const ok = { ok: true };
  return (
    new Hono<Env>()
      .get('/units', async (c) => c.json(await catalog.listUnits()))
      .post('/units', perm('catalog.write'), async (c) =>
        c.json(await catalog.createUnit(actor(c), await body(c)), 201),
      )
      .put('/units/:id', perm('catalog.write'), async (c) => {
        await catalog.updateUnit(actor(c), idParam(c), await body(c));
        return c.json(ok);
      })
      .get('/brands', async (c) => c.json(await catalog.listBrands()))
      .post('/brands', perm('catalog.write'), async (c) =>
        c.json(await catalog.createBrand(actor(c), await body(c)), 201),
      )
      .put('/brands/:id', perm('catalog.write'), async (c) => {
        await catalog.updateBrand(actor(c), idParam(c), await body(c));
        return c.json(ok);
      })
      .get('/categories', async (c) => c.json(await catalog.listCategories()))
      .post('/categories', perm('catalog.write'), async (c) =>
        c.json(await catalog.createCategory(actor(c), await body(c)), 201),
      )
      .put('/categories/:id', perm('catalog.write'), async (c) => {
        await catalog.updateCategory(actor(c), idParam(c), await body(c));
        return c.json(ok);
      })
      .get('/products', perm('catalog.read'), async (c) => c.json(await catalog.list(params(c))))
      .get('/products/lookup', perm('catalog.read'), async (c) =>
        c.json(await catalog.lookup(c.req.query('code') ?? '')),
      )
      .get('/products/:id', perm('catalog.read'), async (c) => c.json(await catalog.get(idParam(c))))
      .get('/products/:id/prices', perm('catalog.read'), async (c) =>
        c.json(await catalog.priceHistory(idParam(c))),
      )
      .post('/products', perm('catalog.write'), async (c) =>
        c.json(await catalog.create(actor(c), await body(c)), 201),
      )
      .put('/products/:id', perm('catalog.write'), async (c) => {
        await catalog.update(actor(c), idParam(c), await body(c));
        return c.json(ok);
      })
      .post('/products/bulk-price', perm('catalog.price'), async (c) =>
        c.json(await catalog.bulkPrice(actor(c), await body(c))),
      )
      // Printable ASCII only (Code 128 B), so a crafted path cannot smuggle markup into the SVG.
      .get('/barcode/:code', (c) => {
        const code = c.req.param('code').replace(/\.svg$/, '');
        if (!/^[\x20-\x7e]{1,48}$/.test(code)) throw new AppError('VALIDATION', 'بارکد نامعتبر است');
        const svg = barcodeSvg(code, { showText: c.req.query('text') !== '0' });
        return c.body(svg, 200, {
          'content-type': 'image/svg+xml',
          'cache-control': 'public, max-age=86400',
        });
      })
  );
}
