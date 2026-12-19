/**
 * What the training video shows, chapter by chapter. The words are in script.fa.md (by key); this
 * file only drives the app, against a fresh demo store, so every run shows the newest version.
 * A chapter that fails is reported and left out; the rest of the video is still made.
 */
import type { BrowserContext, FrameLocator, Locator, Page } from '@playwright/test';

type Cookie = Parameters<BrowserContext['addCookies']>[0][number];

import type { Chapter } from './recorder.ts';

export type User = 'admin' | 'cashier' | 'visitor';

export type Env = {
  /** The marketplace's address, for the online-store chapter. */
  market: string;
  /** The newest login code the marketplace texted (it prints texts to its log in demo mode). */
  smsCode(): Promise<string>;
  /** A connect code issued by the marketplace's operator. */
  connectCode(): Promise<string>;
  /** Saved logins, to switch user in the middle of a chapter. */
  cookies(user: User): Promise<Cookie[]>;
};

export type ChapterDef = {
  id: string;
  /** Who is logged in when the chapter starts; none for the login chapter. */
  user?: User;
  run(c: Chapter, env: Env): Promise<void>;
};

type Scope = Page | FrameLocator;
const btn = (s: Scope, name: string | RegExp) =>
  s.getByRole('button', { name, exact: typeof name === 'string' });
/** A tab, whether the page draws it as a tab or as a button. */
const tab = (p: Page, name: string) =>
  p
    .getByRole('tab', { name, exact: true })
    .or(p.getByRole('button', { name, exact: true }))
    .first();
const nav = (p: Page, name: string) =>
  p
    .getByRole('navigation')
    .getByRole('button', { name, exact: true })
    .or(p.getByRole('navigation').getByRole('link', { name, exact: true }))
    .first();

/** Picks an entry in one of the app's search boxes (supplier, customer, product…). */
async function pick(c: Chapter, box: Locator, text: string, option?: RegExp) {
  await c.type(box, text, { delay: 85, after: 900 });
  const p = c.p;
  if (option) await c.click(p.getByRole('option', { name: option }).first(), { after: 700 });
  else await c.key('Enter', 'Enter', 700);
}

const chapters: ChapterDef[] = [];
const chapter = (id: string, user: User | undefined, run: ChapterDef['run']) =>
  chapters.push({ id, user, run });

// ───────────────────────── 01 ورود و آشنایی با محیط
chapter('01', undefined, async (c) => {
  const p = c.p;
  await p.goto('/');
  await p.getByLabel('نام کاربری').waitFor();
  await c.begin();
  await c.say('welcome');
  await c.say('server');
  await c.say('roles');
  await c.point(btn(p, /صندوقدار/).first());
  await c.point(btn(p, /^حسابدار/).first());
  await c.point(btn(p, /انباردار/).first());
  await c.unring();
  await c.say('demo');
  if (await c.exists(p.getByText('فروشگاه نمونه: با یک لمس', { exact: false })))
    await c.point(p.getByText('فروشگاه نمونه: با یک لمس', { exact: false }).first());
  await c.unring();
  await c.shot('login');
  await c.say('login');
  await c.type(p.getByLabel('نام کاربری'), 'admin');
  await c.type(p.getByLabel('رمز عبور'), 'admin1234', { delay: 60 });
  await c.say('remember');
  await c.point(p.getByText('مرا در این دستگاه به خاطر بسپار'));
  await c.click(btn(p, 'ورود'), { after: 1800 });
  await c.say('dashboard');
  await c.point(p.getByText('فروش امروز', { exact: true }).first());
  await c.unring();
  await c.shot('dashboard');
  await c.say('menu');
  await c.point(p.getByRole('navigation').first());
  await c.unring();
  await c.say('section');
  await c.click(nav(p, 'کالا'), { after: 1200 });
  await c.say('search');
  await c.key('Control+k', 'Ctrl + K', 700);
  await p.keyboard.type('پیش‌فاکتور', { delay: 90 });
  await c.wait(1800);
  await c.key('Escape', 'Esc', 600);
  await c.say('new');
  await c.click(btn(p, 'ثبت جدید'), { after: 1800 });
  await c.key('Escape', 'Esc', 600);
  await c.say('help');
  await c.click(btn(p, 'راهنمای این صفحه'), { after: 2600 });
  await c.key('Escape', 'Esc', 600);
  await c.say('account');
  await c.click(btn(p, /حساب کاربری/).first(), { after: 2400 });
  await c.key('Escape', 'Esc', 600);
  await c.say('live');
});

