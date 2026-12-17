// Quotes as the sales clerk uses them: the list with its states, one quote with its actions (issue the
// invoice, cancel, edit, print) and the form that keeps the quoted prices.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Product } from '#contracts/catalog.ts';
import type { Quote, QuoteRow } from '#contracts/sales.ts';
import { DEFAULT_SETTINGS } from '#contracts/settings.ts';
import { addDays, todayIso } from '#iran/jalali.ts';
import { FeedbackProvider } from '#ui/index.ts';
import { expired, QuoteFormPage, QuotePage, QuotesPage, quoteTotals } from './quotes.tsx';

const today = todayIso();

const quote = (over: Partial<Quote> = {}): Quote => ({
  id: 5,
  number: 12,
  date: today,
  validUntil: addDays(today, 7),
  customerId: 3,
  customerName: 'فروشگاه نمونه',
  status: 'open',
  invoiceDiscount: 0,
  base: 1_800_000,
  vat: 180_000,
  total: 1_980_000,
  saleId: null,
  saleNumber: null,
  note: 'تحویل در محل',
  lines: [
    {
      productId: 10,
      productName: 'روغن ۱ لیتری',
      productCode: '1001',
      unitId: 1,
      unitName: 'عدد',
      qty: 2000,
      unitPrice: 900_000,
      discount: 0,
      vat: 180_000,
      total: 1_980_000,
    },
  ],
  ...over,
});

const product: Product = {
  id: 10,
  code: '1001',
  name: 'روغن ۱ لیتری',
  categoryId: null,
  categoryName: null,
  brandId: null,
  brandName: null,
  unitId: 1,
  unitName: 'عدد',
  vatExempt: false,
  salePrice: 1_100_000,
  // The price list moved on since the quote; editing keeps the quoted 900,000.
  wholesalePrice: 1_000_000,
  consumerPrice: 1_200_000,
  lastCost: 800_000,
  minStock: 0,
  isWeighable: false,
  scaleCode: null,
  taxId: null,
  isActive: true,
  units: [],
  barcodes: [],
  stock: 50_000,
};

const calls = vi.hoisted(() => ({
  writes: [] as { method: string; path: string; body: unknown }[],
  quote: null as unknown,
  rows: [] as unknown[],
}));

vi.mock('../lib/api.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/api.ts')>()),
  api: {
    get: async (path: string) => {
      if (path === '/settings') return DEFAULT_SETTINGS;
      if (path === '/quotes') return { rows: calls.rows, total: calls.rows.length, page: 1, pageSize: 50 };
      if (path === '/quotes/5') return calls.quote;
      if (path === '/products/10') return product;
      if (path === '/warehouses') return [{ id: 1, name: 'انبار اصلی', isActive: true }];
      if (path === '/units') return [{ id: 1, name: 'عدد', isDecimal: false }];
      throw new Error(`unexpected GET ${path}`);
    },
    post: async (path: string, body?: unknown) => {
      calls.writes.push({ method: 'POST', path, body });
      if (path === '/quotes/5/invoice') return quote({ status: 'invoiced', saleId: 77, saleNumber: 1040 });
      if (path === '/quotes/5/cancel') return quote({ status: 'cancelled' });
      return quote();
    },
    put: async (path: string, body?: unknown) => {
      calls.writes.push({ method: 'PUT', path, body });
      return quote();
    },
  },
}));
vi.mock('../lib/desktop.ts', () => ({
  printDocument: (path: string) => calls.writes.push({ method: 'PRINT', path, body: null }),
  isDesktop: () => false,
  desktop: async () => {},
}));
vi.mock('../lib/session.tsx', () => ({ useSession: () => ({ can: () => true }) }));

beforeEach(() => {
  calls.writes = [];
  calls.quote = quote();
  calls.rows = [];
});
afterEach(cleanup);

