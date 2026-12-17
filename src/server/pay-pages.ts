// The two pages of QR payment a customer's phone opens without signing in: the page a payer lands on
// after the gateway («/pay/return»), and the simulator's pay page («/pay/sim/<id>»), which stands in
// for a bank's page in training and tests. Plain server-made HTML: no script, nothing to load.

import { Hono } from 'hono';
import { simulator } from '#gateway/index.ts';
import { formatMoney } from '#iran/money.ts';
import type { System } from '#system/index.ts';

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!,
  );

function page(title: string, body: string, tone: 'good' | 'bad' | 'plain' = 'plain'): string {
  const color = { good: '#047857', bad: '#b91c1c', plain: '#0f172a' }[tone];
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#f1f5f9;
font-family:Vazirmatn,Tahoma,system-ui,sans-serif;color:#0f172a;padding:16px}
main{width:100%;max-width:380px;background:#fff;border-radius:20px;padding:28px 22px;box-shadow:0 10px 30px #0f172a1a;text-align:center}
h1{font-size:1.25rem;margin:.2rem 0 1rem;color:${color}}p{line-height:1.9;margin:.4rem 0;color:#334155}
.amount{font-size:1.9rem;font-weight:800;color:#0f172a;margin:.6rem 0 1.2rem}
form{display:flex;flex-direction:column;gap:10px;margin-top:1.2rem}
button{font:inherit;font-weight:700;border:0;border-radius:14px;min-height:52px;font-size:1.05rem;cursor:pointer}
.pay{background:#0f766e;color:#fff}.cancel{background:#f1f5f9;color:#334155}
.note{font-size:.8rem;color:#64748b}
</style></head><body><main>${body}</main></body></html>`;
}

const toman = (rial: number) => escapeHtml(formatMoney(rial));

export function payPages({ settings }: Pick<System, 'settings'>) {
  return new Hono()
    .get('/pay/return', async (c) => {
      const ok = c.req.query('Status') === 'OK';
      const store = escapeHtml((await settings.get()).store.name);
      return c.html(
        ok
          ? page(
              'پرداخت انجام شد',
              `<h1>پرداخت انجام شد ✓</h1><p>رسید خرید را از صندوق ${store} بگیرید.</p>`,
              'good',
            )
          : page(
              'پرداخت انجام نشد',
              '<h1>پرداخت انجام نشد</h1><p>اگر پولی از حساب شما کم شده، تا ۷۲ ساعت به همان کارت برمی‌گردد.</p>',
              'bad',
            ),
      );
    })
    .get('/pay/sim/:authority', async (c) => {
      const p = simulator.find(c.req.param('authority'));
      if (!p) return c.html(page('پرداخت پیدا نشد', '<h1>این پرداخت پیدا نشد</h1>', 'bad'), 404);
      if (p.state !== 'pending')
        return c.html(
          page(
            'پرداخت',
            `<h1>${p.state === 'paid' ? 'این پرداخت انجام شده است' : 'این پرداخت لغو شده است'}</h1>`,
          ),
        );
      return c.html(
        page(
          'درگاه پرداخت آزمایشی',
          `<h1>درگاه پرداخت آزمایشی</h1><p>${escapeHtml(p.description)}</p>
<div class="amount">${toman(p.amount)}</div>
<form method="post"><button class="pay" name="pay" value="1">پرداخت</button>
<button class="cancel" name="pay" value="0">انصراف</button></form>
<p class="note">این درگاه برای آموزش است و پولی جابه‌جا نمی‌شود.</p>`,
        ),
      );
    })
    .post('/pay/sim/:authority', async (c) => {
      const form = await c.req.parseBody();
      const next = simulator.answer(c.req.param('authority'), form.pay === '1');
      if (!next) return c.html(page('پرداخت پیدا نشد', '<h1>این پرداخت پیدا نشد</h1>', 'bad'), 404);
      return c.redirect(next, 303);
    });
}
