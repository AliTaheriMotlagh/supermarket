// A quote becomes an invoice, a recurring expense is paid when due, a bank statement is reconciled:
// the QuickBooks-style tasks of the back office, end to end on the demo store.
import { expect, test } from '@playwright/test';
import { login, watchErrors } from './helpers.ts';

test('a quote is printed for the customer, then becomes the invoice at its prices', async ({
  page,
  context,
}) => {
  const errors = watchErrors(page);
  await login(page, 'manager');
  await page.goto('/quotes/new');
  const customer = page.getByRole('combobox', { name: /جستجوی مشتری/ });
  await expect(customer).toBeFocused();
  await customer.fill('محمدی');
  await page
    .getByRole('option', { name: /آقای محمدی/ })
    .first()
    .click();
  await page.getByPlaceholder('افزودن کالا: نام، کد یا اسکن بارکد…').fill('01010001');
  await page.getByRole('option').first().click();
  await expect(page.locator('tbody tr').first()).toContainText('شیر کم‌چرب');
  await page.getByLabel('مقدار').first().fill('۱۲');
  await page.getByRole('button', { name: 'ثبت پیش‌فاکتور' }).click();
  await expect(page).toHaveURL(/\/quotes\/\d+$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('پیش‌فاکتور شماره');

  const [print] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('button', { name: 'چاپ' }).click(),
  ]);
  await print.addInitScript(() => {
    window.print = () => {};
  });
  await expect(print.getByRole('heading', { name: 'پیش‌فاکتور' })).toBeVisible();
  await expect(print.getByText(/معتبر است/)).toBeVisible();
  await print.close();

  await page.getByRole('button', { name: 'صدور فاکتور' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'صدور فاکتور' }).click();
  await expect(page).toHaveURL(/\/sales\/\d+$/);
  await expect(page.getByText(/پیش‌فاکتور شماره/)).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('button', { name: 'صدور فاکتور' })).toHaveCount(0);
  await expect(page.getByText('فاکتور شده')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a recurring expense is paid when due and waits for the next month', async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, 'accountant');
  await page.goto('/recurring-expenses');
  await page.getByRole('button', { name: 'هزینه تکراری جدید' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: /عنوان/ }).fill('اجاره انبار');
  await dialog.getByRole('combobox', { name: /حساب هزینه/ }).fill('اجاره');
  await page.getByRole('option', { name: /اجاره/ }).first().click();
  await dialog.getByRole('textbox', { name: /مبلغ هر دوره/ }).fill('12000000');
  await expect(dialog.getByRole('combobox', { name: /^حساب بانکی/ })).not.toHaveText('انتخاب حساب بانکی');
  await dialog.getByRole('button', { name: 'ذخیره' }).click();
  const row = page.getByRole('row', { name: /اجاره انبار/ });
  await expect(row.getByText('سررسیده')).toBeVisible();
  await row.getByRole('button', { name: 'پرداخت' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'ثبت پرداخت' }).click();
  await expect(page.getByText(/^پرداخت [۰-۹]+ ثبت شد$/)).toBeVisible();
  await expect(row.getByText('سررسیده')).toHaveCount(0);
  await expect(row.getByRole('link', { name: /^پرداخت [۰-۹]+$/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a bank statement is saved once its ticked lines agree with its balance, and can be taken back', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await login(page, 'accountant');
  await page.goto('/funds');
  await page.getByRole('tab', { name: 'حساب‌های بانکی' }).click();
  await page.getByRole('row').nth(1).getByRole('button', { name: 'مغایرت‌گیری' }).click();
  await expect(page).toHaveURL(/\/bank-reconciliation\?bank=\d+$/);
  const bank = Number(new URL(page.url()).searchParams.get('bank'));
  const state = await page.evaluate(
    async (id) => (await fetch(`/api/bank-reconciliation?bankAccountId=${id}`)).json(),
    bank,
  );
  expect(state.open.length).toBeGreaterThan(0);
  await page.getByRole('textbox', { name: /مانده پایان صورت‌حساب/ }).fill(String(state.bookBalance / 10));
  const save = page.getByRole('button', { name: 'ثبت مغایرت‌گیری' });
  await expect(save).toBeDisabled();
  await page.getByRole('checkbox', { name: 'علامت همه ردیف‌های نمایش‌داده‌شده' }).check();
  await expect(page.getByText('صورت‌حساب با دفتر می‌خواند')).toBeVisible();
  await save.click();
  await expect(page.getByText('مغایرت‌گیری ثبت شد')).toBeVisible();
  await expect(page.getByText('همه ردیف‌های دفتر تا این تاریخ تطبیق شده‌اند')).toBeVisible();
  await page.getByRole('button', { name: 'برگشت' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'برگشت' }).click();
  await expect(page.getByText('آخرین مغایرت‌گیری برگشت خورد')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'علامت همه ردیف‌های نمایش‌داده‌شده' })).toBeVisible();
  expect(errors).toEqual([]);
});
