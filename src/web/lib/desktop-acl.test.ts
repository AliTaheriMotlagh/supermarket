// The desktop app's commands reach the store's pages only when its capability allows each one by name:
// the pages come from the store server, a remote origin, and Tauri refuses any other command there
// with «Command … not allowed by ACL». The command list, the build script's list and the capability's
// permissions must name the same commands, and every command a page or the setup page calls must be one.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../../..');
const tauri = join(root, 'desktop/src-tauri');
const read = (p: string) => readFileSync(p, 'utf8');

const handler = [
  ...read(join(tauri, 'src/lib.rs'))
    .match(/generate_handler!\[([^\]]*)\]/)![1]!
    .matchAll(/\w+/g),
].map((m) => m[0]);
const built = [
  ...read(join(tauri, 'build.rs'))
    .match(/COMMANDS: &\[&str\] = &\[([^\]]*)\]/)![1]!
    .matchAll(/"(\w+)"/g),
].map((m) => m[1]!);
const capability = JSON.parse(read(join(tauri, 'capabilities/default.json'))) as {
  windows: string[];
  remote: { urls: string[] };
  permissions: string[];
};
const allowed = capability.permissions
  .filter((p) => p.startsWith('allow-'))
  .map((p) => p.slice(6).replace(/-/g, '_'));

/** Every command named in a call to the app from the web app or the setup page. */
function called(): Set<string> {
  const names = new Set<string>();
  const scan = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) scan(p);
      else if (/\.(tsx?|html)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name))
        for (const m of read(p).matchAll(/\b(?:desktop|invoke)(?:<[^>]*>)?\(\s*'([a-z_]+)'/g))
          names.add(m[1]!);
    }
  };
  scan(join(root, 'src/web'));
  scan(join(root, 'desktop/setup'));
  return names;
}

describe('the desktop app lets its pages call its commands', () => {
  it('lists the same commands in the app, its build script and its capability', () => {
    expect(handler.length).toBeGreaterThan(10);
    expect([...built].sort()).toEqual([...handler].sort());
    expect([...allowed].sort()).toEqual([...handler].sort());
  });

  it('has every command a page calls, update checks included', () => {
    const calls = called();
    expect(calls.has('update_check')).toBe(true);
    for (const c of calls) expect(handler, c).toContain(c);
  });

  it('covers the store pages, over http or https, in every window the app opens', () => {
    expect(capability.remote.urls).toEqual(expect.arrayContaining(['http://*:*/*', 'https://*:*/*']));
    expect(capability.windows).toEqual(expect.arrayContaining(['main', 'demo', 'print-*', 'page-*']));
  });
});
