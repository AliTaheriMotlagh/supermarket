/**
 * Client of the سامانه مؤدیان collection web service, API v2 (INTA «دستورالعمل فنی اتصال به سامانه
 * مودیان» RC_TICS.IS_v1.3). Every request carries a one-time token: a nonce from the server, signed as
 * a JWS (RS256) with the taxpayer's key and certificate. Invoices are signed the same way, then
 * encrypted for the tax administration as a JWE (RSA-OAEP-256 key wrap, A256GCM content).
 */
import {
  constants,
  createCipheriv,
  createPrivateKey,
  createPublicKey,
  type KeyObject,
  publicEncrypt,
  randomBytes,
  randomUUID,
  sign,
  X509Certificate,
} from 'node:crypto';
import { toFaDigits } from '#iran/text.ts';

export const MOADIAN_URL = 'https://tp.tax.gov.ir/requestsmanager/api/v2/';

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** `yyyy-MM-dd'T'HH:mm:ss'Z'` in UTC, as the spec requires for sigT. */
export const sigTime = (at: Date) => `${at.toISOString().slice(0, 19)}Z`;

export type Credentials = {
  /** Memory id (شناسه یکتای حافظه مالیاتی); the token's clientId and the packets' fiscalId. */
  memoryId: string;
  /** PKCS#8 or PKCS#1 PEM. */
  privateKey: string | KeyObject;
  /** The signature certificate: PEM, or base64 DER. Sent in the x5c header. */
  certificate: string;
};

/** x5c wants base64 DER; accepts a PEM certificate or base64 DER as is. */
export function certificateDer(certificate: string): string {
  if (certificate.includes('BEGIN CERTIFICATE'))
    return new X509Certificate(certificate).raw.toString('base64');
  return certificate.replace(/\s+/g, '');
}

/** Compact JWS (RS256) with the headers the tax administration requires. */
export function signJws(payload: string, key: KeyObject, certificate: string, at = new Date()): string {
  const header = {
    alg: 'RS256',
    x5c: [certificateDer(certificate)],
    sigT: sigTime(at),
    typ: 'jose',
    crit: ['sigT'],
    cty: 'text/plain',
  };
  const input = `${b64url(JSON.stringify(header))}.${b64url(payload)}`;
  return `${input}.${b64url(sign('sha256', Buffer.from(input), key))}`;
}

