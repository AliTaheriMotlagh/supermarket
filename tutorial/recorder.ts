/**
 * Recording helpers for the training video: one recorded browser context per chapter, with a caption
 * bar, a visible cursor, highlight rings and key badges drawn into the page. Captions come from
 * script.fa.md by key; each caption stays up at least as long as its narration clip, and the moment
 * it appears is logged so the narration can be laid on the video at the same time.
 */
import fs from 'node:fs';
import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';
import type { Line } from './script.ts';

export type CaptionLog = { key: string; start: number; end: number; text: string; audio: string | null };
export type ChapterMeta = {
  id: string;
  title: string;
  video: string;
  /** Seconds of video before `begin()`, trimmed when the chapter is assembled. */
  offset: number;
  end: number;
  captions: CaptionLog[];
};

/** The caption font, served by the recorder at /__tutorial/ on every origin. */
export const FONT_FACES =
  "@font-face{font-family:TutorialFont;src:url(/__tutorial/vazirmatn-arabic-wght-normal.woff2) format('woff2');font-weight:100 900}" +
  "@font-face{font-family:TutorialFont;src:url(/__tutorial/vazirmatn-latin-wght-normal.woff2) format('woff2');font-weight:100 900;unicode-range:U+0000-024F,U+2000-206F,U+2190-21FF}";

/** Injected into every page: the caption bar, cursor, ring and key badge, kept above dialogs. */
function overlayScript(tag: string) {
  return `(() => {
  if (window.top !== window) return;
  const css = \`
${FONT_FACES}
:where(#__cap,#__tag,#__ring,#__key,#__cur){margin:0;inset:auto;overflow:visible;border:0;padding:0;background:transparent;color:inherit;width:auto;height:auto}
#__cap{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);max-width:1080px;width:max-content;background:rgba(15,23,42,.9);color:#fff;font:600 26px/1.75 TutorialFont,'Vazirmatn Variable',Vazirmatn,sans-serif;padding:12px 30px;border-radius:18px;direction:rtl;text-align:center;pointer-events:none;box-shadow:0 12px 34px rgba(0,0,0,.35);transition:opacity .3s;border:1px solid rgba(255,255,255,.12)}
#__cap b{color:#5eead4;font-weight:800}
#__cap.empty{opacity:0}
#__tag{position:fixed;right:16px;bottom:22px;background:#0f766e;color:#fff;font:700 16px/1.6 TutorialFont,'Vazirmatn Variable',sans-serif;padding:6px 14px;border-radius:12px;direction:rtl;pointer-events:none;box-shadow:0 6px 18px rgba(15,118,110,.35)}
#__tag:empty{display:none}
#__cur{position:fixed;left:0;top:0;width:30px;height:30px;pointer-events:none;filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))}
#__cur.down{transform:scale(.82)}
#__ring{position:fixed;pointer-events:none;border:3px solid #f59e0b;border-radius:12px;box-shadow:0 0 0 6px rgba(245,158,11,.25),0 0 24px rgba(245,158,11,.5);opacity:0;transition:opacity .25s}
#__ring.on{opacity:1}
#__key{position:fixed;left:24px;bottom:26px;pointer-events:none;background:#fff;color:#0f172a;font:800 24px/1 TutorialFont,'Vazirmatn Variable',sans-serif;padding:12px 18px;border-radius:12px;border:2px solid #cbd5e1;border-bottom-width:5px;box-shadow:0 8px 20px rgba(0,0,0,.25);opacity:0;transition:opacity .2s;direction:ltr}
#__key.on{opacity:1}
html.__hide #__cap,html.__hide #__tag,html.__hide #__ring,html.__hide #__key,html.__hide #__cur{display:none!important}\`;
  const s = sessionStorage;
  const install = () => {
    if (document.getElementById('__cap') || !document.body) return;
    const st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);
    const make = (id) => { const e = document.createElement('div'); e.id = id; e.setAttribute('popover', 'manual'); return e; };
    const ring = make('__ring'), cap = make('__cap'), tag = make('__tag'), key = make('__key'), cur = make('__cur');
    cur.innerHTML = '<svg viewBox="0 0 24 24" width="30" height="30"><path d="M3 2l16 9.5-7 1.6-3.6 6.4z" fill="#111827" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    const els = [ring, cap, tag, key, cur];
    document.body.append(...els);
    // Dialogs and popovers sit in the top layer; showing ours again puts them above the newest one.
    const raise = () => { for (const e of els) { try { if (e.matches(':popover-open')) e.hidePopover(); e.showPopover(); } catch {} } };
    raise();
    let last = '';
    setInterval(() => {
      const n = [...document.querySelectorAll('dialog[open],[popover]:popover-open')].filter((d) => !els.includes(d)).length + '';
      if (n !== last) { last = n; raise(); }
    }, 150);
    window.__setCap(s.getItem('__cap') || '');
    tag.textContent = ${JSON.stringify(tag)};
    cur.style.left = (s.getItem('__cx') || 800) + 'px';
    cur.style.top = (s.getItem('__cy') || 450) + 'px';
  };
  window.__setCap = (html) => {
    s.setItem('__cap', html);
    const c = document.getElementById('__cap'); if (!c) return;
    c.innerHTML = html; c.classList.toggle('empty', !html);
  };
  window.__moveCur = (x2, y2, ms) => new Promise((res) => {
    const cur = document.getElementById('__cur'); if (!cur) return res();
    const x1 = parseFloat(cur.style.left) || 800, y1 = parseFloat(cur.style.top) || 450, t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms), e = k < .5 ? 2*k*k : 1 - Math.pow(-2*k+2, 2)/2;
      cur.style.left = (x1 + (x2-x1)*e) + 'px'; cur.style.top = (y1 + (y2-y1)*e) + 'px';
      if (k < 1) requestAnimationFrame(step); else { s.setItem('__cx', x2); s.setItem('__cy', y2); res(); }
    };
    requestAnimationFrame(step);
  });
  window.__ring = (b) => {
    const r = document.getElementById('__ring'); if (!r) return;
    if (!b) { r.classList.remove('on'); return; }
    Object.assign(r.style, { left: (b.x-6)+'px', top: (b.y-6)+'px', width: (b.width+12)+'px', height: (b.height+12)+'px' });
    r.classList.add('on');
  };
  window.__key = (t) => { const k = document.getElementById('__key'); if (!k) return; k.textContent = t; k.classList.add('on'); clearTimeout(window.__kt); window.__kt = setTimeout(() => k.classList.remove('on'), 1400); };
  window.__down = (d) => { const c = document.getElementById('__cur'); if (c) c.classList.toggle('down', d); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
  new MutationObserver(install).observe(document.documentElement, { childList: true });
})();`;
}

