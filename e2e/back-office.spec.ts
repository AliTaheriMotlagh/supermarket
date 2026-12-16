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