// ───────────────────────── 02 صندوق فروش
chapter('02', 'cashier', async (c) => {
  const p = c.p;
  await p.goto('/pos');
  await btn(p, 'شروع فروش').waitFor();
  await c.begin();
  await c.say('intro');
  await c.say('shift');
  await c.point(p.getByText('صندوق ۱', { exact: true }).first());
  await c.type(p.getByLabel('پول نقد داخل کشو'), '500000');
  await c.click(btn(p, 'شروع فروش'), { after: 1500 });
  await c.say('screen');
  const scan = p.getByLabel('بارکد یا نام کالا');
  const add = async (q: string) => {
    await c.type(scan, q, { delay: 90, after: 700, click: false, clear: false, ring: false });
    await c.key('Enter', 'Enter', 700);
  };
  await c.say('scan');
  await add('شیر کم');
  await c.say('multi');
  await add('2*ماست');
  await add('نان');
  await add('روغن');
  await c.say('profit');
  await c.point(p.getByText('سود شما از این خرید').first());
  await c.unring();
  await c.shot('register');
  await c.say('rows');
  await c.key('ArrowUp', '↑', 600);
  await c.key('ArrowUp', '↑', 600);
  await c.key('NumpadAdd', '+', 900);
  await c.say('f2');
  await c.key('F2', 'F2', 2600);
  await c.key('Escape', 'Esc', 700);
  await c.say('f4');
  await c.key('F4', 'F4', 2600);
  await c.key('Escape', 'Esc', 700);
  await c.say('pay');
  await c.key('F10', 'F10', 1200);
  const dlg = p.getByRole('dialog', { name: 'دریافت وجه' });
  await c.say('cash');
  await c.click(dlg.getByRole('button', { name: /^[۰-۹,]+$/ }).last(), { after: 1200 });
  await c.shot('payment');
  await c.say('split');
  await c.point(dlg.getByText('پرداخت ترکیبی', { exact: false }).first());
  await c.unring();
  await c.say('done');
  await c.click(dlg.getByRole('button', { name: /ثبت فروش/ }), { after: 2500 });
  await c.say('next');
  await add('نان');
  await c.say('hold');
  await c.key('F8', 'F8', 1500);
  await c.say('recall');
  await c.key('F9', 'F9', 1400);
  await c.click(
    p.getByRole('dialog', { name: 'سبدهای نگه‌داشته' }).getByRole('button', { name: /قلم/ }).first(),
    {
      after: 1200,
    },
  );
  await c.key('F10', 'F10', 1200);
  await c.click(dlg.getByRole('button', { name: /ثبت فروش/ }), { after: 2000 });
  await c.say('return');
  await c.key('F3', 'F3', 3500);
  await c.key('Escape', 'Esc', 700);
  await c.say('offline');
  await c.point(p.getByText(/متصل/).first());
  await c.unring();
  await c.say('close');
  await c.click(btn(p, 'بستن شیفت').first(), { after: 1200 });
  const close = p.getByRole('dialog', { name: 'بستن شیفت' });
  await c.type(close.getByLabel('نقد شمارش‌شده در کشو'), '1200000');
  await c.say('z');
  await c.click(close.getByRole('button', { name: 'بستن شیفت' }), { after: 4000 });
});

