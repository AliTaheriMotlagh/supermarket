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
  await expect(page.getByText(/فروش ثبت شد — رسید/)).toBeVisible();
  await expect(page.getByText('باقی پول مشتری')).toBeVisible();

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
  const scan = page.getByLabel('بارکد یا نام کالا');
  // The shift may still be open from an earlier test.
  const start = page.getByRole('button', { name: 'شروع فروش' });
  await expect(start.or(scan)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(page.getByText(/کالا$/).first()).toBeVisible();
  await scan.fill('ماست');
  await scan.press('Enter');
  await page.keyboard.press('F10');
  const pay = page.getByRole('dialog', { name: 'دریافت وجه' });
  // F7: the card reader takes the whole amount.
  await page.keyboard.press('F7');
  await expect(pay.getByRole('radio', { name: /کارتخوان/ })).toHaveAttribute('aria-checked', 'true');
  await pay.getByRole('button', { name: /به کارتخوان/ }).click();
  await expect(page.getByText(/فروش ثبت شد — رسید/)).toBeVisible({ timeout: 10_000 });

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

test('a lettered barcode scanned with the Persian keyboard layout on finds its product, with Enter or Tab after it', async ({
  page,
  request,
  browserName,
}) => {
  // The scanner's raw key codes are sent through Chrome's DevTools protocol, which WebKit has not.
  test.skip(browserName !== 'chromium', 'sends raw key codes through the Chrome DevTools protocol');
  // The keys are a Windows keyboard layout's; Chrome on macOS turns a raw Tab into its own key event.
  test.skip(process.platform === 'darwin', 'replays the Windows Persian layout, not the macOS one');
  // The manager gives a product the barcode «AB-12».
  await request.post('/api/auth/login', { data: { username: 'manager', password: 'demo1234' } });
  const list = (await (await request.get('/api/products', { params: { q: 'ماست' } })).json()) as {
    rows: { id: number }[];
  };
  const id = list.rows[0]!.id;
  const product = (await (await request.get(`/api/products/${id}`)).json()) as {
    barcodes: { code: string; unitId: number | null }[];
  };
  // A retry finds the barcode already there.
  if (!product.barcodes.some((b) => b.code === 'AB-12')) {
    const put = await request.put(`/api/products/${id}`, {
      data: { ...product, barcodes: [...product.barcodes, { code: 'AB-12', unitId: null }] },
    });
    expect(put.ok(), await put.text()).toBe(true);
  }

  const errors = watchErrors(page);
  await login(page, 'cashier');
  const scan = page.getByLabel('بارکد یا نام کالا');
  // The shift may still be open from an earlier test.
  const start = page.getByRole('button', { name: 'شروع فروش' });
  await expect(start.or(scan)).toBeVisible();
  if (await start.isVisible()) await start.click();
  // Straight away, before the register has its catalog: the scan waits for it.
  await scan.focus();

  // What Chrome receives from a scanner while Windows' Persian layout is on: the physical keys of
  // «AB-12» (Shift for capitals), typing Persian marks and digits, at scanner speed.
  const cdp = await page.context().newCDPSession(page);
  const SHIFT = 8;
  const scanKeys = async (suffix: 'Enter' | 'Tab') => {
    for (const [text, code, modifiers] of [
      ['َ', 'KeyA', SHIFT],
      ['إ', 'KeyB', SHIFT],
      ['-', 'Minus', 0],
      ['۱', 'Digit1', 0],
      ['۲', 'Digit2', 0],
    ] as const) {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: text, code, text, modifiers });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: text, code, modifiers });
    }
    const vk = suffix === 'Enter' ? 13 : 9;
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: suffix,
      code: suffix,
      windowsVirtualKeyCode: vk,
      ...(suffix === 'Enter' ? { text: '\r' } : {}),
    });
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: suffix,
      code: suffix,
      windowsVirtualKeyCode: vk,
    });
  };

  await scanKeys('Enter');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(page.locator('tbody tr').first()).toContainText('ماست');
  await expect(scan).toHaveValue('');

  await scanKeys('Tab');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(page.locator('tbody tr').first().getByTestId('line-qty').first()).toHaveText(/^۲/);
  await expect(scan).toBeFocused();
  await expect(page.getByText(/پیدا نشد/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the invoice discount dialog keeps amount and percent in step and refuses more than the receipt', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await login(page, 'manager');
  await page.goto('/pos');
  await page.getByRole('button', { name: 'شروع فروش' }).click();
  const scan = page.getByLabel('بارکد یا نام کالا');
  await expect(page.getByText(/کالا$/).first()).toBeVisible();
  await scan.fill('2*شیر کم');
  await scan.press('Enter');
  await expect(page.getByText('مبلغ قابل پرداخت').locator('..')).toContainText('۱۰۴,۰۰۰');

  await page.keyboard.press('F7');
  const dialog = page.getByRole('dialog', { name: 'تخفیف فاکتور' });
  const amount = dialog.getByLabel('مبلغ تخفیف');
  const percent = dialog.getByLabel('درصد');
  await percent.fill('10');
  await expect(amount).toHaveValue('۱۰,۴۰۰');
  await expect(dialog).toContainText('۹۳,۶۰۰');

  await amount.fill('200000');
  await expect(dialog.getByText(/از جمع فاکتور .* بیشتر است/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'اعمال' })).toBeDisabled();

  await amount.fill('5200');
  await expect(percent).toHaveValue('۵');
  await dialog.getByRole('button', { name: 'اعمال' }).click();
  await expect(page.getByText('مبلغ قابل پرداخت').locator('..')).toContainText('۹۸,۸۰۰');
  expect(errors).toEqual([]);
});
