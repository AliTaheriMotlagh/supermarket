/**
 * The only way the browser talks to the store server: JSON over /api with the session cookie.
 * Failures become `RequestError` carrying the server's Persian message and field errors.
 */
import type { ApiError } from '#contracts/common.ts';
import { connection } from './connection.ts';

export type Query = Record<string, string | number | boolean | null | undefined>;

export class RequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: { path: string; message: string }[];
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = Array.isArray(details) ? details : [];
  }
  /** Field errors keyed by path, e.g. { name: '…', 'lines.0.qty': '…' }. */
  get fields(): Record<string, string> {
    return Object.fromEntries(this.details.map((d) => [d.path, d.message]));
  }
}

export function queryString(query?: Query): string {
  if (!query) return '';
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query))
    if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

export const SESSION_EXPIRED = 'session-expired';

/** This tab, so the server does not tell it about its own writes (live.ts). */
export const CLIENT_ID =
  typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Math.random());

/** How long a write waits before each resend after a lost connection: about 30 seconds in all. */
export const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 15000];
/** Answers that mean the server is restarting or a proxy lost it; the write is resent. */
const BUSY = new Set([502, 503, 504]);

export type WriteOptions = {
  /**
   * Resend after a lost connection (default). Off where the page keeps its own queue, like the
   * register's offline sales, which must not wait for the network.
   */
  retry?: boolean;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function send(
  method: string,
  path: string,
  body: unknown,
  query: Query | undefined,
  key: string | null,
) {
  try {
    const res = await fetch(`/api${path}${queryString(query)}`, {
      method,
      credentials: 'same-origin',
      headers:
        method === 'GET'
          ? undefined
          : {
              'content-type': body instanceof Blob ? body.type : 'application/json',
              'x-client-id': CLIENT_ID,
              ...(key ? { 'idempotency-key': key } : {}),
            },
      body: method === 'GET' ? undefined : body instanceof Blob ? body : JSON.stringify(body ?? {}),
    });
    connection.online(true);
    return res;
  } catch {
    connection.online(false);
    return null;
  }
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  query?: Query,
  { retry = true }: WriteOptions = {},
): Promise<T> {
  const write = method !== 'GET';
  // One key for every resend of this write: the server records it once (live.ts).
  const key = write ? CLIENT_ID + Math.random().toString(36).slice(2) + Date.now().toString(36) : null;
  let res = await send(method, path, body, query, key);
  if (write && retry) {
    for (const wait of RETRY_DELAYS_MS) {
      if (res && !BUSY.has(res.status)) break;
      connection.waiting(1);
      await sleep(wait);
      connection.waiting(-1);
      res = await send(method, path, body, query, key);
    }
  }
  if (!res) throw new RequestError(0, 'NETWORK', 'ارتباط با سرور برقرار نشد؛ شبکه را بررسی کنید');
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as ApiError | null)?.error;
    if (res.status === 401 && path !== '/auth/login') window.dispatchEvent(new Event(SESSION_EXPIRED));
    throw new RequestError(
      res.status,
      err?.code ?? 'INTERNAL',
      err?.message ?? 'خطای ناشناخته از سرور',
      err?.details,
    );
  }
  return data as T;
}

export const api = {
  get: <T>(path: string, query?: Query) => request<T>('GET', path, undefined, query),
  post: <T>(path: string, body?: unknown, opts?: WriteOptions) =>
    request<T>('POST', path, body, undefined, opts),
  put: <T>(path: string, body: unknown, opts?: WriteOptions) =>
    request<T>('PUT', path, body, undefined, opts),
  /** Sends a file's bytes as they are (a picture), with its own content type. */
  upload: <T>(path: string, file: Blob) => request<T>('PUT', path, file),
  del: <T>(path: string, opts?: WriteOptions) => request<T>('DELETE', path, undefined, undefined, opts),
};
