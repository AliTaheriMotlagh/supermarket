// «تنظیمات فروشگاه» in parts: a list of the parts beside one part at a time, each with its title and a
// line on what it is for; the open part is in the address; a failed save opens the part at fault and
// marks it; the save sends every part, changed or not.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '#contracts/settings.ts';
import { FeedbackProvider } from '#ui/index.ts';
import { SettingsPage } from './admin.tsx';

const server = vi.hoisted(() => ({
  settings: null as unknown as Settings,
  puts: [] as Settings[],
  reject: null as null | { path: string; message: string },
}));

vi.mock('../lib/api.ts', async (orig) => {
  const real = await orig<typeof import('../lib/api.ts')>();
  return {
    ...real,
    api: {
      get: async (path: string) => {
        if (path === '/settings') return server.settings;
        if (path === '/system/addresses') return { urls: ['http://192.168.1.10:3000'] };
        return [];
      },
      put: async (_path: string, body: Settings) => {
        if (server.reject)
          throw new real.RequestError(400, 'VALIDATION', 'ورودی نامعتبر است', [server.reject]);
        server.puts.push(body);
        server.settings = body;
        return body;
      },
    },
  };
});

let where = '';
function Where() {
  where = useLocation().search;
  return null;
}

function open(at = '/settings') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[at]}>
        <FeedbackProvider>
          <SettingsPage />
          <Where />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const parts = () => screen.getByRole('tablist', { name: 'بخش‌های تنظیمات' });
const part = (name: string) => within(parts()).getByRole('tab', { name: new RegExp(name) });
const panel = () => screen.getByRole('tabpanel');

beforeEach(() => {
  server.settings = structuredClone(DEFAULT_SETTINGS);
  server.settings.store.name = 'هایپر نمونه';
  server.puts.length = 0;
  server.reject = null;
});
afterEach(cleanup);

describe('تنظیمات فروشگاه', () => {
  it('lists its parts and shows one at a time, with its title and what it is for', async () => {
    open();
    await screen.findByRole('tablist', { name: 'بخش‌های تنظیمات' });
    expect(
      within(parts())
        .getAllByRole('tab')
        .map((t) => t.textContent),
    ).toEqual([
      'فروشگاه',
      'امکانات',
      'صندوق فروش',
      'پرداخت با QR',
      'مالیات و مؤدیان',
      'ترازو و بارکد',
      'سرور و پشتیبان',
    ]);
    expect(part('فروشگاه').getAttribute('aria-selected')).toBe('true');
    expect(within(panel()).getByRole('heading', { level: 2, name: 'فروشگاه' })).toBeTruthy();
    expect(within(panel()).getByText(/روی رسید و فاکتور می‌آید/)).toBeTruthy();
    expect(within(panel()).getByLabelText('نام فروشگاه')).toBeTruthy();
    // Another part's fields are not on screen.
    expect(screen.queryByLabelText('روش گرد کردن')).toBeNull();
    await userEvent.click(part('صندوق فروش'));
    expect(within(panel()).getByLabelText('روش گرد کردن')).toBeTruthy();
    expect(screen.queryByLabelText('نام فروشگاه')).toBeNull();
    expect(where).toBe('?part=pos');
  });

  it('opens the part named in the address, and moves along the list with the arrow keys', async () => {
    open('/settings?part=scale');
    await screen.findByRole('tablist', { name: 'بخش‌های تنظیمات' });
    expect(part('ترازو و بارکد').getAttribute('aria-selected')).toBe('true');
    part('ترازو و بارکد').focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(part('سرور و پشتیبان').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(part('سرور و پشتیبان'));
    expect(within(panel()).getByText('http://192.168.1.10:3000')).toBeTruthy();
    await userEvent.keyboard('{Home}');
    expect(part('فروشگاه').getAttribute('aria-selected')).toBe('true');
  });

  it('keeps a change made in one part when another is opened, and saves every part together', async () => {
    open();
    const name = await screen.findByLabelText('نام فروشگاه');
    await userEvent.clear(name);
    await userEvent.type(name, 'سوپر محله');
    await userEvent.click(part('صندوق فروش'));
    await userEvent.click(screen.getByLabelText('فروش با موجودی منفی مجاز است'));
    await userEvent.click(part('فروشگاه'));
    expect((screen.getByLabelText('نام فروشگاه') as HTMLInputElement).value).toBe('سوپر محله');
    expect(screen.getByText('تغییرهای ذخیره‌نشده دارید.')).toBeTruthy();
    await userEvent.click(screen.getAllByRole('button', { name: 'ذخیره' })[0]!);
    await waitFor(() => expect(server.puts).toHaveLength(1));
    expect(server.puts[0]!.store.name).toBe('سوپر محله');
    expect(server.puts[0]!.pos.allowNegativeStock).toBe(!DEFAULT_SETTINGS.pos.allowNegativeStock);
    expect(server.puts[0]!.tax).toEqual(DEFAULT_SETTINGS.tax);
  });

  it('opens and marks the part whose field failed to save, with the message under the field', async () => {
    open('/settings?part=features');
    await screen.findByRole('tablist', { name: 'بخش‌های تنظیمات' });
    server.reject = { path: 'pos.maxDiscountBp', message: 'سقف تخفیف حداکثر ۱۰۰٪ است' };
    await userEvent.click(screen.getAllByRole('button', { name: 'ذخیره' })[0]!);
    await waitFor(() => expect(part('صندوق فروش').getAttribute('aria-selected')).toBe('true'));
    expect(within(part('صندوق فروش')).getByRole('img', { name: 'خطا دارد' })).toBeTruthy();
    expect(within(panel()).getByText('سقف تخفیف حداکثر ۱۰۰٪ است')).toBeTruthy();
  });

  it('asks for the rounding amount only when the receipt is rounded, and writes it in words', async () => {
    server.settings.pos.roundingMode = 'none';
    open('/settings?part=pos');
    await screen.findByRole('tablist', { name: 'بخش‌های تنظیمات' });
    expect(screen.queryByLabelText('گرد کردن به مضرب')).toBeNull();
    expect(screen.getByText('مبلغ رسید همان جمع کالاهاست.')).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: 'به پایین' }));
    expect(screen.getByText('کسر مبلغ کم می‌شود؛ به نفع مشتری.')).toBeTruthy();
    await userEvent.click(screen.getByLabelText('گرد کردن به مضرب'));
    await userEvent.keyboard('5000');
    expect(within(panel()).getByText('پنج هزار تومان')).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: '۵۸ میلی‌متر' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'ذخیره' })[0]!);
    await waitFor(() => expect(server.puts).toHaveLength(1));
    expect(server.puts[0]!.pos).toMatchObject({
      roundingMode: 'down',
      roundingStep: 50_000,
      receiptWidthMm: 58,
    });
  });
});