declare global {
  interface Window {
    __setCap(html: string): void;
    __moveCur(x: number, y: number, ms: number): Promise<void>;
    __ring(box: { x: number; y: number; width: number; height: number } | null): void;
    __key(text: string): void;
    __down(down: boolean): void;
  }
}

const phoneHtml = (
  src: string,
  note: string,
) => `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8">
<style>${FONT_FACES}
html,body{margin:0;height:100%;background:radial-gradient(circle at 70% 30%,#13534f,#0f2e2d 70%);font-family:TutorialFont,sans-serif;overflow:hidden}
.wrap{position:absolute;top:22px;left:50%;transform:translateX(-50%);width:390px;height:740px;border-radius:44px;padding:12px;background:#0b1514;box-shadow:0 30px 80px rgba(0,0,0,.55),inset 0 0 0 2px #2b3c3a}
iframe{width:390px;height:740px;border:0;border-radius:34px;background:#fff;display:block}
.note{position:absolute;top:60px;right:120px;width:300px;color:#d7efec;font-size:28px;font-weight:700;line-height:1.7}</style></head>
<body><div class="note">${note}</div><div class="wrap"><iframe id="phone" src="${src}"></iframe></div></body></html>`;

/** Caption markup: **bold** in the script becomes highlighted text on screen. */
export const toHtml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
const readMs = (text: string) => Math.max(2600, text.replace(/\*\*/g, '').length * 72 + 900);

export type ChapterOptions = {
  browser: Browser;
  out: string;
  base: string;
  /** Folder with Vazirmatn's woff2 files (from @fontsource-variable/vazirmatn), for the captions. */
  fonts: string;
  /** Shown in the corner while the chapter plays. */
  tag: string;
  storageState?: string;
  viewport?: { width: number; height: number };
  lines: Map<string, Line>;
  shots: string;
};

