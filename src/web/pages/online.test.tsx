// The online shop as the shop uses it: connecting, the order board, answering an order (accept with a
// time, reject with a reason), and handing a receipt to its buyer as a link.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OnlineOrder, OnlineStatus } from '#contracts/online.ts';
import { FeedbackProvider } from '#ui/index.ts';
import { ShareReceiptButton } from '../components/share-receipt.tsx';
import { OnlineOrdersPage } from './online.tsx';

const config: OnlineStatus['config'] = {
  tagline: '',
  about: '',
  phone: '',
  city: 'تهران',
  address: '',
  open: true,
  hours: [],
  areas: [{ name: 'آزادی', fee: 150_000, minutes: 25 }],
  minOrder: 0,
  freeDeliveryFrom: null,
  payOnline: false,
  payOnDelivery: true,
  warehouseId: null,
  cashBoxId: null,
  reserve: 0,
  coupons: [],
};
const connected: OnlineStatus = {
  connected: true,
  marketUrl: 'https://bazar.test',
  storeUrl: 'https://bazar.test/s/shop',
  lastSyncAt: '2026-12-17T08:00:00.000Z',
  lastError: null,
  published: 12,
  waiting: 1,
  missing: [],
  config,
  hasCover: false,
};
const order = (over: Partial<OnlineOrder> = {}): OnlineOrder => ({
  id: 'ord_1',
  number: '1043',
  status: 'new',
  placedAt: new Date(Date.now() - 3 * 60_000).toISOString(),
  updatedAt: new Date().toISOString(),
  minutes: null,
  reason: null,
  customer: { name: 'مریم احمدی', phone: '09121112233' },
  address: { area: 'آزادی', line: 'کوچه بهار', plaque: '12', unit: '', note: '' },
  items: [{ ref: '1', name: 'شیر کم‌چرب', unit: 'عدد', qty: 2000, price: 450_000, total: 900_000 }],
  subtotal: 900_000,
  discount: 0,
  coupon: null,
  deliveryFee: 150_000,
  total: 1_050_000,
  payment: { method: 'on_delivery', paid: false, refId: null, cardPan: null },
  note: 'زنگ دوم',
  receivedAt: new Date().toISOString(),
  saleId: null,
  saleNumber: null,
  ...over,
});

const server = vi.hoisted(() => ({
  status: null as unknown,
  orders: [] as unknown[],
  shared: null as unknown,
  writes: [] as { path: string; body: unknown }[],
}));

vi.mock('../lib/api.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/api.ts')>()),
  api: {
    get: async (path: string, query?: { status?: string }) => {
      if (path === '/online/status') return server.status;
      if (path === '/online/orders')
        return {
          rows: query?.status === 'done' ? [] : server.orders,
          total: server.orders.length,
          page: 1,
          pageSize: 50,
        };
      if (path === '/settings') return { features: { online: true }, store: { name: 'فروشگاه' } };
      if (path.endsWith('/share')) return server.shared;
      throw new Error(`unexpected GET ${path}`);
    },
    post: async (path: string, body?: unknown) => {
      server.writes.push({ path, body });
      if (path.endsWith('/decide')) {
        const u = body as { status: OnlineOrder['status']; minutes?: number; reason?: string };
        return order({ status: u.status, minutes: u.minutes ?? null, reason: u.reason ?? null });
      }
      if (path.endsWith('/share'))
        return {
          url: 'https://bazar.test/r/AbCdEfGhIjKlMnOpQrStUvWx',
          sentTo: (body as { mobile?: string }).mobile ? '09121112233' : null,
          sentAt: null,
          smsError: null,
        };
      if (path === '/online/connect') return connected;
      return { ok: true };
    },
    put: async (path: string, body?: unknown) => {
      server.writes.push({ path, body });
      return server.status;
    },
  },
}));
vi.mock('../lib/session.tsx', () => ({ useSession: () => ({ can: () => true }) }));

beforeEach(() => {
  server.status = connected;
  server.orders = [order()];
  server.shared = null;
  server.writes = [];
});
afterEach(cleanup);

