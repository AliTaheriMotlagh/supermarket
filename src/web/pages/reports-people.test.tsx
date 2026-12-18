// The people report: each customer's and supplier's figures with the columns this user picks, and
// any report kept under the user's own name at the top of the reports page.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Preferences } from '#contracts/preferences.ts';
import type { PersonRow } from '#contracts/reports.ts';
import { FeedbackProvider } from '#ui/index.ts';
import { ReportsHubPage } from './reports.tsx';
import { PeopleReportPage } from './reports-finance.tsx';

const person = (p: Partial<PersonRow>): PersonRow => ({
  partyId: 1,
  name: 'رضا',
  mobile: '09120000000',
  isCustomer: true,
  isSupplier: false,
  sales: 5_000_000,
  profit: 1_000_000,
  receipts: 3,
  purchases: 0,
  bills: 0,
  received: 2_000_000,
  paid: 0,
  balance: 3_000_000,
  last: '2026-12-10',
  ...p,
});

const server = vi.hoisted(() => ({
  prefs: {} as Preferences,
  puts: [] as unknown[],
  people: [] as Record<string, unknown>[],
}));

vi.mock('../lib/api.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/api.ts')>()),
  api: {
    get: async (path: string, query?: Record<string, unknown>) => {
      if (path === '/auth/preferences') return server.prefs;
      if (path === '/settings') return { store: { name: 'فروشگاه' } };
      if (path === '/reports/people') {
        server.people.push(query ?? {});
        return [
          person({}),
          person({
            partyId: 2,
            name: 'لبنیات کوثر',
            isCustomer: false,
            isSupplier: true,
            sales: 0,
            balance: -7_000_000,
          }),
        ];
      }
      throw new Error(`unexpected GET ${path}`);
    },
    put: async (_path: string, body: unknown) => {
      server.puts.push(body);
      return {};
    },
  },
}));
vi.mock('../lib/session.tsx', () => ({ useSession: () => ({ can: () => true }) }));

beforeEach(() => {
  server.prefs = { reports: { saved: [], hidden: {} } };
  server.puts = [];
  server.people = [];
});
afterEach(cleanup);

function open(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/reports" element={<ReportsHubPage />} />
            <Route path="/reports/people" element={<PeopleReportPage />} />
          </Routes>
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

describe('people report', () => {
  it('shows each person and where their account stands, with the columns the user picks', async () => {
    open('/reports/people?role=customer&from=2026-11-22&to=2026-12-21');
    expect(await screen.findByText('بدهکار به ما')).toBeTruthy();
    expect(screen.getByText('طلبکار از ما')).toBeTruthy();
    expect(server.people.at(-1)).toMatchObject({ role: 'customer', active: '1', from: '2026-11-22' });
    expect(screen.getByRole('columnheader', { name: 'موبایل' })).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: /ستون‌ها/ }));
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByRole('checkbox', { name: 'شخص' }) as HTMLInputElement).disabled).toBe(true);
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'موبایل' }));
    await waitFor(() => expect(server.puts).toEqual([{ reports: { hidden: { people: ['mobile'] } } }]));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('columnheader', { name: 'موبایل' })).toBeNull());
  });

  it('keeps the report with its choices under the user’s name, shown first on the reports page', async () => {
    open('/reports/people?role=supplier');
    await userEvent.click(await screen.findByRole('button', { name: 'ذخیره گزارش' }));
    const dialog = await screen.findByRole('dialog');
    const name = within(dialog).getByRole('textbox', { name: 'نام گزارش' });
    expect((name as HTMLInputElement).value).toMatch(/^گزارش اشخاص، /);
    await userEvent.clear(name);
    await userEvent.type(name, 'تأمین‌کننده‌ها');
    await userEvent.click(within(dialog).getByRole('button', { name: 'ذخیره' }));
    await waitFor(() => expect(server.puts).toHaveLength(1));
    expect(server.puts[0]).toMatchObject({
      reports: { saved: [{ title: 'تأمین‌کننده‌ها', url: '/reports/people?role=supplier' }] },
    });
    expect(await screen.findByRole('button', { name: 'در گزارش‌های من' })).toBeTruthy();
  });

  it('lists the user’s reports on the reports page, each removable', async () => {
    server.prefs = {
      reports: {
        saved: [{ id: 'a', title: 'تأمین‌کننده‌ها', url: '/reports/people?role=supplier' }],
        hidden: {},
      },
    };
    open('/reports');
    const mine = await screen.findByRole('region', { name: 'گزارش‌های من' });
    expect(within(mine).getByRole('link', { name: 'تأمین‌کننده‌ها' }).getAttribute('href')).toBe(
      '/reports/people?role=supplier',
    );
    await userEvent.click(within(mine).getByRole('button', { name: /برداشتن/ }));
    await waitFor(() => expect(server.puts).toEqual([{ reports: { saved: [] } }]));
  });
});
