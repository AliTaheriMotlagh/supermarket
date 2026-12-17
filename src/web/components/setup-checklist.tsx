// «شروع کار»: a new store's first steps, on the dashboard until they are done. Each step is ticked by
// doing it (the server looks), links to where it is done, and shows only what the user's role may do.
import { Check, ChevronLeft, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { Permission } from '#contracts/permissions.ts';
import { SETUP_STEPS, type SetupProgress, type SetupStep } from '#contracts/settings.ts';
import { cx, fa, IconButton } from '#ui/index.ts';
import { useApi, useSettings } from '../lib/hooks.ts';
import { useSession } from '../lib/session.tsx';

export const STEP_INFO: Record<SetupStep, { title: string; hint: string; to: string; perm: Permission }> = {
  store: {
    title: 'نام و مشخصات فروشگاه',
    hint: 'برای سربرگ رسید و فاکتور؛ نرخ مالیات و گرد کردن رسید هم همان‌جاست.',
    to: '/settings',
    perm: 'settings.manage',
  },
  bank: {
    title: 'حساب بانکی',
    hint: 'حساب کارتخوان و واریزها. صندوق نقد از قبل ساخته شده است.',
    to: '/funds',
    perm: 'treasury.write',
  },
  users: {
    title: 'کاربران',
    hint: 'برای هر صندوقدار و کارمند یک کاربر با نقش خودش.',
    to: '/users',
    perm: 'users.manage',
  },
  products: {
    title: 'کالاها',
    hint: 'از اکسل برنامه قبلی یک‌جا، یا در «کالاها» تک‌تک.',
    to: '/products/import',
    perm: 'catalog.write',
  },
  parties: {
    title: 'مشتریان و تأمین‌کنندگان',
    hint: 'از اکسل با مانده حسابشان، یا در «اشخاص» تک‌تک.',
    to: '/parties/import',
    perm: 'parties.write',
  },
  stock: {
    title: 'موجودی اول دوره',
    hint: 'سند انبار «موجودی اول دوره»، یا همراه ورود کالا از اکسل.',
    to: '/stock-docs',
    perm: 'inventory.write',
  },
  sale: {
    title: 'اولین فروش',
    hint: 'صندوق فروش را باز کنید و یک فروش بزنید.',
    to: '/pos',
    perm: 'pos.sell',
  },
};

const HIDDEN = 'setup-hidden';

export function SetupChecklist() {
  const { can } = useSession();
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDDEN) === '1');
  const progress = useApi<SetupProgress>(hidden ? null : '/system/setup').data;
  const staff = useSettings()?.features.staff ?? true;
  if (hidden || !progress) return null;
  // A store one person runs has no staff accounts to make.
  const steps = SETUP_STEPS.filter((s) => s !== 'users' || staff);
  const done = steps.filter((s) => progress[s]).length;
  if (done === steps.length) return null;
  const next = steps.find((s) => !progress[s] && can(STEP_INFO[s].perm));

  return (
    <section
      aria-labelledby="setup-title"
      className="animate-rise-in mb-4 rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="setup-title" className="text-base font-bold">
            شروع کار با فروشگاه
          </h2>
          <p className="mt-0.5 text-sm text-ink-2">
            {fa(done)} از {fa(steps.length)} مرحله انجام شده؛ هر مرحله با انجام دادنش تیک می‌خورد.
          </p>
        </div>
        <IconButton
          label="پنهان کردن شروع کار"
          onClick={() => {
            localStorage.setItem(HIDDEN, '1');
            setHidden(true);
          }}
        >
          <X className="size-4.5" />
        </IconButton>
      </div>
      <div
        className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-3"
        role="progressbar"
        aria-label="پیشرفت شروع کار"
        aria-valuemin={0}
        aria-valuemax={steps.length}
        aria-valuenow={done}
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-500"
          style={{ width: `${(done / steps.length) * 100}%` }}
        />
      </div>
      <ol className="mt-3 grid gap-1 md:grid-cols-2">
        {steps.map((step, i) => {
          const info = STEP_INFO[step];
          const ok = progress[step];
          const allowed = can(info.perm);
          const body = (
            <>
              <span
                className={cx(
                  'grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold',
                  ok
                    ? 'bg-good-soft text-good-ink'
                    : step === next
                      ? 'bg-primary text-primary-ink'
                      : 'bg-surface-3 text-ink-2',
                )}
              >
                {ok ? <Check className="size-4" aria-label="انجام شده" /> : fa(i + 1)}
              </span>
              <span className="min-w-0 grow">
                <span className={cx('block text-sm font-medium', ok && 'text-ink-3 line-through')}>
                  {info.title}
                </span>
                {!ok && <span className="block text-xs text-ink-3">{info.hint}</span>}
              </span>
              {!ok && allowed && <ChevronLeft className="size-4 shrink-0 text-ink-3" />}
            </>
          );
          return (
            <li key={step}>
              {!ok && allowed ? (
                <Link
                  to={info.to}
                  className={cx(
                    'flex items-center gap-3 rounded-xl p-2.5 transition-colors hover:bg-surface-2',
                    step === next && 'bg-primary-soft/60',
                  )}
                >
                  {body}
                </Link>
              ) : (
                <div className="flex items-center gap-3 p-2.5">{body}</div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
