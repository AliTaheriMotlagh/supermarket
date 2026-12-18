// Field sales: orders, approval, commission.

import { Hono } from 'hono';
import { OrderInvoiceInput } from '#contracts/visitors.ts';
import type { System } from '#system/index.ts';
import { actor, body, type Env, idParam, params, perm } from '../http.ts';

export function visitorRoutes({ visitors }: System) {
  return new Hono<Env>()
    .get('/orders', perm('visitor.orders'), async (c) =>
      c.json(await visitors.listOrders(actor(c), params(c))),
    )
    .get('/orders/:id', perm('visitor.orders'), async (c) =>
      c.json(await visitors.getOrder(actor(c), idParam(c))),
    )
    .post('/orders', perm('visitor.orders'), async (c) =>
      c.json(await visitors.createOrder(actor(c), await body(c)), 201),
    )
    .post('/orders/:id/decision', perm('visitor.manage'), async (c) =>
      c.json(await visitors.decide(actor(c), idParam(c), await body(c))),
    )
    .post('/orders/:id/invoice', perm('visitor.manage'), async (c) => {
      const { warehouseId } = OrderInvoiceInput.parse(await body(c));
      return c.json(await visitors.invoice(actor(c), idParam(c), warehouseId));
    })
    .post('/orders/:id/cancel', perm('visitor.orders'), async (c) => {
      await visitors.cancel(actor(c), idParam(c));
      return c.json({ ok: true });
    })
    .get('/visitor/customers', perm('visitor.orders'), async (c) =>
      c.json(await visitors.myCustomers(actor(c), c.req.query('q') ?? '')),
    )
    .get('/commissions', perm('visitor.manage'), async (c) =>
      c.json(await visitors.commissionReport(params(c))),
    )
    .post('/commissions', perm('visitor.manage'), async (c) =>
      c.json(await visitors.postCommission(actor(c), await body(c)), 201),
    );
}
