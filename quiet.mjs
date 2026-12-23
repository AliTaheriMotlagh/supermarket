/**
 * This repository's logs are public and the program's code is not. A test that fails prints the code
 * around it, so nothing a command says is shown here: only its name, how long it took and, with
 * --tail, its last lines when it passed. A failed command's output is sealed for the owner
 * (log-key.pem; opened with scripts/open-log.ts of the code repository) and kept as an artifact.
 *
 *   node public/quiet.mjs [--tail <lines>] <name> "<command>"
 *   node public/quiet.mjs --seal <name> <file or folder>
 */
import { execFileSync, spawn } from 'node:child_process';
import { constants, createCipheriv, publicEncrypt, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

/** key length (2 bytes), the AES key sealed with RSA, iv (12), tag (16), the gzipped content. */
function seal(name, content) {
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const sealedKey = publicEncrypt(
    {
      key: readFileSync(join(import.meta.dirname, 'log-key.pem')),
      padding: constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    key,
  );
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(gzipSync(content)), cipher.final()]);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(sealedKey.length);
  mkdirSync('sealed', { recursive: true });
  const file = join('sealed', `${name.replace(/[^\w.-]+/g, '-')}.sealed`);
  writeFileSync(file, Buffer.concat([length, sealedKey, iv, cipher.getAuthTag(), body]));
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
  seal(`${name}.tgz`, readFileSync('sealing.tgz'));
  rmSync('sealing.tgz');
} else {
  const tail = args[0] === '--tail' ? Number(args.splice(0, 2)[1]) : 0;
  const [name, command] = args;
  if (!name || !command) throw new Error('quiet.mjs [--tail <lines>] <name> "<command>"');
  const started = Date.now();
  const took = () => `${Math.round((Date.now() - started) / 1000)}s`;
  const said = [];
  const out = [];
  console.log(`${name}: started`);
  const child = spawn(command, { shell: true, env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' } });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => said.push(d));
  child.stdout.on('data', (d) => out.push(d));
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
    seal(`${name}.log`, output);
    process.exitCode = 1;
  });
}