// ───────────────────────── 03 کالاها و قیمت‌ها
chapter('03', 'admin', async (c) => {
  const p = c.p;
  await c.go('/products');
  await c.begin();
  await c.say('list');
  await c.point(p.getByRole('table').first());
  await c.unring();
  await c.shot('products');
  await c.say('search');
  await c.type(p.getByRole('searchbox', { name: 'نام، کد یا بارکد' }), 'شیر', { after: 1500 });
  await c.type(p.getByRole('searchbox', { name: 'نام، کد یا بارکد' }), '', { after: 600, ring: false });
  await c.say('new');
  await c.click(btn(p, 'کالای جدید'), { after: 1500 });
  await c.say('name');
  await c.type(p.getByRole('textbox', { name: 'نام کالا' }), 'دوغ محلی ۱ لیتری');
  await c.click(p.getByRole('combobox', { name: 'گروه کالا' }), { after: 700 });
  await c.click(p.getByRole('option', { name: /ماست و دوغ/ }).first(), { after: 700 });
  await c.say('prices');
  await c.type(p.getByRole('textbox', { name: /^قیمت فروش/ }), '48000');
  await c.type(p.getByRole('textbox', { name: /^قیمت عمده/ }), '40000');
  await c.type(p.getByRole('textbox', { name: /^قیمت مصرف‌کننده/ }), '52000');
  await c.say('units');
  await c.click(p.getByRole('tab', { name: 'واحدها و بارکدها' }), { after: 2200 });
  await c.say('save');
  await c.click(btn(p, 'ذخیره').first(), { after: 2200 });
  await c.say('import');
  await c.go('/products/import');
  await c.say('bulk');
  await c.go('/bulk-price');
  await c.type(p.getByRole('textbox', { name: 'درصد تغییر' }), '5', { after: 1500 });
  await c.say('labels');
  await c.go('/labels');
  await c.point(p.getByRole('tab', { name: 'برچسب قیمت قفسه' }));
  await c.point(p.getByRole('tab', { name: 'برچسب بارکد' }));
  await c.unring();
  await c.say('changed');
  await c.say('groups');
  await c.go('/categories');
});

// ───────────────────────── 04 انبار
chapter('04', 'admin', async (c) => {
  const p = c.p;
  await c.go('/stock');
  await c.begin();
  await c.say('stock');
  await c.point(p.getByRole('columnheader', { name: 'ارزش موجودی' }));
  await c.unring();
  await c.say('low');
  await c.click(p.getByRole('checkbox', { name: 'فقط کمتر از حداقل' }), { after: 1800 });
  await c.click(p.getByRole('checkbox', { name: 'فقط کمتر از حداقل' }), { after: 800 });
  await c.say('kardex');
  await c.click(p.getByRole('link', { name: /برنج هاشمی/ }).first(), { after: 2400 });
  await c.say('docs');
  await c.go('/stock-docs');
  await c.point(btn(p, 'سند جدید'));
  await c.unring();
  await c.say('stocktake');
  await c.go('/stocktakes');
  await c.point(btn(p, 'شروع انبارگردانی').first());
  await c.unring();
  await c.say('stocktake2');
  await c.say('warehouses');
  await c.go('/warehouses');
});

// ───────────────────────── 05 خرید
chapter('05', 'admin', async (c) => {
  const p = c.p;
  await c.go('/purchases');
  await c.begin();
  await c.say('list');
  await c.say('new');
  await c.click(btn(p, 'ثبت خرید').first(), { after: 1500 });
  await pick(c, p.getByRole('combobox', { name: /جستجوی تأمین‌کننده/ }), 'کاله');
  await c.say('items');
  const add = p.getByRole('combobox', { name: /افزودن کالا/ });
  await pick(c, add, 'شیر کم');
  await c.type(p.getByRole('textbox', { name: 'مقدار' }).first(), '24');
  await pick(c, add, 'ماست');
  await c.type(p.getByRole('textbox', { name: 'مقدار' }).nth(1), '12');
  await c.say('avg');
  await c.say('save');
  await c.click(btn(p, 'ثبت خرید').last(), { after: 2500 });
  await c.say('return');
});

