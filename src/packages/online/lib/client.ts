/**
 * The marketplace's API as this store calls it (`/api/store/v1`, docs/adr/0012). Every failure
 * becomes a Persian rule error the owner can act on: the marketplace's own message when it gave one.
 */
import { MARKET_PROTOCOL } from '#contracts/market.ts';
import { AppError, rule } from '#platform/errors.ts';

export type MarketFetch = (url: string, init?: RequestInit) => Promise<Response>;

export class MarketUnreachable extends AppError {
  constructor() {
    super('RULE', 'بازار در دسترس نیست؛ اینترنت فروشگاه را بررسی کنید. دوباره خودکار تلاش می‌شود');
  }
}

export function marketClient(opts: { url: string; key?: string | null; fetch: MarketFetch }) {
  const base = `${opts.url.replace(/\/$/, '')}/api/store/v1`;
  async function call<T>(
    method: string,
    path: string,
    body?: unknown,
    extra: { raw?: Uint8Array; timeoutMs?: number } = {},
  ): Promise<{ status: number; data: T }> {
    let res: Response;
    try {
      res = await opts.fetch(`${base}${path}`, {
        method,
        headers: {
          ...(opts.key ? { authorization: `Bearer ${opts.key}` } : {}),
          'x-market-protocol': String(MARKET_PROTOCOL),
          ...(extra.raw ? { 'content-type': 'application/octet-stream' } : {}),
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        },
        body: extra.raw
          ? (extra.raw as unknown as RequestInit['body'])
          : body === undefined
            ? undefined
            : JSON.stringify(body),
        signal: AbortSignal.timeout(extra.timeoutMs ?? 30_000),
      });
    } catch {
      throw new MarketUnreachable();
    }
    if (res.status === 204 || res.status === 404) return { status: res.status, data: null as T };
    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      if (res.ok) throw rule('پاسخ بازار قابل خواندن نبود');
    }
    if (res.status === 401)
      throw rule('بازار این فروشگاه را نمی‌شناسد؛ با یک کد اتصال تازه دوباره وصل شوید', { reconnect: true });
    if (!res.ok) {
      const message = (data as { error?: { message?: string } } | null)?.error?.message;
      throw rule(message ?? `بازار درخواست را نپذیرفت (${res.status})`);
    }
    return { status: res.status, data: data as T };
  }
  return { call };
}
export type MarketClient = ReturnType<typeof marketClient>;
