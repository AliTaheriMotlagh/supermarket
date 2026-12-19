/**
 * The investor deck, rebuilt from tutorial/deck/ with the newest screenshots. Each slide is an HTML
 * file in deck/slides/ (order in deck.json, look in deck.css); `src="shot:NAME"` takes the screenshot
 * NAME.png from this run, or the download site's copy when this run made none. Speaker notes are the
 * slides' <aside> text. Output: deck.pdf, one PNG per slide and notes.fa.md.
 */
import fs from 'node:fs';
import type { Browser } from '@playwright/test';

type DeckOptions = { source: string; shots: string; fallback: string; fonts: string; out: string };

const dataUrl = (file: string, type: string) =>
  `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;

export async function buildDeck(browser: Browser, o: DeckOptions) {
  fs.rmSync(o.out, { recursive: true, force: true });
  fs.mkdirSync(`${o.out}/slides`, { recursive: true });
  const { title, order } = JSON.parse(fs.readFileSync(`${o.source}/deck.json`, 'utf8')) as {
    title: string;
    order: string[];
  };
  const missing = new Set<string>();
  const slides = order.map((id) =>
    fs
      .readFileSync(`${o.source}/slides/${id}.html`, 'utf8')
      .replace(/src="shot:([\w-]+)"/g, (_, name: string) => {
        const file = [`${o.shots}/${name}.png`, `${o.fallback}/${name}.png`].find((f) => fs.existsSync(f));
        if (!file) missing.add(name);
        return file ? `src="${dataUrl(file, 'image/png')}"` : 'src=""';
      }),
  );
  const fonts = ['arabic', 'latin']
    .map(
      (s, i) =>
        `@font-face{font-family:Vazirmatn;src:url(${dataUrl(`${o.fonts}/vazirmatn-${s}-wght-normal.woff2`, 'font/woff2')}) format('woff2');font-weight:100 900${i ? ';unicode-range:U+0000-024F,U+2000-206F' : ''}}`,
    )
    .join('\n');
  const html = `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>${title}</title>
<style>${fonts}
@page{size:1920px 1080px;margin:0}html,body{margin:0}
${fs.readFileSync(`${o.source}/deck.css`, 'utf8')}</style></head><body>${slides.join('\n')}</body></html>`;
  fs.writeFileSync(`${o.out}/deck.html`, html);

  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(`file://${o.out}/deck.html`);
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({ path: `${o.out}/deck.pdf`, width: '1920px', height: '1080px', printBackground: true });
  const notes: string[] = [`# ${title}: یادداشت‌های گوینده\n`];
  for (const [i, id] of order.entries()) {
    const section = page.locator(`section#${id}`);
    await section.screenshot({ path: `${o.out}/slides/${String(i + 1).padStart(2, '0')}-${id}.png` });
    const heading = (await section.locator('.title, .statement, .brand, h1, h2').first().textContent()) ?? id;
    const aside =
      (await section
        .locator('aside')
        .textContent()
        .catch(() => '')) ?? '';
    notes.push(`## ${i + 1}. ${heading.trim()}\n\n${aside.trim()}\n`);
  }
  await page.close();
  fs.writeFileSync(`${o.out}/notes.fa.md`, notes.join('\n'));
  if (missing.size) console.warn(`deck: no screenshot for ${[...missing].join(', ')}`);
}
