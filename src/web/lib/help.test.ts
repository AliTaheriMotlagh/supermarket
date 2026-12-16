// Every back-office screen has its help, and every help links to a section the guide really has.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { guideAnchor, helpFor, PAGE_HELP } from './help.ts';
import { NAV } from './nav.ts';

const root = new URL('../../../', import.meta.url);
const appRoutes = [...readFileSync(new URL('src/web/app.tsx', root), 'utf8').matchAll(/path: '([^']+)'/g)]
  .map((m) => m[1]!)
  // The back office's screens: not the register, visitor app or print views (full screen, own help).
  .filter((p) => !p.startsWith('/') && p !== '*')
  .map((p) => `/${p}`);
const guideHeadings = [
  ...readFileSync(new URL('docs/user-guide.fa.md', root), 'utf8').matchAll(/^#{2,3} (.+)$/gm),
].map((m) => m[1]!.trim());

describe('help for each screen', () => {
  it('every back-office route and menu item has its help', () => {
    expect(appRoutes.length).toBeGreaterThan(40);
    for (const route of appRoutes) expect(PAGE_HELP[route], route).toBeDefined();
    for (const item of NAV.flatMap((s) => s.items)) expect(helpFor(item.to), item.to).not.toBeNull();
  });

  it('says what the page is for in a few short points', () => {
    for (const [route, help] of Object.entries(PAGE_HELP)) {
      expect(help.points.length, route).toBeGreaterThan(0);
      expect(help.points.length, route).toBeLessThanOrEqual(4);
      for (const p of help.points) expect(p.length, `${route}: ${p}`).toBeLessThan(140);
    }
  });

  it('links to a section the user guide has', () => {
    const anchors = new Set(guideHeadings.map(guideAnchor));
    for (const [route, help] of Object.entries(PAGE_HELP))
      expect(anchors.has(guideAnchor(help.guide)), `${route} → ${help.guide}`).toBe(true);
  });

  it('finds a record page by its pattern, and nothing for an unknown page', () => {
    expect(helpFor('/products/42')?.title).toBe('کالا');
    expect(helpFor('/products/import')?.title).toBe('ورود کالا از اکسل');
    expect(helpFor('/sales/invoice/')?.title).toBe('فاکتور فروش عمده');
    expect(helpFor('/no-such-page')).toBeNull();
  });

  it('anchors match the guide builder (scripts/site-build.ts)', () => {
    expect(guideAnchor('ورود کالا از اکسل یا برنامه دیگر')).toBe('ورود-کالا-از-اکسل-یا-برنامه-دیگر');
    expect(guideAnchor('راه‌اندازی اول (مدیر)')).toBe('راه‌اندازی-اول-مدیر');
  });
});
