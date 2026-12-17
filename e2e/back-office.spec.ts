import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { NAV } from '../src/web/lib/nav.ts';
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

test('on a phone every page renders without sideways scrolling, and explains itself', async ({ browser }) => {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const errors = watchErrors(page);
  await login(page, 'admin', 'admin1234');
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.locator('main h1').first(), path).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(errors, path).toEqual([]);
    // The page itself never scrolls sideways (wide tables scroll inside their own box).
    const overflow = await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { documentElement: { scrollWidth: number } };
        innerWidth: number;
      };
      return g.document.documentElement.scrollWidth - g.innerWidth;
    });
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
  await page.goto('/stocktakes');
  await page.getByRole('button', { name: 'راهنمای این صفحه' }).click();
  await expect(page.getByRole('dialog', { name: 'انبارگردانی' })).toBeVisible();
  await page.close();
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

test('each page explains itself, and its help opens the guide at its section, served by the store server (works offline)', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await login(page, 'manager');
  const failed: string[] = [];
  page.on('response', (r) => r.status() >= 400 && failed.push(`${r.status()} ${r.url()}`));
  await page.goto('/products');
  await page.getByRole('button', { name: 'راهنمای این صفحه' }).click();
  const help = page.getByRole('dialog', { name: 'کالاها' });
  await expect(help.getByText(/ورود از اکسل/)).toBeVisible();
  // The tour can be seen again from the help.
  await help.getByRole('button', { name: 'معرفی برنامه' }).click();
  const tour = page.getByRole('dialog', { name: 'معرفی برنامه' });
  await expect(tour.getByRole('heading', { name: 'خوش آمدید' })).toBeVisible();
  for (let i = 0; i < 4; i++) await tour.getByRole('button', { name: 'بعدی' }).click();
  await tour.getByRole('button', { name: 'شروع کنیم' }).click();
  await expect(tour).toBeHidden();
  await page.getByRole('button', { name: 'راهنمای این صفحه' }).click();
  await page.getByRole('link', { name: 'راهنمای کامل این بخش' }).click();
  await expect(page).toHaveURL(/\/help\/#/);
  await expect(page.getByRole('heading', { name: 'ورود کالا از اکسل یا برنامه دیگر' })).toBeInViewport();
  await expect(page.getByRole('heading', { name: 'راهنمای کاربران', level: 1 })).toBeAttached();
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
  // Focus alone does not open the list (it would cover the form); a click does. With the list for
  // the empty field showing, a scanner types the barcode and Enter at once.
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await add.click();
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
  await page.getByLabel('افزودن همه کالاهای یک گروه').click();
  await page.getByRole('option').nth(2).click();
  await page.getByRole('button', { name: 'افزودن', exact: true }).first().click();
  const counts = page.getByLabel(/^تعداد برچسب/);
  await expect(counts.first()).toBeVisible();
  const products = await counts.count();
  await counts.first().fill('۳');
  await page.getByRole('tab', { name: 'برچسب بارکد' }).click();
  await page.getByLabel('کاغذ یا رول برچسب').click();
  await page.getByRole('option', { name: /۴۰.*۳۰|40.*30/ }).click();
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: `چاپ ${(products + 2).toLocaleString('fa-IR')} برچسب` }).click();
  const print = await popup;
  const labels = print.locator('.break-after-page');
  await expect(labels).toHaveCount(products + 2);
  await expect(labels.locator('svg')).toHaveCount(products + 2);
  expect(errors).toEqual([]);
});

test('signing out returns to the sign-in page, and a remembered sign-in survives closing the browser', async ({
  page,
  context,
}) => {
  await login(page, 'manager');
  // A new window of the same browser profile opens straight into the app.
  const again = await context.newPage();
  await again.goto('/');
  await expect(again.getByRole('button', { name: /حساب کاربری/ })).toBeVisible();
  await again.close();
  await page.getByRole('button', { name: /حساب کاربری/ }).click();
  await page.getByRole('menuitem', { name: 'خروج' }).click();
  await expect(page.getByLabel('نام کاربری')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('نام کاربری')).toBeVisible();
});

