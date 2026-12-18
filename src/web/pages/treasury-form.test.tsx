// «دریافت وجه» / «پرداخت وجه» as an accountant uses it: pick a person, settle their balance, pay by
// several methods, and what reaches the server.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '#ui/index.ts';
import { TreasuryForm } from './treasury-form.tsx';

const server = vi.hoisted(() => ({
  posted: [] as unknown[],
  get: (path: string): unknown => {
    switch (path) {
      case '/cash-boxes':
        return [
          { id: 4, name: 'صندوق مرکزی', isActive: true },
          { id: 5, name: 'صندوق ۲', isActive: true },
        ];
      case '/bank-accounts':
        return [{ id: 7, name: 'ملت جاری', bankName: 'ملت', isActive: true }];
      case '/parties/options':
        return [
          {
            id: 21,
            name: 'علی رضایی',
            code: '1001',
            mobile: '09121234567',
            isCustomer: true,
            isSupplier: false,
            isVisitor: false,
          },
        ];
      case '/parties/21':
        return {
          id: 21,
          name: 'علی رضایی',
          mobile: '09121234567',
          balance: 2_500_000,
          creditLimit: null,
          isCustomer: true,
          isSupplier: false,
          isVisitor: false,
        };
      case '/cheques':
        return {
          rows: [
            {
              id: 9,
              amount: 3_000_000,
              bankName: 'ملی',
              serialNo: '777',
              partyName: 'رضا',
              dueDate: '2027-01-01',
            },
          ],
        };
      case '/accounts':
        return [{ id: 61, code: '6101', name: 'هزینه اجاره', level: 3, isActive: true }];
      default:
        throw new Error(`unexpected GET ${path}`);
    }
  },
}));

vi.mock('../lib/api.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/api.ts')>()),
  api: {
    get: async (path: string) => server.get(path),
    post: async (_path: string, body: unknown) => {
      server.posted.push(body);
      return { id: 300 };
    },
  },
}));

beforeEach(() => {
  server.posted = [];
});
afterEach(cleanup);

function open(url = '/treasury/new?kind=receipt', kind: 'receipt' | 'payment' = 'receipt') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route path="/treasury/new" element={<TreasuryForm kind={kind} />} />
            <Route path="/treasury" element={<p>فهرست دریافت و پرداخت</p>} />
            <Route path="/treasury/:id" element={<p>سند ثبت‌شده</p>} />
          </Routes>
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

const pickParty = async () => {
  await userEvent.type(screen.getByRole('combobox', { name: 'شخص' }), 'علی');
  await userEvent.click(await screen.findByRole('option', { name: /علی رضایی/ }));
};

