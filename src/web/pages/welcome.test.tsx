// The first-start wizard as a new owner goes through it, alone or with a team, and what each step
// sends to the server.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '#contracts/settings.ts';
import { FeedbackProvider } from '#ui/index.ts';
import { WelcomePage } from './welcome.tsx';
import { TOUR_SEEN, WELCOME_LATER } from './welcome-state.ts';

const server = vi.hoisted(() => ({
  settings: null as unknown,
  sent: [] as { method: string; path: string; body: unknown }[],
  banks: [] as unknown[],
}));

vi.mock('../lib/api.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/api.ts')>()),
  api: {
    get: async (path: string) => {
      switch (path) {
        case '/settings':
          return server.settings;
        case '/roles':
          return [
            { id: 1, code: 'admin', name: 'مدیر سیستم' },
            { id: 2, code: 'cashier', name: 'صندوقدار' },
            { id: 3, code: 'warehouse', name: 'انباردار' },
          ];
        case '/users':
          return [{ id: 1, fullName: 'مدیر سیستم' }];
        case '/cash-boxes':
          return [{ id: 4, name: 'صندوق اصلی', isActive: true, balance: 0 }];
        case '/bank-accounts':
          return server.banks;
        case '/system/setup':
          return {
            store: true,
            bank: true,
            users: true,
            products: false,
            parties: false,
            stock: false,
            sale: false,
          };
        default:
          throw new Error(`unexpected GET ${path}`);
      }
    },
    put: async (path: string, body: unknown) => {
      server.sent.push({ method: 'PUT', path, body });
      if (path === '/settings') server.settings = body;
      return body;
    },
    post: async (path: string, body: unknown) => {
      server.sent.push({ method: 'POST', path, body });
      return { id: 300, voucherId: 9 };
    },
  },
}));

beforeEach(() => {
  server.settings = structuredClone(DEFAULT_SETTINGS);
  server.sent = [];
  server.banks = [];
  localStorage.clear();
});
afterEach(cleanup);

function open(step = 0) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={[`/welcome?step=${step}`]}>
          <Routes>
            <Route path="/welcome" element={<WelcomePage />} />
            <Route path="/dashboard" element={<p>داشبورد</p>} />
          </Routes>
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

