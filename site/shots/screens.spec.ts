import { expect, test } from '@playwright/test';
import { login } from '../../e2e/helpers.ts';

const out = (name: string) => new URL(`../public/img/${name}.png`, import.meta.url).pathname;

test('register', async ({ page }) => {
  await login(page, 'cashier');
  await page.getByRole('button', { name: 'شروع فروش' }).click();
  const scan = page.getByLabel('بارکد یا نام کالا');
  for (const item of ['شیر کم', '2*ماست', 'نان', 'روغن']) {
    await scan.fill(item);
    await expect(page.getByRole('list', { name: 'نتایج جستجو' }).getByRole('button').first()).toBeVisible();
    await scan.press('Enter');
  }
  await expect(page.locator('tbody tr')).toHaveCount(4);
  await page.screenshot({ path: out('register') });
  await page.keyboard.press('F10');
  const pay = page.getByRole('dialog', { name: 'دریافت وجه' });
  await pay
    .getByRole('button', { name: /^[۰-۹,]+$/ })
    .last()
    .click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: out('payment') });
});

test('back office', async ({ page }) => {
  await login(page, 'admin', 'admin1234');
  for (const [path, name] of [
    ['/dashboard', 'dashboard'],
    ['/reports', 'reports'],
    ['/products', 'products'],
    ['/trial-balance', 'trial-balance'],
    ['/cheques', 'cheques'],
    ['/club', 'club'],
  ] as const) {
    await page.goto(path);
    await expect(page.locator('main h1').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(500);
    await page.screenshot({ path: out(name) });
  }
});

test('visitor phone', async ({ browser }) => {
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    deviceScaleFactor: 2,
    colorScheme: 'light',
  });
  await login(phone, 'visitor');
  await expect(phone).toHaveURL(/\/visitor/);
  await phone.waitForLoadState('networkidle');
  await phone.screenshot({ path: out('visitor') });
});
