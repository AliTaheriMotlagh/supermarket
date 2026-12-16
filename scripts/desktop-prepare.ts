/**
 * Prepares the desktop app's payload before `tauri build`:
 *   1. builds the web app;
 *   2. stages the server (src/server, src/packages without tests and the browser-only ui), the built
 *      web app and production dependencies in desktop/build/app (bundled as resources);
 *   3. downloads the official Node runtime for the target, checks it against nodejs.org's SHA-256
 *      list, and places it as the Tauri sidecar desktop/src-tauri/binaries/node-<target>.
 *
 *   node scripts/desktop-prepare.ts [--target aarch64-apple-darwin|x86_64-apple-darwin|x86_64-pc-windows-msvc]
 *
 * The Node version is the one running this script (the version the server is tested with).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const desktop = join(root, 'desktop');
const stage = join(desktop, 'build', 'app');

const HOST_TARGETS: Record<string, string> = {
  'darwin-arm64': 'aarch64-apple-darwin',
  'darwin-x64': 'x86_64-apple-darwin',
  'win32-x64': 'x86_64-pc-windows-msvc',
};
const NODE_DIST: Record<string, { file: string; binary: string }> = {
  'aarch64-apple-darwin': { file: 'darwin-arm64.tar.gz', binary: 'bin/node' },
  'x86_64-apple-darwin': { file: 'darwin-x64.tar.gz', binary: 'bin/node' },
  'x86_64-pc-windows-msvc': { file: 'win-x64.zip', binary: 'node.exe' },
};

const argTarget = process.argv.indexOf('--target');
const target =
  argTarget > 0 ? process.argv[argTarget + 1]! : HOST_TARGETS[`${process.platform}-${process.arch}`];
if (!target || !NODE_DIST[target])
  throw new Error(`unsupported target ${target}; use one of ${Object.keys(NODE_DIST).join(', ')}`);

const run = (cmd: string, args: string[], cwd = root) =>
  execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
const step = (s: string) => console.log(`\n▸ ${s}`);

step('building the web app');
run('npx', ['vite', 'build', '--logLevel', 'warn']);
run('node', ['scripts/site-build.ts', '--app', 'dist/web/help']);

step(`staging the server in ${stage}`);
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
const skip = (path: string) =>
  /[/\\](tests|ui)([/\\]|$)/.test(path.slice(root.length)) || /\.test\.tsx?$/.test(path);
cpSync(join(root, 'src', 'server'), join(stage, 'src', 'server'), {
  recursive: true,
  filter: (p) => !skip(p),
});
cpSync(join(root, 'src', 'packages'), join(stage, 'src', 'packages'), {
  recursive: true,
  filter: (p) => !skip(p),
});
cpSync(join(root, 'dist', 'web'), join(stage, 'dist', 'web'), { recursive: true });
cpSync(join(root, 'package.json'), join(stage, 'package.json'));
cpSync(join(root, 'package-lock.json'), join(stage, 'package-lock.json'));
run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], stage);

step(`Node ${process.version} for ${target}`);
const version = process.version;
const { file, binary } = NODE_DIST[target]!;
const archive = `node-${version}-${file}`;
const cache = join(desktop, 'build', 'node-cache');
mkdirSync(cache, { recursive: true });
const base = `https://nodejs.org/dist/${version}`;
const download = async (name: string) => {
  const path = join(cache, name);
  if (!existsSync(path)) {
    const res = await fetch(`${base}/${name}`);
    if (!res.ok) throw new Error(`download ${base}/${name}: ${res.status}`);
    writeFileSync(path, Buffer.from(await res.arrayBuffer()));
  }
  return path;
};
const sums = readFileSync(await download('SHASUMS256.txt'), 'utf8');
const expected = sums
  .split('\n')
  .find((l) => l.endsWith(`  ${archive}`))
  ?.split(' ')[0];
const archivePath = await download(archive);
const actual = createHash('sha256').update(readFileSync(archivePath)).digest('hex');
if (!expected || expected !== actual) {
  rmSync(archivePath);
  throw new Error(`checksum mismatch for ${archive}`);
}
const unpack = join(cache, archive.replace(/\.(tar\.gz|zip)$/, ''));
// Windows' own tar (bsdtar) opens .zip files and reads D:\… as a path; a GNU tar first on PATH (Git
// Bash, as in a bash step on GitHub's Windows runners) takes "D:" for a remote host.
const tar =
  process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
if (!existsSync(unpack)) run(tar, ['-xf', archivePath, '-C', cache]);
const binaries = join(desktop, 'src-tauri', 'binaries');
mkdirSync(binaries, { recursive: true });
const sidecar = join(binaries, `node-${target}${target.includes('windows') ? '.exe' : ''}`);
cpSync(join(unpack, binary), sidecar);
console.log(
  `\n✓ ready: ${sidecar} (sha256 verified), server staged; now run: npx tauri build${argTarget > 0 ? ` --target ${target}` : ''}`,
);