/** Compact JWE for the tax administration's public key (base64 DER SubjectPublicKeyInfo). */
export function encryptJwe(plaintext: string, publicKeyBase64: string, kid: string): string {
  const header = b64url(JSON.stringify({ alg: 'RSA-OAEP-256', enc: 'A256GCM', kid }));
  const cek = randomBytes(32);
  const iv = randomBytes(12);
  const key = createPublicKey({ key: Buffer.from(publicKeyBase64, 'base64'), format: 'der', type: 'spki' });
  const wrapped = publicEncrypt({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, cek);
  const cipher = createCipheriv('aes-256-gcm', cek, iv);
  cipher.setAAD(Buffer.from(header, 'ascii'));
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [header, b64url(wrapped), b64url(iv), b64url(ciphertext), b64url(cipher.getAuthTag())].join('.');
}

export type ServerKey = { key: string; id: string };
export type SendResult = { uid: string; referenceNumber: string | null };
export type InquiryStatus = 'SUCCESS' | 'FAILED' | 'PENDING' | 'TIMEOUT' | 'NOT_FOUND' | string;
export type InquiryMessage = { code: string; message: string; errorType?: string };
export type InquiryResult = {
  uid: string;
  referenceNumber: string | null;
  status: InquiryStatus;
  errors: InquiryMessage[];
  warnings: InquiryMessage[];
};

/** The server answered with an error status; `messages` are its (Persian) error texts. */
export class MoadianError extends Error {
  readonly status: number;
  readonly messages: string[];
  constructor(status: number, messages: string[]) {
    super(messages.join('؛ ') || `سامانه مؤدیان خطای ${toFaDigits(status)} برگرداند`);
    this.status = status;
    this.messages = messages;
  }
}

/** The server could not be reached; try again later. */
export class MoadianUnreachable extends Error {}

export type MoadianClient = ReturnType<typeof createMoadianClient>;

export function createMoadianClient(opts: {
  credentials: Credentials;
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}) {
  const base = (opts.baseUrl ?? MOADIAN_URL).replace(/\/?$/, '/');
  const doFetch = opts.fetch ?? fetch;
  const key =
    typeof opts.credentials.privateKey === 'string'
      ? createPrivateKey(opts.credentials.privateKey)
      : opts.credentials.privateKey;
  const { memoryId, certificate } = opts.credentials;
  let serverKey: { value: ServerKey; until: number } | null = null;

  async function call<T>(
    method: 'GET' | 'POST',
    path: string,
    init: { token?: string; body?: unknown; query?: [string, string][] } = {},
  ): Promise<T> {
    const url = new URL(path, base);
    for (const [k, v] of init.query ?? []) url.searchParams.append(k, v);
    let res: Response;
    try {
      res = await doFetch(url, {
        method,
        headers: {
          accept: '*/*',
          ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
          ...(init.body ? { 'content-type': 'application/json' } : {}),
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 60_000),
      });
    } catch (e) {
      throw new MoadianUnreachable(`ارتباط با سامانه مؤدیان برقرار نشد: ${(e as Error).message}`);
    }
    const text = await res.text();
    const data = text ? (JSON.parse(text) as unknown) : null;
    if (!res.ok) {
      const errors = (data as { errors?: { code?: string; message?: string }[] } | null)?.errors ?? [];
      if (res.status >= 500)
        throw new MoadianUnreachable(`سامانه مؤدیان موقتاً در دسترس نیست (${toFaDigits(res.status)})`);
      throw new MoadianError(
        res.status,
        errors.map((e) => [e.code, e.message].filter(Boolean).join(' — ')),
      );
    }
    return data as T;
  }

  /** A one-time token: the nonce and the memory id, signed. Required on every request. */
  async function token(): Promise<string> {
    const { nonce } = await call<{ nonce: string }>('GET', 'nonce', { query: [['timeToLive', '30']] });
    return signJws(JSON.stringify({ nonce, clientId: memoryId }), key, certificate);
  }

  async function serverInfo(): Promise<ServerKey> {
    if (serverKey && serverKey.until > Date.now()) return serverKey.value;
    const info = await call<{ publicKeys: { key: string; id: string }[] }>('GET', 'server-information', {
      token: await token(),
    });
    const k = info.publicKeys?.[0];
    if (!k) throw new MoadianError(200, ['کلید عمومی سامانه مؤدیان دریافت نشد']);
    serverKey = { value: { key: k.key, id: k.id }, until: Date.now() + 6 * 3_600_000 };
    return serverKey.value;
  }

  return {
    memoryId,
    serverInfo,

    /** Signs, encrypts and sends up to 1000 invoices; returns the reference number of each by uid. */
    async send(invoices: { uid: string; json: string }[]): Promise<SendResult[]> {
      if (invoices.length === 0) return [];
      if (invoices.length > 1000) throw new Error('at most 1000 invoices per request');
      const server = await serverInfo();
      const body = invoices.map((inv) => ({
        payload: encryptJwe(signJws(inv.json, key, certificate), server.key, server.id),
        header: { requestTraceId: inv.uid, fiscalId: memoryId },
      }));
      const res = await call<{ result: { uid: string; referenceNumber: string | null }[] }>(
        'POST',
        'invoice',
        { token: await token(), body },
      );
      return (res.result ?? []).map((r) => ({ uid: r.uid, referenceNumber: r.referenceNumber }));
    },

    /** Processing status of sent invoices, by the uid (requestTraceId) each was sent with. */
    async inquire(uids: string[]): Promise<InquiryResult[]> {
      if (uids.length === 0) return [];
      const rows = await call<
        {
          uid: string;
          referenceNumber: string | null;
          status: string;
          data: { error?: InquiryMessage[]; warning?: InquiryMessage[] } | null;
        }[]
      >('GET', 'inquiry-by-uid', {
        token: await token(),
        query: [...uids.map((u): [string, string] => ['uidList', u]), ['fiscalId', memoryId]],
      });
      return rows.map((r) => ({
        uid: r.uid,
        referenceNumber: r.referenceNumber,
        status: r.status,
        errors: r.data?.error ?? [],
        warnings: r.data?.warning ?? [],
      }));
    },

    /** The memory's registration (trade name, status, economic code): checks the configuration. */
    async fiscalInformation(): Promise<{ nameTrade?: string; fiscalStatus?: string; economicCode?: string }> {
      return call('GET', 'fiscal-information', { token: await token(), query: [['memoryId', memoryId]] });
    },
  };
}

export const newRequestId = () => randomUUID();