async function choose(within: HTMLElement, label: string, option: string) {
  const { getByRole } = await import('@testing-library/react').then((t) => t.within(within));
  await userEvent.click(getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

function show(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <FeedbackProvider>
        <MemoryRouter>{ui}</MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

describe('online orders', () => {
  it('connects a shop that is not yet on the marketplace', async () => {
    server.status = { ...connected, connected: false, storeUrl: null };
    show(<OnlineOrdersPage />);
    await userEvent.type(await screen.findByLabelText('نشانی بازار'), 'https://bazar.test');
    await userEvent.type(screen.getByLabelText('کد اتصال'), '1234567890');
    await userEvent.click(screen.getByRole('button', { name: 'اتصال' }));
    await waitFor(() =>
      expect(server.writes).toEqual([
        { path: '/online/connect', body: { url: 'https://bazar.test', code: '1234567890' } },
      ]),
    );
  });

  it('shows a new order and accepts it with the area’s time, which can be changed', async () => {
    show(<OnlineOrdersPage />);
    const fresh = await screen.findByRole('region', { name: 'تازه' });
    await userEvent.click(await within(fresh).findByRole('button', { name: /سفارش ۱۰۴۳/ }));
    const dialog = await screen.findByRole('dialog', { name: 'سفارش ۱۰۴۳' });
    expect(within(dialog).getByText('یادداشت مشتری: زنگ دوم')).toBeTruthy();
    expect(within(dialog).getByRole('link', { name: '09121112233' }).getAttribute('href')).toBe(
      'tel:09121112233',
    );
    await choose(dialog, 'تا رسیدن به مشتری', '۴۵ دقیقه');
    await userEvent.click(within(dialog).getByRole('button', { name: 'پذیرش، ۴۵ دقیقه' }));
    await waitFor(() =>
      expect(server.writes).toEqual([
        { path: '/online/orders/ord_1/decide', body: { status: 'accepted', minutes: 45 } },
      ]),
    );
  });

  it('rejects only with a reason the customer will read', async () => {
    show(<OnlineOrdersPage />);
    await userEvent.click(await screen.findByRole('button', { name: /سفارش ۱۰۴۳/ }));
    const dialog = await screen.findByRole('dialog', { name: 'سفارش ۱۰۴۳' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'رد سفارش' }));
    await choose(dialog, 'دلیل رد', 'دلیل دیگر…');
    const confirm = within(dialog).getAllByRole('button', { name: 'رد سفارش' }).at(-1)!;
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(within(dialog).getByLabelText('دلیل'), 'پیک نداریم');
    await userEvent.click(confirm);
    await waitFor(() =>
      expect(server.writes).toEqual([
        { path: '/online/orders/ord_1/decide', body: { status: 'rejected', reason: 'پیک نداریم' } },
      ]),
    );
  });

  it('says what is missing and when the marketplace cannot be reached', async () => {
    server.status = {
      ...connected,
      missing: ['کالاهایی را که آنلاین می‌فروشید انتخاب کنید'],
      lastError: 'بازار در دسترس نیست',
    };
    show(<OnlineOrdersPage />);
    expect(await screen.findByText('کالاهایی را که آنلاین می‌فروشید انتخاب کنید')).toBeTruthy();
    expect(screen.getByText('ارتباط با بازار برقرار نیست')).toBeTruthy();
  });
});

describe('فاکتور آنلاین', () => {
  it('texts the link to the buyer and shows it as a QR code', async () => {
    show(<ShareReceiptButton saleId={7} />);
    await userEvent.click(await screen.findByRole('button', { name: 'فاکتور آنلاین' }));
    const dialog = await screen.findByRole('dialog', { name: 'فاکتور آنلاین' });
    await userEvent.type(within(dialog).getByLabelText('موبایل خریدار'), '09121112233');
    await userEvent.click(within(dialog).getByRole('button', { name: 'فرستادن پیامک' }));
    await waitFor(() =>
      expect(server.writes).toEqual([{ path: '/sales/7/share', body: { mobile: '09121112233' } }]),
    );
    expect(
      await within(dialog).findByRole('img', { name: 'لینک فاکتور برای اسکن با گوشی خریدار' }),
    ).toBeTruthy();
    expect(within(dialog).getByText('https://bazar.test/r/AbCdEfGhIjKlMnOpQrStUvWx')).toBeTruthy();
  });

  it('asks to connect first when the shop is not on the marketplace', async () => {
    server.status = { ...connected, connected: false };
    show(<ShareReceiptButton saleId={7} />);
    await userEvent.click(await screen.findByRole('button', { name: 'فاکتور آنلاین' }));
    expect(
      await screen.findByText('برای فرستادن فاکتور با لینک، فروشگاه باید به بازار اینترنتی وصل باشد.'),
    ).toBeTruthy();
  });
});
