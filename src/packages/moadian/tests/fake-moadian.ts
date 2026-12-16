// A stand-in for the tax administration's collection service, strict where the real one is: tokens
// must be RS256 JWS over a fresh nonce with the required headers; invoices must be JWS-signed, then
// JWE-encrypted (RSA-OAEP-256 + A256GCM) for its key; tax ids, arithmetic and references must hold.
import {
  constants,
  createDecipheriv,
  generateKeyPairSync,
  type KeyObject,
  privateDecrypt,
  randomUUID,
  verify,
} from 'node:crypto';
import { parseTaxId } from '../invoice.ts';

type Stored = {
  uid: string;
  taxid: string;
  status: 'SUCCESS' | 'FAILED';
  errors: { code: string; message: string }[];
  invoice: Invoice;
};
export type Invoice = {
  header: Record<string, unknown> & {
    taxid: string;
    ins: number;
    irtaxid?: string;
    tprdis?: number;
    tadis?: number;
    tvam?: number;
    tbill?: number;
  };
  body: {
    sstid: string;
    am: number;
    fee: number;
    prdis: number;
    dis: number;
    adis: number;
    vra: number;
    vam: number;
    tsstam: number;
  }[];
};

const b64 = (s: string) => Buffer.from(s, 'base64url');

export function fakeMoadian({ memoryId, taxpayerKey }: { memoryId: string; taxpayerKey: KeyObject }) {
  const server = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const kid = randomUUID();
  const nonces = new Set<string>();
  const stored = new Map<string, Stored>();
  const state = { offline: false, requests: 0 };

  function verifyJws(jws: string): string {
    const [h, p, sig] = jws.split('.');
    const header = JSON.parse(b64(h!).toString());
    if (header.alg !== 'RS256' || header.typ !== 'jose' || header.cty !== 'text/plain')
      throw new Error('bad JWS header');
    if (JSON.stringify(header.crit) !== '["sigT"]' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(header.sigT))
      throw new Error('bad sigT');
    if (!Array.isArray(header.x5c) || !header.x5c[0]) throw new Error('missing x5c');
    if (!verify('sha256', Buffer.from(`${h}.${p}`), taxpayerKey, b64(sig!))) throw new Error('bad signature');
    return b64(p!).toString('utf8');
  }

  function authorize(req: Headers): void {
    const token = req.get('authorization')?.replace(/^Bearer /, '');
    const payload = JSON.parse(verifyJws(token ?? '..'));
    if (!nonces.delete(payload.nonce)) throw new Error('nonce unknown or used');
    if (payload.clientId !== memoryId) throw new Error('clientId');
  }

  function decrypt(jwe: string): string {
    const [h, key, iv, ct, tag] = jwe.split('.');
    const header = JSON.parse(b64(h!).toString());
    if (header.alg !== 'RSA-OAEP-256' || header.enc !== 'A256GCM' || header.kid !== kid)
      throw new Error('bad JWE header');
    const cek = privateDecrypt(
      { key: server.privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      b64(key!),
    );
    const d = createDecipheriv('aes-256-gcm', cek, b64(iv!));
    d.setAAD(Buffer.from(h!, 'ascii'));
    d.setAuthTag(b64(tag!));
    return Buffer.concat([d.update(b64(ct!)), d.final()]).toString('utf8');
  }

  function check(inv: Invoice): { code: string; message: string }[] {
    const e: { code: string; message: string }[] = [];
    const id = parseTaxId(inv.header.taxid);
    if (!id?.valid || id.memoryId !== memoryId)
      e.push({ code: '0100101', message: 'شماره منحصربه‌فرد مالیاتی نامعتبر است' });
    if (inv.header.ins !== 1) {
      const ref = [...stored.values()].find((s) => s.taxid === inv.header.irtaxid && s.status === 'SUCCESS');
      if (!ref) e.push({ code: '0100801', message: 'صورتحساب مرجع یافت نشد' });
    }
    for (const l of inv.body) {
      if (Math.trunc(l.am * l.fee) !== l.prdis)
        e.push({ code: '0204101', message: 'مبلغ قبل از تخفیف نادرست است' });
      if (l.adis !== l.prdis - l.dis) e.push({ code: '0204201', message: 'مبلغ بعد از تخفیف نادرست است' });
      if (l.vam !== Math.trunc((l.adis * l.vra) / 100))
        e.push({ code: '0204501', message: 'مبلغ مالیات بر ارزش افزوده نادرست است' });
      if (l.tsstam !== l.adis + l.vam) e.push({ code: '0205001', message: 'مبلغ کل کالا نادرست است' });
    }
    if (inv.header.ins !== 3) {
      const sum = (f: (l: Invoice['body'][number]) => number) => inv.body.reduce((a, l) => a + f(l), 0);
      if (
        inv.header.tadis !== sum((l) => l.adis) ||
        inv.header.tvam !== sum((l) => l.vam) ||
        inv.header.tbill !== sum((l) => l.tsstam)
      )
        e.push({ code: '0300101', message: 'جمع صورتحساب با اقلام برابر نیست' });
    }
    if ([...stored.values()].some((s) => s.taxid === inv.header.taxid && s.status === 'SUCCESS'))
      e.push({ code: '0100102', message: 'صورتحساب تکراری است' });
    return e;
  }

  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  const handler = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    if (state.offline) throw new TypeError('fetch failed');
    state.requests++;
    const url = new URL(String(input));
    const path = url.pathname.replace(/^.*\/api\/v2\//, '');
    const headers = new Headers(init?.headers);
    if (path === 'nonce') {
      const nonce = randomUUID();
      nonces.add(nonce);
      return json(200, { nonce, expDate: new Date(Date.now() + 30_000).toISOString() });
    }
    try {
      authorize(headers);
    } catch (e) {
      return json(401, { errors: [{ code: '40101', message: `توکن نامعتبر است: ${(e as Error).message}` }] });
    }
    if (path === 'server-information')
      return json(200, {
        serverTime: Date.now(),
        publicKeys: [
          {
            key: server.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
            id: kid,
            algorithm: 'RSA',
            purpose: 1,
          },
        ],
      });
    if (path === 'fiscal-information')
      return json(200, {
        nameTrade: 'سوپرمارکت آزمایشی',
        fiscalStatus: 'ACTIVE',
        economicCode: '14003778990',
      });
    if (path === 'invoice') {
      const packets = JSON.parse(String(init?.body)) as {
        payload: string;
        header: { requestTraceId: string; fiscalId: string };
      }[];
      if (packets.length > 1000)
        return json(400, { errors: [{ code: '4143', message: 'بیش از ۱۰۰۰ صورتحساب' }] });
      const result = packets.map((p) => {
        if (p.header.fiscalId !== memoryId) throw new Error('fiscalId');
        const invoice = JSON.parse(verifyJws(decrypt(p.payload))) as Invoice;
        const errors = check(invoice);
        stored.set(p.header.requestTraceId, {
          uid: p.header.requestTraceId,
          taxid: invoice.header.taxid,
          status: errors.length ? 'FAILED' : 'SUCCESS',
          errors,
          invoice,
        });
        return { uid: p.header.requestTraceId, packetType: null, referenceNumber: randomUUID(), data: null };
      });
      return json(200, { timestamp: Date.now(), result });
    }
    if (path === 'inquiry-by-uid') {
      if (url.searchParams.get('fiscalId') !== memoryId)
        return json(400, { errors: [{ code: '1', message: 'fiscalId' }] });
      return json(
        200,
        url.searchParams.getAll('uidList').map((uid) => {
          const s = stored.get(uid);
          return s
            ? {
                uid,
                referenceNumber: null,
                status: s.status,
                packetType: null,
                fiscalId: memoryId,
                data: {
                  error: s.errors.map((x) => ({ ...x, errorType: 'ERROR' })),
                  warning: [],
                  success: s.status === 'SUCCESS',
                },
              }
            : { uid, status: 'NOT_FOUND', data: null };
        }),
      );
    }
    return json(404, { errors: [{ code: '404', message: 'not found' }] });
  };

  return {
    fetch: handler as typeof fetch,
    stored,
    state,
    invoices: () => [...stored.values()].map((s) => s.invoice),
  };
}
