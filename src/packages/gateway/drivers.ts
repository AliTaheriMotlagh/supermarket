/**
 * Internet payment gateways (درگاه پرداخت شاپرک) behind one interface: start a payment and get the
 * page the payer opens, ask how it went, and verify it (the step that keeps the money; a payment
 * never verified goes back to the payer). Amounts are Rial. No database here: the store's server and
 * the marketplace both use these.
 */

export type GatewayRequest = {
  /** Rial. */
  amount: number;
  description: string;
  /** Where the payer lands afterwards (on the domain registered with the gateway). */
  callbackUrl: string;
  orderId: string;
  mobile?: string;
};

export type GatewayStart = { authority: string; payUrl: string };
/** What the gateway says of a payment: still open, paid (not yet verified), or over without money. */
export type GatewayState = 'pending' | 'paid' | 'failed';
export type GatewayVerify =
  { ok: true; refId: string; cardPan: string | null } | { ok: false; message: string; final: boolean };

export interface GatewayDriver {
  start(req: GatewayRequest, signal?: AbortSignal): Promise<GatewayStart>;
  inquiry(authority: string, signal?: AbortSignal): Promise<GatewayState>;
  verify(authority: string, amount: number, signal?: AbortSignal): Promise<GatewayVerify>;
}

/** A gateway answered with an error; the message is Persian and shown as is. */
export class GatewayError extends Error {
  override name = 'GatewayError';
}

// ─── Zarinpal (v4 REST) ────────────────────────────────────────────────────────────────────────

const ZARINPAL_ERRORS: Record<string, string> = {
  '-9': 'اطلاعات درخواست پرداخت نادرست است (مبلغ، توضیح یا نشانی بازگشت)',
  '-10': 'مرچنت کد یا IP سرور نزد زرین‌پال معتبر نیست',
  '-11': 'درگاه زرین‌پال این فروشگاه فعال نیست',
  '-12': 'تلاش‌های پرداخت بیش از حد بوده؛ کمی بعد دوباره امتحان کنید',
  '-14': 'نشانی بازگشت با دامنه ثبت‌شده در زرین‌پال یکی نیست؛ «نشانی بازگشت» را در تنظیمات درست کنید',
  '-15': 'درگاه زرین‌پال این فروشگاه معلق شده است',
  '-19': 'تراکنش‌های این درگاه مسدود است',
  '-41': 'مبلغ از سقف پرداخت درگاه بیشتر است',
  '-50': 'مبلغ پرداخت‌شده با مبلغ درخواست یکی نیست',
  '-51': 'پرداخت انجام نشد',
  '-53': 'این پرداخت متعلق به این فروشگاه نیست',
  '-54': 'شناسه پرداخت نامعتبر است',
};

type ZarinpalReply = {
  data?:
    | {
        code?: number | string;
        message?: string;
        authority?: string;
        ref_id?: number | string;
        card_pan?: string;
        status?: string;
      }
    | unknown[];
  errors?: unknown;
  status?: string;
};

const codeOf = (r: ZarinpalReply): string | null => {
  const data = Array.isArray(r.data) ? undefined : r.data;
  if (data?.code !== undefined) return String(data.code);
  const errors = r.errors as { code?: number | string } | Record<string, unknown[]> | unknown[] | undefined;
  if (errors && !Array.isArray(errors)) {
    if ('code' in errors && errors.code !== undefined) return String(errors.code);
    for (const v of Object.values(errors))
      if (Array.isArray(v)) for (const x of v) if (/^-?\d+$/.test(String(x))) return String(x);
  }
  return null;
};

