/**
 * The download site's pages (site/) give messengers and search engines a full preview of a shared
 * link: the same set of tags on every page, in Persian, with the picture scripts/og-images.ts makes.
 */
import { readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const SITE = 'https://alitaherimotlagh.github.io/supermarket/';
const meta = (file: string) => {
  const page = readFileSync(join(root, file), 'utf8');
  const out: Record<string, string> = {};
  for (const m of page.matchAll(/<meta (?:property|name)="([^"]+)" content="([^"]*)" \/>/g))
    out[m[1]!] = m[2]!;
  return { page, m: out };
};

/** Width and height of a JPEG, from its first start-of-frame marker. */
function jpegSize(file: string) {
  const b = readFileSync(file);
  for (let i = 2; i < b.length; ) {
    const marker = b[i + 1]!;
    const length = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc3)
      return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
    i += 2 + length;
  }
  return null;
}

describe('link previews of the download site', () => {
  for (const [file, url] of [
    ['site/public/index.html', SITE],
    ['site/guide.html', `${SITE}guide/`],
    ['site/changes.html', `${SITE}changes/`],
  ] as const) {
    it(`${file} has the full set of tags`, () => {
      const { page, m } = meta(file);
      expect(page).toContain(`<link rel="canonical" href="${url}" />`);
      expect(m['og:url']).toBe(url);
      expect(m['og:locale']).toBe('fa_IR');
      expect(m['og:site_name']).toBe('سوپرمارکت');
      expect(m['og:image']).toBe(`${SITE}og.jpg`);
      expect(m['twitter:image']).toBe(`${SITE}og.jpg`);
      expect(m['twitter:card']).toBe('summary_large_image');
      expect([m['og:image:width'], m['og:image:height']]).toEqual(['1200', '630']);
      expect(m['og:title']).toBe(m['twitter:title']);
      expect(m['og:description']).toBe(m['twitter:description']);
      expect(m['og:description']!.length).toBeLessThanOrEqual(200);
      expect(page).toMatch(/<link rel="apple-touch-icon" href="(\.\.\/)?apple-touch-icon\.png" \/>/);
    });
  }

  it('its picture is 1200×630 and small enough for every messenger', () => {
    const og = join(root, 'site/public/og.jpg');
    expect(jpegSize(og)).toEqual({ width: 1200, height: 630 });
    expect(statSync(og).size).toBeLessThan(300_000);
    expect(jpegSize(join(root, 'src/market/web/assets/og.jpg'))).toEqual({ width: 1200, height: 630 });
  });
});
