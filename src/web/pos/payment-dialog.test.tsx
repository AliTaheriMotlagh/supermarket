// «دریافت وجه» as a cashier uses it: keys, clicks and what reaches the register.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '#ui/index.ts';
import { type PaidSale, PaymentDialog } from './payment-dialog.tsx';

afterEach(cleanup);
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <FeedbackProvider>{ui}</FeedbackProvider>
    </QueryClientProvider>,
  );
}

const linked = { cardReader: null, bankAccountId: 1 };

function open(props: Partial<Parameters<typeof PaymentDialog>[0]> = {}) {
  const onPay = vi.fn<(s: PaidSale) => Promise<void>>(async () => {});
  const onClose = vi.fn();
  wrap(
    <PaymentDialog
      total={1_500_000}
      itemCount={3}
      customer={null}
      onCustomer={() => {}}
      canCredit
      shiftId={1}
      register={linked}
      printDefault
      onClose={onClose}
      onPay={onPay}
      {...props}
    />,
  );
  return { onPay, onClose, dialog: screen.getByRole('dialog', { name: 'دریافت وجه' }) };
}

const save = () => screen.getByRole('button', { name: /ثبت فروش/ });

describe('paying a receipt', () => {
  it('opens on exact cash: Enter in the cash box saves it', async () => {
    const { onPay } = open();
    expect(screen.getByTestId('amount-due').textContent).toContain('۱۵۰,۰۰۰');
    const cash = screen.getByLabelText('مبلغ دریافتی از مشتری');
    expect(document.activeElement).toBe(cash);
    await userEvent.type(cash, '{Enter}');
    expect(onPay).toHaveBeenCalledTimes(1);
    expect(onPay.mock.calls[0]![0]).toMatchObject({
      payments: [{ method: 'cash', amount: 1_500_000 }],
      tendered: 1_500_000,
      change: 0,
      print: true,
    });
  });

  it('shows the change while the cash handed over is typed, and the quick amounts set it', async () => {
    const { onPay } = open();
    await userEvent.type(screen.getByLabelText('مبلغ دریافتی از مشتری'), '200000');
    expect(screen.getByTestId('change').textContent).toContain('۵۰,۰۰۰');
    await userEvent.click(screen.getByRole('button', { name: /^۵۰۰,۰۰۰$/ }));
    expect(screen.getByTestId('change').textContent).toContain('۳۵۰,۰۰۰');
    await userEvent.click(save());
    expect(onPay.mock.calls[0]![0]).toMatchObject({ tendered: 5_000_000, change: 3_500_000 });
  });

  it('too little cash shows the shortfall and does not save', async () => {
    const { onPay } = open();
    await userEvent.type(screen.getByLabelText('مبلغ دریافتی از مشتری'), '100000{Enter}');
    expect(screen.getByText('کسری پول نقد')).toBeTruthy();
    expect(screen.getByTestId('change').textContent).toContain('۵۰,۰۰۰');
    expect((save() as HTMLButtonElement).disabled).toBe(true);
    expect(onPay).not.toHaveBeenCalled();
  });

  it('F7 puts the whole amount on the card reader, with the reference typed by hand', async () => {
    const { onPay } = open();
    fireEvent.keyDown(window, { key: 'F7' });
    const ref = await screen.findByLabelText('شماره پیگیری رسید کارتخوان');
    await userEvent.type(ref, '778899{Enter}');
    expect(onPay.mock.calls[0]![0].payments).toEqual([
      { method: 'card', amount: 1_500_000, reference: '778899' },
    ]);
  });

  it('a register without a bank account cannot take cards', () => {
    open({ register: { cardReader: null, bankAccountId: null } });
    expect((screen.getByRole('radio', { name: /کارتخوان/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('radio', { name: /کارت به کارت/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('credit without a customer asks for one right here', async () => {
    const onCustomer = vi.fn();
    const { onPay } = open({ onCustomer });
    fireEvent.keyDown(window, { key: 'F9' });
    expect(await screen.findByLabelText('مشتری نسیه')).toBeTruthy();
    expect(screen.getByText('برای فروش نسیه، مشتری را انتخاب کنید')).toBeTruthy();
    expect((save() as HTMLButtonElement).disabled).toBe(true);
    expect(onPay).not.toHaveBeenCalled();
  });

  it('a second Enter while the sale is being saved does not save it twice', async () => {
    let finish!: () => void;
    const onPay = vi.fn(() => new Promise<void>((r) => (finish = r)));
    open({ onPay });
    const cash = screen.getByLabelText('مبلغ دریافتی از مشتری');
    fireEvent.submit(cash.closest('form')!);
    fireEvent.submit(cash.closest('form')!);
    fireEvent.keyDown(window, { key: 'F10' });
    expect(onPay).toHaveBeenCalledTimes(1);
    finish();
  });

  it('a retry after a failure sends the same sale id, so the server records it once', async () => {
    const onPay = vi
      .fn<(s: PaidSale) => Promise<void>>()
      .mockRejectedValueOnce(new Error('خطای سرور'))
      .mockResolvedValueOnce();
    open({ onPay });
    await userEvent.click(save());
    expect(await screen.findByText('خطای سرور')).toBeTruthy();
    await userEvent.click(save());
    await waitFor(() => expect(onPay).toHaveBeenCalledTimes(2));
    expect(onPay.mock.calls[0]![0].clientUuid).toBe(onPay.mock.calls[1]![0].clientUuid);
  });

  it('a split: part on the card reader, the rest in cash', async () => {
    const { onPay } = open();
    await userEvent.click(screen.getByRole('button', { name: /پرداخت ترکیبی/ }));
    await userEvent.type(screen.getByLabelText('مبلغ کارتخوان'), '100000');
    expect(screen.getByText('سهم نقد')).toBeTruthy();
    await userEvent.click(save());
    expect(onPay.mock.calls[0]![0].payments).toEqual([
      { method: 'cash', amount: 500_000 },
      { method: 'card', amount: 1_000_000 },
    ]);
  });

  it('printing can be turned off for one sale', async () => {
    const { onPay } = open();
    await userEvent.click(screen.getByLabelText(/چاپ رسید/));
    await userEvent.click(save());
    expect(onPay.mock.calls[0]![0].print).toBe(false);
  });
});
