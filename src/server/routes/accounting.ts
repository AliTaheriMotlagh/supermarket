import { FiscalYearInput } from '#contracts/accounting.ts';
// Chart of accounts, detail accounts, vouchers, fiscal years and financial statements.

import { Hono } from 'hono';
import { LedgerQuery, StatementQueryFY, TrialBalanceQuery, VoucherQuery } from '#contracts/accounting.ts';
import type { System } from '#system/index.ts';
import { actor, body, type Env, idParam, perm } from '../http.ts';

export function accountingRoutes({ accounting }: System) {
  const ok = { ok: true };
  const read = perm('accounting.read');
  const write = perm('accounting.write');
  return new Hono<Env>()
    .get('/accounts', read, async (c) => c.json(await accounting.listAccounts()))
    .post('/accounts', write, async (c) =>
      c.json(await accounting.createAccount(actor(c), await body(c)), 201),
    )
    .put('/accounts/:id', write, async (c) => {
      await accounting.updateAccount(actor(c), idParam(c), await body(c));
      return c.json(ok);
    })
    .get('/posting-accounts', read, async (c) => c.json(await accounting.postingAccounts()))
    .put('/posting-accounts', write, async (c) =>
      c.json(await accounting.setPostingAccounts(actor(c), await body(c))),
    )
    .get('/details', read, async (c) => {
      const kind = c.req.query('kind') as 'party' | 'cash_box' | 'bank' | 'cost_center' | undefined;
      return c.json(await accounting.listDetails({ kind, q: c.req.query('q') }));
    })
    .post('/cost-centers', write, async (c) =>
      c.json(await accounting.createCostCenter(actor(c), await body(c)), 201),
    )
    .put('/details/:id', write, async (c) => {
      await accounting.updateDetail(actor(c), idParam(c), await body(c));
      return c.json(ok);
    })
    .get('/vouchers', read, async (c) =>
      c.json(await accounting.listVouchers(VoucherQuery.parse(c.req.query()))),
    )
    .get('/vouchers/:id', read, async (c) => c.json(await accounting.getVoucher(idParam(c))))
    .post('/vouchers', write, async (c) => {
      const post = c.req.query('post') === '1';
      return c.json(await accounting.createVoucher(actor(c), await body(c), { post }), 201);
    })
    .put('/vouchers/:id', write, async (c) => {
      await accounting.updateVoucher(actor(c), idParam(c), await body(c));
      return c.json(ok);
    })
    .post('/vouchers/:id/confirm', write, async (c) => {
      await accounting.confirmVoucher(actor(c), idParam(c));
      return c.json(ok);
    })
    .post('/vouchers/:id/reverse', write, async (c) =>
      c.json(await accounting.reverseVoucher(actor(c), idParam(c))),
    )
    .delete('/vouchers/:id', write, async (c) => {
      await accounting.deleteVoucher(actor(c), idParam(c));
      return c.json(ok);
    })
    .get('/fiscal-years', read, async (c) => c.json(await accounting.listFiscalYears()))
    .post('/fiscal-years', perm('accounting.close'), async (c) => {
      const { jalaliYear } = FiscalYearInput.parse(await body(c));
      return c.json(await accounting.ensureFiscalYear(jalaliYear), 201);
    })
    .post('/fiscal-years/:id/close', perm('accounting.close'), async (c) =>
      c.json(await accounting.closeFiscalYear(actor(c), idParam(c))),
    )
    .post('/fiscal-years/:id/renumber', perm('accounting.close'), async (c) => {
      await accounting.renumber(actor(c), idParam(c));
      return c.json(ok);
    })
    .get('/reports/trial-balance', read, async (c) =>
      c.json(await accounting.trialBalance(TrialBalanceQuery.parse(c.req.query()))),
    )
    .get('/reports/ledger', read, async (c) =>
      c.json(await accounting.ledger(LedgerQuery.parse(c.req.query()))),
    )
    .get('/reports/income-statement', read, async (c) =>
      c.json(await accounting.incomeStatement(StatementQueryFY.parse(c.req.query()))),
    )
    .get('/reports/balance-sheet', read, async (c) =>
      c.json(await accounting.balanceSheet(StatementQueryFY.parse(c.req.query()))),
    );
}
