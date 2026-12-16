import { expect, test } from '@playwright/test';
import { login, watchErrors } from './helpers.ts';

test('a cashier opens a shift, sells by name search, takes cash with change, and closes the shift', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await login(page, 'cashier');
  await expect(page).toHaveURL(/\/pos/);
  await page.getByRole('button', { name: 'شروع فروش' }).click();

  const scan = page.getByLabel('بارکد یا نام کالا');
  await expect(page.getByText(/کالا$/).first()).toBeVisible();
  await scan.fill('شیر کم');
  await expect(page.getByRole('list', { name: 'نتایج جستجو' }).getByRole('button').first()).toBeVisible();
  await scan.press('Enter');
  await scan.fill('2*شیر کم');
  await scan.press('Enter');
  await expect(page.locator('tbody tr')).toHaveCount(1);

  // 3 × 52,000 Toman, VAT included.
  await expect(page.getByText('مبلغ قابل پرداخت').locator('..')).toContainText('۱۵۶,۰۰۰');
  await page.keyboard.press('F10');
  const pay = page.getByRole('dialog', { name: 'دریافت وجه' });
  await pay.getByRole('button', { name: /^۲۰۰,۰۰۰$/ }).click();
  await expect(pay).toContainText('۴۴,۰۰۰');
  await pay.getByRole('button', { name: /ثبت فروش/ }).click();
  await expect(page.getByText('باقی پول مشتری')).toBeVisible();
  await expect(page.getByText(/^رسید /)).toBeVisible();

  await page.getByRole('button', { name: 'بستن شیفت' }).click();
  const close = page.getByRole('dialog', { name: 'بستن شیفت' });
  await close.getByLabel('نقد شمارش‌شده در کشو').fill('2156000');
  await close.getByRole('button', { name: 'بستن شیفت' }).click();
  await expect(page.getByRole('dialog', { name: /گزارش پایان شیفت/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a card payment is charged on the register card reader and saved with its reference number', async ({
  page,
  request,
}) => {
  // The administrator connects register 1 to the simulated card reader.
  await request.post('/api/auth/login', { data: { username: 'admin', password: 'admin1234' } });
  const registers = (await (await request.get('/api/registers')).json()) as {
    id: number;
    name: string;
    warehouseId: number;
    cashBoxId: number;
    isActive: boolean;
  }[];
  const banks = (await (await request.get('/api/bank-accounts')).json()) as { id: number }[];
  const r = registers[0]!;
  const put = await request.put(`/api/registers/${r.id}`, {
    data: {
      name: r.name,
      warehouseId: r.warehouseId,
      cashBoxId: r.cashBoxId,
      bankAccountId: banks[0]!.id,
      isActive: true,
      cardReader: { driver: 'simulator', timeoutSec: 30 },
    },
  });
  expect(put.ok()).toBe(true);

  const errors = watchErrors(page);
  await login(page, 'cashier');
  await page.getByRole('button', { name: 'شروع فروش' }).click();
  const scan = page.getByLabel('بارکد یا نام کالا');
  await expect(page.getByText(/کالا$/).first()).toBeVisible();
  await scan.fill('ماست');
  await scan.press('Enter');
  await page.keyboard.press('F10');
  const pay = page.getByRole('dialog', { name: 'دریافت وجه' });
  await pay.getByRole('button', { name: 'همه کارتخوان' }).click();
  await pay.getByRole('button', { name: /به کارتخوان/ }).click();
  await expect(page.getByText(/^رسید /)).toBeVisible({ timeout: 10_000 });

  const sales = (await (
    await request.get('/api/sales', { params: { channel: 'pos', pageSize: 1 } })
  ).json()) as { rows: { id: number }[] };
  const sale = (await (await request.get(`/api/sales/${sales.rows[0]!.id}`)).json()) as {
    payments: { method: string; reference: string | null }[];
  };
  expect(sale.payments).toEqual([
    { method: 'card', amount: expect.any(Number), reference: expect.stringMatching(/^\d{12}$/) },
  ]);
  expect(errors).toEqual([]);
});