// ───────────────────────── 06 اشخاص و فروش عمده
chapter('06', 'admin', async (c) => {
  const p = c.p;
  await c.go('/parties');
  await c.begin();
  await c.say('list');
  await c.point(p.getByRole('columnheader', { name: 'مانده حساب' }));
  await c.unring();
  await c.say('new');
  await c.click(btn(p, 'شخص جدید'), { after: 1500 });
  await c.type(p.getByRole('textbox', { name: 'نام', exact: true }), 'فروشگاه زنجیره‌ای ستاره');
  await c.type(p.getByRole('textbox', { name: 'موبایل' }), '09121112233');
  await c.say('credit');
  await c.click(p.getByRole('checkbox', { name: /سقف اعتبار دارد/ }), { after: 800 });
  await c.type(p.getByRole('textbox', { name: 'سقف اعتبار' }), '50000000');
  await c.click(btn(p, 'ذخیره').first(), { after: 2000 });
  await c.say('invoice');
  await c.go('/sales/invoice');
  await pick(c, p.getByRole('combobox', { name: /جستجوی مشتری/ }), 'شاندیز');
  const add = p.getByRole('combobox', { name: /افزودن کالا/ });
  await pick(c, add, 'برنج');
  await pick(c, add, 'روغن جامد');
  await c.say('invoice2');
  await c.point(btn(p, 'صدور فاکتور'));
  await c.unring();
  await c.say('quote');
  await c.go('/quotes');
  await c.point(btn(p, 'پیش‌فاکتور جدید'));
  await c.unring();
});

// ───────────────────────── 07 ویزیتورها
chapter('07', 'visitor', async (c, env) => {
  const p = c.p;
  const f = await c.phone('/visitor', 'ویزیتور، روی گوشی');
  await c.begin();
  await c.say('app');
  await c.say('customers');
  await c.point(f.getByText('سقف اعتبار').first());
  await c.unring();
  await c.say('order');
  await c.click(btn(f, 'سفارش').first(), { after: 1200 });
  const box = f.getByRole('searchbox', { name: /افزودن کالا/ });
  for (const [q, name] of [
    ['برنج', /برنج هاشمی/],
    ['روغن', /روغن مایع/],
  ] as const) {
    await c.type(box, q, { after: 900 });
    await c.click(f.getByRole('button', { name }).first(), { after: 900 });
  }
  await c.click(btn(f, 'بیشتر').first(), { after: 500 });
  await c.click(btn(f, 'بیشتر').first(), { after: 900 });
  await c.shot('visitor', c.p.locator('#phone'));
  await c.say('camera');
  await c.click(btn(f, 'ارسال سفارش'), { after: 2200 });
  // The manager approves it on the office computer.
  await c.ctx.clearCookies();
  await c.ctx.addCookies(await env.cookies('admin'));
  await c.say('approve');
  await c.go('/orders');
  await c.click(p.getByRole('row').nth(1), { after: 1800 });
  if (await c.exists(btn(p, /تأیید/))) await c.point(btn(p, /تأیید/).first());
  await c.unring();
  await c.key('Escape', 'Esc', 600);
  await c.say('commission');
  await c.go('/commissions');
});

