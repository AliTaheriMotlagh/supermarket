// Customers, suppliers and visitors, with balances and statements.

import { Hono } from 'hono';
import { PartyImportInput } from '#contracts/parties.ts';
import { forbidden } from '#platform/errors.ts';
import type { System } from '#system/index.ts';
import { actor, body, type Env, idParam, params, perm } from '../http.ts';

export function partyRoutes({ parties }: System) {
  return new Hono<Env>()
    .get('/parties', perm('parties.read'), async (c) => c.json(await parties.list(params(c))))
    .get('/parties/options', perm('parties.read'), async (c) => {
      const role = c.req.query('role');
      const r = role === 'supplier' || role === 'visitor' || role === 'all' ? role : 'customer';
      return c.json(await parties.options(r, c.req.query('q') ?? ''));
    })
    .get('/parties/:id', perm('parties.read'), async (c) => c.json(await parties.get(idParam(c))))
    .get('/parties/:id/statement', perm('parties.read'), async (c) =>
      c.json(await parties.statement(idParam(c), params(c))),
    )
    .get('/parties/:id/sides', perm('parties.read'), async (c) => c.json(await parties.sides(idParam(c))))
    .post('/parties/:id/offset', perm('accounting.write'), async (c) =>
      c.json(await parties.offset(actor(c), idParam(c))),
    )
    .post('/parties/import', perm('parties.write'), async (c) => {
      const who = actor(c);
      const input = PartyImportInput.parse(await body(c));
      // Opening balances post a voucher: that is the accountant's call.
      if (input.rows.some((r) => (r as { balance?: number } | null)?.balance))
        if (!who.permissions.has('accounting.write'))
          throw forbidden('ثبت مانده اول دوره اشخاص نیاز به دسترسی حسابداری دارد');
      return c.json(await parties.importParties(who, input));
    })
    .post('/parties', perm('parties.write'), async (c) =>
      c.json(await parties.create(actor(c), await body(c)), 201),
    )
    .put('/parties/:id', perm('parties.write'), async (c) => {
      await parties.update(actor(c), idParam(c), await body(c));
      return c.json({ ok: true });
    });
}
