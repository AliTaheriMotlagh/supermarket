import { pathToFileURL } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { login } from './helpers.ts';

/** Plays the desktop app's side: answers its commands as `answers` says, records what was asked. */
async function asDesktop(page: Page, answers: Record<string, unknown>) {
  await page.addInitScript((a) => {
    const w = globalThis as unknown as { __TAURI_INTERNALS__: unknown; calls: string[] };
    w.calls = [];
    w.__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => {
        w.calls.push(cmd);
        const answer = (a as Record<string, unknown>)[cmd];
        if (answer && typeof answer === 'object' && 'reject' in answer)
          throw (answer as { reject: string }).reject;
        return answer ?? null;
      },
    };
  }, answers);
}

const setupPage = pathToFileURL(`${process.cwd()}/desktop/setup/index.html`).href;
const info = (mode: string | null) => ({ config: { mode, port: 3000 }, version: '0.4.0' });

test('desktop start: a set-up computer shows only the splash, never the choice of mode', async ({ page }) => {
  await asDesktop(page, { desktop_info: info('server') });
  await page.goto(setupPage);
  await expect(page.getByRole('status', { name: 'در حال باز شدن فروشگاه' })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByRole('heading', { name: 'به سامانه فروشگاه خوش آمدید' })).toBeHidden();
  // No network search on an ordinary start.
  expect(await page.evaluate(() => (globalThis as unknown as { calls: string[] }).calls)).not.toContain(
    'find_servers',
  );
});

test('desktop start: the first start asks the mode; updates are checked only when asked', async ({
  page,
}) => {
  await asDesktop(page, {
    desktop_info: info(null),
    find_servers: [],
    update_check: { currentVersion: '0.4.0', version: null, notes: null, server: false },
  });
  await page.goto(setupPage);
  await expect(page.getByRole('heading', { name: 'به سامانه فروشگاه خوش آمدید' })).toBeVisible();
  expect(await page.evaluate(() => (globalThis as unknown as { calls: string[] }).calls)).not.toContain(
    'update_check',
  );
  await page.getByRole('button', { name: 'بررسی به‌روزرسانی' }).click();
  await expect(page.getByText('نسخه 0.4.0 تازه‌ترین نسخه است.')).toBeVisible();
});

test('in the app: check for updates, see what is new, and hear why an install failed', async ({ page }) => {
  await asDesktop(page, {
    update_check: {
      currentVersion: '0.4.0',
      version: '0.5.0',
      notes: '- **ورود کالا** از اکسل',
      server: true,
    },
    update_progress: { phase: 'downloading', downloaded: 5_242_880, total: 52_428_800, error: null },
    update_install: { reject: 'ارتباط با سایت به‌روزرسانی برقرار نشد.' },
  });
  await login(page, 'manager');
  await page.getByRole('button', { name: /حساب کاربری/ }).click();
  await page.getByRole('menuitem', { name: 'بررسی به‌روزرسانی' }).click();
  const dialog = page.getByRole('dialog', { name: 'به‌روزرسانی برنامه' });
  await expect(dialog.getByText('نسخه ۰.۵.۰ آماده است')).toBeVisible();
  await expect(dialog.getByText('ورود کالا از اکسل')).toBeVisible();
  await expect(dialog.getByText(/این رایانه سرور فروشگاه است/)).toBeVisible();
  await dialog.getByRole('button', { name: 'دریافت و نصب' }).click();
  await expect(dialog.getByText('ارتباط با سایت به‌روزرسانی برقرار نشد.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'تلاش دوباره' })).toBeVisible();
});
