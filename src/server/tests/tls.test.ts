import { createPrivateKey, X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { describe, expect, test } from 'vitest';
import { selfSignedCertificate, storeCertificate } from '../tls.ts';

describe('the store server certificate', () => {
  test('is a valid self-signed certificate for localhost and the store-network addresses', () => {
    const tls = selfSignedCertificate(['192.168.1.20', '10.0.0.5']);
    const cert = new X509Certificate(tls.cert);
    expect(cert.verify(cert.publicKey)).toBe(true);
    expect(cert.checkPrivateKey(createPrivateKey(tls.key))).toBe(true);
    expect(cert.subjectAltName).toContain('DNS:localhost');
    expect(cert.subjectAltName).toContain('IP Address:192.168.1.20');
    expect(cert.subjectAltName).toContain('IP Address:10.0.0.5');
    expect(cert.checkHost('localhost')).toBe('localhost');
    expect(cert.checkIP('192.168.1.20')).toBe('192.168.1.20');
    expect(cert.ca).toBe(false);
    const days = (Date.parse(cert.validTo) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(790);
    expect(days).toBeLessThan(825);
  });

  test('is kept while it still fits, and made again for a new address or near its end', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tls-'));
    const first = storeCertificate(dir, ['192.168.1.20']);
    expect(storeCertificate(dir, ['192.168.1.20']).cert).toBe(first.cert);
    const moved = storeCertificate(dir, ['192.168.1.21']);
    expect(moved.cert).not.toBe(first.cert);
    expect(readFileSync(join(dir, 'cert.pem'), 'utf8')).toBe(moved.cert);
    const later = new Date(Date.now() + 790 * 86_400_000);
    expect(storeCertificate(dir, ['192.168.1.21'], later).cert).not.toBe(moved.cert);
    writeFileSync(join(dir, 'cert.pem'), 'broken');
    expect(new X509Certificate(storeCertificate(dir, []).cert).subjectAltName).toContain('DNS:localhost');
  });

  test('serves the app over HTTPS', async () => {
    const tls = selfSignedCertificate([]);
    const app = new Hono().get('/api/health', (c) => c.json({ ok: true }));
    const server = serve({
      fetch: app.fetch,
      port: 0,
      hostname: '127.0.0.1',
      createServer,
      serverOptions: { key: tls.key, cert: tls.cert },
    });
    await new Promise((done) => server.once('listening', done));
    const { port } = server.address() as AddressInfo;
    const body = await new Promise<string>((done, fail) => {
      const req = request(
        { host: '127.0.0.1', port, path: '/api/health', ca: tls.cert, servername: 'localhost' },
        (res) => {
          let text = '';
          res.on('data', (d) => (text += d));
          res.on('end', () => done(text));
        },
      );
      req.on('error', fail);
      req.end();
    });
    server.close();
    expect(JSON.parse(body)).toEqual({ ok: true });
  });
});
