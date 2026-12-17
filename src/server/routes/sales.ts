// Checkout: registers, shifts, POS catalog sync, receipts and returns; back-office invoices.

import { Hono } from 'hono';
import type { System } from '#system/index.ts';
import { actor, body, type Env, idParam, params, perm } from '../http.ts';
import { publicBase } from '../network.ts';

export function salesRoutes({ sales, quotes, catalog, settings, cardReader, gateway }: System) {
  return (
    new Hono<Env>()
      .get('/registers', async (c) => c.json(await sales.listRegisters()))
      .post('/registers', perm('settings.manage'), async (c) =>
        c.json(await sales.createRegister(actor(c), await body(c)), 201),
      )
      .put('/registers/:id', perm('settings.manage'), async (c) => {
        await sales.updateRegister(actor(c), idParam(c), await body(c));
        return c.json({ ok: true });
      })
      // POS terminals hold the catalog in memory and poll this with their version; 304 when unchanged.
      .get('/pos/catalog', perm('pos.sell'), async (c) => {
        const since = Number(c.req.query('since') ?? 0) || 0;
        const etag = `W/"catalog-${await catalog.version()}-${(await settings.get()).tax.vatRateBp}-${since}"`;
        if (c.req.header('if-none-match') === etag) return c.body(null, 304);
        c.header('etag', etag);
        c.header('cache-control', 'no-cache');
        return c.json(await catalog.posCatalog(since));
      })
      .get('/pos/shift', perm('pos.sell'), async (c) => c.json(await sales.myShift(actor(c))))
      .post('/pos/shifts', perm('pos.sell'), async (c) =>
        c.json(await sales.openShift(actor(c), await body(c)), 201),
      )
      .post('/pos/shifts/:id/close', perm('pos.sell'), async (c) =>
        c.json(await sales.closeShift(actor(c), idParam(c), await body(c))),
      )
      .post('/pos/sales', perm('pos.sell'), async (c) =>
        c.json(await sales.posSale(actor(c), await body(c)), 201),
      )
      .get('/pos/receipts/:number', perm('pos.return'), async (c) =>
        c.json(await sales.findReceipt(idParam(c, 'number'))),
      )
      .post('/pos/card-payments', perm('pos.sell'), async (c) =>
        c.json(await cardReader.pay(actor(c), await body(c))),
      )
      .get('/pos/card-payments', perm('pos.sell'), async (c) =>
        c.json(await cardReader.forShift(Number(c.req.query('shiftId')) || 0)),
      )
      // Payment by QR code: start, follow (verifies once paid), cancel; a shift's QR payments.
      .get('/pos/online-payments/ready', perm('pos.sell'), async (c) => c.json(await gateway.ready()))
      .post('/pos/online-payments', perm('pos.sell'), async (c) =>
        c.json(await gateway.start(actor(c), await body(c), publicBase(c.req.url))),
      )
      .get('/pos/online-payments', perm('pos.sell'), async (c) =>
        c.json(await gateway.forShift(Number(c.req.query('shiftId')) || 0)),
      )
      .get('/pos/online-payments/:id', perm('pos.sell'), async (c) =>
        c.json(await gateway.status(Number(c.req.param('id')) || 0, publicBase(c.req.url))),
      )
      .post('/pos/online-payments/:id/cancel', perm('pos.sell'), async (c) =>
        c.json(await gateway.cancel(Number(c.req.param('id')) || 0, publicBase(c.req.url))),
      )
      .get('/pos/card-reader/check', perm('pos.sell'), async (c) =>
        c.json(await cardReader.check(Number(c.req.query('registerId')) || 0)),
      )
      .post('/pos/returns', perm('pos.return'), async (c) =>
        c.json(await sales.posReturn(actor(c), await body(c)), 201),
      )
      .get('/shifts', perm('pos.shifts'), async (c) => c.json(await sales.listShifts(params(c))))
      .get('/shifts/:id', perm('pos.sell'), async (c) => c.json(await sales.shiftSummary(idParam(c))))
      .get('/quotes', perm('sales.read'), async (c) => c.json(await quotes.list(params(c))))
      .get('/quotes/:id', perm('sales.read'), async (c) => c.json(await quotes.get(idParam(c))))
      .post('/quotes', perm('sales.write'), async (c) =>
        c.json(await quotes.create(actor(c), await body(c)), 201),
      )
      .put('/quotes/:id', perm('sales.write'), async (c) =>
        c.json(await quotes.update(actor(c), idParam(c), await body(c))),
      )
      .post('/quotes/:id/invoice', perm('sales.write'), async (c) =>
        c.json(await quotes.invoice(actor(c), idParam(c), await body(c))),
      )
      .post('/quotes/:id/cancel', perm('sales.write'), async (c) =>
        c.json(await quotes.cancel(actor(c), idParam(c))),
      )
      .get('/sales', perm('sales.read'), async (c) => c.json(await sales.listSales(params(c))))
      // Cashiers reprint and take returns against receipts, so reading one needs only pos.sell.
      .get('/sales/:id', perm('pos.sell'), async (c) => c.json(await sales.getSale(idParam(c))))
      .post('/invoices', perm('sales.write'), async (c) =>
        c.json(await sales.createInvoice(actor(c), await body(c)), 201),
      )
      .post('/invoice-returns', perm('sales.write'), async (c) =>
        c.json(await sales.createInvoiceReturn(actor(c), await body(c)), 201),
      )
  );
}
