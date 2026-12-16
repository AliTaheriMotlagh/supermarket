import { expect, test } from '@playwright/test';
import { login } from './helpers.ts';

// After an update, a page opened with the previous version asks for code files the new version no
// longer has. The register must still open (the page reloads itself once), and a screen that truly
// cannot load says so in Persian instead of «Unexpected Application Error!».

test('after an update the register still opens: missing screen code reloads the page once', async ({
  page,
}) => {
  let refused = 0;
  await page.route('**/assets/pos-page-*.js', (route) => {
    if (refused++ === 0) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
    return route.continue();
  });
  const documents: string[] = [];
  page.on('request', (r) => r.resourceType() === 'document' && documents.push(new URL(r.url()).pathname));

  await login(page, 'cashier');
  await expect(page).toHaveURL(/\/pos/);
  // The register is up: its shift is open (from an earlier test) or ready to open.
  await expect(page.getByRole('button', { name: /شروع فروش|بستن شیفت/ })).toBeVisible();
  expect(refused).toBeGreaterThanOrEqual(2);
  // The page was loaded once more (still at «/»: the address changes only once the screen loads).
  expect(documents).toHaveLength(2);
  await expect(page.getByText('Unexpected Application Error')).toHaveCount(0);
});

test('a screen that cannot load at all shows a Persian message with a way out, not a reload loop', async ({
  page,
}) => {
  let asked = 0;
  await page.route('**/assets/pos-page-*.js', (route) => {
    asked++;
    return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
  });
  await login(page, 'cashier');
  await expect(page.getByText('این صفحه باز نشد')).toBeVisible();
  await expect(page.getByRole('button', { name: 'بارگذاری دوباره' })).toBeVisible();
  await expect(page.getByText('Unexpected Application Error')).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect(asked).toBe(2);
});
