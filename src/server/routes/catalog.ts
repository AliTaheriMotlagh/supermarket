// Units, brands, categories, products, barcode lookup, price history, bulk repricing, labels.

import { Hono } from 'hono';
import { barcodeSvg } from '#barcode/svg.ts';
import { ProductImportInput } from '#contracts/catalog.ts';
import { AppError, forbidden } from '#platform/errors.ts';
import type { System } from '#system/index.ts';
import { actor, body, type Env, idParam, params, perm } from '../http.ts';

export function catalogRoutes({ catalog, inventory }: System) {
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
      // From a file: products, and with a warehouse their quantities as one opening-stock document.
      .post('/products/import', perm('catalog.write'), async (c) => {
        const who = actor(c);
        const input = ProductImportInput.parse(await body(c));
        if (input.warehouseId)
          if (!who.permissions.has('inventory.write'))
            throw forbidden('ثبت موجودی اول دوره نیاز به دسترسی انبار دارد');
        const result = await catalog.importProducts(who, input);
        let stockDocId: number | null = null;
        if (input.warehouseId && !input.dryRun && result.stock.length)
          stockDocId = (
            await inventory.createDoc(who, {
              kind: 'opening',
              warehouseId: input.warehouseId,
              note: 'موجودی اول دوره از فایل',
              lines: result.stock,
            })
          ).id;
        return c.json({ ...result, stockDocId });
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
