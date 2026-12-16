/**
 * Mirrors the release published on the download site to a GitHub release, the second source for
 * users whose network cannot reach the site, and for the apps' second update address.
 *
 *   node scripts/release-mirror.ts [--target <commit>]       (needs gh, logged in or GH_TOKEN)
 *
 * Reads release.json and updates/latest.json from supermarket.remixt.app, downloads every installer
 * and update bundle (checking the installers' SHA-256 against release.json), writes the .sig files,
 * and a latest.json whose addresses point at the GitHub release itself. Creates the release
 * v<version> (tagging --target when the tag does not exist yet) or replaces its files.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SITE = 'https://supermarket.remixt.app';
const REPO = process.env.GITHUB_REPOSITORY ?? 'AliTaheriMotlagh/supermarket';
const root = resolve(import.meta.dirname, '..');

interface Release {
  version: string;
  notes: string;
  files: Record<string, { name: string; size: number; sha256: string }>;
}
interface Latest {
  version: string;
  notes: string;
  pub_date: string;
  platforms: Record<string, { signature: string; url: string }>;
}

const json = async <T>(path: string): Promise<T> => {
  const res = await fetch(`${SITE}/${path}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${SITE}/${path}: ${res.status}`);
  return (await res.json()) as T;
};

async function download(url: string, path: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      writeFileSync(path, Buffer.from(await res.arrayBuffer()));
      return;
    } catch (e) {
      if (attempt === 3) throw e;
      console.log(`    retrying ${url}`);
    }
  }
}

const release = await json<Release>('release.json');
const latest = await json<Latest>('updates/latest.json');
if (release.version !== latest.version)
  throw new Error('release.json and latest.json name different versions');
const { version } = release;
const tag = `v${version}`;
const out = join(root, 'release', 'mirror', tag);
mkdirSync(out, { recursive: true });
console.log(`Mirroring ${tag} from ${SITE} to github.com/${REPO}`);

const assets: string[] = [];
for (const file of Object.values(release.files)) {
  const path = join(out, file.name);
  if (!existsSync(path)) await download(`${SITE}/files/${tag}/${encodeURIComponent(file.name)}`, path);
  const sha = createHash('sha256').update(readFileSync(path)).digest('hex');
  if (sha !== file.sha256) throw new Error(`${file.name}: SHA-256 differs from release.json`);
  console.log(`  ✓ ${file.name}`);
  assets.push(path);
}
const github: Latest = { ...latest, platforms: {} };
for (const [platform, { signature, url }] of Object.entries(latest.platforms)) {
  const name = decodeURIComponent(url.slice(url.lastIndexOf('/') + 1));
  const path = join(out, name);
  if (!existsSync(path)) await download(url, path);
  if (!assets.includes(path)) assets.push(path);
  writeFileSync(`${path}.sig`, signature);
  assets.push(`${path}.sig`);
  github.platforms[platform] = {
    signature,
    url: `https://github.com/${REPO}/releases/download/${tag}/${encodeURIComponent(name)}`,
  };
  console.log(`  ✓ ${name} (update bundle)`);
}
writeFileSync(join(out, 'latest.json'), `${JSON.stringify(github, null, 2)}\n`);
assets.push(join(out, 'latest.json'));
writeFileSync(join(out, 'notes.md'), `${release.notes}\n\nدانلود اصلی: ${SITE}\n`);

const gh = (args: string[]) => execFileSync('gh', args, { stdio: 'inherit' });
let exists = true;
try {
  execFileSync('gh', ['release', 'view', tag, '--repo', REPO], { stdio: 'ignore' });
} catch {
  exists = false;
}
if (exists) {
  gh(['release', 'upload', tag, ...assets, '--clobber', '--repo', REPO]);
} else {
  const target = process.argv.indexOf('--target');
  gh([
    'release',
    'create',
    tag,
    ...assets,
    '--repo',
    REPO,
    '--title',
    tag,
    '--notes-file',
    join(out, 'notes.md'),
    '--latest',
    ...(target > 0 ? ['--target', process.argv[target + 1]!] : []),
  ]);
}
console.log(`✓ https://github.com/${REPO}/releases/tag/${tag}`);
