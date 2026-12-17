// The device check as the person setting up a register uses it: each test button and what it does.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '#contracts/settings.ts';
import { FeedbackProvider } from '#ui/index.ts';
import { LABEL_JOB } from '../lib/labels.ts';
import { DevicesPage } from './devices.tsx';

const calls = vi.hoisted(() => ({
  get: [] as { path: string; query: unknown }[],
  printed: [] as string[],
  display: [] as unknown[],
  opened: 0,
  probe: { ok: true, message: 'رابط کارتخوان پاسخ داد' },
}));

vi.mock('../lib/api.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/api.ts')>()),
  api: {
    get: async (path: string, query?: Record<string, unknown>) => {
      calls.get.push({ path, query });
      switch (path) {
        case '/settings':
          return DEFAULT_SETTINGS;
        case '/registers':
          return [
            { id: 1, name: 'صندوق ۱', isActive: true },
            { id: 2, name: 'صندوق ۲', isActive: true },
          ];
        case '/products/lookup':
          return query?.code === '6260000000017' ? { product: { name: 'شیر کم‌چرب' }, unitId: 1 } : null;
        case '/pos/card-reader/check':
          return calls.probe;
        default:
          throw new Error(`unexpected GET ${path}`);
      }
    },
  },
}));
vi.mock('../lib/desktop.ts', () => ({
  printDocument: (path: string) => calls.printed.push(path),
  isDesktop: () => false,
  desktop: async () => {},
}));
vi.mock('../lib/customer-display.ts', () => ({
  openCustomerDisplay: async () => {
    calls.opened++;
    return true;
  },
  sendDisplay: (s: unknown) => calls.display.push(s),
}));
vi.mock('../lib/session.tsx', () => ({ useSession: () => ({ can: () => true }) }));

beforeEach(() => {
  calls.get = [];
  calls.printed = [];
  calls.display = [];
  calls.opened = 0;
  localStorage.clear();
});
afterEach(cleanup);

function open() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <FeedbackProvider>
        <MemoryRouter>
          <DevicesPage />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

const scan = async (code: string) => {
  const box = screen.getByLabelText('بارکد');
  await userEvent.type(box, `${code}{Enter}`);
};

describe('the device check', () => {
  it('prints a test receipt, A4 page and label', async () => {
    open();
    await userEvent.click(screen.getByRole('button', { name: 'رسید آزمایشی' }));
    await userEvent.click(screen.getByRole('button', { name: 'برگه A4 آزمایشی' }));
    await userEvent.click(screen.getByRole('button', { name: 'برچسب آزمایشی' }));
    expect(calls.printed).toEqual(['/print/test/receipt', '/print/test/a4', '/print/labels']);
    const job = JSON.parse(localStorage.getItem(LABEL_JOB)!);
    expect(job.items[0]).toMatchObject({ barcode: 'TEST-1234', copies: 1 });
  });

  it('reads the scanner: the test page code, a product, an unknown code, a Persian layout', async () => {
    open();
    await scan('TEST-1234');
    expect(await screen.findByText('بارکد برگه آزمایشی درست خوانده شد')).toBeTruthy();
    await scan('6260000000017');
    expect(await screen.findByText('خوانده شد: شیر کم‌چرب')).toBeTruthy();
    await scan('123456');
    expect(await screen.findByText(/کالایی با این بارکد تعریف نشده/)).toBeTruthy();
    await scan('شسی');
    expect(await screen.findByText(/صفحه‌کلید انگلیسی/)).toBeTruthy();
    expect((screen.getByLabelText('بارکد') as HTMLInputElement).value).toBe('');
  });

  it('checks the chosen register’s card reader', async () => {
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'آزمایش اتصال' }));
    expect(await screen.findByText('رابط کارتخوان پاسخ داد')).toBeTruthy();
    expect(calls.get.find((g) => g.path === '/pos/card-reader/check')?.query).toEqual({ registerId: 1 });
    calls.probe = { ok: false, message: 'ارتباط با رابط کارتخوان برقرار نشد' };
    await userEvent.click(screen.getByRole('combobox', { name: 'صندوق فروش' }));
    await userEvent.click(await screen.findByRole('option', { name: 'صندوق ۲' }));
    await userEvent.click(screen.getByRole('button', { name: 'آزمایش اتصال' }));
    expect(await screen.findByText('ارتباط با رابط کارتخوان برقرار نشد')).toBeTruthy();
    expect(calls.get.filter((g) => g.path === '/pos/card-reader/check').at(-1)?.query).toEqual({
      registerId: 2,
    });
  });

  it('opens the customer display and sends it a test card', async () => {
    open();
    await userEvent.click(screen.getByRole('button', { name: 'باز کردن نمایشگر' }));
    expect(calls.opened).toBe(1);
    await userEvent.click(screen.getByRole('button', { name: 'پیام آزمایشی' }));
    expect(calls.display).toEqual([{ kind: 'test', at: expect.any(Number) }]);
  });
});
