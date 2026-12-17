// The customer club at the register: a customer joins with their mobile in the customer dialog,
// earns points on the sale, and on a later sale pays part of it with points.
import { expect, test } from '@playwright/test';
import { login, watchErrors } from './helpers.ts';

test('a customer joins at the register, earns points, and pays with them later', async ({
  page,
  request,
}) => {
  const errors = watchErrors(page);
  const mobile = `0912${String(Date.now()).slice(-7)}`;
  await login(page, 'cashier');
  const scan = page.getByLabel('بارکد یا نام کالا');
  const start = page.getByRole('button', { name: 'شروع فروش' });
  await expect(start.or(scan)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(page.getByText(/کالا$/).first()).toBeVisible();

  // Joining: F4, then a new member by mobile and name, chosen for this sale.
  await page.keyboard.press('F4');
  const who = page.getByRole('dialog', { name: 'مشتری این فروش' });
  await who.getByRole('button', { name: 'عضو تازه باشگاه مشتریان' }).click();
  await who.getByLabel('موبایل').fill(mobile);
  await who.getByLabel('نام و نام خانوادگی').fill('نیلوفر آزمایشی');
  await who.getByRole('button', { name: 'عضویت و انتخاب برای این فروش' }).click();
  await expect(who).toBeHidden();
  await expect(page.getByText('نیلوفر آزمایشی').first()).toBeVisible();

  await scan.fill('ماست');
  await scan.press('Enter');
  await page.keyboard.press('F10');
  const pay = page.getByRole('dialog', { name: 'دریافت وجه' });
  // 50 welcome points are below the 100 needed to spend.
  await expect(pay.getByText(/برای پرداخت با امتیاز هنوز کافی نیست/)).toBeVisible();
  await pay.getByRole('button', { name: /ثبت فروش/ }).click();
  await expect(pay).toBeHidden();

  // The manager gives her enough points to spend.
  await request.post('/api/auth/login', { data: { username: 'manager', password: 'demo1234' } });
  const card = await (await request.get('/api/club/find', { params: { mobile } })).json();
  expect(card.points).toBeGreaterThan(50);
  const adjusted = await request.post(`/api/club/members/${card.partyId}/adjust`, {
    data: { points: 1000, note: 'آزمایش' },
  });
  expect(adjusted.ok()).toBe(true);

  // The next sale: found by mobile, half of it paid with points.
  await page.keyboard.press('F4');
  await page
    .getByRole('dialog', { name: 'مشتری این فروش' })
    .getByLabel('جستجوی مشتری')
    .fill(mobile.slice(-7));
  await page.getByRole('option', { name: /نیلوفر آزمایشی/ }).click();
  await scan.fill('ماست');
  await scan.press('Enter');
  await page.keyboard.press('F10');
  await pay.getByRole('switch', { name: /امتیاز/ }).click();
  await pay.getByRole('button', { name: /ثبت فروش/ }).click();
  await expect(pay).toBeHidden();

  const member = await (await request.get(`/api/club/members/${card.partyId}`)).json();
  expect(member.history.map((h: { kind: string }) => h.kind)).toContain('redeem');
  expect(errors).toEqual([]);
});
