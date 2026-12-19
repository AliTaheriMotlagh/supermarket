/**
 * The pictures messengers and search engines show for a shared link (Open Graph, 1200×630) and the
 * home-screen icons, for the download site and the marketplace, drawn from HTML so they share the
 * app's font and colours. Run after changing their words or the screenshots they use, and commit
 * the results:
 *
 *   node scripts/og-images.ts          (CHROMIUM_PATH picks a Chromium; the default is Playwright's)
 *
 * Writes site/public/og.jpg, site/public/apple-touch-icon.png, and the same two for the marketplace
 * in src/market/web/assets/.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { BRAND_MARK } from '../src/market/web/html.ts';

const root = resolve(import.meta.dirname, '..');
const fonts = join(root, 'node_modules/@fontsource-variable/vazirmatn/files');
const data = (file: string, type: string) => `data:${type};base64,${readFileSync(file).toString('base64')}`;
const FACES = ['arabic', 'latin']
  .map(
    (s, i) =>
      `@font-face{font-family:V;src:url(${data(`${fonts}/vazirmatn-${s}-wght-normal.woff2`, 'font/woff2')});font-weight:100 900${i ? ';unicode-range:U+0000-024F' : ''}}`,
  )
  .join('');
const appIcon = data(join(root, 'desktop/src-tauri/icons/128x128@2x.png'), 'image/png');
const mark = BRAND_MARK.replace('<svg ', '<svg style="color:#7FD1C9;--mark-eye:#0F2E2D" ');

const BASE = `${FACES}
*{box-sizing:border-box}html,body{margin:0}
body{font-family:V,sans-serif;direction:rtl;color:#F5F7F4;overflow:hidden;background:#0F2E2D}
.og{width:1200px;height:630px;position:relative;background:radial-gradient(circle at 80% 15%,#16625d 0,#0F2E2D 62%);padding:72px 80px;display:flex;flex-direction:column;gap:22px}
.brand{display:flex;align-items:center;gap:20px}
.brand img,.brand svg{width:84px;height:84px;border-radius:20px}
.brand b{font-size:68px;font-weight:800;line-height:1.2}
h1{margin:0;font-size:46px;font-weight:800;line-height:1.5;max-width:640px}
p{margin:0;font-size:28px;line-height:1.7;color:#CFEFEA;max-width:600px}
.chips{display:flex;flex-wrap:wrap;gap:12px;max-width:720px;margin-top:auto}
.chips span{background:rgba(127,209,201,.14);border:2px solid rgba(127,209,201,.35);color:#E3F4F1;border-radius:999px;padding:8px 20px;font-size:24px;font-weight:600}
.url{position:absolute;left:80px;bottom:40px;font-size:24px;color:#7FD1C9;direction:ltr;font-weight:600}
.icon{width:180px;height:180px;display:grid;place-items:center}`;

const siteOg = `<div class="og">
  <div class="brand"><img src="${appIcon}" alt=""><b>سوپرمارکت</b></div>
  <h1>صندوق فروش و حسابداری فروشگاه شما</h1>
  <p>فروش با بارکدخوان، انبار، چک صیادی، حسابداری و سامانه مؤدیان؛ بدون نیاز به اینترنت</p>
  <div class="chips"><span>ویندوز و مک</span><span>تومان و تاریخ شمسی</span><span>آموزش تصویری</span></div>
  <div class="shot"><img src="${data(join(root, 'site/public/img/register.png'), 'image/png')}" alt=""></div>
</div>
<style>.shot{position:absolute;left:-60px;top:140px;width:540px;height:400px;border-radius:22px;overflow:hidden;box-shadow:0 30px 70px rgba(0,0,0,.5);border:6px solid #1e4b48;transform:rotate(-3deg)}
.shot img{width:100%;height:100%;object-fit:cover;object-position:left top}</style>`;

const marketOg = `<div class="og">
  <div class="brand">${mark}<b>بازارچه محله</b></div>
  <h1>خرید از سوپرمارکت‌های محله‌تان، آنلاین</h1>
  <p>سفارش از گوشی، ارسال از خود فروشگاه و پرداخت آنلاین یا هنگام تحویل</p>
  <div class="chips"><span>ارسال از خود فروشگاه</span><span>پرداخت در محل یا آنلاین</span><span>فاکتور آنلاین</span></div>
  <div class="tiles">${['سوپرمارکت', 'میوه و سبزی', 'لبنیات', 'خواربار', 'نوشیدنی', 'شوینده']
    .map((t, i) => `<div class="tile t${i % 3}"><i></i><span>${t}</span></div>`)
    .join('')}</div>
  <div class="url">market.remixt.app</div>
</div>
<style>.tiles{position:absolute;left:70px;top:90px;display:grid;grid-template-columns:repeat(2,190px);gap:22px;transform:rotate(-4deg)}
.tile{height:120px;border-radius:22px;padding:18px;display:flex;flex-direction:column;justify-content:space-between;box-shadow:0 18px 40px rgba(0,0,0,.35)}
.tile i{width:44px;height:44px;border-radius:12px;background:rgba(255,255,255,.35)}
.tile span{font-size:24px;font-weight:700}
.t0{background:#0B7A75}.t1{background:#F6C46B;color:#3b2a06}.t2{background:#E3F4F1;color:#0F2E2D}</style>`;

const touch = (inner: string, bg: string) =>
  `<div class="icon" style="background:${bg}">${inner}</div><style>.icon img,.icon svg{width:132px;height:132px}</style>`;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const shoot = async (html: string, size: { width: number; height: number }, path: string, jpeg = false) => {
  const page = await browser.newPage({ viewport: size });
  await page.setContent(
    `<!doctype html><html lang="fa"><head><meta charset="utf-8"><style>${BASE}</style></head><body>${html}</body></html>`,
  );
  await page.waitForFunction('document.fonts.status === "loaded"');
  await page.screenshot({ path, type: jpeg ? 'jpeg' : 'png', quality: jpeg ? 86 : undefined });
  await page.close();
  console.log(`wrote ${path}`);
};
const og = { width: 1200, height: 630 };
const icon = { width: 180, height: 180 };
await shoot(siteOg, og, join(root, 'site/public/og.jpg'), true);
await shoot(
  touch(`<img src="${appIcon}" alt="">`, '#0B7A75'),
  icon,
  join(root, 'site/public/apple-touch-icon.png'),
);
await shoot(marketOg, og, join(root, 'src/market/web/assets/og.jpg'), true);
await shoot(touch(mark, '#0F2E2D'), icon, join(root, 'src/market/web/assets/apple-touch-icon.png'));
await browser.close();