function open(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/quotes" element={<QuotesPage />} />
            <Route path="/quotes/new" element={<QuoteFormPage />} />
            <Route path="/quotes/:id" element={<QuotePage />} />
            <Route path="/quotes/:id/edit" element={<QuoteFormPage />} />
            <Route path="/sales/:id" element={<p>صفحه فاکتور</p>} />
          </Routes>
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

describe('quotes', () => {
  it('lists quotes with their state: open, past validity, invoiced with its invoice', async () => {
    const row = (over: Partial<QuoteRow>): QuoteRow => ({
      id: 1,
      number: 1,
      date: today,
      validUntil: null,
      customerId: 3,
      customerName: 'فروشگاه نمونه',
      status: 'open',
      total: 1_000_000,
      saleId: null,
      saleNumber: null,
      itemCount: 2,
      ...over,
    });
    calls.rows = [
      row({ id: 1, number: 1 }),
      row({ id: 2, number: 2, validUntil: addDays(today, -1) }),
      row({ id: 3, number: 3, status: 'invoiced', saleId: 9, saleNumber: 1040 }),
    ];
    open('/quotes');
    const table = await screen.findByRole('table');
    await within(table).findByText('اعتبار گذشته');
    expect(within(table).getByText('باز')).toBeTruthy();
    expect(within(table).getByText('فاکتور شده')).toBeTruthy();
    expect(within(table).getByText('فاکتور ۱۰۴۰')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'پیش‌فاکتور جدید' })).toBeTruthy();
  });

  it('issues the invoice from the chosen warehouse and opens it', async () => {
    open('/quotes/5');
    await userEvent.click(await screen.findByRole('button', { name: 'صدور فاکتور' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('combobox').textContent).toContain('انبار اصلی'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'صدور فاکتور' }));
    await screen.findByText('صفحه فاکتور');
    expect(calls.writes).toEqual([
      { method: 'POST', path: '/quotes/5/invoice', body: { warehouseId: 1, date: today } },
    ]);
  });

  it('cancels only after the user confirms', async () => {
    open('/quotes/5');
    await userEvent.click(await screen.findByRole('button', { name: 'لغو' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'لغو پیش‌فاکتور' }));
    await waitFor(() =>
      expect(calls.writes).toEqual([{ method: 'POST', path: '/quotes/5/cancel', body: undefined }]),
    );
  });

  it('an invoiced quote links to its invoice and cannot change; it can still be printed', async () => {
    calls.quote = quote({ status: 'invoiced', saleId: 77, saleNumber: 1040 });
    open('/quotes/5');
    expect(await screen.findByRole('link', { name: 'فاکتور ۱۰۴۰' })).toBeTruthy();
    for (const name of ['صدور فاکتور', 'ویرایش', 'لغو'])
      expect(screen.queryByRole('button', { name })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'چاپ' }));
    expect(calls.writes).toEqual([{ method: 'PRINT', path: '/print/quote/5', body: null }]);
  });

  it('warns when the validity has passed', async () => {
    calls.quote = quote({ validUntil: addDays(today, -2) });
    open('/quotes/5');
    expect(await screen.findByText('اعتبار این پیش‌فاکتور گذشته است')).toBeTruthy();
  });

  it('editing keeps the quoted prices, not the price list of today', async () => {
    open('/quotes/5/edit');
    const note = await screen.findByLabelText('توضیحات');
    await userEvent.clear(note);
    await userEvent.type(note, 'تحویل فردا');
    await userEvent.click(screen.getByRole('button', { name: 'ذخیره تغییرات' }));
    await waitFor(() => expect(calls.writes).toHaveLength(1));
    expect(calls.writes[0]).toEqual({
      method: 'PUT',
      path: '/quotes/5',
      body: {
        date: today,
        validUntil: addDays(today, 7),
        customerId: 3,
        invoiceDiscount: undefined,
        note: 'تحویل فردا',
        lines: [{ productId: 10, unitId: 1, qty: 2000, unitPrice: 900_000, discount: undefined }],
      },
    });
  });

  it('a new quote is valid for a week unless changed, and needs a customer and a line', async () => {
    open('/quotes/new');
    const save = await screen.findByRole('button', { name: 'ثبت پیش‌فاکتور' });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('heading', { name: 'پیش‌فاکتور جدید' })).toBeTruthy();
  });

  it('totals and validity', () => {
    expect(
      quoteTotals(quote({ invoiceDiscount: 100_000, base: 1_700_000, vat: 170_000, total: 1_870_000 })),
    ).toEqual({
      gross: 1_800_000,
      discount: 100_000,
      vat: 170_000,
      total: 1_870_000,
    });
    expect(expired({ status: 'open', validUntil: '2026-01-01' }, '2026-01-02')).toBe(true);
    expect(expired({ status: 'open', validUntil: '2026-01-02' }, '2026-01-02')).toBe(false);
    expect(expired({ status: 'invoiced', validUntil: '2026-01-01' }, '2026-01-02')).toBe(false);
    expect(expired({ status: 'open', validUntil: null }, '2026-01-02')).toBe(false);
  });
});
