/**
 * Makes the training video and the investor deck from the app as it is now:
 *
 *   node tutorial/make.ts            all chapters, then the deck
 *   node tutorial/make.ts 02 12      only these chapters (and the opening and closing cards)
 *
 * It builds the app if dist/ is missing, starts a demo store and a demo marketplace on spare
 * ports with fresh data, records every chapter in Chromium (captions and narration from
 * script.fa.md), and writes to dist/tutorial/:
 *   tutorial.fa.mp4      the whole video, 1920×1080, with chapter marks
 *   tutorial.fa.srt      its captions
 *   chapters/NN.mp4      each chapter on its own
 *   web/                 each chapter light (720p) with a poster, and chapters.json: the download site's player
 *   screenshots/*.png    clean screenshots taken on the way (the deck uses them)
 *   deck/                the deck as PDF and one PNG per slide, plus its speaker notes
 *   report.json          what was made, and any chapter that failed
 *
 * Needs ffmpeg; narration needs edge-tts (pipx install edge-tts), otherwise captions only.
 * TUTORIAL_CHROMIUM picks a Chromium binary; the default is Playwright's.
 */
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type Browser, chromium } from '@playwright/test';
import { CHAPTERS, type Env, type User } from './chapters.ts';
import { buildDeck } from './deck.ts';
import { Chapter, type ChapterMeta, FONT_FACES } from './recorder.ts';
import { durationMs, type Line, narrate, parseScript } from './script.ts';

const root = path.resolve(import.meta.dirname, '..');
const out = path.resolve(process.env.TUTORIAL_OUT ?? `${root}/dist/tutorial`);
const work = `${out}/work`;
const fonts = `${root}/node_modules/@fontsource-variable/vazirmatn/files`;
const storePort = Number(process.env.TUTORIAL_PORT ?? 3310);
const marketPort = storePort + 100;
const base = `http://localhost:${storePort}`;
const market = `http://localhost:${marketPort}`;
const only = process.argv.slice(2);

const fa = (v: string | number) => String(v).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]!);
const ff = (args: string[]) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { stdio: 'inherit' });
const sec = (ms: number) => (ms / 1000).toFixed(3);
const ENCODE = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30'];
const AUDIO = ['-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2'];

function start(cmd: string[], env: Record<string, string>, log: string[]) {
  const child = spawn(process.execPath, cmd, { cwd: root, env: { ...process.env, ...env } });
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => log.push(String(d)));
  return child;
}

async function waitFor(url: string, ms = 90_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (
      await fetch(url)
        .then((r) => r.ok)
        .catch(() => false)
    )
      return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${url} did not come up`);
}

/** A still card (opening, chapter title, end) as a short clip, narrated when narration exists. */
async function card(browser: Browser, html: string, line: Line | undefined, file: string) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.route('**/__tutorial/*.woff2', (r) =>
    r.fulfill({ body: fs.readFileSync(`${fonts}/${path.basename(new URL(r.request().url()).pathname)}`) }),
  );
  await page.route(`${base}/__card`, (r) =>
    r.fulfill({ body: html, contentType: 'text/html; charset=utf-8' }),
  );
  await page.goto(`${base}/__card`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${file}.png` });
  await page.close();
  const audioMs = line?.audioMs ?? 0;
  const dur = Math.max(3500, audioMs + 1300);
  const audio = line?.audio
    ? ['-i', line.audio, '-filter_complex', '[1:a]adelay=500|500,apad[a]', '-map', '0:v', '-map', '[a]']
    : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-map', '0:v', '-map', '1:a'];
  ff([
    ...['-loop', '1', '-framerate', '30', '-i', `${file}.png`],
    ...audio,
    ...['-vf', `fade=in:st=0:d=0.5,fade=out:st=${sec(dur - 500)}:d=0.5`, '-t', sec(dur)],
    ...ENCODE,
    ...AUDIO,
    file,
  ]);
  return dur;
}

