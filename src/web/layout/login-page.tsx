import {
  BookOpenCheck,
  Boxes,
  Calculator,
  LockKeyhole,
  ShieldCheck,
  ShoppingBasket,
  ShoppingCart,
  Smartphone,
  Store,
  Truck,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import type { Me } from '#contracts/auth.ts';
import { Button, Checkbox, Field, TextInput } from '#ui/index.ts';
import { api, RequestError } from '../lib/api.ts';

type Health = { store: string; demo: boolean };

/** The demo store's staff (system/demo.ts): who they are and what signing in as them shows. */
const DEMO_USERS: { username: string; role: string; does: string; icon: ReactNode }[] = [
  {
    username: 'cashier',
    role: 'صندوقدار',
    does: 'فروش با بارکدخوان، پرداخت و بستن شیفت',
    icon: <ShoppingCart />,
  },
  {
    username: 'manager',
    role: 'مدیر فروشگاه',
    does: 'داشبورد، قیمت‌ها، گزارش‌ها و همه بخش‌ها',
    icon: <Store />,
  },
  { username: 'accountant', role: 'حسابدار', does: 'اسناد، دفاتر، چک‌ها و ترازنامه', icon: <Calculator /> },
  { username: 'warehouse', role: 'انباردار', does: 'موجودی، کاردکس و انبارگردانی', icon: <Boxes /> },
  { username: 'purchaser', role: 'کارپرداز', does: 'فاکتور خرید و برگشت از خرید', icon: <Truck /> },
  { username: 'visitor', role: 'ویزیتور', does: 'ثبت سفارش مشتری با گوشی', icon: <Smartphone /> },
  { username: 'auditor', role: 'حسابرس', does: 'دیدن همه چیز بدون امکان تغییر', icon: <ShieldCheck /> },
];
const DEMO_PASSWORD = 'demo1234';

export function LoginPage({ onLogin }: { onLogin: (me: Me) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => {
    api.get<Health>('/health').then(setHealth, () => undefined);
  }, []);

  const signIn = async (user: string, pass: string) => {
    setBusy(user);
    setError(null);
    try {
      onLogin(await api.post<Me>('/auth/login', { username: user, password: pass, remember }));
    } catch (err) {
      setError(err instanceof RequestError ? err.message : 'ورود ناموفق بود');
      setBusy(null);
    }
  };

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-page p-4">
      <form
        className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 shadow-pop sm:p-7"
        onSubmit={(e) => {
          e.preventDefault();
          void signIn(username, password);
        }}
      >
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <span className="grid size-14 place-items-center rounded-2xl bg-primary text-primary-ink shadow-card">
            <ShoppingBasket className="size-7" />
          </span>
          <div>
            <h1 className="text-lg font-bold">{health?.store ?? 'ورود به سیستم فروشگاه'}</h1>
            <p className="mt-1 text-sm text-ink-2">صندوق، انبار و حسابداری در یک جا</p>
          </div>
        </div>
        <div className="flex flex-col gap-4">
          <Field label="نام کاربری">
            {(id) => (
              <TextInput
                id={id}
                dir="ltr"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoFocus
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            )}
          </Field>
          <Field label="رمز عبور">
            {(id) => (
              <TextInput
                id={id}
                dir="ltr"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
          </Field>
          <Checkbox
            label="مرا در این دستگاه به خاطر بسپار"
            hint="تا ۳۰ روز بدون رمز وارد می‌شوید. روی دستگاه مشترک، تیک را بردارید."
            checked={remember}
            onChange={setRemember}
          />
          {error && (
            <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad-ink">
              {error}
            </p>
          )}
          <Button
            type="submit"
            size="lg"
            loading={busy === username && busy !== null}
            disabled={!username || !password}
            icon={<LockKeyhole className="size-4.5" />}
          >
            ورود
          </Button>
        </div>
      </form>

      {health?.demo && (
        <section aria-labelledby="demo-title" className="w-full max-w-3xl">
          <div className="mb-3 flex flex-col items-center gap-1 text-center">
            <h2 id="demo-title" className="flex items-center gap-2 font-bold">
              <BookOpenCheck className="size-5 text-primary" />
              فروشگاه نمونه: با یک لمس، جای هر نفر وارد شوید
            </h2>
            <p className="text-sm text-ink-2">
              داده‌ها نمونه‌اند و واقعی نیستند. رمز همه کاربران{' '}
              <span className="num font-medium">{DEMO_PASSWORD}</span> است.
            </p>
          </div>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {DEMO_USERS.map((u) => (
              <li key={u.username}>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void signIn(u.username, DEMO_PASSWORD)}
                  className="flex min-h-16 w-full items-center gap-3 rounded-xl border border-line bg-surface p-3 text-start shadow-card transition hover:border-primary focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-60 [&_svg]:size-5"
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary-soft-ink">
                    {u.icon}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-medium">
                      {u.role} <span className="num text-xs text-ink-3">({u.username})</span>
                    </span>
                    <span className="block text-xs text-ink-2">
                      {busy === u.username ? 'در حال ورود…' : u.does}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