// ───────────────────────── 08 خزانه‌داری و چک
chapter('08', 'admin', async (c) => {
  const p = c.p;
  await c.go('/funds');
  await c.begin();
  await c.say('funds');
  await c.click(p.getByRole('tab', { name: 'حساب‌های بانکی' }), { after: 1400 });
  await c.say('list');
  await c.go('/treasury');
  await c.say('new');
  await c.click(btn(p, 'دریافت جدید'), { after: 1500 });
  await pick(c, p.getByRole('combobox', { name: 'شخص' }), 'شاندیز');
  await c.say('methods');
  await c.click(p.getByRole('radio', { name: /کارتخوان یا واریز بانکی/ }).first(), { after: 900 });
  await c.click(p.getByRole('radio', { name: /چک دریافتی/ }).first(), { after: 1400 });
  await c.click(p.getByRole('radio', { name: 'نقد' }).first(), { after: 700 });
  await c.type(p.getByRole('textbox', { name: 'مبلغ' }).first(), '5000000');
  await c.say('save');
  await c.click(btn(p, /ثبت دریافت/), { after: 2500 });
  await c.say('cheques');
  await c.go('/cheques');
  await c.shot('cheques');
  if (await c.exists(btn(p, 'سابقه'))) await c.point(btn(p, 'سابقه').first());
  await c.unring();
  await c.say('recurring');
  await c.go('/recurring-expenses');
  await c.say('recon');
  await c.go('/bank-reconciliation');
});

// ───────────────────────── 09 حسابداری
chapter('09', 'admin', async (c) => {
  const p = c.p;
  await c.go('/vouchers');
  await c.begin();
  await c.say('auto');
  await c.point(p.getByRole('columnheader', { name: 'منبع' }));
  await c.unring();
  await c.say('vouchers');
  await c.click(p.getByRole('row').nth(1), { after: 2200 });
  await c.go('/vouchers');
  await c.say('manual');
  await c.point(btn(p, 'سند جدید'));
  await c.unring();
  await c.say('accounts');
  await c.go('/accounts');
  await c.point(btn(p, 'زیرحساب').first());
  await c.unring();
  await c.say('trial');
  await c.go('/trial-balance');
  await c.shot('trial-balance');
  await c.say('ledger');
  await c.go('/ledger');
  await pick(c, p.getByRole('combobox', { name: 'کد یا نام حساب…' }), 'صندوق');
  await c.wait(1200);
  await c.say('statements');
  await c.go('/statements');
  await c.click(p.getByRole('tab', { name: 'ترازنامه' }), { after: 1600 });
  await c.say('moadian');
  await c.go('/moadian');
  await c.say('year');
  await c.go('/fiscal-years');
});

// ───────────────────────── 10 داشبورد و گزارش‌ها
chapter('10', 'admin', async (c) => {
  const p = c.p;
  await c.go('/dashboard');
  await c.begin();
  await c.say('dash');
  await c.scroll(500);
  await c.scroll(-500);
  await c.say('layout');
  await c.click(btn(p, 'چیدمان'), { after: 1200 });
  await c.say('widgets');
  await c.point(btn(p, /^جابه‌جا کردن/).first());
  await c.point(btn(p, /^تنظیم/).first());
  await c.point(btn(p, 'افزودن ویجت'));
  await c.unring();
  await c.say('done');
  await c.click(btn(p, 'پایان چیدمان'), { after: 1200 });
  await c.say('reports');
  await c.go('/reports');
  await c.shot('reports');
  await c.say('sales');
  await c.go('/reports/sales');
  await c.say('period');
  await c.point(p.getByRole('combobox').first());
  await c.unring();
  await c.say('by');
  if (await c.exists(p.getByRole('combobox', { name: /بر حسب/ })))
    await c.point(p.getByRole('combobox', { name: /بر حسب/ }).first());
  await c.unring();
  await c.say('table');
  if (await c.exists(btn(p, 'جدول'))) await c.click(btn(p, 'جدول').first(), { after: 1600 });
  await c.say('vat');
  await c.go('/reports/vat');
});

// ───────────────────────── 11 چاپ
chapter('11', 'admin', async (c) => {
  const p = c.p;
  await c.go('/print-settings');
  await c.begin();
  await c.say('template');
  await c.say('logo');
  await c.say('width');
  if (await c.exists(p.getByRole('radio', { name: /۵۸/ }))) {
    await c.click(p.getByRole('radio', { name: /۵۸/ }).first(), { after: 1500 });
    await c.click(p.getByRole('radio', { name: /۸۰/ }).first(), { after: 900 });
  }
  await c.say('footer');
  await c.say('a4');
  if (await c.exists(p.getByRole('radio', { name: /فاکتور فروش/ })))
    await c.click(p.getByRole('radio', { name: /فاکتور فروش/ }).first(), { after: 2400 });
  await c.say('test');
  if (await c.exists(btn(p, /چاپ نمونه/))) await c.point(btn(p, /چاپ نمونه/).first());
  await c.unring();
  await c.say('excel');
  await c.go('/files');
});

