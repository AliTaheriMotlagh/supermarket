// «قالب چاپ»: each choice shows in the preview at once (drawn by the real print components), is saved
// only with «ذخیره», and the logo is shrunk and sent as soon as it is chosen.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '#contracts/settings.ts';
import { FeedbackProvider } from '#ui/index.ts';
import { PrintLayoutProvider } from '../print/layout.tsx';
import { InvoiceA4 } from '../print/print-pages.tsx';
import { sampleSale } from '../print/sample.ts';
import { PrintSettingsPage } from './print-settings.tsx';

const server = vi.hoisted(() => ({
  settings: null as unknown as Settings,
  images: { logo: null as string | null, stamp: null as string | null },
  puts: [] as { path: string; body: unknown }[],
  uploads: [] as { path: string; type: string }[],
}));

vi.mock('../lib/api.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/api.ts')>()),
  api: {
    get: async (path: string) => (path === '/settings' ? server.settings : server.images),
    put: async (path: string, body: Settings) => {
      server.puts.push({ path, body });
      server.settings = body;
      return body;
    },
    upload: async (path: string, file: Blob) => {
      server.uploads.push({ path, type: file.type });
      server.images = { ...server.images, logo: '2026-12-17T10:00:00.000Z' };
      return server.images;
    },
    del: async () => server.images,
  },
}));

vi.mock('../lib/store-images.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/store-images.ts')>()),
  // jsdom draws no pictures: the shrinking is the browser's; here it hands the file on.
  shrinkImage: async (f: Blob) => new Blob([await f.arrayBuffer()], { type: 'image/png' }),
}));

function open() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <FeedbackProvider>
          <PrintSettingsPage />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const preview = () => screen.getByTestId('print-preview');

beforeEach(() => {
  server.settings = structuredClone(DEFAULT_SETTINGS);
  server.settings.store.name = 'هایپر نمونه';
  server.images = { logo: null, stamp: null };
  server.puts.length = 0;
  server.uploads.length = 0;
});
afterEach(cleanup);

