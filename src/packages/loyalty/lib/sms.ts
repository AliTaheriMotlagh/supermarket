/**
 * Texts to club members through the store's own SMS panel. Kavenegar's plain send API: the store's
 * key and line, a Persian text. A failed text is counted, never thrown at a sale or a campaign.
 */

export type SmsConfig = { provider: 'none' | 'kavenegar'; apiKey: string | null; sender: string };

/** Sends one text; resolves true when the panel accepted it. */
export type SmsSend = (config: SmsConfig, mobile: string, text: string) => Promise<boolean>;

export const kavenegarSend =
  (fetcher: typeof fetch = fetch): SmsSend =>
  async (config, mobile, text) => {
    if (config.provider !== 'kavenegar' || !config.apiKey) return false;
    const params = new URLSearchParams({ receptor: mobile, message: text });
    if (config.sender) params.set('sender', config.sender);
    try {
      const res = await fetcher(
        `https://api.kavenegar.com/v1/${encodeURIComponent(config.apiKey)}/sms/send.json`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: params.toString(),
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (!res.ok) return false;
      const body = (await res.json().catch(() => null)) as { return?: { status?: number } } | null;
      return body?.return?.status === 200;
    } catch {
      return false;
    }
  };
