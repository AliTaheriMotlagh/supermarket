/** The download site's «تغییرات» page says what the releases say: CHANGELOG.md, every version. */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { changesPage } from '../../../scripts/site-build.ts';

const root = resolve(import.meta.dirname, '../../..');
const log = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');

describe('the changes page', () => {
  const page = changesPage();

  it('has every version of the changelog, newest first', () => {
    const versions = [...log.matchAll(/^## (\S+)/gm)].map((m) => m[1]!);
    expect(versions.length).toBeGreaterThan(0);
    const fa = (v: string) => v.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]!);
    const at = versions.map((v) => page.indexOf(`نسخه ${fa(v)}<`));
    expect(at.every((i) => i > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("has each version's notes, as the release notes have them", () => {
    const first = /^- \*\*([^*]+)\*\*/m.exec(log)![1]!;
    expect(page).toContain(`<strong>${first}</strong>`);
  });

  it('leaves out the note for whoever edits the file', () => {
    expect(page).not.toContain('release-github');
    expect(page).not.toContain('<!-- changes -->');
  });

  it('is linked from the home page', () => {
    expect(readFileSync(join(root, 'site/public/index.html'), 'utf8')).toContain('href="changes/"');
  });
});
