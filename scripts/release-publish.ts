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
 * The version is package.json's, and never older than the one already published.
 * Uses wrangler: logged in locally, or CLOUDFLARE_API_TOKEN in CI. Files go up first and the
 * manifests last, so neither the site nor the updater ever points at a file that is not there yet;
 * at the end every file is read back from the public site.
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

/** -1, 0 or 1, comparing "1.2.10" with "1.2.9" numerically. */
function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.-]/).map(Number);
  const pb = b.split(/[.-]/).map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

function put(key: string, path: string) {
  console.log(`  ↑ ${key}`);
  if (dryRun) return;
  // Uploads of large files over a poor connection fail now and then: try three times.
  for (let attempt = 1; ; attempt++) {
    try {
      upload(key, path);
      return;
    } catch (e) {
      if (attempt === 3) throw e;
      console.log(`    retrying (${attempt})`);
    }
  }
}

/** A release file, skipped when the site already serves it with the same size (a re-run). */
async function putFile(key: string, path: string) {
  if (online) {
    const res = await fetch(`${SITE}/${key}`, { method: 'HEAD' }).catch(() => null);
    if (res?.ok && Number(res.headers.get('content-length')) === statSync(path).size)
      return console.log(`  = ${key} (already there)`);
  }
  put(key, path);
}

function upload(key: string, path: string) {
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
      // A stalled upload is retried rather than waited on forever.
      timeout: 20 * 60_000,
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

/** A release never goes below the version installed apps already have (the updater only moves up). */
async function checkLive() {
  const res = await fetch(`${SITE}/release.json`, { cache: 'no-store' });
  if (res.status === 404) return console.log('  no release published yet');
  if (!res.ok) throw new Error(`${SITE}/release.json: ${res.status}`);
  const live = ((await res.json()) as { version: string }).version;
  const order = compareVersions(version, live);
  if (order < 0) throw new Error(`${version} is older than the published ${live}`);
  console.log(order === 0 ? `  republishing ${live}` : `  published now: ${live}`);
}

/** Reads back every file from the public site: same size, and the manifests name this version. */
async function verify(names: string[]) {
  for (const name of names) {
    const res = await fetch(`${SITE}/${prefix}/${encodeURIComponent(name)}`, { method: 'HEAD' });
    const size = Number(res.headers.get('content-length'));
    if (!res.ok || size !== statSync(files.find((f) => basename(f) === name)!).size)
      throw new Error(`${name} is not served correctly (${res.status}, ${size} bytes)`);
  }
  for (const path of ['release.json', 'updates/latest.json']) {
    const live = (await (await fetch(`${SITE}/${path}`, { cache: 'no-store' })).json()) as {
      version: string;
    };
    if (live.version !== version) throw new Error(`${path} names ${live.version}, not ${version}`);
  }
  console.log(`  ✓ ${names.length} files and both manifests verified on ${SITE}`);
}

const online = !dryRun && !local;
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

console.log(`Publishing ${version}${dryRun ? ' (dry run)' : local ? ' (local)' : ''}`);
if (online) await checkLive();
const uploaded: string[] = [];
for (const p of PLATFORMS) {
  const installer = find(p.installer);
  const bytes = readFileSync(installer);
  release.files[p.site] = {
    name: basename(installer),
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
  await putFile(`${prefix}/${basename(installer)}`, installer);
  uploaded.push(basename(installer));
  const bundle = find(p.bundle);
  const signature = readFileSync(find(`${p.bundle}.sig`), 'utf8').trim();
  if (bundle !== installer) {
    await putFile(`${prefix}/${basename(bundle)}`, bundle);
    uploaded.push(basename(bundle));
  }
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
if (online) await verify(uploaded);
console.log(`✓ ${version} published: ${SITE}`);
