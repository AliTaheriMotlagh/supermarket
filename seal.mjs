/**
 * Seals content for the holder of a private key, so that it can lie in this public repository: the
 * output of a failed command (quiet.mjs, log-key.pem) and the installers, which are for buyers only
 * (release-key.pem). The code repository's scripts/open-log.ts opens it.
 *
 *   node public/seal.mjs <folder>   seals each file in it with release-key.pem: <file>.sealed takes its place
 */
import { constants, createCipheriv, publicEncrypt, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

/** key length (2 bytes), the AES key sealed with RSA, iv (12), tag (16), the gzipped content. */
export function seal(content, publicKey) {
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const sealedKey = publicEncrypt(
    { key: publicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    key,
  );
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(gzipSync(content)), cipher.final()]);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(sealedKey.length);
  return Buffer.concat([length, sealedKey, iv, cipher.getAuthTag(), body]);
}

if (import.meta.main) {
  const folder = process.argv[2];
  if (!folder) throw new Error('seal.mjs <folder>');
  const key = readFileSync(join(import.meta.dirname, 'release-key.pem'));
  for (const { name } of readdirSync(folder, { withFileTypes: true }).filter((f) => f.isFile())) {
    writeFileSync(join(folder, `${name}.sealed`), seal(readFileSync(join(folder, name)), key));
    rmSync(join(folder, name));
    console.log(`sealed: ${name}`);
  }
}
