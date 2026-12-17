import { expect, test } from '@playwright/test';
import { login, watchErrors } from './helpers.ts';

test('the device check reads the scanner, checks the card reader and drives the customer display', async ({
  page,
  context,
}) => {
  const errors = watchErrors(page);
  await login(page, 'manager');
  await page.goto('/devices');
  await expect(page.getByRole('heading', { name: 'آزمایش دستگاه‌ها' })).toBeVisible();

  // A scanner types the code and Enter.
  const box = page.getByLabel('بارکد');
  await box.click();
  await page.keyboard.type('TEST-1234', { delay: 5 });
  await page.keyboard.press('Enter');
  await expect(page.getByText('بارکد برگه آزمایشی درست خوانده شد')).toBeVisible();

  // Whether the register has a card reader (the checkout tests give it the simulator) or not, the
  // check answers without charging anything.
  await page.getByRole('button', { name: 'آزمایش اتصال' }).click();
  await expect(
    page.getByText(/کارتخوان متصل تعریف نشده|شبیه‌ساز کارتخوان آماده است|رابط کارتخوان/),
  ).toBeVisible();

  // The test receipt opens its print view.
  const [receipt] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('button', { name: 'رسید آزمایشی' }).click(),
  ]);
  await expect(receipt.getByText('رسید آزمایشی چاپگر')).toBeVisible();
  await receipt.close();

  const [display] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('button', { name: 'باز کردن نمایشگر' }).click(),
  ]);
  await expect(display.getByText(/خوش آمدید/)).toBeVisible();
  await page.getByRole('button', { name: 'پیام آزمایشی' }).click();
  await expect(display.getByText('نمایشگر مشتری کار می‌کند')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the customer display follows the register: the cart, then the change', async ({ page, context }) => {
  await login(page, 'cashier');
  // The shift may still be open from the checkout tests.
  const start = page.getByRole('button', { name: 'شروع فروش' });
  const scan = page.getByLabel('بارکد یا نام کالا');
  await expect(scan.or(start)).toBeVisible();
  if (await start.isVisible()) await start.click();
  const [display] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('button', { name: 'نمایشگر مشتری' }).click(),
  ]);
  await expect(page.getByText(/کالا$/).first()).toBeVisible();
  await scan.fill('شیر کم');
  await expect(page.getByRole('list', { name: 'نتایج جستجو' }).getByRole('button').first()).toBeVisible();
  await scan.press('Enter');
  await expect(display.getByRole('list', { name: 'اقلام خرید' }).getByRole('listitem')).toHaveCount(1);
  await expect(display.getByText('مبلغ قابل پرداخت').locator('..')).toContainText('۵۲,۰۰۰');
  await page.keyboard.press('F10');
  const pay = page.getByRole('dialog', { name: 'دریافت وجه' });
  await pay.getByRole('button', { name: /^۱۰۰,۰۰۰$/ }).click();
  await pay.getByRole('button', { name: /ثبت فروش/ }).click();
  await expect(display.getByText('سپاس از خرید شما')).toBeVisible();
  await expect(display.getByText(/باقی‌مانده شما/)).toContainText('۴۸,۰۰۰');
});
