// The accounts automatic vouchers use: an accountant points sales at another revenue account, sees
// the program's default beside it, saves only what changed, and can go back to the default.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account, PostingAccount } from '#contracts/accounting.ts';
import { FeedbackProvider } from '#ui/index.ts';
import { AccountsPage } from './accounting.tsx';

const account = (id: number, code: string, name: string, type: Account['type']): Account => ({
  id,
  code,
  name,
  level: 3,
  parentId: null,
  type,
  nature: 'credit',
  detailKind: null,
  detailRequired: false,
  isActive: true,
  isSystem: false,
});

const accounts = [
  account(1, '10101', 'صندوق', 'asset'),
  account(2, '60101', 'فروش کالا', 'revenue'),
  account(3, '60104', 'فروش خدمات', 'revenue'),
];

const server = vi.hoisted(() => ({
  writes: [] as { path: string; body: unknown }[],
  posting: [] as PostingAccount[],
}));

vi.mock('../lib/api.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/api.ts')>()),
  api: {
    get: async (path: string) => {
      switch (path) {
        case '/accounts':
          return accounts;
        case '/posting-accounts':
          return server.posting;
        default:
          throw new Error(`unexpected GET ${path}`);
      }
    },
    put: async (path: string, body: unknown) => {
      server.writes.push({ path, body });
      return server.posting;
    },
  },
}));
vi.mock('../lib/session.tsx', () => ({ useSession: () => ({ can: () => true }) }));

beforeEach(() => {
  server.writes = [];
  server.posting = [
    { role: 'cash', code: '10101', defaultCode: '10101', account: { id: 1, name: 'صندوق' } },
    { role: 'sales', code: '60101', defaultCode: '60101', account: { id: 2, name: 'فروش کالا' } },
  ];
});
afterEach(cleanup);

function open() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <FeedbackProvider>
        <MemoryRouter>
          <AccountsPage />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

describe('posting accounts', () => {
  it('points sales at another account and saves what changed', async () => {
    open();
    await userEvent.click(screen.getByRole('tab', { name: 'حساب‌های سندهای خودکار' }));
    const sales = await screen.findByRole('combobox', { name: 'فروش کالا' });
    expect(screen.queryByRole('button', { name: 'ذخیره' })).toBeNull();
    await userEvent.clear(sales);
    await userEvent.type(sales, 'خدمات');
    await userEvent.click(await screen.findByRole('option', { name: /فروش خدمات/ }));
    expect(await screen.findByText(/پیش‌فرض برنامه: ۶۰۱۰۱/)).toBeTruthy();
    expect(screen.getByText(/۱ حساب تغییر کرده است/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'ذخیره' }));
    await waitFor(() => expect(server.writes).toHaveLength(1));
    expect(server.writes[0]).toEqual({
      path: '/posting-accounts',
      body: { cash: '10101', sales: '60104' },
    });
  });

  it('shows a changed account with its default, and takes it back', async () => {
    server.posting[1] = {
      role: 'sales',
      code: '60104',
      defaultCode: '60101',
      account: { id: 3, name: 'فروش خدمات' },
    };
    open();
    await userEvent.click(screen.getByRole('tab', { name: 'حساب‌های سندهای خودکار' }));
    await userEvent.click(await screen.findByRole('button', { name: 'برگرداندن به پیش‌فرض' }));
    await userEvent.click(screen.getByRole('button', { name: 'ذخیره' }));
    await waitFor(() => expect(server.writes).toHaveLength(1));
    expect(server.writes[0]?.body).toEqual({ cash: '10101', sales: '60101' });
  });
});
