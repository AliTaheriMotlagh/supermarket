/**
 * Publishes a desktop release as the GitHub release v<version>: the installers, the signed update
 * bundles, `latest.json` (what installed apps read to update themselves) and `release.json` (what the
 * download page shows). Everything is served by GitHub; the app itself needs no server of ours.
 *
 *   node scripts/release-github.ts <folder with the build outputs> [--target <commit>] [--dry-run]
 *
 * The folder holds (in any sub-folders) what the release workflow's builds produce:
 *   Supermarket_<v>_x64-setup.exe(.sig)       Windows installer, also its update bundle
 *   Supermarket_<v>_aarch64.dmg, Supermarket_<v>_aarch64.app.tar.gz(.sig)   Mac, Apple chip
 *   Supermarket_<v>_x64.dmg, Supermarket_<v>_x64.app.tar.gz(.sig)           Mac, Intel
 * The version is package.json's. Needs gh (logged in, or GH_TOKEN). The release is created as a
 * draft, filled, checked, and only then published, so the apps never see a half-uploaded release.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const REPO = process.env.GITHUB_REPOSITORY ?? 'AliTaheriMotlagh/supermarket';

const dir = process.argv[2];
const dryRun = process.argv.includes('--dry-run');
const targetArg = process.argv.indexOf('--target');
if (!dir) throw new Error('usage: node scripts/release-github.ts <folder> [--target <commit>] [--dry-run]');

const version = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }).version;
const tag = `v${version}`;
const download = (name: string) =>
  `https://github.com/${REPO}/releases/download/${tag}/${encodeURIComponent(name)}`;

const all = (d: string): string[] =>
  readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? all(join(d, n)) : [join(d, n)]));
const files = all(resolve(dir));
const find = (suffix: string) => {
  const name = `Supermarket_${version}_${suffix}`;
  const hit = files.find((f) => basename(f) === name);
  if (!hit) throw new Error(`missing ${name} in ${dir}`);
  return hit;
};

const PLATFORMS = [
  { site: 'windows', updater: 'windows-x86_64', installer: 'x64-setup.exe', bundle: 'x64-setup.exe' },
  { site: 'mac-arm', updater: 'darwin-aarch64', installer: 'aarch64.dmg', bundle: 'aarch64.app.tar.gz' },
  { site: 'mac-intel', updater: 'darwin-x86_64', installer: 'x64.dmg', bundle: 'x64.app.tar.gz' },
] as const;

/** The CHANGELOG.md section of this version: the release notes. */
function notes(): string {
  const log = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
  const start = log.indexOf(`## ${version}`);
  if (start < 0) throw new Error(`CHANGELOG.md has no "## ${version}" section`);
  const body = log.slice(log.indexOf('\n', start) + 1);
  const end = body.search(/^## /m);
  return (end < 0 ? body : body.slice(0, end)).trim();
}

const date = new Date().toISOString();
const release = { version, date, notes: notes(), files: {} as Record<string, unknown> };
const latest = { version, notes: release.notes, pub_date: date, platforms: {} as Record<string, unknown> };
const assets = new Set<string>();

for (const p of PLATFORMS) {
  const installer = find(p.installer);
  const bytes = readFileSync(installer);
  release.files[p.site] = {
    name: basename(installer),
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
  const bundle = find(p.bundle);
  const signature = find(`${p.bundle}.sig`);
  for (const f of [installer, bundle, signature]) assets.add(f);
  latest.platforms[p.updater] = {
    signature: readFileSync(signature, 'utf8').trim(),
    url: download(basename(bundle)),
  };
}

const out = resolve(dir);
writeFileSync(join(out, 'latest.json'), `${JSON.stringify(latest, null, 2)}\n`);
writeFileSync(join(out, 'release.json'), `${JSON.stringify(release, null, 2)}\n`);
writeFileSync(join(out, 'notes.md'), `${release.notes}\n`);
assets.add(join(out, 'latest.json'));
assets.add(join(out, 'release.json'));

console.log(`Publishing ${tag} to github.com/${REPO}${dryRun ? ' (dry run)' : ''}`);
for (const a of assets) console.log(`  ↑ ${basename(a)} (${(statSync(a).size / 1_048_576).toFixed(1)} MB)`);
if (dryRun) process.exit(0);

const gh = (args: string[]) => execFileSync('gh', [...args, '--repo', REPO], { encoding: 'utf8' });
let exists = true;
try {
  gh(['release', 'view', tag, '--json', 'tagName']);
} catch {
  exists = false;
}
if (exists) {
  // A re-run: same version, files replaced.
  gh(['release', 'upload', tag, ...assets, '--clobber']);
} else {
  gh([
    'release',
    'create',
    tag,
    ...assets,
    '--draft',
    '--title',
    tag,
    '--notes-file',
    join(out, 'notes.md'),
    ...(targetArg > 0 ? ['--target', process.argv[targetArg + 1]!] : []),
  ]);
}

// Every file is there with its size before the release becomes visible to apps and the site.
const uploaded = JSON.parse(gh(['release', 'view', tag, '--json', 'assets'])) as {
  assets: { name: string; size: number }[];
};
for (const a of assets) {
  const hit = uploaded.assets.find((u) => u.name === basename(a));
  if (hit?.size !== statSync(a).size) throw new Error(`${basename(a)} did not upload correctly`);
}
gh(['release', 'edit', tag, '--draft=false', '--latest']);
console.log(`✓ https://github.com/${REPO}/releases/tag/${tag}`);
