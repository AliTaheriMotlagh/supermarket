import { expect, test } from '@playwright/test';
import { login, watchErrors } from './helpers.ts';

// Every back-office screen renders for the administrator, without script errors or server failures.
const PAGES = [
  '/dashboard',
  '/sales',
  '/sales/invoice',
  '/shifts',
  '/orders',
  '/commissions',
  '/products',
  '/products/new',
  '/categories',
  '/catalog-setup',
  '/bulk-price',
  '/labels',
  '/stock',
  '/kardex',
  '/stock-docs',
  '/stock-docs/new',
  '/stocktakes',
  '/warehouses',
  '/purchases',
  '/purchases/new',
  '/parties',
  '/parties/new',
  '/funds',
  '/treasury',
  '/treasury/new?kind=receipt',
  '/treasury/new?kind=payment',
  '/cheques',
  '/vouchers',
  '/vouchers/new',
  '/accounts',
  '/trial-balance',
  '/ledger',
  '/statements',
  '/fiscal-years',
  '/moadian',
  '/reports/sales',
  '/reports/vat',
  '/reports/valuation',
  '/settings',
  '/registers',
  '/users',
  '/audit',
];

test('admin sees every back-office page', async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, 'admin', 'admin1234');
  await expect(page).toHaveURL(/dashboard/);
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.locator('main h1').first(), path).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(errors, path).toEqual([]);
  }
});

test('the trial balance of the demo books balances, and a row opens its ledger', async ({ page }) => {
  await login(page, 'accountant');
  await page.goto('/trial-balance');
  await expect(page.getByText('تراز است')).toBeVisible();
  await page.locator('tbody tr').first().click();
  await expect(page).toHaveURL(/ledger\?/);
  await expect(page.getByText('مانده پایان دوره')).toBeVisible();
});

test('an unknown address shows the not-found page', async ({ page }) => {
  await login(page, 'admin', 'admin1234');
  await page.goto('/no-such-page');
  await expect(page.getByText('این صفحه پیدا نشد')).toBeVisible();
});

test('the user guide opens from the top bar, served by the store server (works offline)', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await login(page, 'manager');
  const failed: string[] = [];
  page.on('response', (r) => r.status() >= 400 && failed.push(`${r.status()} ${r.url()}`));
  await page.getByRole('link', { name: 'راهنما' }).click();
  await expect(page).toHaveURL(/\/help\/$/);
  await expect(page.getByRole('heading', { name: 'راهنمای کاربران', level: 1 })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'فهرست راهنما' }).getByRole('link')).not.toHaveCount(0);
  const picture = page.getByRole('img', { name: /صندوق فروش/ }).first();
  await picture.scrollIntoViewIfNeeded();
  // Pictures load lazily: wait until this one has arrived from the server.
  await expect
    .poll(() => picture.evaluate((i) => (i as unknown as { naturalWidth: number }).naturalWidth))
    .toBeGreaterThan(0);
  await page.getByRole('link', { name: 'بازگشت به برنامه' }).click();
  await expect(page).not.toHaveURL(/help/);
  expect(errors).toEqual([]);
  expect(failed).toEqual([]);
});

test('a barcode scanned into an invoice adds its own product, even when Enter comes before the search', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await login(page, 'purchaser');
  await page.goto('/purchases/new');
  const add = page.getByPlaceholder('افزودن کالا: نام، کد یا اسکن بارکد…');
  await expect(add).toBeFocused();
  // The list for the empty field is showing; a scanner types the barcode and Enter at once.
  await expect(page.getByRole('listbox').getByRole('option').first()).toBeVisible();
  await add.fill('6260100316768');
  await add.press('Enter');
  await expect(page.locator('tbody tr').first()).toContainText('ماست کم‌چرب');
  await expect(page.locator('tbody tr')).toHaveCount(2); // the line and the «add» row
  expect(errors).toEqual([]);
});

test('the demo store offers one-tap sign-in as each role and says it is a demo', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'سوپرمارکت نمونه' })).toBeVisible();
  await page.getByRole('button', { name: /صندوقدار/ }).click();
  await expect(page).toHaveURL(/\/pos/);
  await expect(page.getByRole('note')).toContainText('نسخه نمایشی');
  expect(errors).toEqual([]);
});

test('labels for a whole category print one per page on a label roll, typed counts in Persian digits', async ({
  page,
  context,
}) => {
  const errors = watchErrors(page);
  // The print view prints on its own; here the test reads it instead.
  await context.addInitScript(() => {
    (globalThis as unknown as { print: () => void }).print = () => {};
  });
  await login(page, 'manager');
  await page.goto('/labels');
  await page.getByLabel('افزودن همه کالاهای یک گروه').selectOption({ index: 2 });
  await page.getByRole('button', { name: 'افزودن', exact: true }).first().click();
  const counts = page.getByLabel(/^تعداد برچسب/);
  await expect(counts.first()).toBeVisible();
  const products = await counts.count();
  await counts.first().fill('۳');
  await page.getByRole('tab', { name: 'برچسب بارکد' }).click();
  await page.getByLabel('کاغذ یا رول برچسب').selectOption('40x30');
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: `چاپ ${(products + 2).toLocaleString('fa-IR')} برچسب` }).click();
  const print = await popup;
  const labels = print.locator('.break-after-page');
  await expect(labels).toHaveCount(products + 2);
  await expect(labels.locator('svg')).toHaveCount(products + 2);
  expect(errors).toEqual([]);
});
