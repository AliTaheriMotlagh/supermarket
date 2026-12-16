import { LockKeyhole, ShoppingBasket } from 'lucide-react';
import { useState } from 'react';
import type { Me } from '#contracts/auth.ts';
import { Button, Field, TextInput } from '#ui/index.ts';
import { api, RequestError } from '../lib/api.ts';

export function LoginPage({ onLogin }: { onLogin: (me: Me) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <main className="grid min-h-dvh place-items-center bg-page p-4">
      <form
        className="w-full max-w-sm rounded-2xl border border-line bg-surface p-7 shadow-pop"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            onLogin(await api.post<Me>('/auth/login', { username, password }));
          } catch (err) {
            setError(err instanceof RequestError ? err.message : 'ورود ناموفق بود');
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <span className="grid size-14 place-items-center rounded-2xl bg-primary text-primary-ink shadow-card">
            <ShoppingBasket className="size-7" />
          </span>
          <div>
            <h1 className="text-lg font-bold">ورود به سیستم فروشگاه</h1>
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
          {error && (
            <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad-ink">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" loading={busy} icon={<LockKeyhole className="size-4.5" />}>
            ورود
          </Button>
        </div>
      </form>
    </main>
  );
}
