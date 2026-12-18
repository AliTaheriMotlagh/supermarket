// Cash boxes, bank accounts, receipts, payments, transfers and cheques.

import { Hono } from 'hono';
import { StatementQueryFY } from '#contracts/accounting.ts';
import type { System } from '#system/index.ts';
import { actor, body, type Env, idParam, params, perm } from '../http.ts';

export function treasuryRoutes({ treasury }: System) {
  const ok = { ok: true };
  return new Hono<Env>()
    .get('/cash-boxes', perm('treasury.read'), async (c) => c.json(await treasury.listCashBoxes()))
    .post('/cash-boxes', perm('treasury.write'), async (c) =>
      c.json(await treasury.createCashBox(actor(c), await body(c)), 201),
    )
    .put('/cash-boxes/:id', perm('treasury.write'), async (c) => {
      await treasury.updateCashBox(actor(c), idParam(c), await body(c));
      return c.json(ok);
    })
    .get('/cash-boxes/:id/book', perm('treasury.read'), async (c) =>
      c.json(await treasury.fundBook('cash', idParam(c), StatementQueryFY.parse(c.req.query()))),
    )
    .get('/bank-accounts', perm('treasury.read'), async (c) => c.json(await treasury.listBankAccounts()))
    .post('/bank-accounts', perm('treasury.write'), async (c) =>
      c.json(await treasury.createBankAccount(actor(c), await body(c)), 201),
    )
    .put('/bank-accounts/:id', perm('treasury.write'), async (c) => {
      await treasury.updateBankAccount(actor(c), idParam(c), await body(c));
      return c.json(ok);
    })
    .get('/bank-accounts/:id/book', perm('treasury.read'), async (c) =>
      c.json(await treasury.fundBook('bank', idParam(c), StatementQueryFY.parse(c.req.query()))),
    )
    .get('/treasury-docs', perm('treasury.read'), async (c) => c.json(await treasury.listDocs(params(c))))
    .get('/treasury-docs/:id', perm('treasury.read'), async (c) => c.json(await treasury.getDoc(idParam(c))))
    .post('/treasury-docs', perm('treasury.write'), async (c) =>
      c.json(await treasury.createDoc(actor(c), await body(c)), 201),
    )
    .post('/transfers', perm('treasury.write'), async (c) =>
      c.json(await treasury.transfer(actor(c), await body(c)), 201),
    )
    .post('/opening-balances', perm('treasury.write'), async (c) =>
      c.json(await treasury.openingBalances(actor(c), await body(c)), 201),
    )
    .get('/recurring-expenses', perm('treasury.read'), async (c) => c.json(await treasury.listRecurring()))
    .post('/recurring-expenses', perm('treasury.write'), async (c) =>
      c.json(await treasury.createRecurring(actor(c), await body(c)), 201),
    )
    .put('/recurring-expenses/:id', perm('treasury.write'), async (c) => {
      await treasury.updateRecurring(actor(c), idParam(c), await body(c));
      return c.json(ok);
    })
    .delete('/recurring-expenses/:id', perm('treasury.write'), async (c) => {
      await treasury.deleteRecurring(actor(c), idParam(c));
      return c.json(ok);
    })
    .post('/recurring-expenses/:id/record', perm('treasury.write'), async (c) =>
      c.json(await treasury.recordRecurring(actor(c), idParam(c), await body(c)), 201),
    )
    .post('/recurring-expenses/:id/skip', perm('treasury.write'), async (c) =>
      c.json(await treasury.skipRecurring(actor(c), idParam(c))),
    )
    .get('/bank-reconciliation', perm('treasury.read'), async (c) =>
      c.json(await treasury.reconciliationState(params(c))),
    )
    .get('/bank-reconciliations', perm('treasury.read'), async (c) =>
      c.json(await treasury.listReconciliations(params(c))),
    )
    .post('/bank-reconciliations', perm('treasury.write'), async (c) =>
      c.json(await treasury.reconcile(actor(c), await body(c)), 201),
    )
    .delete('/bank-reconciliations/:id', perm('treasury.write'), async (c) => {
      await treasury.undoReconciliation(actor(c), idParam(c));
      return c.json(ok);
    })
    .get('/cheques', perm('treasury.read'), async (c) => c.json(await treasury.listCheques(params(c))))
    .get('/cheques/:id/history', perm('treasury.read'), async (c) =>
      c.json(await treasury.chequeHistory(idParam(c))),
    )
    .post('/cheques/:id/action', perm('treasury.write'), async (c) =>
      c.json(await treasury.chequeAction(actor(c), idParam(c), await body(c))),
    );
}