const cardHtml = (
  body: string,
) => `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><style>${FONT_FACES}
html,body{margin:0;width:1920px;height:1080px;overflow:hidden}
body{font-family:TutorialFont,sans-serif;color:#F5F7F4;background:radial-gradient(circle at 75% 25%,#13534f,#0F2E2D 65%);display:flex;flex-direction:column;justify-content:center;padding:0 180px;box-sizing:border-box;gap:28px}
.eyebrow{font-size:40px;font-weight:700;color:#7FD1C9;margin:0}
h1{font-size:104px;font-weight:800;line-height:1.35;margin:0}
p{font-size:42px;line-height:1.6;margin:0;color:#CFEFEA}
.brand{position:absolute;bottom:72px;right:180px;font-size:30px;font-weight:700;color:#7FD1C9}
.links{display:flex;gap:40px;margin-top:24px}
.links div{background:#163C3A;border:2px solid #2D6B66;border-radius:28px;padding:28px 40px}
.links b{display:block;font-size:34px;color:#F5F7F4}.links span{font-size:34px;color:#7FD1C9;direction:ltr;display:block}
</style></head><body>${body}</body></html>`;

/** Trims a recorded chapter, lays the narration at the logged times and encodes it at 1080p. */
function assemble(meta: ChapterMeta, file: string) {
  const dur = meta.end - meta.offset;
  const clips = meta.captions.filter((c) => c.audio);
  const inputs = ['-ss', meta.offset.toFixed(3), '-t', dur.toFixed(3), '-i', meta.video];
  for (const c of clips) inputs.push('-i', c.audio!);
  const video = '[0:v]scale=1920:1080:flags=lanczos,setsar=1,fps=30[v]';
  let audio: string;
  if (clips.length) {
    const delayed = clips.map((c, i) => {
      const ms = Math.max(0, Math.round((c.start - meta.offset) * 1000));
      return `[${i + 1}:a]aresample=48000,adelay=${ms}|${ms}[a${i}]`;
    });
    audio = `${delayed.join(';')};${clips.map((_, i) => `[a${i}]`).join('')}amix=inputs=${clips.length}:normalize=0,apad[a]`;
  } else {
    inputs.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
    audio = '[1:a]acopy[a]';
  }
  ff([
    ...inputs,
    ...['-filter_complex', `${video};${audio}`, '-map', '[v]', '-map', '[a]', '-t', dur.toFixed(3)],
    ...ENCODE,
    ...AUDIO,
    file,
  ]);
  return Math.round(dur * 1000);
}

