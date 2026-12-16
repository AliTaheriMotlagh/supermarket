import { expect, test } from '@playwright/test';
import { login, watchErrors } from './helpers.ts';

test('a visitor sends an order from the phone and the manager turns it into an invoice', async ({
  browser,
}) => {
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
  const errors = watchErrors(phone);
  await login(phone, 'visitor');
  await expect(phone).toHaveURL(/\/visitor/);
  await phone.getByRole('button', { name: 'سفارش' }).first().click();
  await phone.getByPlaceholder(/افزودن کالا/).fill('ماست');
  await phone.getByRole('button', { name: /ماست/ }).first().click();
  await expect(phone.getByText('جمع (بدون مالیات)')).toBeVisible();
  await phone.getByRole('button', { name: 'ارسال سفارش' }).click();
  await expect(phone.getByRole('button', { name: /در انتظار تأیید/ }).first()).toBeVisible();
  expect(errors).toEqual([]);

  const office = await browser.newPage();
  await login(office, 'manager');
  await office.goto('/orders');
  await office.locator('tbody tr').first().click();
  const dialog = office.getByRole('dialog');
  await dialog.getByRole('button', { name: 'تأیید و صدور فاکتور' }).click();
  await expect(dialog.getByText('فاکتور شده')).toBeVisible();
  await dialog.getByRole('link', { name: 'مشاهده فاکتور' }).click();
  await expect(office).toHaveURL(/\/sales\/\d+/);
});
