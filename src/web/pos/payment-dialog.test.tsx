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

describe('paying by QR code', () => {
  const pending = {
    id: 7,
    clientUuid: 'x',
    amount: 1_500_000,
    status: 'pending',
    provider: 'simulator',
    payUrl: 'http://192.168.1.20:3000/pay/sim/SIMABC',
    refId: null,
    cardPan: null,
    message: null,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    paidAt: null,
    saleId: null,
  };
  const calls: string[] = [];
  let answers: Record<string, unknown>[] = [];

  afterEach(() => {
    vi.unstubAllGlobals();
    calls.length = 0;
  });

  const serve = (...statusAnswers: Record<string, unknown>[]) => {
    answers = statusAnswers;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const call = `${init?.method ?? 'GET'} ${url}`;
        calls.push(call);
        const body =
          call === 'POST /api/pos/online-payments'
            ? pending
            : call.endsWith('/cancel')
              ? { ...pending, status: 'cancelled' }
              : (answers.shift() ?? pending);
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );
  };

  it('is not offered when the store has not set it up', () => {
    open();
    expect(screen.queryByRole('radio', { name: /QR/ })).toBeNull();
  });

  it('F5 picks it; the code shows, here and on the customer display, and the paid payment saves the sale', async () => {
    serve(pending, { ...pending, status: 'paid', refId: '201', paidAt: new Date().toISOString() });
    const onQr = vi.fn();
    const { onPay } = open({ online: null, onQr });
    fireEvent.keyDown(window, { key: 'F5' });
    expect(screen.getByRole('radio', { name: /QR/ }).getAttribute('aria-checked')).toBe('true');
    await userEvent.click(screen.getByRole('button', { name: /نمایش QR پرداخت/ }));
    expect(await screen.findByRole('img', { name: /پرداخت ۱۵۰,۰۰۰ تومان با QR/ })).toBeTruthy();
    expect(onQr).toHaveBeenCalledWith({ url: pending.payUrl, total: 1_500_000 });
    // While it waits, another method cannot be picked.
    expect((screen.getByRole('radio', { name: /نقد/ }) as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(onPay).toHaveBeenCalledTimes(1), { timeout: 6000 });
    expect(onPay.mock.calls[0]![0].payments).toEqual([
      { method: 'online', amount: 1_500_000, onlinePaymentId: 7 },
    ]);
    expect(onQr).toHaveBeenLastCalledWith(null);
    expect(calls.filter((c) => c === 'GET /api/pos/online-payments/7').length).toBeGreaterThanOrEqual(2);
  }, 10_000);

  it('the reason shows when the store cannot take it now', async () => {
    open({ online: 'حساب بانکی درگاه پرداخت در تنظیمات انتخاب نشده است' });
    const tile = screen.getByRole('radio', { name: /QR/ }) as HTMLButtonElement;
    expect(tile.disabled).toBe(true);
    expect(tile.title).toMatch(/حساب بانکی درگاه/);
  });

  it('closing while it waits cancels the payment on the server first', async () => {
    serve();
    const { onClose } = open({ online: null });
    fireEvent.keyDown(window, { key: 'F5' });
    await userEvent.click(screen.getByRole('button', { name: /نمایش QR پرداخت/ }));
    await screen.findByRole('img', { name: /با QR/ });
    await userEvent.click(screen.getByRole('button', { name: 'لغو QR' }));
    await waitFor(() => expect(calls).toContain('POST /api/pos/online-payments/7/cancel'));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('club points', () => {
  const rules = { pointValue: 1_000, minRedeem: 100, maxRedeemPercent: 50 };
  const member = { partyId: 5, name: 'سارا کریمی', mobile: '09120000001', tier: 'نقره‌ای', earnPercent: 125 };
  const serveCard = (points: number) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ ...member, points }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      ),
    );
  afterEach(() => vi.unstubAllGlobals());

  it('a member pays the most the rules allow with points, and cash takes the rest', async () => {
    serveCard(2_000);
    const { onPay } = open({ club: rules, customer: { id: 5, name: 'سارا کریمی' } });
    // Half of 1,500,000 Rial is 750 points, within the 2,000 she has.
    const toggle = await screen.findByRole('switch', { name: /پرداخت ۷۵,۰۰۰ تومان با ۷۵۰ امتیاز/ });
    await userEvent.click(toggle);
    expect(screen.getByTestId('amount-due').textContent).toContain('۷۵,۰۰۰');
    await userEvent.click(save());
    expect(onPay.mock.calls[0]![0].payments).toEqual([
      { method: 'points', amount: 750_000 },
      { method: 'cash', amount: 750_000 },
    ]);
  });

  it('too few points are shown, not offered', async () => {
    serveCard(40);
    open({ club: rules, customer: { id: 5, name: 'سارا کریمی' } });
    expect(await screen.findByText(/۴۰ امتیاز؛ برای پرداخت با امتیاز هنوز کافی نیست/)).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('a sale without a member never asks', () => {
    open({ club: rules });
    expect(screen.queryByText(/امتیاز/)).toBeNull();
  });

  it('with the club off, never asks', () => {
    open({ customer: { id: 5, name: 'سارا کریمی' } });
    expect(screen.queryByText(/امتیاز/)).toBeNull();
  });
});