test('products come in from a Windows-1256 price list of another program, checked first', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await login(page, 'manager');
  await page.goto('/products');
  await page.getByRole('button', { name: 'ورود از اکسل' }).click();
  // A price list as an old Windows program saves it: Windows-1256, Arabic ي and ك, «;» between cells.
  const csv =
    'نام كالا;قيمت فروش;باركد\r\nزعفران نيم مثقالي آزمايشي;250,000;\r\nكشمش آزمايشي 500 گرمي;98000;\r\n';
  await page.locator('input[type=file]').setInputFiles({
    name: 'price-list.csv',
    mimeType: 'text/csv',
    buffer: windows1256(csv),
  });
  await expect(page.getByText('Windows-1256', { exact: false })).toBeVisible();
  await expect(page.getByLabel('نام کالا', { exact: true })).toHaveText('نام کالا');
  await expect(page.getByRole('cell', { name: 'زعفران نیم مثقالی آزمایشی' })).toBeVisible();
  await page.getByRole('button', { name: 'بررسی بدون ثبت' }).click();
  await expect(page.getByText('نتیجه بررسی (هنوز چیزی ثبت نشده): ۲ کالای تازه')).toBeVisible();
  await page.getByRole('button', { name: 'ورود ۲ ردیف' }).click();
  await expect(page.getByText('ورود انجام شد: ۲ کالای تازه')).toBeVisible();
  await page.goto('/products');
  await page.getByPlaceholder('نام، کد یا بارکد…').fill('کشمش آزمایشی');
  await expect(page.getByRole('cell', { name: /کشمش آزمایشی (500|۵۰۰) گرمی/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('suppliers come in from a file without headings: the user says which column is which', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await login(page, 'manager');
  await page.goto('/parties');
  await page.getByRole('button', { name: 'ورود از اکسل' }).click();
  const csv = 'پخش آزمایشی شمال,09121230001,25000000\r\nپخش آزمایشی جنوب,09121230002,0\r\n';
  await page.locator('input[type=file]').setInputFiles({
    name: 'suppliers.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv),
  });
  await page.getByLabel('ردیف اول عنوان ستون‌هاست').uncheck();
  // The mobile column is known by its numbers; the user picks the name and balance columns.
  await expect(page.getByLabel('موبایل', { exact: true })).toHaveText('ستون ۲');
  await expect(page.getByText('ستون آن را انتخاب کنید')).toBeVisible();
  await page.getByLabel(/^نام \*?$/).click();
  await page.getByRole('option', { name: 'ستون ۱' }).click();
  await expect(page.getByText('نمونه: پخش آزمایشی شمال')).toBeVisible();
  await page.getByLabel('بستانکار', { exact: true }).click();
  await page.getByRole('option', { name: 'ستون ۳' }).click();
  await page.getByLabel('مشتری', { exact: true }).uncheck();
  await page.getByLabel('تأمین‌کننده', { exact: true }).check();
  await page.getByRole('button', { name: 'بررسی بدون ثبت' }).click();
  await expect(
    page.getByText('نتیجه بررسی (هنوز چیزی ثبت نشده): ۲ شخص تازه، ۰ به‌روزرسانی، ۱ مانده اول دوره'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'ورود ۲ ردیف' }).click();
  await expect(page.getByText('ورود انجام شد: ۲ شخص تازه')).toBeVisible();
  await page.goto('/parties');
  await page.getByRole('tab', { name: 'تأمین‌کنندگان' }).click();
  await page
    .getByPlaceholder(/جستجو|نام/)
    .first()
    .fill('پخش آزمایشی شمال');
  await expect(page.getByRole('cell', { name: 'پخش آزمایشی شمال' })).toBeVisible();
  await expect(page.getByRole('row', { name: /پخش آزمایشی شمال.*۲۵,۰۰۰,۰۰۰ بستانکار/ })).toBeVisible();
  // The list goes back out as a file the import reads: same headings, amounts in Toman.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'خروجی اکسل' }).click();
  const file = await (await download).path();
  const text = readFileSync(file, 'utf8');
  expect(text).toContain('کد,نام,حقیقی یا حقوقی,موبایل');
  expect(text).toMatch(/پخش آزمایشی شمال,[^,]*,09121230001,.*,,25000000/);
  expect(errors).toEqual([]);
});

/** Windows-1256 bytes of the Persian/Arabic letters these tests use. */
function windows1256(text: string): Buffer {
  const map: Record<string, number> = {
    ن: 0xe4,
    ا: 0xc7,
    م: 0xe3,
    ك: 0xdf,
    ل: 0xe1,
    ق: 0xde,
    ي: 0xed,
    ت: 0xca,
    ف: 0xdd,
    ر: 0xd1,
    و: 0xe6,
    ش: 0xd4,
    ب: 0xc8,
    د: 0xcf,
    ز: 0xd2,
    ع: 0xda,
    ث: 0xcb,
    آ: 0xc2,
    گ: 0x90,
    ه: 0xe5,
  };
  return Buffer.from(
    [...text].map((ch) => {
      const b = map[ch] ?? ch.charCodeAt(0);
      if (b > 0xff) throw new Error(`no Windows-1256 byte for ${ch}`);
      return b;
    }),
  );
}

// Every staff role opens its home screen and every page of its own menu (as the menu shows it for
// its permissions) without a broken screen, a script error or a server failure.
for (const role of ['cashier', 'manager', 'accountant', 'warehouse', 'purchaser', 'visitor', 'auditor']) {
  test(`${role} opens every page of their menu`, async ({ page }) => {
    const errors = watchErrors(page);
    const broken = page.getByText(/این صفحه باز نشد|این صفحه پیدا نشد|Unexpected Application Error/);
    await login(page, role);
    await page.waitForLoadState('networkidle');
    const home = new URL(page.url()).pathname;
    const me = (await (await page.request.get('/api/auth/me')).json()) as { permissions: string[] };
    const may = new Set(me.permissions);
    const menu = NAV.flatMap((s) => s.items)
      .filter((i) => may.has(i.perm))
      .map((i) => i.to);
    if (role !== 'cashier' && role !== 'visitor') expect(menu.length, role).toBeGreaterThan(3);
    for (const path of [home, ...menu]) {
      if (path !== home) await page.goto(path);
      await page.waitForLoadState('networkidle');
      await expect(broken, `${role} ${path}`).toHaveCount(0);
      if (path !== '/pos' && path !== '/visitor')
        await expect(page.locator('main h1').first(), `${role} ${path}`).toBeVisible();
      expect(errors, `${role} ${path}`).toEqual([]);
    }
  });
}
