/**
 * Publishes a desktop release to the download site: uploads the installers and the signed update
 * bundles to the R2 bucket, then the manifests the site and the installed apps read.
 *
 *   node scripts/release-publish.ts <folder with the build outputs> [--dry-run | --local]
 *
 * The folder holds (in any sub-folders) what the release workflow's builds produce:
 *   Supermarket_<v>_x64-setup.exe(.sig)       Windows installer, also its update bundle
 *   Supermarket_<v>_aarch64.dmg, Supermarket_<v>_aarch64.app.tar.gz(.sig)   Mac, Apple chip
 *   Supermarket_<v>_x64.dmg, Supermarket_<v>_x64.app.tar.gz(.sig)           Mac, Intel
 * The version is package.json's; on a tag build (GITHUB_REF_NAME) the tag must be v<version>.
 * Uses wrangler: logged in locally, or CLOUDFLARE_API_TOKEN in CI. Files go up first and the
 * manifests last, so neither the site nor the updater ever points at a file that is not there yet.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const BUCKET = 'supermarket-downloads';
const SITE = 'https://supermarket.remixt.app';

const dir = process.argv[2];
const dryRun = process.argv.includes('--dry-run');
// --local: into wrangler's local storage, for trying the site with `npm run site:dev`.
const local = process.argv.includes('--local');
if (!dir) throw new Error('usage: node scripts/release-publish.ts <folder> [--dry-run | --local]');

const version = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }).version;
const tag = process.env.GITHUB_REF_NAME;
if (tag?.startsWith('v') && tag !== `v${version}`)
  throw new Error(`tag ${tag} does not match package.json version ${version}`);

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

const CONTENT_TYPES: Record<string, string> = {
  '.exe': 'application/vnd.microsoft.portable-executable',
  '.dmg': 'application/x-apple-diskimage',
  '.gz': 'application/gzip',
  '.json': 'application/json; charset=utf-8',
};
const contentType = (name: string) =>
  CONTENT_TYPES[name.slice(name.lastIndexOf('.'))] ?? 'application/octet-stream';

function put(key: string, path: string) {
  console.log(`  ↑ ${key}`);
  if (dryRun) return;
  execFileSync(
    'npx',
    [
      '--yes',
      'wrangler@4',
      'r2',
      'object',
      'put',
      `${BUCKET}/${key}`,
      '--file',
      path,
      local ? '--local' : '--remote',
      '--content-type',
      contentType(path),
    ],
    {
      cwd: join(root, 'site'),
      env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
      stdio: ['ignore', 'ignore', 'inherit'],
      shell: process.platform === 'win32',
    },
  );
}

/** The CHANGELOG.md section of this version, for the update manifest. */
function notes(): string {
  const log = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
  const start = log.indexOf(`## ${version}`);
  if (start < 0) throw new Error(`CHANGELOG.md has no "## ${version}" section`);
  const body = log.slice(log.indexOf('\n', start) + 1);
  const end = body.search(/^## /m);
  return (end < 0 ? body : body.slice(0, end)).trim();
}

const prefix = `files/v${version}`;
const release = {
  version,
  date: new Date().toISOString(),
  notes: notes(),
  files: {} as Record<string, unknown>,
};
const latest = {
  version,
  notes: release.notes,
  pub_date: release.date,
  platforms: {} as Record<string, unknown>,
};

console.log(`Publishing ${version}${dryRun ? ' (dry run)' : ''}`);
for (const p of PLATFORMS) {
  const installer = find(p.installer);
  const bytes = readFileSync(installer);
  release.files[p.site] = {
    name: basename(installer),
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
  put(`${prefix}/${basename(installer)}`, installer);
  const bundle = find(p.bundle);
  const signature = readFileSync(find(`${p.bundle}.sig`), 'utf8').trim();
  if (bundle !== installer) put(`${prefix}/${basename(bundle)}`, bundle);
  latest.platforms[p.updater] = {
    signature,
    url: `${SITE}/${prefix}/${encodeURIComponent(basename(bundle))}`,
  };
}

const out = resolve(dir);
writeFileSync(join(out, 'latest.json'), `${JSON.stringify(latest, null, 2)}\n`);
writeFileSync(join(out, 'release.json'), `${JSON.stringify(release, null, 2)}\n`);
put('updates/latest.json', join(out, 'latest.json'));
put('release.json', join(out, 'release.json'));
console.log(`✓ ${version} published: ${SITE}`);
