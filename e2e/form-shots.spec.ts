// Pictures of the main forms for a pull request's review (before and after), taken only when
// SHOTS_DIR names where to put them: the CI's «form pictures» job runs this on the base and the head.
import { test } from '@playwright/test';
import { login } from './helpers.ts';

const SHOTS = process.env.SHOTS_DIR;
const PAGES: [string, string][] = [
  ['settings-store', '/settings'],
  ['settings-pos', '/settings?part=pos'],
  ['club-rules', '/club/settings'],
  ['product-new', '/products/new'],
  ['party-new', '/parties/new'],
  ['dashboard', '/dashboard'],
];

test('pictures of the forms', async ({ page }) => {
  test.skip(!SHOTS, 'only when SHOTS_DIR is set');
  test.setTimeout(PAGES.length * 15_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await login(page, 'admin', 'admin1234');
  for (const [name, path] of PAGES) {
    await page.goto(path);
    await page.locator('main h1').first().waitFor();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
  }
});
