/**
 * This repository's logs are public and the program's code is not. A test that fails prints the code
 * around it, so nothing a command says is shown here: only its name, how long it took and, with
 * --tail, its last lines when it passed. A failed command's output is sealed for the owner
 * (log-key.pem; opened with scripts/open-log.ts of the code repository) and kept as an artifact.
 *
 * With --steps the lines a script marks as its own steps (▸ ✓ ✗) are shown as they come: they say in words
 * what was looked at, never the code.
 *
 *   node public/quiet.mjs [--tail <lines>] [--steps] <name> "<command>"
 *   node public/quiet.mjs --seal <name> <file or folder>
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { seal } from './seal.mjs';

function keep(name, content) {
  mkdirSync('sealed', { recursive: true });
  const file = join('sealed', `${name.replace(/[^\w.-]+/g, '-')}.sealed`);
  writeFileSync(file, seal(content, readFileSync(join(import.meta.dirname, 'log-key.pem'))));
  console.log(`sealed: ${file}`);
}

const args = process.argv.slice(2);
if (args[0] === '--seal') {
  const [, name, path] = args;
  if (!existsSync(path)) {
    console.log(`nothing at ${path}`);
    process.exit(0);
  }
  execFileSync('tar', ['-czf', 'sealing.tgz', path]);
  keep(`${name}.tgz`, readFileSync('sealing.tgz'));
  rmSync('sealing.tgz');
} else {
  const tail = args[0] === '--tail' ? Number(args.splice(0, 2)[1]) : 0;
  const steps = args[0] === '--steps' && !!args.shift();
  const [name, command] = args;
  if (!name || !command) throw new Error('quiet.mjs [--tail <lines>] [--steps] <name> "<command>"');
  const started = Date.now();
  const took = () => `${Math.round((Date.now() - started) / 1000)}s`;
  const said = [];
  const out = [];
  console.log(`${name}: started`);
  const child = spawn(command, { shell: true, env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' } });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => said.push(d));
  child.stdout.on('data', (d) => out.push(d));
  if (steps)
    for (const stream of [child.stdout, child.stderr]) {
      const text = new StringDecoder('utf8');
      let line = '';
      stream.on('data', (d) => {
        const lines = `${line}${text.write(d)}`.split('\n');
        line = lines.pop();
        for (const l of lines) if (/^ *[▸✓✗] /.test(l)) console.log(l.trimEnd().slice(0, 200));
      });
    }
  const beat = setInterval(() => console.log(`${name}: still going (${took()})`), 120_000);
  child.on('close', (code) => {
    clearInterval(beat);
    const output = Buffer.concat(said);
    if (code === 0) {
      console.log(`${name}: passed (${took()})`);
      if (tail) console.log(Buffer.concat(out).toString().trimEnd().split('\n').slice(-tail).join('\n'));
      return;
    }
    console.log(
      `::error::${name} failed (exit ${code}, ${took()}). Its output is in this run's sealed artifact.`,
    );
    keep(`${name}.log`, output);
    process.exitCode = 1;
  });
}
