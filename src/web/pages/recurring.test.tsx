// Recurring expenses as the accountant uses them: what is due, paying it (this period's amount),
// skipping a period, and defining a new one.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecurringExpense } from '#contracts/treasury.ts';
import { todayIso } from '#iran/jalali.ts';
import { FeedbackProvider } from '#ui/index.ts';
import { RecurringExpensesPage } from './recurring.tsx';

const today = todayIso();

const rent: RecurringExpense = {
  id: 1,
  name: 'اجاره مغازه',
  accountId: 61,
  accountName: 'اجاره',
  amount: 300_000_000,
  method: 'bank',
  cashBoxId: null,
  bankAccountId: 7,
  fundName: 'ملت جاری',
  everyMonths: 1,
  nextDate: '2026-11-22',
  isActive: true,
  lastDocId: null,
  lastDocNumber: null,
  note: null,
  due: true,
};
const power: RecurringExpense = {
  ...rent,
  id: 2,
  name: 'قبض برق',
  amount: 20_000_000,
  everyMonths: 2,
  nextDate: '2027-01-21',
  lastDocId: 40,
  lastDocNumber: 12,
  due: false,
};

const server = vi.hoisted(() => ({
  writes: [] as { method: string; path: string; body: unknown }[],
  list: [] as unknown[],
}));

vi.mock('../lib/api.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/api.ts')>()),
  api: {
    get: async (path: string) => {
      switch (path) {
        case '/recurring-expenses':
          return server.list;
        case '/cash-boxes':
          return [{ id: 4, name: 'صندوق مرکزی', isActive: true }];
        case '/bank-accounts':
          return [{ id: 7, name: 'ملت جاری', bankName: 'ملت', isActive: true }];
        case '/accounts':
          return [{ id: 62, code: '80103', name: 'آب، برق، گاز و تلفن', level: 3, isActive: true }];
        default:
          throw new Error(`unexpected GET ${path}`);
      }
    },
    post: async (path: string, body?: unknown) => {
      server.writes.push({ method: 'POST', path, body });
      if (path.endsWith('/record')) return { docId: 41, number: 13, nextDate: '2026-12-22' };
      if (path.endsWith('/skip')) return { nextDate: '2026-12-22' };
      return { id: 3 };
    },
    put: async (path: string, body?: unknown) => {
      server.writes.push({ method: 'PUT', path, body });
      return { ok: true };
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
  server.list = [rent, power];
});
afterEach(cleanup);

function open() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <FeedbackProvider>
        <MemoryRouter>
          <RecurringExpensesPage />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

const rowOf = async (name: string) => (await screen.findByText(name)).closest('tr')!;

describe('recurring expenses', () => {
  it('shows what is due, and pays this period’s amount on the chosen day', async () => {
    open();
    expect(await screen.findByText('۱ هزینه سررسیده است')).toBeTruthy();
    const row = await rowOf('اجاره مغازه');
    expect(within(row).getByText('سررسیده')).toBeTruthy();
    expect(within(await rowOf('قبض برق')).getByRole('link', { name: 'پرداخت ۱۲' })).toBeTruthy();
    await userEvent.click(within(row).getByRole('button', { name: 'پرداخت' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('دوره آذر ۱۴۰۵ · از ملت جاری به حساب اجاره')).toBeTruthy();
    const amount = within(dialog).getByRole('textbox', { name: 'مبلغ این دوره' });
    await userEvent.clear(amount);
    await userEvent.type(amount, '31000000');
    await userEvent.click(within(dialog).getByRole('button', { name: 'ثبت پرداخت' }));
    await waitFor(() => expect(server.writes).toHaveLength(1));
    expect(server.writes[0]).toEqual({
      method: 'POST',
      path: '/recurring-expenses/1/record',
      body: { date: today, amount: 310_000_000 },
    });
  });

  it('skips a period only after confirming', async () => {
    open();
    await userEvent.click(within(await rowOf('اجاره مغازه')).getByRole('button', { name: 'پرداخت' }));
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'رد کردن این دوره' }),
    );
    const confirm = await screen.findByRole('dialog', { name: 'رد کردن این دوره' });
    await userEvent.click(within(confirm).getByRole('button', { name: 'رد کردن دوره' }));
    await waitFor(() =>
      expect(server.writes).toEqual([
        { method: 'POST', path: '/recurring-expenses/1/skip', body: undefined },
      ]),
    );
  });

  it('defines a new monthly bill paid from the bank', async () => {
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'هزینه تکراری جدید' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox', { name: /عنوان/ }), 'قبض تلفن');
    await userEvent.type(within(dialog).getByRole('combobox', { name: /حساب هزینه/ }), 'تلفن');
    await userEvent.click(await screen.findByRole('option', { name: /آب، برق، گاز و تلفن/ }));
    await userEvent.type(within(dialog).getByRole('textbox', { name: /مبلغ هر دوره/ }), '500000');
    await userEvent.click(within(dialog).getByRole('combobox', { name: /^حساب بانکی/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'ملت جاری' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'ذخیره' }));
    await waitFor(() => expect(server.writes).toHaveLength(1));
    expect(server.writes[0]).toEqual({
      method: 'POST',
      path: '/recurring-expenses',
      body: {
        name: 'قبض تلفن',
        accountId: 62,
        amount: 5_000_000,
        method: 'bank',
        cashBoxId: null,
        bankAccountId: 7,
        everyMonths: 1,
        nextDate: today,
        isActive: true,
        note: null,
      },
    });
  });

  it('invites to define the first one when there is none', async () => {
    server.list = [];
    open();
    expect(await screen.findByText('هنوز هزینه تکراری تعریف نشده')).toBeTruthy();
  });
});
