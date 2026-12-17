/**
 * Text messages: login codes to customers, and a note to the store's phone when an order comes in.
 * One interface, two senders: Kavenegar's verification API for a real deployment, and the console
 * for development and tests (the code is printed, and kept for tests to read).
 */
import { AppError } from '#platform/errors.ts';

export interface SmsSender {
  /** A login code. */
  code(phone: string, code: string): Promise<void>;
  /** A short note (new order for a store). */
  note(phone: string, text: string): Promise<void>;
}

export function consoleSms(log: (line: string) => void = console.log): SmsSender & {
  last(phone: string): string | undefined;
} {
  const codes = new Map<string, string>();
  return {
    async code(phone, code) {
      codes.set(phone, code);
      log(`sms → ${phone}: کد ورود ${code}`);
    },
    async note(phone, text) {
      log(`sms → ${phone}: ${text}`);
    },
    last: (phone) => codes.get(phone),
  };
}

/** Kavenegar «verify lookup»: a template defined in its panel, with %token% for the code. */
export function kavenegarSms(opts: { apiKey: string; template: string; fetch?: typeof fetch }): SmsSender {
  const call = async (path: string, params: Record<string, string>) => {
    const url = `https://api.kavenegar.com/v1/${encodeURIComponent(opts.apiKey)}/${path}?${new URLSearchParams(params)}`;
    const res = await (opts.fetch ?? fetch)(url, { method: 'POST', signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new AppError('INTERNAL', 'ارسال پیامک انجام نشد؛ کمی بعد دوباره امتحان کنید');
  };
  return {
    code: (phone, code) =>
      call('verify/lookup.json', { receptor: phone, token: code, template: opts.template }),
    note: (phone, text) => call('sms/send.json', { receptor: phone, message: text }),
  };
}
