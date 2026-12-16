/**
 * Prepares the desktop app's payload before `tauri build`:
 *   1. builds the web app;
 *   2. stages the server (src/server, src/packages without tests and the browser-only ui), the built
 *      web app and production dependencies in desktop/build/app (bundled as resources);
 *      Type definitions, source maps and the database drivers the server does not use are removed,
 *      and the staged server must start and answer /api/health before anything is built from it;
 *   3. downloads the official Node runtime for the target, checks it against nodejs.org's SHA-256
 *      list, and places it as the Tauri sidecar desktop/src-tauri/binaries/node-<target>.
 *
 *   node scripts/desktop-prepare.ts [--target aarch64-apple-darwin|x86_64-apple-darwin|x86_64-pc-windows-msvc]
 *
 * The Node version is the one running this script (the version the server is tested with).
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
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

step('trimming the dependencies');
const modules = join(stage, 'node_modules');
// Only what the running server needs: no types, source maps or docs, and of drizzle only the
// PostgreSQL parts (PGlite and node-postgres) the server imports.
const DRIZZLE_DIRS = new Set(['cache', 'node-postgres', 'pg-core', 'pglite', 'query-builders', 'sql']);
for (const d of ['@types', 'undici-types']) rmSync(join(modules, d), { recursive: true, force: true });
for (const d of readdirSync(join(modules, 'drizzle-orm'), { withFileTypes: true }))
  if (d.isDirectory() && !DRIZZLE_DIRS.has(d.name))
    rmSync(join(modules, 'drizzle-orm', d.name), { recursive: true, force: true });
const prune = (dir: string): void => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) prune(path);
    else if (/\.(map|d\.ts|d\.mts|d\.cts)$|^(README|CHANGELOG)(\.md)?$/i.test(e.name)) rmSync(path);
  }
};
prune(modules);

step('starting the staged server once');
await smokeTest();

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

/** Starts the staged server on an empty database and waits for its health check. */
async function smokeTest() {
  const tmp = mkdtempSync(join(tmpdir(), 'supermarket-smoke-'));
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  const server = spawn(process.execPath, ['src/server/main.ts'], {
    cwd: stage,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: join(tmp, 'db'),
      BACKUP_DIR: join(tmp, 'backups'),
      SEED_DEMO: 'false',
    },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  try {
    for (let i = 0; i < 120; i++) {
      if (server.exitCode !== null) throw new Error(`the staged server exited with ${server.exitCode}`);
      const ok = await fetch(`http://127.0.0.1:${port}/api/health`)
        .then((r) => r.ok)
        .catch(() => false);
      if (ok) {
        // The web app and the in-app guide are served too.
        for (const path of ['/', '/help/'])
          if (!(await fetch(`http://127.0.0.1:${port}${path}`)).ok) throw new Error(`${path} is not served`);
        return console.log('✓ the staged server starts and serves the app');
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error('the staged server did not answer /api/health within a minute');
  } finally {
    server.kill();
    await new Promise((r) => setTimeout(r, 500));
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