describe('قالب چاپ', () => {
  it('shows the receipt with the store name, and the line under it as it is typed', async () => {
    open();
    await screen.findByRole('heading', { name: 'قالب چاپ' });
    expect(within(preview()).getByText('هایپر نمونه')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('زیر نام فروشگاه'), 'instagram: hyper');
    expect(within(preview()).getByText('instagram: hyper')).toBeTruthy();
    expect(screen.getByText('پیش‌نمایش تغییرهای ذخیره‌نشده')).toBeTruthy();
  });

  it('drops the product code column and the amount in words from the invoice', async () => {
    open();
    await userEvent.click(await screen.findByRole('radio', { name: /فاکتور فروش/ }));
    expect(within(preview()).getByRole('columnheader', { name: 'کد کالا' })).toBeTruthy();
    expect(within(preview()).getByText(/مبلغ به حروف:/)).toBeTruthy();
    await userEvent.click(screen.getByRole('switch', { name: 'ستون کد کالا' }));
    await userEvent.click(screen.getByRole('switch', { name: 'مبلغ به حروف' }));
    expect(within(preview()).queryByRole('columnheader', { name: 'کد کالا' })).toBeNull();
    expect(within(preview()).queryByText(/مبلغ به حروف:/)).toBeNull();
  });

  it('saves the layout with the rest of the settings untouched, and only when told to', async () => {
    open();
    await userEvent.click(await screen.findByRole('radio', { name: 'A5' }));
    await userEvent.click(screen.getByRole('radio', { name: '۵۸ میلی‌متر' }));
    await userEvent.type(
      screen.getByLabelText('متن پایین فاکتور'),
      'کالای فروخته‌شده تا ۷ روز پس گرفته می‌شود',
    );
    expect(server.puts).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'ذخیره قالب' }));
    await waitFor(() => expect(server.puts).toHaveLength(1));
    const saved = server.puts[0]!.body as Settings;
    expect(saved.print).toMatchObject({ paper: 'a5', terms: 'کالای فروخته‌شده تا ۷ روز پس گرفته می‌شود' });
    expect(saved.pos.receiptWidthMm).toBe(58);
    expect(saved.store.name).toBe('هایپر نمونه');
    expect(saved.tax).toEqual(DEFAULT_SETTINGS.tax);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'ذخیره قالب' })).toBeNull());
  });

  it('puts back the saved layout with «برگرداندن»', async () => {
    open();
    await userEvent.click(await screen.findByRole('switch', { name: 'جای امضا' }));
    await userEvent.click(screen.getByRole('button', { name: 'برگرداندن' }));
    expect(screen.getByRole('switch', { name: 'جای امضا' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByText('پیش‌نمایش تغییرهای ذخیره‌نشده')).toBeNull();
  });

  it('sends a chosen logo at once, and the preview shows it', async () => {
    open();
    await screen.findByRole('heading', { name: 'قالب چاپ' });
    const input = screen.getByLabelText('انتخاب لوگوی فروشگاه');
    await userEvent.upload(
      input,
      new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'logo.png', { type: 'image/png' }),
    );
    await waitFor(() =>
      expect(server.uploads).toEqual([{ path: '/settings/images/logo', type: 'image/png' }]),
    );
    await waitFor(() =>
      expect(preview().querySelector('img')?.getAttribute('src')).toMatch(
        /^\/api\/settings\/images\/logo\?v=/,
      ),
    );
    expect(screen.getByRole('button', { name: 'تغییر لوگوی فروشگاه' })).toBeTruthy();
  });

  it('sets the whole look from a ready-made layout, and reads «سفارشی» once a choice is changed by hand', async () => {
    open();
    const presets = await screen.findByRole('radiogroup', { name: 'نمونه‌های آماده' });
    // The defaults are the formal layout.
    expect(within(presets).getByRole('radio', { name: 'رسمی' }).getAttribute('aria-checked')).toBe('true');
    await userEvent.click(within(presets).getByRole('radio', { name: 'مدرن' }));
    expect(preview().querySelector('article')?.getAttribute('data-template')).toBe('modern');
    expect(screen.getByText(/سربرگ وسط‌چین با عنوان رنگی/)).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'وسط‌چین' }).getAttribute('aria-checked')).toBe('true');
    await userEvent.click(screen.getByRole('radio', { name: 'سبز' }));
    expect(within(presets).queryByRole('radio', { checked: true })).toBeNull();
    expect(screen.getByText(/^سفارشی:/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'ذخیره قالب' }));
    await waitFor(() => expect(server.puts).toHaveLength(1));
    expect((server.puts[0]!.body as Settings).print).toMatchObject({
      template: 'modern',
      accent: 'green',
      headerAlign: 'center',
      buyerBox: 'known',
    });
  });

  it("keeps the store's own texts when a ready-made layout is chosen", async () => {
    open();
    await userEvent.type(await screen.findByLabelText('زیر نام فروشگاه'), 'هر روز تا ۲۲');
    await userEvent.click(screen.getByRole('radio', { name: 'فشرده' }));
    const radio = screen.getByRole('radio', { name: 'A5' });
    expect(radio.getAttribute('aria-checked')).toBe('true');
    expect((screen.getByLabelText('زیر نام فروشگاه') as HTMLInputElement).value).toBe('هر روز تا ۲۲');
  });

  it('has no colour for a classic document', async () => {
    open();
    await screen.findByRole('radiogroup', { name: 'رنگ سند' });
    expect(screen.getByRole('radio', { name: 'آبی' }).hasAttribute('disabled')).toBe(true);
    await userEvent.click(screen.getByRole('radio', { name: 'کم‌خط' }));
    expect(screen.getByRole('radio', { name: 'آبی' }).hasAttribute('disabled')).toBe(false);
  });

  it('prints a compact receipt with one row per item, and without the payments or the savings', async () => {
    open();
    await screen.findByRole('heading', { name: 'قالب چاپ' });
    expect(within(preview()).getByText(/سود شما از این خرید/)).toBeTruthy();
    expect(within(preview()).getByText('کارتخوان')).toBeTruthy();
    await userEvent.click(screen.getByRole('switch', { name: /رسید فشرده/ }));
    expect(within(preview()).getByRole('columnheader', { name: 'تعداد' })).toBeTruthy();
    await userEvent.click(screen.getByRole('switch', { name: 'روش‌های پرداخت و باقی پول' }));
    await userEvent.click(screen.getByRole('switch', { name: '«سود شما از این خرید»' }));
    expect(within(preview()).queryByText(/سود شما از این خرید/)).toBeNull();
    expect(within(preview()).queryByText('کارتخوان')).toBeNull();
  });

  it('previews a quote too', async () => {
    open();
    await userEvent.click(await screen.findByRole('radio', { name: /پیش‌فاکتور/ }));
    expect(within(preview()).getByRole('heading', { name: 'پیش‌فاکتور' })).toBeTruthy();
    expect(within(preview()).getByText(/این پیش‌فاکتور تا .* معتبر است/)).toBeTruthy();
  });
});

describe('the buyer box', () => {
  const invoice = (buyerBox: 'always' | 'known', customerName: string | null) => {
    const layout = { ...DEFAULT_SETTINGS.print, buyerBox, logoUrl: null, stampUrl: null };
    render(
      <PrintLayoutProvider layout={layout}>
        <InvoiceA4
          sale={{ ...sampleSale('invoice'), customerName }}
          settings={DEFAULT_SETTINGS}
          customer={null}
          taxid={null}
        />
      </PrintLayoutProvider>,
    );
    return !!screen.queryByRole('heading', { name: 'مشخصات خریدار' });
  };

  it('is left off a sale with no customer only when the store asks', () => {
    expect(invoice('always', null)).toBe(true);
    cleanup();
    expect(invoice('known', null)).toBe(false);
    cleanup();
    expect(invoice('known', 'رستوران نمونه')).toBe(true);
  });
});