// ───────────────────────── 12 فروشگاه اینترنتی و بازار
chapter('12', 'admin', async (c, env) => {
  const p = c.p;
  const code = await env.connectCode();
  await c.go('/online/settings');
  await c.begin();
  await c.say('intro');
  await c.say('code');
  await c.type(p.getByLabel('نشانی بازار'), env.market);
  await c.type(p.getByLabel('کد اتصال'), code);
  await c.say('connect');
  await c.click(btn(p, 'اتصال'), { after: 3000 });
  await c.say('connected');
  await c.say('areas');
  const part = (name: string) =>
    p.getByRole('tablist', { name: 'بخش‌های فروشگاه اینترنتی' }).getByRole('tab', { name, exact: true });
  await c.click(part('ارسال'), { after: 900 });
  await c.type(p.getByRole('textbox', { name: 'شهر', exact: true }), 'تهران');
  await c.click(btn(p, 'محله'), { after: 800 });
  await c.type(p.getByRole('textbox', { name: 'محله', exact: true }), 'ونک');
  await c.type(p.getByRole('textbox', { name: 'هزینه ارسال' }), '30000');
  await c.say('pay');
  await c.click(part('پرداخت'), { after: 900 });
  await c.point(p.getByRole('switch', { name: 'پرداخت در محل' }));
  await c.point(p.getByRole('switch', { name: /پرداخت آنلاین/ }));
  await c.unring();
  await c.click(btn(p, 'ذخیره').last(), { after: 1500 });
  await c.say('products');
  await c.go('/online/products');
  for (const group of [/شیر \(/, /ماست و دوغ/, /برنج و حبوبات/, /روغن و قند/]) {
    await c.click(p.getByRole('combobox', { name: 'گروه کالا' }), { after: 500, ring: false });
    await c.click(p.getByRole('option', { name: group }).first(), { after: 600, ring: false });
    await c.click(btn(p, 'فروش همه کالاهای این گروه'), { after: 900 });
  }
  await c.click(p.getByRole('combobox', { name: 'گروه کالا' }), { after: 500, ring: false });
  await c.click(p.getByRole('option', { name: 'همه گروه‌ها' }), { after: 900, ring: false });
  await c.shot('onlinestore');
  await c.go('/online/settings');
  await c.click(btn(p, 'هماهنگی اکنون'), { after: 2500 });

  // The customer's side, on a phone.
  const m = await c.phone(`${env.market}/`, 'مشتری، روی گوشی');
  await c.say('market');
  await c.wait(800);
  await c.click(m.getByRole('link', { name: /^سوپرمارکت نمونه/ }).first(), { after: 1800 });
  await c.shot('market', p.locator('#phone'));
  await c.say('shop');
  await c.click(m.getByRole('button', { name: /افزودن برنج/ }), { after: 700 });
  await c.click(m.getByRole('button', { name: /افزودن دوغ/ }), { after: 700 });
  await c.click(m.getByRole('link', { name: /مشاهده سبد/ }), { after: 1500 });
  await c.click(m.getByRole('link', { name: 'تکمیل سفارش' }), { after: 1500 });
  await c.say('checkout');
  await c.type(m.getByLabel('شماره موبایل'), '09121234567');
  await c.click(btn(m, 'دریافت کد'), { after: 1500 });
  await c.type(m.getByLabel('کد ورود'), await env.smsCode());
  await c.click(btn(m, 'ورود'), { after: 1800 });
  await c.type(m.getByLabel('نام و نام خانوادگی'), 'سارا محمدی');
  await m.getByLabel('محله', { exact: true }).selectOption({ index: 1 });
  await c.type(m.getByLabel('نشانی دقیق'), 'خیابان ونک، کوچه گلستان');
  await c.type(m.getByLabel('پلاک'), '۱۲');
  await c.click(btn(m, 'ثبت سفارش'), { after: 2500 });

  // Back in the shop.
  await c.go('/online');
  await c.say('order');
  const order = p.getByRole('button', { name: /^سفارش ۱۰/ }).first();
  const dlg = p.getByRole('dialog', { name: /^سفارش / });
  if (!(await c.exists(dlg, 3000))) await c.click(order, { after: 1200 });
  await c.say('accept');
  await c.click(dlg.getByRole('button', { name: /پذیرش/ }), { after: 1500 });
  for (const step of ['پیک رفت', 'تحویل شد']) {
    if (!(await c.exists(dlg, 1500))) await c.click(order, { after: 1000 });
    await c.click(dlg.getByRole('button', { name: step }), { after: 1500 });
  }
  await c.say('invoice');
  await c.click(p.getByRole('tab', { name: /تمام‌شده/ }), { after: 1200 });
  await c.click(p.getByRole('row').nth(1).getByRole('link'), { after: 1500 });
  await c.click(btn(p, 'فاکتور آنلاین'), { after: 1200 });
  const share = p.getByRole('dialog', { name: 'فاکتور آنلاین' });
  await c.click(share.getByRole('button', { name: 'ساختن لینک' }), { after: 1500 });
  const url = (await share.getByText(/\/r\//).first().textContent())?.trim() ?? '';
  await c.phone(url, 'فاکتور آنلاین، روی گوشی خریدار');
  await c.wait(2500);
  await c.shot('invoice', p.locator('#phone'));
});

// ───────────────────────── 13 باشگاه مشتریان
chapter('13', 'admin', async (c) => {
  const p = c.p;
  await c.go('/club');
  await c.begin();
  await c.say('club');
  await c.shot('club');
  await c.say('segments');
  for (const tab of await p.getByRole('tab').all()) {
    if ((await p.getByRole('tab').count()) > 6) break;
    await c.click(tab, { after: 900, ring: false });
  }
  await c.say('rules');
  if (await c.exists(btn(p, /قواعد باشگاه/))) await c.point(btn(p, /قواعد باشگاه/).first());
  await c.unring();
  await c.say('sms');
  if (await c.exists(btn(p, /پیامک به مشتریان/))) await c.point(btn(p, /پیامک به مشتریان/).first());
  await c.unring();
  await c.say('register');
});

// ───────────────────────── 14 مدیریت
chapter('14', 'admin', async (c) => {
  const p = c.p;
  await c.go('/settings');
  await c.begin();
  await c.say('settings');
  await c.say('features');
  const section = (name: string) =>
    p.getByRole('tablist', { name: 'بخش‌های تنظیمات' }).getByRole('tab', { name, exact: true });
  await c.click(section('امکانات'), { after: 1600 });
  await c.say('tabs');
  for (const name of ['صندوق فروش', 'مالیات و مؤدیان', 'ترازو و بارکد']) {
    if (await c.exists(section(name), 1000)) await c.click(section(name), { after: 900, ring: false });
  }
  await c.say('registers');
  await c.go('/registers');
  await c.say('users');
  await c.go('/users');
  await c.say('roles');
  await c.click(tab(p, 'نقش‌ها و دسترسی‌ها'), { after: 1800 });
  await c.say('audit');
  await c.go('/audit');
  await c.say('devices');
  await c.go('/devices');
  await c.say('backup');
  await c.go('/settings');
  if (await c.exists(btn(p, /دریافت نسخه پشتیبان/))) await c.point(btn(p, /دریافت نسخه پشتیبان/).first());
  await c.unring();
});

export const CHAPTERS = chapters;
