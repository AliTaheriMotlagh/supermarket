// Dashboard and management reports.

import { Hono } from 'hono';
import type { System } from '#system/index.ts';
import { type Env, params, perm } from '../http.ts';

export function reportRoutes({ reports }: System) {
  const read = perm('reports.read');
  return new Hono<Env>()
    .get('/dashboard', read, async (c) => c.json(await reports.dashboard()))
    .get('/reports/products', read, async (c) => c.json(await reports.productSales(params(c))))
    .get('/reports/by-day', read, async (c) => c.json(await reports.salesByDay(params(c))))
    .get('/reports/by-category', read, async (c) => c.json(await reports.salesByCategory(params(c))))
    .get('/reports/by-cashier', read, async (c) => c.json(await reports.salesByCashier(params(c))))
    .get('/reports/by-hour', read, async (c) => c.json(await reports.salesByHour(params(c))))
    .get('/reports/valuation', read, async (c) => {
      const w = Number(c.req.query('warehouseId'));
      return c.json(await reports.valuation(Number.isSafeInteger(w) && w > 0 ? w : undefined));
    })
    .get('/reports/vat', read, async (c) => c.json(await reports.vatSummary(params(c))));
}
