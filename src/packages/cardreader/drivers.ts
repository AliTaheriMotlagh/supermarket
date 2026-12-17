/**
 * Drivers for card readers (کارتخوان، PC-POS). Each PSP (به‌پرداخت، سامان کیش، ایران کیش …) has its own
 * proprietary protocol, usually supplied as a Windows library, so the store server does not speak them
 * directly: it talks to a **bridge**, a small service next to the terminal that wraps the PSP's
 * library and answers this HTTP contract:
 *
 *   POST {url}/pay   {"amount": 1250000, "reference": "<unique id>", "terminalId": "optional"}
 *   200              {"approved": true,  "rrn": "...", "trace": "...", "pan": "603799******1234", "terminalId": "...", "message": "..."}
 *   200              {"approved": false, "message": "موجودی کافی نیست", "code": "51"}
 *
 * `amount` is in Rial. The bridge waits for the customer, then answers; a repeated `reference` must
 * return the first answer without charging again. The simulator approves without hardware, for
 * training and tests.
 */
import { randomInt } from 'node:crypto';
import { toFaDigits } from '#iran/text.ts';

export type CardRequest = { amount: number; reference: string; terminalId?: string };
export type CardResult = {
  status: 'approved' | 'declined' | 'error';
  rrn?: string;
  trace?: string;
  maskedPan?: string;
  terminalId?: string;
  message: string;
};
/** Whether the reader can be reached, without charging anything. */
export type CardProbe = { ok: boolean; message: string };
export type CardDriver = ((request: CardRequest, signal: AbortSignal) => Promise<CardResult>) & {
  probe?: (signal: AbortSignal) => Promise<CardProbe>;
};

const digits = (n: number) => Array.from({ length: n }, () => randomInt(10)).join('');

/**
 * Approves after a short wait, like a customer tapping a card. Amounts whose Toman value ends in
 * 99 are declined, so training can show both outcomes.
 */
export function simulatorDriver({ delayMs = 800 }: { delayMs?: number } = {}): CardDriver {
  const pay: CardDriver = async (req, signal) => {
    await new Promise<void>((done, fail) => {
      const t = setTimeout(done, delayMs);
      signal.addEventListener('abort', () => {
        clearTimeout(t);
        fail(signal.reason);
      });
    });
    if (Math.floor(req.amount / 10) % 100 === 99)
      return { status: 'declined', message: 'موجودی کافی نیست (شبیه‌ساز)' };
    return {
      status: 'approved',
      rrn: digits(12),
      trace: digits(6),
      maskedPan: `603799******${digits(4)}`,
      terminalId: req.terminalId ?? 'SIM00001',
      message: 'تراکنش موفق (شبیه‌ساز)',
    };
  };
  pay.probe = async () => ({ ok: true, message: 'شبیه‌ساز کارتخوان آماده است؛ پرداختی واقعی انجام نمی‌شود' });
  return pay;
}

/** Talks to a bridge service over HTTP, per the contract above. */
export function bridgeDriver({
  url,
  fetch: doFetch = fetch,
}: {
  url: string;
  fetch?: typeof fetch;
}): CardDriver {
  const base = url.endsWith('/') ? url : `${url}/`;
  const endpoint = new URL('pay', base);
  const pay: CardDriver = async (req, signal) => {
    let res: Response;
    try {
      res = await doFetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(req),
        signal,
      });
    } catch (e) {
      if (signal.aborted)
        return {
          status: 'error',
          message: 'کارتخوان در زمان مقرر پاسخ نداد؛ وضعیت تراکنش را روی رسید کارتخوان بررسی کنید',
        };
      return { status: 'error', message: `ارتباط با رابط کارتخوان برقرار نشد (${(e as Error).message})` };
    }
    const body = (await res.json().catch(() => null)) as {
      approved?: boolean;
      rrn?: string;
      trace?: string;
      pan?: string;
      terminalId?: string;
      message?: string;
      code?: string;
    } | null;
    if (!res.ok || !body)
      return {
        status: 'error',
        message: body?.message ?? `رابط کارتخوان خطای ${toFaDigits(res.status)} برگرداند`,
      };
    if (body.approved && body.rrn)
      return {
        status: 'approved',
        rrn: String(body.rrn),
        trace: body.trace,
        maskedPan: body.pan,
        terminalId: body.terminalId ?? req.terminalId,
        message: body.message ?? 'تراکنش موفق',
      };
    if (body.approved) return { status: 'error', message: 'رابط کارتخوان شماره مرجع (RRN) برنگرداند' };
    return {
      status: 'declined',
      message: [body.message ?? 'تراکنش ناموفق', body.code ? `(کد ${toFaDigits(body.code)})` : '']
        .join(' ')
        .trim(),
    };
  };
  // Any HTTP answer means the bridge is up; the contract has no charge-free call to ask more.
  pay.probe = async (signal) => {
    try {
      const res = await doFetch(base, { method: 'GET', signal });
      await res.body?.cancel();
      return { ok: true, message: 'رابط کارتخوان پاسخ داد' };
    } catch (e) {
      return signal.aborted
        ? { ok: false, message: 'رابط کارتخوان در زمان مقرر پاسخ نداد' }
        : { ok: false, message: `ارتباط با رابط کارتخوان برقرار نشد (${(e as Error).message})` };
    }
  };
  return pay;
}
