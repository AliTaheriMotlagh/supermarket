/**
 * The download site's training video: chapters played from the site itself (tutorial/, made by
 * tutorial/make.ts and added by scripts/site-build.ts --tutorial), with a clear message and a retry
 * when a chapter does not load, and the full video of the release when the site has no chapters.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const page = readFileSync(join(root, 'site/public/index.html'), 'utf8');

describe('the training video on the download site', () => {
  it('plays inline on phones and loads only what it needs', () => {
    const video = /<video [^>]*id="tut-video"[^>]*>/.exec(page)?.[0] ?? '';
    expect(video).toContain('playsinline');
    expect(video).toContain('preload="metadata"');
    expect(video).toContain('controls');
    expect(video).toContain('poster=');
  });

  it('lists the chapters, plays them from the site, and falls back to the full video', () => {
    expect(page).toContain('id="tut-chapters"');
    expect(page).toContain("fetch('tutorial/chapters.json'");
    expect(page).toContain('`tutorial/${c.file}`');
    expect(page).toContain('/latest/download/tutorial.fa.mp4');
  });

  it('says so in Persian when a chapter does not load, with a retry', () => {
    expect(page).toMatch(/id="tut-error" role="alert" hidden/);
    expect(page).toContain('ویدیو بارگذاری نشد');
    expect(page).toContain('id="tut-retry"');
  });

  it('offers no caption file to download (the captions are in the picture)', () => {
    expect(page).not.toContain('tutorial.fa.srt');
  });

  it('site-build puts the chapters under /tutorial/', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tut-'));
    mkdirSync(join(dir, 'web'));
    writeFileSync(join(dir, 'web/chapters.json'), '[]');
    execFileSync(process.execPath, [join(root, 'scripts/site-build.ts'), '--tutorial', join(dir, 'web')], {
      cwd: root,
      stdio: 'ignore',
    });
    expect(readFileSync(join(root, 'site/dist/tutorial/chapters.json'), 'utf8')).toBe('[]');
  });
});