/** Opens one of the store's drop-downs and picks an option. */
async function choose(label: string | RegExp, option: string) {
  await userEvent.click(screen.getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

const next = () => userEvent.click(screen.getByRole('button', { name: /ادامه/ }));
const sent = (path: string) => server.sent.filter((s) => s.path === path);
const settings = () => server.settings as Settings;

describe('the setup wizard', () => {
  it('takes a store one person runs from its name to ready to sell', async () => {
    open();
    // The name is required, and the placeholder name «فروشگاه من» does not count.
    await screen.findByText('به برنامه فروشگاه خوش آمدید');
    await next();
    expect(await screen.findByText(/نام فروشگاه را بنویسید/)).toBeTruthy();
    expect(sent('/settings')).toHaveLength(0);
    await userEvent.type(screen.getByLabelText(/نام فروشگاه/), 'سوپرمارکت آفتاب');
    await userEvent.type(screen.getByLabelText('تلفن'), '02188776655');
    await next();

    await screen.findByText('چه کسانی با برنامه کار می‌کنند؟');
    expect(settings().store).toMatchObject({ name: 'سوپرمارکت آفتاب', phone: '02188776655' });
    await userEvent.click(screen.getByRole('radio', { name: /فقط خودم/ }));
    await next();

    await screen.findByText('به کدام بخش‌ها نیاز دارید؟');
    expect(settings().features.staff).toBe(false);
    await userEvent.click(screen.getByRole('switch', { name: /ویزیتورها/ }));
    await userEvent.click(screen.getByRole('switch', { name: /چک/ }));
    await next();

    await screen.findByText('پول فروشگاه الان کجاست؟');
    expect(settings().features).toMatchObject({
      visitors: false,
      cheques: false,
      wholesale: true,
      credit: true,
    });
    await userEvent.type(await screen.findByLabelText(/نقد در صندوق اصلی/), '500000');
    await choose('بانک', 'ملت');
    await userEvent.type(screen.getByLabelText('موجودی الان'), '2000000');
    await next();

    await screen.findByText('صندوق فروش چطور بفروشد؟');
    expect(sent('/bank-accounts')[0]?.body).toMatchObject({ name: 'حساب جاری', bankName: 'ملت' });
    expect(sent('/opening-balances')[0]?.body).toEqual({
      funds: [
        { kind: 'cash', id: 4, amount: 5_000_000 },
        { kind: 'bank', id: 300, amount: 20_000_000 },
      ],
    });
    await userEvent.click(screen.getByRole('radio', { name: /۵۸/ }));
    await next();

    await screen.findByText('کالاها و مشتریان را بیاورید');
    expect(settings().pos.receiptWidthMm).toBe(58);
    const imports = screen.getAllByRole('link', { name: 'ورود از اکسل' });
    expect(imports[0]!.getAttribute('href')).toBe(
      `/products/import?next=${encodeURIComponent('/welcome?step=5')}`,
    );
    await next();

    await screen.findByText('دستگاه‌ها را امتحان کنید');
    expect(screen.getByRole('link', { name: 'آزمایش دستگاه‌ها' }).getAttribute('href')).toBe('/devices');
    await userEvent.click(screen.getByRole('button', { name: /تمام/ }));
    expect(await screen.findByText('فروشگاه آماده است')).toBeTruthy();
    // The wizard was the introduction: the program's tour does not follow it.
    expect(localStorage.getItem(TOUR_SEEN)).toBe('1');
    expect(screen.getByRole('link', { name: 'باز کردن صندوق فروش' }).getAttribute('href')).toBe('/pos');
  });

  it('creates an account for each member of a team', async () => {
    open(1);
    await screen.findByText('چه کسانی با برنامه کار می‌کنند؟');
    await userEvent.click(screen.getByRole('radio', { name: /چند نفر/ }));
    await userEvent.click(screen.getByRole('button', { name: 'افزودن همکار' }));
    await userEvent.type(screen.getByLabelText('نام و نام خانوادگی'), 'سارا احمدی');
    // The administrator's own role is not offered for staff.
    await userEvent.click(screen.getByRole('combobox', { name: 'نقش' }));
    const roles = (await screen.findAllByRole('option')).map((o) => o.textContent);
    expect(roles).toEqual(['صندوقدار', 'انباردار']);
    await userEvent.keyboard('{Escape}');
    await choose('نقش', 'انباردار');
    await userEvent.type(screen.getByLabelText(/نام کاربری/), 'sara');
    await userEvent.type(screen.getByLabelText(/رمز عبور/), 'secret12');
    await next();
    await screen.findByText('به کدام بخش‌ها نیاز دارید؟');
    expect(sent('/users').map((s) => s.body)).toEqual([
      { fullName: 'سارا احمدی', username: 'sara', roleId: 3, password: 'secret12' },
    ]);
    expect(settings().features.staff).toBe(true);
  });

  it('asks for no opening balance when nothing is entered', async () => {
    open(3);
    await screen.findByText('پول فروشگاه الان کجاست؟');
    await next();
    await screen.findByText('صندوق فروش چطور بفروشد؟');
    expect(sent('/opening-balances')).toHaveLength(0);
    expect(sent('/bank-accounts')).toHaveLength(0);
  });

  it('«بعداً» leaves the rest to the dashboard and stops the start page from coming back', async () => {
    open(2);
    await userEvent.click(await screen.findByRole('button', { name: 'بعداً' }));
    await waitFor(() => expect(screen.getByText('داشبورد')).toBeTruthy());
    expect(localStorage.getItem(WELCOME_LATER)).toBe('1');
  });
});
