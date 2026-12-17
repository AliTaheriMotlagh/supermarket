// Bank reconciliation as the accountant does it with the statement in hand: enter its balance, tick
// the lines it shows until the difference is zero, save; and take back the latest one.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BankReconciliation, BankReconciliationState } from '#contracts/treasury.ts';
import { todayIso } from '#iran/jalali.ts';
import { FeedbackProvider } from '#ui/index.ts';
import { BankReconciliationPage, reconcileFigures } from './reconcile.tsx';

const state: BankReconciliationState = {
  bankAccountId: 7,
  bankAccountName: 'ملت جاری',
  date: todayIso(),
  bookBalance: 125_000_000,
  clearedBalance: 100_000_000,
  open: [
    {
      id: 11,
      date: '2026-12-01',
      voucherId: 3,
      voucherNumber: 30,
      description: 'دریافت از مشتری الف',
      amount: 40_000_000,
    },
    {
      id: 12,
      date: '2026-12-05',
      voucherId: 4,
      voucherNumber: 31,
      description: 'پرداخت اجاره',
      amount: -15_000_000,
    },
  ],
  last: { id: 2, statementDate: '2026-11-21', statementBalance: 100_000_000 },
};

const history: BankReconciliation[] = [
  {
    id: 2,
    bankAccountId: 7,
    bankAccountName: 'ملت جاری',
    statementDate: '2026-11-21',
    statementBalance: 100_000_000,
    lineCount: 5,
    note: null,
    createdByName: 'مدیر',
    createdAt: '2026-11-22T08:00:00Z',
  },
  {
    id: 1,
    bankAccountId: 7,
    bankAccountName: 'ملت جاری',
    statementDate: '2026-10-22',
    statementBalance: 80_000_000,
    lineCount: 3,
    note: null,
    createdByName: 'مدیر',
    createdAt: '2026-10-23T08:00:00Z',
  },
];

const server = vi.hoisted(() => ({ writes: [] as { method: string; path: string; body: unknown }[] }));

vi.mock('../lib/api.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/api.ts')>()),
  api: {
    get: async (path: string) => {
      switch (path) {
        case '/bank-accounts':
          return [{ id: 7, name: 'ملت جاری', bankName: 'ملت', isActive: true }];
        case '/bank-reconciliation':
          return state;
        case '/bank-reconciliations':
          return history;
        default:
          throw new Error(`unexpected GET ${path}`);
      }
    },
    post: async (path: string, body?: unknown) => {
      server.writes.push({ method: 'POST', path, body });
      return { id: 3 };
    },
    del: async (path: string) => {
      server.writes.push({ method: 'DELETE', path, body: null });
      return { ok: true };
    },
  },
}));
vi.mock('../lib/session.tsx', () => ({ useSession: () => ({ can: () => true }) }));

beforeEach(() => {
  server.writes = [];
});
afterEach(cleanup);

function open(path = '/bank-reconciliation?bank=7') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={[path]}>
          <BankReconciliationPage />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

describe('bank reconciliation', () => {
  it('figures: the difference, and money in transit explaining the book balance', () => {
    const none = reconcileFigures(state, new Set(), 140_000_000);
    expect(none).toEqual({
      tickedSum: 0,
      agreed: 100_000_000,
      difference: 40_000_000,
      depositsInTransit: 40_000_000,
      paymentsInTransit: 15_000_000,
    });
    const deposit = reconcileFigures(state, new Set([11]), 140_000_000);
    expect(deposit.difference).toBe(0);
    // Book = statement + deposits in transit − payments in transit.
    expect(140_000_000 + deposit.depositsInTransit - deposit.paymentsInTransit).toBe(state.bookBalance);
    expect(reconcileFigures(state, new Set(), null).difference).toBeNull();
  });

  it('saves only when the ticked lines bring the difference to zero', async () => {
    open();
    await screen.findByText('دریافت از مشتری الف');
    await userEvent.type(screen.getByRole('textbox', { name: /مانده پایان صورت‌حساب/ }), '14000000');
    const save = screen.getByRole('button', { name: 'ثبت مغایرت‌گیری' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(screen.getByText('باید صفر شود')).toBeTruthy();
    await userEvent.click(screen.getByRole('checkbox', { name: /دریافت از مشتری الف/ }));
    expect(await screen.findByText('صورت‌حساب با دفتر می‌خواند')).toBeTruthy();
    await userEvent.click(save);
    await waitFor(() => expect(server.writes).toHaveLength(1));
    expect(server.writes[0]).toEqual({
      method: 'POST',
      path: '/bank-reconciliations',
      body: {
        bankAccountId: 7,
        statementDate: todayIso(),
        statementBalance: 140_000_000,
        lineIds: [11],
        note: null,
      },
    });
  });

  it('a click on the row ticks it; the search finds a line by its amount', async () => {
    open();
    await userEvent.type(await screen.findByRole('searchbox'), '۱۵۰۰۰۰۰');
    await waitFor(() => expect(screen.queryByText('دریافت از مشتری الف')).toBeNull());
    await userEvent.click(screen.getByText('پرداخت اجاره'));
    expect((screen.getByRole('checkbox', { name: /پرداخت اجاره/ }) as HTMLInputElement).checked).toBe(true);
  });

  it('takes back only the latest statement, after confirming', async () => {
    open();
    await screen.findByText('مغایرت‌گیری‌های قبلی');
    const undo = await screen.findAllByRole('button', { name: 'برگشت' });
    expect(undo).toHaveLength(1);
    await userEvent.click(undo[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'برگشت مغایرت‌گیری' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'برگشت' }));
    await waitFor(() =>
      expect(server.writes).toEqual([{ method: 'DELETE', path: '/bank-reconciliations/2', body: null }]),
    );
  });

  it('asks for a bank account first', async () => {
    open('/bank-reconciliation');
    expect(await screen.findByText('یک حساب بانکی انتخاب کنید')).toBeTruthy();
  });
});