const srtTime = (ms: number) => {
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor(ms / 60_000) % 60;
  const s = Math.floor(ms / 1000) % 60;
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms % 1000, 3)}`;
};

async function main() {
  fs.rmSync(work, { recursive: true, force: true });
  for (const d of [work, `${out}/chapters`, `${out}/screenshots`]) fs.mkdirSync(d, { recursive: true });
  if (!fs.existsSync(`${root}/dist/web/index.html`))
    execFileSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' });

  const { lines, chapters: texts } = parseScript(`${import.meta.dirname}/script.fa.md`);
  const narrated = await narrate(lines, `${out}/.tts-cache`);
  console.log(narrated ? 'narration ready' : 'no narration: captions only');

  // A fresh demo store and marketplace.
  const tmp = fs.mkdtempSync(`${os.tmpdir()}/tutorial-`);
  const marketLog: string[] = [];
  const servers: ChildProcess[] = [
    start(
      ['src/server/main.ts'],
      {
        PORT: String(storePort),
        HTTPS_PORT: '0',
        DATA_DIR: `${tmp}/db`,
        BACKUP_DIR: `${tmp}/backups`,
        ADMIN_PASSWORD: 'admin1234',
        SEED_DEMO: 'true',
      },
      [],
    ),
    start(
      ['src/market/main.ts'],
      {
        MARKET_PORT: String(marketPort),
        MARKET_NAME: 'بازارچه محله',
        MARKET_ADMIN_PASSWORD: 'admin1234',
        MARKET_DATA_DIR: `${tmp}/market`,
        MARKET_DEMO: 'true',
      },
      marketLog,
    ),
  ];
  const stop = () => {
    for (const s of servers) s.kill();
  };
  process.on('exit', stop);
  await waitFor(`${base}/api/health`);
  await waitFor(`${market}/healthz`);

  const browser = await chromium.launch({
    executablePath: process.env.TUTORIAL_CHROMIUM || undefined,
    args: ['--no-sandbox', '--disable-gpu', '--font-render-hinting=none'],
  });
  const logins = new Map<User, string>();
  for (const [user, password] of [
    ['admin', 'admin1234'],
    ['cashier', 'demo1234'],
    ['visitor', 'demo1234'],
  ] as const) {
    const ctx = await browser.newContext({ baseURL: base });
    const p = await ctx.newPage();
    await p.goto('/');
    await p.getByLabel('نام کاربری').fill(user);
    await p.getByLabel('رمز عبور').fill(password);
    await p.getByRole('button', { name: 'ورود', exact: true }).click();
    await p
      .waitForURL((u) => !u.pathname.endsWith('/login') && u.pathname !== '/', { timeout: 15_000 })
      .catch(() => {});
    await p.waitForTimeout(1500);
    const file = `${work}/login-${user}.json`;
    await ctx.storageState({ path: file });
    logins.set(user, file);
    await ctx.close();
  }

  const env: Env = {
    market,
    async smsCode() {
      for (let i = 0; i < 40; i++) {
        const codes = [...marketLog.join('').matchAll(/کد ورود\s*([0-9۰-۹]+)/g)];
        if (codes.length) return codes.at(-1)![1]!;
        await new Promise((r) => setTimeout(r, 250));
      }
      throw new Error('the marketplace sent no login code');
    },
    async connectCode() {
      const p = await browser.newPage();
      await p.goto(`${market}/admin`);
      await p.getByLabel('گذرواژه').fill('admin1234');
      await p.keyboard.press('Enter');
      await p.getByLabel('نام فروشگاه').fill('سوپرمارکت نمونه');
      await p.getByLabel('شهر').fill('تهران');
      await p.getByRole('button', { name: 'ثبت و گرفتن کد اتصال' }).click();
      const code = (await p.locator('p.code').first().textContent())?.trim() ?? '';
      await p.close();
      return code;
    },
    async cookies(user) {
      return JSON.parse(fs.readFileSync(logins.get(user)!, 'utf8')).cookies;
    },
  };

  const title = (id: string) => texts.find((t) => t.id === id)?.title ?? '';
  const segments: {
    file: string;
    ms: number;
    title: string;
    captions: { start: number; end: number; text: string }[];
  }[] = [];
  const failed: { id: string; error: string }[] = [];

  const opening = `${work}/00.mp4`;
  const openMs = await card(
    browser,
    cardHtml(
      `<p class="eyebrow">آموزش تصویری</p><h1>${lines.get('00.title')!.caption}</h1><p>${lines.get('00.subtitle')!.caption}</p>`,
    ),
    lines.get('00.title'),
    opening,
  );
  segments.push({ file: opening, ms: openMs, title: 'شروع', captions: [] });

  for (const def of CHAPTERS) {
    if (only.length && !only.includes(def.id)) continue;
    const n = Number(def.id);
    const name = title(def.id);
    console.log(`chapter ${def.id}: ${name}`);
    const c = new Chapter(def.id, name, {
      browser,
      out: work,
      base,
      fonts,
      tag: `فصل ${fa(n)}: ${name}`,
      lines,
      shots: `${out}/screenshots`,
      storageState: def.user ? logins.get(def.user) : undefined,
    });
    let meta: ChapterMeta;
    try {
      await c.open();
      await def.run(c, env);
      meta = await c.finish();
    } catch (e) {
      const error = `after "${c.step}": ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`;
      console.error(`chapter ${def.id} failed: ${error}`);
      await c.p?.screenshot({ path: `${work}/${def.id}-failed.png` }).catch(() => {});
      await c.ctx?.close().catch(() => {});
      failed.push({ id: def.id, error });
      continue;
    }
    const intro = `${work}/${def.id}-card.mp4`;
    const introMs = await card(
      browser,
      cardHtml(`<p class="eyebrow">فصل ${fa(n)}</p><h1>${lines.get(`${def.id}.title`)?.caption ?? name}</h1>
        <div class="brand">آموزش برنامه‌ی سوپرمارکت</div>`),
      lines.get(`${def.id}.title`),
      intro,
    );
    const body = `${work}/${def.id}-body.mp4`;
    const bodyMs = assemble(meta, body);
    const chapterFile = `${out}/chapters/${def.id}.mp4`;
    fs.writeFileSync(`${work}/${def.id}.txt`, `file '${intro}'\nfile '${body}'\n`);
    ff(['-f', 'concat', '-safe', '0', '-i', `${work}/${def.id}.txt`, '-c', 'copy', chapterFile]);
    segments.push({
      file: chapterFile,
      ms: introMs + bodyMs,
      title: `فصل ${fa(n)}: ${name}`,
      captions: meta.captions
        .filter((cap) => cap.text)
        .map((cap) => ({
          start: introMs + (cap.start - meta.offset) * 1000,
          end: introMs + (cap.end - meta.offset) * 1000,
          text: cap.text,
        })),
    });
  }

  const ending = `${work}/99.mp4`;
  const endMs = await card(
    browser,
    cardHtml(`<h1>${lines.get('99.title')!.caption}</h1>
      <div class="links">
        <div><b>${lines.get('99.download')!.caption}</b><span>${lines.get('99.download-url')!.caption}</span></div>
        <div><b>${lines.get('99.market')!.caption}</b><span>${lines.get('99.market-url')!.caption}</span></div>
      </div>`),
    lines.get('99.title'),
    ending,
  );
  segments.push({ file: ending, ms: endMs, title: 'پایان', captions: [] });

  // The whole video, its chapter marks and its captions.
  fs.writeFileSync(`${work}/all.txt`, segments.map((s) => `file '${s.file}'`).join('\n'));
  ff(['-f', 'concat', '-safe', '0', '-i', `${work}/all.txt`, '-c', 'copy', `${work}/all.mp4`]);
  let at = 0;
  let meta = ';FFMETADATA1\ntitle=آموزش کامل برنامه‌ی سوپرمارکت\n';
  const srt: string[] = [];
  for (const s of segments) {
    meta += `\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=${at}\nEND=${at + s.ms}\ntitle=${s.title}\n`;
    for (const cap of s.captions)
      srt.push(
        `${srt.length + 1}\n${srtTime(Math.round(at + cap.start))} --> ${srtTime(Math.round(at + cap.end))}\n${cap.text}\n`,
      );
    at += s.ms;
  }
  fs.writeFileSync(`${work}/meta.txt`, meta);
  ff([
    ...[
      '-i',
      `${work}/all.mp4`,
      '-i',
      `${work}/meta.txt`,
      '-map',
      '0',
      '-map_metadata',
      '1',
      '-map_chapters',
      '1',
    ],
    ...['-c', 'copy', '-movflags', '+faststart', `${out}/tutorial.fa.mp4`],
  ]);
  fs.writeFileSync(`${out}/tutorial.fa.srt`, srt.join('\n'));

  // Light copies of each chapter for the download site: 720p, small enough to start at once and
  // to seek in without the whole file, the index first (faststart), each with a poster picture.
  fs.mkdirSync(`${out}/web`, { recursive: true });
  const web: { id: string; title: string; file: string; poster: string; seconds: number }[] = [];
  for (const s of segments) {
    const id = path.basename(s.file, '.mp4');
    if (!/^\d\d$/.test(id) || id === '00' || id === '99') continue;
    ff([
      ...['-i', s.file, '-vf', 'scale=1280:-2:flags=lanczos', '-c:v', 'libx264', '-preset', 'medium'],
      ...['-crf', '26', '-profile:v', 'high', '-level', '4.0', '-pix_fmt', 'yuv420p', '-r', '30', '-g', '60'],
      ...[
        '-c:a',
        'aac',
        '-b:a',
        '96k',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-movflags',
        '+faststart',
        `${out}/web/${id}.mp4`,
      ],
    ]);
    ff([
      '-ss',
      '1.5',
      '-i',
      s.file,
      '-frames:v',
      '1',
      '-vf',
      'scale=1280:-2',
      '-q:v',
      '4',
      `${out}/web/${id}.jpg`,
    ]);
    web.push({
      id,
      title: s.title,
      file: `${id}.mp4`,
      poster: `${id}.jpg`,
      seconds: Math.round(s.ms / 1000),
    });
  }
  fs.writeFileSync(`${out}/web/chapters.json`, JSON.stringify(web, null, 2));

  await buildDeck(browser, {
    source: `${import.meta.dirname}/deck`,
    shots: `${out}/screenshots`,
    fallback: `${root}/site/public/img`,
    fonts,
    out: `${out}/deck`,
  });
  await browser.close();
  stop();

  const report = {
    video: 'tutorial.fa.mp4',
    minutes: Math.round(durationMs(`${out}/tutorial.fa.mp4`) / 6000) / 10,
    narration: narrated,
    chapters: segments.map((s) => s.title),
    failed,
  };
  fs.writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2));
  if (!failed.length) fs.rmSync(work, { recursive: true, force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(report);
  if (failed.length) process.exitCode = 1;
}

await main();
