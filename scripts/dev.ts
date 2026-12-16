/**
 * Development: the store server (restarts on change) and the Vite dev server (hot reload, proxies
 * /api to the store server) side by side. Open http://localhost:5173. Ctrl+C stops both.
 */
import { type ChildProcess, spawn } from 'node:child_process';

const children: ChildProcess[] = [];

function run(name: string, color: number, args: string[]) {
  const child = spawn(process.execPath, args, {
    stdio: ['inherit', 'pipe', 'pipe'],
    env: { ...process.env, FORCE_COLOR: '1' },
  });
  const prefix = `\x1b[${color}m[${name}]\x1b[0m `;
  for (const stream of [child.stdout, child.stderr])
    stream?.on('data', (chunk: Buffer) => {
      const text = chunk.toString().replace(/\n(?!$)/g, `\n${prefix}`);
      process.stdout.write(prefix + text);
    });
  child.on('exit', (code) => {
    if (code !== null && code !== 0) stopAll(code);
  });
  children.push(child);
}

function stopAll(code = 0) {
  for (const c of children) if (c.exitCode === null) c.kill('SIGTERM');
  setTimeout(() => process.exit(code), 500);
}

run('server', 36, ['--watch', '--env-file-if-exists=.env', 'src/server/main.ts']);
run('web', 35, ['node_modules/vite/bin/vite.js']);
process.on('SIGINT', () => stopAll());
process.on('SIGTERM', () => stopAll());
