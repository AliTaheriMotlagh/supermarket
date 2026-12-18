// The event log reads as sentences, filters by record, action, person and day, and opens one
// record's whole history from any of its entries.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditEntry } from '#contracts/auth.ts';
import { FeedbackProvider } from '#ui/index.ts';
import { AuditPage, recordLink, sentence } from './audit.tsx';

const entry = (e: Partial<AuditEntry>): AuditEntry => ({
  id: 1,
  at: '2026-12-18T08:00:00Z',
  userId: 2,
  userName: 'مریم',
  action: 'create',
  entity: 'invoice',
  entityId: '12',
  data: { number: 12, total: 1_500_000 },
  ...e,
});

const server = vi.hoisted(() => ({ queries: [] as Record<string, unknown>[] }));

vi.mock('../lib/api.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/api.ts')>()),
  api: {
    get: async (path: string, query?: Record<string, unknown>) => {
      if (path === '/audit/users') return [{ id: 2, name: 'مریم' }];
      if (path === '/audit') {
        server.queries.push(query ?? {});
        return {
          rows: [entry({}), entry({ id: 2, action: 'login', entity: 'user', entityId: '2', data: null })],
          total: 2,
          page: 1,
          pageSize: 50,
        };
      }
      throw new Error(`unexpected GET ${path}`);
    },
  },
}));

beforeEach(() => {
  server.queries = [];
});
afterEach(cleanup);

function open() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <FeedbackProvider>
        <MemoryRouter>
          <AuditPage />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

const last = () => server.queries.at(-1) ?? {};

describe('event log', () => {
  it('says each entry as a sentence, and knows where its record lives', () => {
    expect(sentence(entry({}))).toBe('مریم فاکتور فروش شماره ۱۲ را ثبت کرد');
    expect(sentence(entry({ action: 'login', entity: 'user', data: null }))).toBe('مریم وارد برنامه شد');
    expect(
      sentence(entry({ userName: null, action: 'update', entity: 'party', data: { name: 'رضا' } })),
    ).toBe('برنامه شخص «رضا» را ویرایش کرد');
    expect(recordLink(entry({}))).toBe('/sales/12');
    expect(recordLink(entry({ action: 'delete' }))).toBeNull();
  });

  it('filters by action and person, and opens a record history', async () => {
    open();
    await screen.findByText('فاکتور فروش شماره ۱۲');
    await userEvent.click(screen.getByRole('combobox', { name: 'عمل' }));
    await userEvent.click(await screen.findByRole('option', { name: 'ایجاد' }));
    await waitFor(() => expect(last()).toMatchObject({ action: 'create' }));
    await userEvent.click(screen.getByRole('combobox', { name: 'کاربر' }));
    await userEvent.click(await screen.findByRole('option', { name: 'مریم' }));
    await waitFor(() => expect(last()).toMatchObject({ action: 'create', userId: '2' }));

    await userEvent.click(screen.getByText('فاکتور فروش شماره ۱۲'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('آنچه ثبت شد')).toBeTruthy();
    expect(
      within(dialog)
        .getByRole('link', { name: /باز کردن فاکتور فروش/ })
        .getAttribute('href'),
    ).toBe('/sales/12');
    await userEvent.click(within(dialog).getByRole('button', { name: 'همه رویدادهای این رکورد' }));
    await waitFor(() =>
      expect(last()).toMatchObject({ entity: 'invoice', entityId: '12', action: '', userId: '' }),
    );
    expect(screen.getByText(/سابقه فاکتور فروش/)).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'پاک کردن فیلترها' }));
    await waitFor(() => expect(last()).toMatchObject({ entity: '', entityId: '' }));
  });
});
