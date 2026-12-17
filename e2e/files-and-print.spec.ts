// Export, view, edit and print without Excel; and the store's print layout (قالب چاپ) reaching paper.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { login, watchErrors } from './helpers.ts';

test('a list goes from «خروجی» to the file viewer, is edited, saved as Excel and printed', async ({
  page,
  context,
}) => {
  const errors = watchErrors(page);
  await login(page, 'manager');
  await page.goto('/products');
  await page.getByRole('button', { name: 'خروجی اکسل' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: 'نمایش در برنامه' }).click();
  await dialog.getByRole('button', { name: 'نمایش' }).click();
  await expect(page).toHaveURL(/\/files$/);
  const grid = page.getByRole('grid');
  await expect(grid).toBeVisible();

  // Edit the first cell of the second column from the keyboard, then undo and redo it.
  await grid.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  const editor = page.getByRole('textbox', { name: /^خانه / });
  await editor.fill('کالای ویرایش‌شده');
  await editor.press('Enter');
  await expect(grid).toContainText('کالای ویرایش‌شده');
  await expect(page.getByText('ذخیره نشده')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(grid).not.toContainText('کالای ویرایش‌شده');
  await page.keyboard.press('Control+y');
  await expect(grid).toContainText('کالای ویرایش‌شده');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /ذخیره اکسل/ }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
  const bytes = readFileSync((await download.path())!);
  expect(bytes.subarray(0, 2).toString()).toBe('PK');
  await expect(page.getByText('ذخیره نشده')).toBeHidden();

  const [print] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('button', { name: 'چاپ' }).click(),
  ]);
  await print.addInitScript(() => {
    window.print = () => {};
  });
  await expect(print.locator('table')).toContainText('کالای ویرایش‌شده');
  await print.close();
  expect(errors).toEqual([]);
});

test('the print layout shows in its preview and on the printed invoice', async ({ page, context }) => {
  const errors = watchErrors(page);
  await login(page, 'admin', 'admin1234');
  await page.goto('/print-settings');
  await expect(page.getByRole('heading', { name: 'قالب چاپ' })).toBeVisible();
  await page.getByRole('radio', { name: /فاکتور فروش/ }).click();
  const preview = page.getByTestId('print-preview');
  await expect(preview.getByRole('columnheader', { name: 'کد کالا' })).toBeVisible();
  await page.getByRole('switch', { name: 'ستون کد کالا' }).click();
  await expect(preview.getByRole('columnheader', { name: 'کد کالا' })).toHaveCount(0);
  const terms = `شرایط فروش آزمایشی ${Date.now()}`;
  await page.getByLabel('متن پایین فاکتور').fill(terms);
  await page.getByRole('button', { name: 'ذخیره قالب' }).click();
  await expect(page.getByText('قالب چاپ ذخیره شد')).toBeVisible();

  const [print] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('button', { name: 'چاپ نمونه' }).click(),
  ]);
  await print.addInitScript(() => {
    window.print = () => {};
  });
  // Printed with Persian digits, like every number on paper.
  await expect(print.getByText(terms.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]!))).toBeVisible();
  await expect(print.getByRole('columnheader', { name: 'کد کالا' })).toHaveCount(0);
  await print.close();

  // Put the column back for the other tests.
  await page.getByRole('switch', { name: 'ستون کد کالا' }).click();
  await page.getByLabel('متن پایین فاکتور').fill('');
  await page.getByRole('button', { name: 'ذخیره قالب' }).click();
  await expect(page.getByRole('button', { name: 'ذخیره قالب' })).toBeHidden();
  expect(errors).toEqual([]);
});