export function zarinpalDriver({
  merchantId,
  sandbox,
  fetch: fetcher = fetch,
}: {
  merchantId: string;
  sandbox: boolean;
  fetch?: typeof fetch;
}): GatewayDriver {
  const host = sandbox ? 'https://sandbox.zarinpal.com' : 'https://payment.zarinpal.com';
  const call = async (path: string, body: object, signal?: AbortSignal): Promise<ZarinpalReply> => {
    let res: Response;
    try {
      res = await fetcher(`${host}/pg/v4/payment/${path}.json`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ merchant_id: merchantId, ...body }),
        signal: signal ?? AbortSignal.timeout(15_000),
      });
    } catch {
      throw new GatewayError('ارتباط با زرین‌پال برقرار نشد؛ اینترنت سرور فروشگاه را بررسی کنید');
    }
    return ((await res.json().catch(() => null)) ?? {}) as ZarinpalReply;
  };
  const failure = (r: ZarinpalReply) => {
    const code = codeOf(r);
    return (code && ZARINPAL_ERRORS[code]) ?? `زرین‌پال درخواست را نپذیرفت${code ? ` (کد ${code})` : ''}`;
  };

  return {
    async start(req, signal) {
      const r = await call(
        'request',
        {
          amount: req.amount,
          currency: 'IRR',
          description: req.description,
          callback_url: req.callbackUrl,
          metadata: { order_id: req.orderId, ...(req.mobile ? { mobile: req.mobile } : {}) },
        },
        signal,
      );
      const data = Array.isArray(r.data) ? undefined : r.data;
      if (String(data?.code) !== '100' || !data?.authority) throw new GatewayError(failure(r));
      return { authority: data.authority, payUrl: `${host}/pg/StartPay/${data.authority}` };
    },

    async inquiry(authority, signal) {
      const r = await call('inquiry', { authority }, signal);
      const data = Array.isArray(r.data) ? undefined : r.data;
      const status = data?.status ?? r.status;
      if (status === 'PAID' || status === 'VERIFIED') return 'paid';
      if (status === 'FAILED' || status === 'REVERSED') return 'failed';
      return 'pending';
    },

    async verify(authority, amount, signal) {
      const r = await call('verify', { authority, amount }, signal);
      const data = Array.isArray(r.data) ? undefined : r.data;
      const code = codeOf(r);
      if ((code === '100' || code === '101') && data?.ref_id !== undefined)
        return { ok: true, refId: String(data.ref_id), cardPan: data.card_pan ?? null };
      // -51: not paid; -50/-53/-54: never payable. Anything else may be passing: ask again later.
      return { ok: false, message: failure(r), final: ['-50', '-51', '-53', '-54'].includes(code ?? '') };
    },
  };
}

// ─── Simulator ─────────────────────────────────────────────────────────────────────────────────

type Simulated = {
  amount: number;
  description: string;
  callbackUrl: string;
  state: GatewayState;
  verified: boolean;
};

/** Payments of the simulator, in this process's memory (a training gateway keeps nothing). */
const simulated = new Map<string, Simulated>();

/**
 * A gateway for training and tests: its pay page is this server's «/pay/sim/<authority>», where the
 * payer taps «پرداخت» or «انصراف». `base` is the address the payer's phone reaches this server at.
 */
export function simulatorDriver({ base }: { base: string }): GatewayDriver {
  return {
    async start(req) {
      const authority = `SIM${crypto.randomUUID().replaceAll('-', '').toUpperCase()}`;
      simulated.set(authority, {
        amount: req.amount,
        description: req.description,
        callbackUrl: req.callbackUrl,
        state: 'pending',
        verified: false,
      });
      return { authority, payUrl: `${base.replace(/\/$/, '')}/pay/sim/${authority}` };
    },
    async inquiry(authority) {
      return simulated.get(authority)?.state ?? 'failed';
    },
    async verify(authority, amount) {
      const p = simulated.get(authority);
      if (p?.state !== 'paid')
        return { ok: false, message: 'پرداخت انجام نشد', final: p?.state === 'failed' };
      if (p.amount !== amount)
        return { ok: false, message: 'مبلغ پرداخت‌شده با مبلغ درخواست یکی نیست', final: true };
      p.verified = true;
      return { ok: true, refId: authority.slice(-10), cardPan: '603799******1234' };
    },
  };
}

/** The simulator's pay page reads and answers a payment here. */
export const simulator = {
  find: (authority: string) => simulated.get(authority) ?? null,
  /** The payer's choice on the pay page; returns where to send them, or null for an unknown payment. */
  answer(authority: string, pay: boolean): string | null {
    const p = simulated.get(authority);
    if (!p) return null;
    if (p.state === 'pending') p.state = pay ? 'paid' : 'failed';
    const url = new URL(p.callbackUrl);
    url.searchParams.set('Authority', authority);
    url.searchParams.set('Status', p.state === 'paid' ? 'OK' : 'NOK');
    return url.href;
  },
};
