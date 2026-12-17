// Every back-office page keeps the same rules, on a computer, a tablet and a phone: one title, no
// sideways scrolling, every control named, Persian words on buttons and labels, touch targets large
// enough, and the accessibility checks of axe-core. A new page that breaks one of them fails here.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { login, PAGES, watchErrors } from './helpers.ts';

const ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

/** Latin words that belong on a Persian screen: keys, file kinds, and names of things. */
const LATIN_OK = new Set(
  'ctrl enter esc del tab shift alt pdf csv excel xlsx iban pos vat usb lan http https sms api url ean upc code128 windows macos android iphone ipad chrome safari wifi'.split(
    ' ',
  ),
);

/** What is wrong with the page on screen, as short sentences (empty when nothing is). */
function problems(page: Page, phone: boolean) {
  return page.evaluate(
    ({ phone, latinOk }) => {
      const out: string[] = [];
      const main = document.querySelector('main');
      if (!main) return ['no <main>'];
      const h1 = [...main.querySelectorAll('h1')].filter((h) => h.checkVisibility());
      if (h1.length !== 1) out.push(`${h1.length} page titles (h1)`);
      if (document.documentElement.scrollWidth - innerWidth > 1) out.push('the page scrolls sideways');
      const visible = (el: Element) =>
        el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      const short = (el: Element) => el.outerHTML.replace(/\s+/g, ' ').slice(0, 110);
      for (const el of document.querySelectorAll(
        'button, a[href], [role=button], [role=tab], [role=radio], [role=menuitem], [role=switch]',
      )) {
        if (!visible(el)) continue;
        const named =
          el.getAttribute('aria-label') ||
          el.getAttribute('aria-labelledby') ||
          el.getAttribute('title') ||
          (el.textContent ?? '').trim();
        if (!named) out.push(`control without a name: ${short(el)}`);
        const r = el.getBoundingClientRect();
        // WCAG 2.2 target size: at least 24px; on a touch screen, 32px.
        const min = phone ? 32 : 24;
        const inline = el.tagName === 'A' && getComputedStyle(el).display === 'inline';
        if (!inline && (r.width < min || r.height < min) && r.width > 0)
          out.push(`small target ${Math.round(r.width)}×${Math.round(r.height)}: ${short(el)}`);
      }
      const words = (t: string) => t.match(/[A-Za-z][A-Za-z0-9]{2,}/g) ?? [];
      for (const el of main.querySelectorAll(
        'h1, h2, h3, h4, label, button, th, legend, dt, [role=tab], [role=radio], [role=option]',
      )) {
        if (!visible(el) || el.closest('[data-user-data]')) continue;
        for (const w of words(el.textContent ?? ''))
          if (!latinOk.includes(w.toLowerCase())) out.push(`English «${w}» in ${short(el)}`);
      }
      for (const el of main.querySelectorAll<HTMLInputElement>('input[placeholder], textarea[placeholder]'))
        for (const w of words(el.placeholder))
          if (!latinOk.includes(w.toLowerCase())) out.push(`English «${w}» in a placeholder: ${short(el)}`);
      return [...new Set(out)];
    },
    { phone, latinOk: [...LATIN_OK] },
  );
}

const SIZES = [
  { name: 'computer', viewport: { width: 1440, height: 900 }, phone: false },
  { name: 'tablet', viewport: { width: 820, height: 1180 }, phone: false, touch: true },
  { name: 'phone', viewport: { width: 390, height: 844 }, phone: true, touch: true },
] as const;

for (const size of SIZES) {
  test(`every page keeps the rules on a ${size.name}`, async ({ browser }) => {
    test.setTimeout(240_000);
    const context = await browser.newContext({
      viewport: size.viewport,
      hasTouch: 'touch' in size,
      isMobile: size.phone,
      ...(size.phone ? { userAgent: ANDROID } : {}),
    });
    const page = await context.newPage();
    const errors = watchErrors(page);
    await login(page, 'admin', 'admin1234');
    const found: string[] = [];
    for (const path of PAGES) {
      await page.goto(path);
      await expect(page.locator('main h1').first(), path).toBeVisible();
      await page.waitForLoadState('networkidle');
      for (const p of await problems(page, size.phone)) found.push(`${path}: ${p}`);
      if (size.name === 'computer') {
        const axe = await new AxeBuilder({ page })
          .include('main')
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          // Contrast is checked by the palette's own validator (theme.css); axe misreads blended tokens.
          .disableRules(['color-contrast'])
          .analyze();
        for (const v of axe.violations)
          found.push(`${path}: axe ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target.join(' ')}`);
      }
      expect(errors, path).toEqual([]);
    }
    if (found.length) console.log(`${size.name}:\n${found.join('\n')}`);
    expect(found).toEqual([]);
    await context.close();
  });
}
