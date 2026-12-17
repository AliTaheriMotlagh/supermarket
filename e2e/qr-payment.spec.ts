// Payment by QR code, end to end on the training gateway: the register shows the code, the customer's
// phone opens it, pays, lands on the store's return page, and the register saves the sale by itself.
import { expect, test } from '@playwright/test';
import { login, watchErrors } from './helpers.ts';

test('the customer scans the QR code, pays on the phone, and the sale saves itself', async ({
  page,
  browser,
  request,
}) => {
  // The administrator turns QR payment on with the simulator and the first bank account.
  await request.post('/api/auth/login', { data: { username: 'admin', password: 'admin1234' } });
  const settings = await (await request.get('/api/settings')).json();
  const banks = (await (await request.get('/api/bank-accounts')).json()) as { id: number }[];
  const saved = await request.put('/api/settings', {
    data: {
      ...settings,
      gateway: { ...settings.gateway, provider: 'simulator', bankAccountId: banks[0]!.id },
    },
  });
  expect(saved.ok()).toBe(true);

  const errors = watchErrors(page);
  await login(page, 'cashier');
  const scan = page.getByLabel('بارکد یا نام کالا');
  const start = page.getByRole('button', { name: 'شروع فروش' });
  await expect(start.or(scan)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(page.getByText(/کالا$/).first()).toBeVisible();
  await scan.fill('ماست');
  await scan.press('Enter');
  await page.keyboard.press('F10');
  const pay = page.getByRole('dialog', { name: 'دریافت وجه' });
  await expect(pay.getByRole('radio', { name: /QR/ })).toBeVisible();
  await page.keyboard.press('F5');
  await expect(pay.getByRole('radio', { name: /QR/ })).toHaveAttribute('aria-checked', 'true');
  await pay.getByRole('button', { name: /نمایش QR پرداخت/ }).click();
  const code = pay.getByRole('img', { name: /با QR/ });
  await expect(code).toBeVisible();
  await expect(pay.getByRole('status').filter({ hasText: 'در انتظار پرداخت مشتری' })).toBeVisible();

  // What the QR code says: the server hands the same link to the register.
  const payments = (await (
    await page.request.get('/api/pos/online-payments', { params: { shiftId: await shiftId(page) } })
  ).json()) as { payUrl: string; status: string }[];
  const link = payments.findLast((p) => p.status === 'pending')!.payUrl;
  expect(link).toMatch(/\/pay\/sim\/SIM\w+$/);

  // The customer's phone: a separate browser with no sign-in, on the store network.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const tab = await phone.newPage();
  await tab.goto(new URL(new URL(link).pathname, page.url()).href);
  await expect(tab.getByRole('heading', { name: 'درگاه پرداخت آزمایشی' })).toBeVisible();
  // The gateway sends the payer back to the store's return page (at the server's network address,
  // which this test server, bound to 127.0.0.1, does not answer on: the page is opened here instead).
  const back = tab.waitForRequest(/\/pay\/return\?/);
  await tab.getByRole('button', { name: 'پرداخت' }).click();
  const returned = new URL((await back).url());
  expect(returned.searchParams.get('Status')).toBe('OK');
  const landing = await phone.newPage();
  await landing.goto(new URL(`${returned.pathname}${returned.search}`, page.url()).href);
  await expect(landing.getByRole('heading', { name: /پرداخت انجام شد/ })).toBeVisible();
  await phone.close();

  await expect(page.getByText(/فروش ثبت شد — رسید/)).toBeVisible({ timeout: 10_000 });
  const sales = (await (
    await request.get('/api/sales', { params: { channel: 'pos', pageSize: 1 } })
  ).json()) as { rows: { id: number }[] };
  const sale = (await (await request.get(`/api/sales/${sales.rows[0]!.id}`)).json()) as {
    payments: { method: string; reference: string | null }[];
  };
  expect(sale.payments).toEqual([
    { method: 'online', amount: expect.any(Number), reference: expect.any(String) },
  ]);
  expect(errors).toEqual([]);
});

async function shiftId(page: import('@playwright/test').Page): Promise<number> {
  const shift = (await (await page.request.get('/api/pos/shift')).json()) as { id: number };
  return shift.id;
}