describe('receiving money', () => {
  it('settles a customer’s whole debt in cash into the usual cash box', async () => {
    open();
    await pickParty();
    expect(await screen.findByText('مشتری · ۰۹۱۲۱۲۳۴۵۶۷')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /دریافت کل بدهی/ }));
    expect(screen.getByTestId('treasury-total').textContent).toContain('۲۵۰,۰۰۰');
    expect(screen.getByTestId('balance-after').textContent).toContain('تسویه');
    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(server.posted).toHaveLength(1));
    expect(server.posted[0]).toMatchObject({
      kind: 'receipt',
      partyId: 21,
      accountId: null,
      items: [{ method: 'cash', cashBoxId: 4, amount: 2_500_000 }],
    });
    // Back to the list; the message opens the new document.
    expect(await screen.findByText('فهرست دریافت و پرداخت')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'باز کردن' }));
    expect(await screen.findByText('سند ثبت‌شده')).toBeTruthy();
  });

  it('does not send without a person or an amount, and says so on the fields', async () => {
    open();
    await userEvent.click(screen.getByRole('button', { name: /ثبت دریافت/ }));
    expect(server.posted).toHaveLength(0);
    expect(screen.getByRole('combobox', { name: 'شخص' }).getAttribute('aria-invalid')).toBe('true');
    expect(screen.getAllByText('این فیلد الزامی است').length).toBeGreaterThan(0);
  });

  it('a split: part by card reader, the rest in cash', async () => {
    open();
    await pickParty();
    await screen.findByText(/دریافت کل بدهی/);
    const amounts = () => screen.getAllByLabelText(/^مبلغ/);
    await userEvent.type(amounts()[0]!, '100000');
    await userEvent.click(screen.getByRole('button', { name: /روش دیگر/ }));
    const rows = screen.getAllByTestId('treasury-row');
    expect(rows).toHaveLength(2);
    // The new row is the next method, bank, holding what is left of the debt.
    expect(
      within(rows[1]!).getByRole('radio', { name: 'کارتخوان یا واریز بانکی' }).getAttribute('aria-checked'),
    ).toBe('true');
    await userEvent.type(within(rows[1]!).getByLabelText('شماره پیگیری'), '845512');
    await userEvent.click(screen.getByRole('button', { name: /ثبت دریافت/ }));
    await waitFor(() => expect(server.posted).toHaveLength(1));
    expect(server.posted[0]).toMatchObject({
      items: [
        { method: 'cash', cashBoxId: 4, amount: 1_000_000 },
        { method: 'bank', bankAccountId: 7, amount: 1_500_000, reference: '845512' },
      ],
    });
  });

  it('a cheque: the Sayad id is typed in Persian digits and kept as digits', async () => {
    open();
    await pickParty();
    await userEvent.click(screen.getByRole('radio', { name: 'چک دریافتی' }));
    const sayad = screen.getByLabelText('شناسه صیادی');
    await userEvent.type(sayad, '۱۲۳۴۵۶۷۸۹۰۱۲۳۴۵۶');
    expect((sayad as HTMLInputElement).value).toBe('1234 5678 9012 3456');
    await userEvent.type(screen.getByRole('textbox', { name: 'سریال چک' }), '445566');
    await userEvent.type(screen.getByRole('combobox', { name: 'بانک' }), 'صادرات');
    await userEvent.type(screen.getByRole('textbox', { name: 'مبلغ' }), '250000');
    await userEvent.click(screen.getByRole('button', { name: /ثبت دریافت/ }));
    // The due date is still missing: nothing is sent and the date says why.
    expect(server.posted).toHaveLength(0);
    expect(screen.getByRole('textbox', { name: 'سررسید' }).getAttribute('aria-invalid')).toBe('true');
  });
});

describe('paying money', () => {
  it('an expense: another account, cash only methods, no person needed', async () => {
    open('/treasury/new?kind=payment&target=account', 'payment');
    expect(screen.queryByRole('radio', { name: 'صدور چک' })).toBeNull();
    await userEvent.type(screen.getByRole('combobox', { name: /حساب هزینه/ }), 'اجاره');
    await userEvent.click(await screen.findByRole('option', { name: /هزینه اجاره/ }));
    await userEvent.type(screen.getByRole('textbox', { name: 'مبلغ' }), '8000000');
    await userEvent.click(screen.getByRole('button', { name: /ثبت پرداخت/ }));
    await waitFor(() => expect(server.posted).toHaveLength(1));
    expect(server.posted[0]).toMatchObject({
      kind: 'payment',
      partyId: null,
      accountId: 61,
      items: [{ method: 'cash', cashBoxId: 4, amount: 80_000_000 }],
    });
  });

  it('hands on a customer’s cheque at its own amount', async () => {
    open('/treasury/new?kind=payment&party=21', 'payment');
    await screen.findByText('علی رضایی');
    await userEvent.click(screen.getByRole('radio', { name: 'خرج چک دریافتی' }));
    await userEvent.click(screen.getByRole('combobox', { name: 'چک نزد صندوق' }));
    await userEvent.click(screen.getByRole('option', { name: /۳۰۰,۰۰۰ تومان/ }));
    expect(screen.getByTestId('treasury-total').textContent).toContain('۳۰۰,۰۰۰');
    await userEvent.click(screen.getByRole('button', { name: /ثبت پرداخت/ }));
    await waitFor(() => expect(server.posted).toHaveLength(1));
    expect(server.posted[0]).toMatchObject({ partyId: 21, items: [{ method: 'endorse', chequeId: 9 }] });
  });
});
