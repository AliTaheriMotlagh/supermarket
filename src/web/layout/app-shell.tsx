// Back-office frame: the menu (right, RTL), the top bar and the page.

import {
  CircleHelp,
  GraduationCap,
  KeyRound,
  LogOut,
  Menu,
  MonitorCog,
  Moon,
  ScanBarcode,
  ShoppingBasket,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import { Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { Button, cx, Dialog, Field, IconButton, TextInput, useFeedback } from '#ui/index.ts';
import { api } from '../lib/api.ts';
import { desktop, isDesktop } from '../lib/desktop.ts';
import { useSettings } from '../lib/hooks.ts';
import { NAV } from '../lib/nav.ts';
import { useSession } from '../lib/session.tsx';

export function AppShell() {
  const { can } = useSession();
  const settings = useSettings();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  // Close the mobile drawer whenever the route changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the pathname is the trigger, not an input
  useEffect(() => setOpen(false), [location.pathname]);
  const sections = NAV.map((s) => ({ ...s, items: s.items.filter((i) => can(i.perm)) })).filter(
    (s) => s.items.length,
  );

  return (
    <div className="flex min-h-dvh">
      <aside
        className={cx(
          'no-print fixed inset-y-0 right-0 z-40 flex w-64 flex-col border-l border-line bg-surface transition-transform lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0',
          open ? 'translate-x-0 shadow-pop' : 'translate-x-full',
        )}
      >
        <div className="flex h-14 items-center gap-2.5 border-b border-line px-4">
          <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-ink">
            <ShoppingBasket className="size-4.5" />
          </span>
          <span className="truncate font-bold">{settings?.store.name ?? 'فروشگاه'}</span>
          <IconButton label="بستن منو" className="mr-auto lg:hidden" onClick={() => setOpen(false)}>
            <X className="size-4.5" />
          </IconButton>
        </div>
        <nav className="flex-1 overflow-y-auto px-2 py-3" aria-label="منوی اصلی">
          {sections.map((s) => (
            <div key={s.label} className="mb-3">
              <div className="flex items-center gap-2 px-2 pb-1 text-xs font-semibold text-ink-3">
                <s.icon className="size-3.5" />
                {s.label}
              </div>
              {s.items.map((i) => (
                <NavLink
                  key={i.to}
                  to={i.to}
                  end
                  className={({ isActive }) =>
                    cx(
                      'block rounded-lg px-3 py-1.5 text-sm transition-colors',
                      isActive
                        ? 'bg-primary-soft font-medium text-primary-soft-ink'
                        : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
                    )
                  }
                >
                  {i.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
      </aside>
      {open && (
        <div
          className="fixed inset-0 z-30 bg-black/30 lg:hidden"
          onClick={() => setOpen(false)}
          aria-hidden="true"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <DemoBanner />
        <TopBar onMenu={() => setOpen(true)} />
        <main className="mx-auto w-full max-w-[1400px] flex-1 p-4 lg:p-6">
          <Suspense fallback={<div className="py-20 text-center text-ink-3">در حال بارگذاری…</div>}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}

/** In a demo store, every screen says its data is not real. */
export function DemoBanner({ floating = false }: { floating?: boolean }) {
  const settings = useSettings();
  if (!settings?.demo) return null;
  return (
    <div
      role="note"
      className={cx(
        'no-print bg-warn-soft px-3 py-1 text-center text-xs text-warn-ink',
        floating && 'fixed inset-x-0 top-0 z-50',
      )}
    >
      نسخه نمایشی: داده‌ها نمونه‌اند. هر کاری را بی‌نگرانی امتحان کنید.
    </div>
  );
}

/**
 * Desktop app: opens the demo store in its own window (its own data; the real store is untouched).
 * Inside the demo store it starts the demo over from fresh sample data.
 */
function DemoStoreButton() {
  const settings = useSettings();
  const { confirm, toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const inDemo = settings?.demo ?? false;
  const open = async () => {
    if (
      inDemo &&
      !(await confirm({
        title: 'شروع دوباره فروشگاه نمونه',
        message: 'هر چه در فروشگاه نمونه ثبت کرده‌اید پاک می‌شود و داده‌های نمونه از نو ساخته می‌شود.',
        confirmLabel: 'شروع دوباره',
      }))
    )
      return;
    setBusy(true);
    if (!inDemo) toast('فروشگاه نمونه در پنجره‌ای جدا باز می‌شود (بار اول حدود نیم دقیقه)', 'info');
    await desktop('open_demo_store', { reset: inDemo }).catch((e) => toast(String(e), 'error'));
    setBusy(false);
  };
  return (
    <Button
      variant="ghost"
      size="sm"
      loading={busy}
      icon={<GraduationCap className="size-4.5" />}
      onClick={open}
    >
      <span className="hidden md:inline">{inDemo ? 'شروع دوباره نمونه' : 'فروشگاه نمونه'}</span>
    </Button>
  );
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  const { me, can, logout } = useSession();
  const { confirm } = useFeedback();
  const [dark, setDark] = useState(
    () =>
      document.documentElement.dataset.theme === 'dark' ||
      (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches),
  );
  const [password, setPassword] = useState(false);
  const toggleTheme = () => {
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('theme', next);
    setDark(!dark);
  };
  return (
    <header className="no-print sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-line bg-surface/90 px-3 backdrop-blur lg:px-6">
      <IconButton label="منو" className="lg:hidden" onClick={onMenu}>
        <Menu className="size-5" />
      </IconButton>
      <div className="mr-auto flex items-center gap-1.5">
        {can('pos.sell') && (
          <a
            href="/pos"
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-ink hover:bg-primary-hover"
          >
            <ScanBarcode className="size-4.5" />
            صندوق فروش
          </a>
        )}
        {can('visitor.orders') && (
          <a
            href="/visitor"
            className="hidden h-9 items-center gap-2 rounded-lg px-3 text-sm text-ink-2 hover:bg-surface-2 sm:inline-flex"
          >
            <Smartphone className="size-4.5" />
            اپ ویزیتور
          </a>
        )}
        {isDesktop() && (
          <IconButton
            label="حالت این رایانه (سرور یا صندوق)"
            onClick={async () => {
              if (
                await confirm({
                  title: 'تغییر حالت این رایانه',
                  message:
                    'برنامه به صفحه انتخاب حالت برمی‌گردد. اگر این رایانه سرور فروشگاه است، تا انتخاب دوباره صندوق‌ها به آن دسترسی ندارند. داده‌ها پاک نمی‌شوند.',
                  confirmLabel: 'تغییر حالت',
                })
              )
                void desktop('reset_mode');
            }}
          >
            <MonitorCog className="size-4.5" />
          </IconButton>
        )}
        {isDesktop() && <DemoStoreButton />}
        {/* The user guide, served by the store server itself: works without the internet. */}
        <a
          href="/help/"
          aria-label="راهنما"
          title="راهنما"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-ink-2 hover:bg-surface-2"
        >
          <CircleHelp className="size-4.5" />
          <span className="hidden md:inline">راهنما</span>
        </a>
        <IconButton label={dark ? 'حالت روشن' : 'حالت تیره'} onClick={toggleTheme}>
          {dark ? <Sun className="size-4.5" /> : <Moon className="size-4.5" />}
        </IconButton>
        <IconButton label="تغییر رمز عبور" onClick={() => setPassword(true)}>
          <KeyRound className="size-4.5" />
        </IconButton>
        <div className="hidden text-left leading-tight sm:block">
          <div className="text-sm font-medium">{me.fullName}</div>
          <div className="text-xs text-ink-3">{me.role.name}</div>
        </div>
        <IconButton label="خروج" onClick={logout}>
          <LogOut className="size-4.5" />
        </IconButton>
      </div>
      <ChangePassword open={password} onClose={() => setPassword(false)} />
    </header>
  );
}

function ChangePassword({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { toast } = useFeedback();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title="تغییر رمز عبور"
      footer={
        <Button
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api.post('/auth/password', { current, next });
              toast('رمز عبور تغییر کرد');
              setCurrent('');
              setNext('');
              onClose();
            } catch (e) {
              toast((e as Error).message, 'error');
            } finally {
              setBusy(false);
            }
          }}
        >
          ذخیره
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="رمز فعلی">
          {(id) => (
            <TextInput
              id={id}
              type="password"
              dir="ltr"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          )}
        </Field>
        <Field label="رمز جدید" hint="حداقل ۶ نویسه">
          {(id) => (
            <TextInput
              id={id}
              type="password"
              dir="ltr"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}
