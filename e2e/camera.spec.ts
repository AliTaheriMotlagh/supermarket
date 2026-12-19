// Scanning with a phone's camera, for real: Chrome's fake camera plays a video of a printed barcode,
// and the app reads it the way it reads a phone's camera.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { gtinCheckDigit } from '../src/packages/barcode/index.ts';
import { barcodeModules } from '../src/packages/barcode/svg.ts';
import { login, watchErrors } from './helpers.ts';

const BODY = '626999000123';
const EAN = BODY + gtinCheckDigit(BODY);

/** A few frames of a barcode on white, as Chrome's fake camera takes it (YUV 4:2:0). */
function barcodeVideo(code: string): string {
  const W = 640;
  const H = 480;
  const scale = 4;
  const { modules } = barcodeModules(code);
  const left = Math.floor((W - modules.length * scale) / 2);
  const y = Buffer.alloc(W * H, 235);
  for (let row = 140; row < 340; row++)
    for (let m = 0; m < modules.length; m++)
      if (modules[m] === '1') y.fill(16, row * W + left + m * scale, row * W + left + (m + 1) * scale);
  const chroma = Buffer.alloc((W / 2) * (H / 2) * 2, 128);
  const frame = Buffer.concat([Buffer.from('FRAME\n'), y, chroma]);
  const file = join(mkdtempSync(join(tmpdir(), 'camera-')), 'barcode.y4m');
  writeFileSync(
    file,
    Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), ...Array(10).fill(frame)]),
  );
  return file;
}

// A real phone: the camera button shows on phones and tablets only (src/web/lib/device.ts).
const ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

test.use({
  viewport: { width: 390, height: 844 },
  userAgent: ANDROID,
  isMobile: true,
  hasTouch: true,
  permissions: ['camera'],
  launchOptions: {
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${barcodeVideo(EAN)}`,
    ],
  },
});

test('a visitor adds a product to an order by pointing the phone camera at its barcode', async ({
  page,
  browserName,
}) => {
  test.skip(browserName === 'webkit', 'the fake camera that plays the video is a Chromium feature');
  await login(page, 'manager');
  const made = await page.request.post('/api/products/import', {
    data: { rows: [{ row: 2, name: 'کالای آزمایش دوربین', barcode: EAN, salePrice: 500_000 }] },
  });
  expect(made.ok()).toBe(true);
  await page.context().clearCookies();

  const errors = watchErrors(page);
  await login(page, 'visitor');
  await page.getByRole('button', { name: 'سفارش' }).first().click();
  await page.getByRole('button', { name: 'اسکن با دوربین' }).click();
  const scanner = page.getByRole('dialog', { name: 'اسکن بارکد با دوربین' });
  await expect(scanner.getByText('کالای آزمایش دوربین')).toBeVisible({ timeout: 20_000 });
  await scanner.getByRole('button', { name: 'تمام' }).click();
  await expect(scanner).toBeHidden();
  await expect(page.getByText('کالای آزمایش دوربین')).toBeVisible();
  await expect(page.getByText('جمع (بدون مالیات)')).toBeVisible();
  expect(errors).toEqual([]);
});

test('without the browser’s own detector (as on an iPhone), the built-in reader scans, and a second scan adds one more', async ({
  page,
  browserName,
}) => {
  test.skip(browserName === 'webkit', 'the fake camera that plays the video is a Chromium feature');
  await page.addInitScript(() => {
    delete (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector;
  });
  const errors = watchErrors(page);
  await login(page, 'visitor');
  await page.getByRole('button', { name: 'سفارش' }).first().click();
  await page.getByRole('button', { name: 'اسکن با دوربین' }).click();
  const scanner = page.getByRole('dialog', { name: 'اسکن بارکد با دوربین' });
  await expect(scanner.getByText('کالای آزمایش دوربین')).toBeVisible({ timeout: 20_000 });
  // The same code held in view counts once; shown again after a moment, it is one more.
  await page.waitForTimeout(800);
  await scanner.getByRole('button', { name: 'تمام' }).click();
  await page.getByRole('button', { name: 'اسکن با دوربین' }).click();
  await expect(scanner.getByText('کالای آزمایش دوربین')).toBeVisible({ timeout: 20_000 });
  await scanner.getByRole('button', { name: 'تمام' }).click();
  await expect(page.getByLabel('تعداد')).toHaveValue(/^(2|۲)$/);
  expect(errors).toEqual([]);
});

test('the store server also answers on its HTTPS port, which phones open for the live camera', async ({
  page,
}) => {
  const health = await (await page.request.get('/api/health')).json();
  expect(health.httpsPort).toBe(3544);
  const secure = await page.request.get('https://localhost:3544/api/health', { ignoreHTTPSErrors: true });
  expect((await secure.json()).app).toBe('supermarket');
});