export class Chapter {
  ctx!: BrowserContext;
  p!: Page;
  private log: CaptionLog[] = [];
  private capUntil = 0;
  private t0 = 0;
  private startAt: number | null = null;
  /** Pages the chapter shows that the app does not have: title cards and the phone frame. */
  private pages = new Map<string, string>();
  /** The last caption shown, to say where a chapter failed. */
  step = '';
  /** The caption on screen, put back after the page changes origin. */
  private capHtml = '';
  private framed = new Set<string>();

  readonly id: string;
  readonly title: string;
  private o: ChapterOptions;

  constructor(id: string, title: string, o: ChapterOptions) {
    this.id = id;
    this.title = title;
    this.o = o;
  }

  async open() {
    const dir = `${this.o.out}/${this.id}`;
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const viewport = this.o.viewport ?? { width: 1600, height: 900 };
    this.ctx = await this.o.browser.newContext({
      viewport,
      baseURL: this.o.base,
      locale: 'fa-IR',
      timezoneId: 'Asia/Tehran',
      storageState: this.o.storageState,
      recordVideo: { dir, size: viewport },
    });
    await this.ctx.addInitScript(overlayScript(this.o.tag));
    await this.ctx.route('**/__tutorial/*.woff2', (r) =>
      r.fulfill({
        body: fs.readFileSync(`${this.o.fonts}/${new URL(r.request().url()).pathname.split('/').pop()}`),
        contentType: 'font/woff2',
      }),
    );
    await this.ctx.route('**/__tutorial/page*', (r) => {
      const name = new URL(r.request().url()).searchParams.get('name') ?? '';
      return r.fulfill({ body: this.pages.get(name) ?? '', contentType: 'text/html; charset=utf-8' });
    });
    this.p = await this.ctx.newPage();
    this.p.setDefaultTimeout(15_000);
    this.t0 = Date.now();
    return this.p;
  }

  /** Marks where the chapter's video starts; anything before (logins, set-up) is trimmed. */
  async begin() {
    await this.p.waitForTimeout(600);
    this.startAt = Date.now();
  }

  private now() {
    return (Date.now() - this.t0) / 1000;
  }

  /** Waits until the caption on screen has been read (and spoken). */
  async settle() {
    const left = this.capUntil - Date.now();
    if (left > 0) await this.p.waitForTimeout(left);
  }

  /**
   * Shows the caption with this key from the script. The actions that follow run while it is on
   * screen; the next `say` (or the chapter's end) waits until it has been read and spoken.
   */
  async say(key: string, extraMs = 0, { show = true } = {}) {
    const line = this.o.lines.get(`${this.id}.${key}`);
    if (!line) throw new Error(`script.fa.md has no line ${this.id}.${key}`);
    this.step = key;
    await this.settle();
    const last = this.log.at(-1);
    if (last) last.end = this.now();
    this.capHtml = show ? toHtml(line.caption) : '';
    await this.recap();
    const text = show ? line.caption.replace(/\*\*/g, '') : '';
    this.log.push({ key, start: this.now(), end: 0, text, audio: line.audio });
    const spoken = line.audioMs ? line.audioMs + 450 : 0;
    this.capUntil = Date.now() + Math.max(readMs(line.caption), spoken) + extraMs;
  }

  private async recap() {
    await this.p.evaluate((h) => window.__setCap(h), this.capHtml).catch(() => {});
  }

  wait(ms: number) {
    return this.p.waitForTimeout(ms);
  }

  async point(loc: Locator, { ms = 650, ring = true } = {}) {
    await loc.scrollIntoViewIfNeeded().catch(() => {});
    const b = await loc.boundingBox();
    if (!b) return;
    const x = b.x + b.width / 2;
    const y = b.y + b.height / 2;
    await this.p.evaluate(([x, y, ms]) => window.__moveCur(x, y, ms), [x, y, ms] as const);
    await this.p.mouse.move(x, y);
    if (ring) {
      await this.p.evaluate((b) => window.__ring(b), b);
      await this.p.waitForTimeout(550);
    }
  }

  /** Whether the element shows up soon; for steps that depend on what the demo data holds. */
  async exists(loc: Locator, ms = 2500) {
    return loc
      .first()
      .waitFor({ state: 'visible', timeout: ms })
      .then(() => true)
      .catch(() => false);
  }

