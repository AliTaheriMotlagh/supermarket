// A new order from the marketplace rings on every screen of the shop: a chime, a toast that opens
// the orders, and the number of orders waiting on the bell and in the tab's title.

import { useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router';
import type { OnlineStatus } from '#contracts/online.ts';
import { fa, useFeedback } from '#ui/index.ts';
import { useApi, useSettings } from '../lib/hooks.ts';
import { LIVE_CHANGE } from '../lib/live.ts';
import { useSession } from '../lib/session.tsx';

/** Two soft rising notes; silent where the browser allows no sound yet. */
export function chime() {
  try {
    const ctx = new AudioContext();
    const at = ctx.currentTime;
    for (const [i, freq] of [660, 880].entries()) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, at + i * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.25, at + i * 0.18 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + i * 0.18 + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at + i * 0.18);
      osc.stop(at + i * 0.18 + 0.4);
    }
    setTimeout(() => void ctx.close(), 1000);
  } catch {
    // No audio here (a test, an old browser): the toast still shows.
  }
}

export function OnlineBell() {
  const { can } = useSession();
  const settings = useSettings();
  const enabled = can('online.orders') && settings?.features.online !== false;
  const status = useApi<OnlineStatus>(enabled ? '/online/status' : null, undefined, {
    refetchInterval: 60_000,
  }).data;
  const { toast } = useFeedback();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const connected = Boolean(status?.connected);

  useEffect(() => {
    if (!enabled || !connected) return;
    const heard = (e: Event) => {
      const topic = (e as CustomEvent<string>).detail;
      if (topic === 'online-cancel') {
        toast('مشتری یک سفارش اینترنتی را لغو کرد؛ اگر پرداخت شده بود، پولش را برگردانید', 'info', {
          action: { label: 'دیدن سفارش‌ها', onClick: () => navigate('/online') },
        });
        return;
      }
      if (topic !== 'online-order') return;
      chime();
      void qc.invalidateQueries({ queryKey: ['/online/status'] });
      toast('سفارش اینترنتی تازه رسید', 'info', {
        action: { label: 'دیدن سفارش', onClick: () => navigate('/online') },
      });
    };
    window.addEventListener(LIVE_CHANGE, heard);
    return () => window.removeEventListener(LIVE_CHANGE, heard);
  }, [enabled, connected, qc, toast, navigate]);

  const waiting = connected ? (status?.waiting ?? 0) : 0;
  useEffect(() => {
    if (!waiting) return;
    const before = document.title;
    document.title = `(${fa(waiting)}) ${before.replace(/^\([^)]*\)\s*/, '')}`;
    return () => {
      document.title = document.title.replace(/^\([^)]*\)\s*/, '');
    };
  }, [waiting]);

  if (!enabled || !connected) return null;
  return (
    <Link
      to="/online"
      aria-label={waiting ? `${fa(waiting)} سفارش اینترنتی منتظر پاسخ` : 'سفارش‌های اینترنتی'}
      className="relative grid size-9 place-items-center rounded-xl text-ink-2 hover:bg-surface-2 hover:text-ink pointer-coarse:size-11"
    >
      <Bell className="size-5" />
      {waiting > 0 && (
        <span className="num absolute -top-0.5 -left-0.5 grid min-w-5 place-items-center rounded-full bg-bad px-1 text-[0.6875rem] font-bold text-white">
          {fa(waiting)}
        </span>
      )}
    </Link>
  );
}
