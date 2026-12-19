import { expect, type Page } from '@playwright/test';

export async function login(page: Page, username: string, password = 'demo1234') {
  await page.goto('/');
  await page.getByLabel('نام کاربری').fill(username);
  await page.getByLabel('رمز عبور').fill(password);
  await page.getByRole('button', { name: 'ورود' }).click();
  await expect(page.getByLabel('نام کاربری')).toBeHidden();
  // Signed in, the app moves from «/» to the user's start page; a test's own goto must not race it.
  await page.waitForURL((url) => url.pathname !== '/');
}

/** Collects uncaught errors and failed API calls; a page that renders with one of these is broken. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('Failed to load resource'))
      errors.push(`console: ${m.text()}`);
  });
  page.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
  });
  return errors;
}

/** Every back-office screen (the administrator sees them all). */
export const PAGES = [
  '/dashboard',
  '/sales',
  '/sales/invoice',
  '/quotes',
  '/quotes/new',
  '/shifts',
  '/orders',
  '/commissions',
  '/online',
  '/online/products',
  '/online/settings',
  '/club',
  '/club/campaigns',
  '/club/settings',
  '/products',
  '/products/new',
  '/products/import',
  '/parties/import',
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
  '/recurring-expenses',
  '/bank-reconciliation',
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
  '/reports/people',
  '/settings',
  '/print-settings',
  '/registers',
  '/devices',
  '/files',
  '/welcome',
  '/users',
  '/audit',
];