  /** Shows a page made by the tutorial itself (a title card), on the given origin. */
  async card(html: string, origin = this.o.base) {
    const name = `card${this.pages.size}`;
    this.pages.set(name, html);
    await this.p.goto(`${origin}/__tutorial/page?name=${name}`);
    await this.recap();
    await this.p.waitForTimeout(400);
  }

  /**
   * Shows `url` inside a phone-sized frame in the middle of the screen, so a phone screen gets the
   * same captions and cursor as the rest. Returns the frame to find elements in.
   */
  async phone(url: string, note = '') {
    const origin = new URL(url, this.o.base).origin;
    if (!this.framed.has(origin)) {
      this.framed.add(origin);
      // Let the page be shown in the frame, even if it asks browsers not to.
      await this.ctx.route(
        (u) => u.origin === origin && !u.pathname.startsWith('/__tutorial/'),
        async (r) => {
          if (r.request().resourceType() !== 'document') return r.fallback();
          const res = await r.fetch();
          const headers = { ...res.headers() };
          delete headers['x-frame-options'];
          const csp = headers['content-security-policy'];
          if (csp) headers['content-security-policy'] = csp.replace(/frame-ancestors[^;]*;?/, '');
          return r.fulfill({ response: res, headers });
        },
      );
    }
    const name = `phone${this.pages.size}`;
    this.pages.set(name, phoneHtml(new URL(url, this.o.base).href, note));
    await this.p.goto(`${origin}/__tutorial/page?name=${name}`);
    await this.recap();
    const frame = this.p.frameLocator('#phone');
    await this.p.waitForTimeout(1500);
    return frame;
  }

  async unring() {
    await this.p.evaluate(() => window.__ring(null)).catch(() => {});
  }

  async click(loc: Locator, { after = 700, ring = true } = {}) {
    await this.point(loc, { ring });
    await this.p.evaluate(() => window.__down(true)).catch(() => {});
    await this.p.waitForTimeout(120);
    await this.unring();
    await loc.click();
    await this.p.evaluate(() => window.__down(false)).catch(() => {});
    await this.p.waitForTimeout(after);
  }

  async type(
    loc: Locator,
    text: string,
    { delay = 75, clear = true, after = 400, click = true, ring = true } = {},
  ) {
    await this.point(loc, { ring });
    await this.unring();
    if (click) await loc.click();
    if (clear) await loc.fill('');
    await loc.pressSequentially(text, { delay });
    await this.p.waitForTimeout(after);
  }

  async key(key: string, label = key, after = 800) {
    await this.p.evaluate((t) => window.__key(t), label).catch(() => {});
    await this.p.waitForTimeout(250);
    await this.p.keyboard.press(key);
    await this.p.waitForTimeout(after);
  }

  async go(path: string) {
    await this.p.goto(path);
    await this.recap();
    await this.p.waitForLoadState('networkidle').catch(() => {});
    await this.p.waitForTimeout(700);
  }

  async scroll(dy: number, steps = 14) {
    for (let i = 0; i < steps; i++) {
      await this.p.mouse.wheel(0, dy / steps);
      await this.p.waitForTimeout(45);
    }
    await this.p.waitForTimeout(500);
  }

  /** A clean screenshot (no caption or cursor) for the slide deck; `el` narrows it to one element. */
  async shot(name: string, el?: Locator) {
    const hide = (on: boolean) =>
      this.p.evaluate((on) => document.documentElement.classList.toggle('__hide', on), on).catch(() => {});
    await hide(true);
    await this.p.waitForTimeout(150);
    const path = `${this.o.shots}/${name}.png`;
    await (el ? el.screenshot({ path }) : this.p.screenshot({ path }));
    await hide(false);
  }

  async finish(): Promise<ChapterMeta> {
    await this.settle();
    const last = this.log.at(-1);
    if (last) last.end = this.now();
    await this.p.evaluate(() => window.__setCap('')).catch(() => {});
    await this.p.waitForTimeout(700);
    const end = this.now();
    const video = this.p.video();
    await this.ctx.close();
    const meta: ChapterMeta = {
      id: this.id,
      title: this.title,
      video: (await video?.path()) ?? '',
      offset: this.startAt ? (this.startAt - this.t0) / 1000 : 0,
      end,
      captions: this.log,
    };
    fs.writeFileSync(`${this.o.out}/${this.id}/meta.json`, JSON.stringify(meta, null, 2));
    return meta;
  }
}
