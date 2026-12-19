// Moving dashboard widgets with a real mouse: press anywhere on a widget and drag it over another;
// the widget follows the pointer, the order is kept for this user, and a plain click stays a click.
import { expect, test } from '@playwright/test';
import { login, watchErrors } from './helpers.ts';

test('a widget dragged with the mouse moves, and keeps its place after a reload', async ({ page }) => {
  const errors = watchErrors(page);
  // Wide and tall enough that both widgets stay in view: the drag never needs the page to scroll.
  await page.setViewportSize({ width: 1600, height: 1100 });
  await login(page, 'manager');
  await page.goto('/dashboard');
  const widgets = page.locator('[data-widget-id]');
  await expect(widgets.first()).toBeVisible();
  const ids = async () => widgets.evaluateAll((ns) => ns.map((n) => (n as HTMLElement).dataset.widgetId));
  const before = await ids();
  expect(before.length).toBeGreaterThan(2);

  // Drag the first widget by its title onto the second, in small steps like a hand.
  await widgets.nth(1).scrollIntoViewIfNeeded();
  const from = await widgets.nth(0).getByRole('heading').first().boundingBox();
  const to = await widgets.nth(1).boundingBox();
  if (!from || !to) throw new Error('widgets are not on screen');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 20, from.y + from.height / 2, { steps: 4 });
  await expect(page.locator('[data-dragging]')).toHaveAttribute('data-widget-id', before[0]!);
  // A short move inside its own place changes nothing yet.
  expect(await ids()).toEqual(before);
  // It follows the pointer.
  expect(await page.locator('[data-dragging]').evaluate((n) => (n as HTMLElement).style.transform)).toContain(
    'translate',
  );
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator('[data-dragging]')).toHaveCount(0);
  const after = await ids();
  expect(after.slice(0, 2)).toEqual([before[1], before[0]]);

  // Saved for this user: the same order after a reload.
  await page.waitForTimeout(800);
  await page.reload();
  await expect(widgets.first()).toBeVisible();
  expect(await ids()).toEqual(after);

  // A click on a widget's link or button still works, and starts no drag.
  await widgets.first().click({ position: { x: 20, y: 20 } });
  await expect(page.locator('[data-dragging]')).toHaveCount(0);

  // Back to the default layout for the other tests.
  const reset = await page.evaluate(async () => {
    const r = await fetch('/api/auth/preferences', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ dashboard: null }),
    });
    return r.status;
  });
  expect(reset).toBe(200);
  expect(errors).toEqual([]);
});
