// Back-office frame: the menu (right, RTL), the top bar and the page.

import { useMutationState } from '@tanstack/react-query';
import {
  ALargeSmall,
  ChevronDown,
  CloudOff,
  CloudUpload,
  Download,
  GraduationCap,
  Keyboard,
  KeyRound,
  LogOut,
  Menu,
  MonitorCog,
  Moon,
  ScanBarcode,
  ShoppingBasket,
  SlidersHorizontal,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import { type ReactNode, Suspense, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import {
  Badge,
  Button,
  cx,
  Dialog,
  Field,
  fa,
  IconButton,
  Spinner,
  TextInput,
  useFeedback,
} from '#ui/index.ts';
import { api } from '../lib/api.ts';
import { useConnection } from '../lib/connection.ts';
import { desktop, isDesktop } from '../lib/desktop.ts';
import { onMobile } from '../lib/device.ts';
import { useSettings } from '../lib/hooks.ts';
import { useLiveUpdates } from '../lib/live.ts';
import { NAV, visibleNav } from '../lib/nav.ts';
import { useSession } from '../lib/session.tsx';
import {
  CommandPalette,
  QuickCreate,
  SearchTrigger,
  ShortcutsDialog,
  useShellKeys,
} from './command-palette.tsx';
import { MyPreferences } from './my-preferences.tsx';
import { OnlineBell } from './online-bell.tsx';
import { HelpButton, useFirstVisitTour, WelcomeTour } from './page-help.tsx';
import { UpdateDialog } from './update-dialog.tsx';

export function AppShell() {
  const { can } = useSession();
  const settings = useSettings();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  // Close the mobile drawer whenever the route changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the pathname is the trigger, not an input
  useEffect(() => setOpen(false), [location.pathname]);
  const [tour, setTour] = useFirstVisitTour();
  const [palette, setPalette] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  useShellKeys({ palette: () => setPalette(true), shortcuts: () => setShortcuts(true) });
  const sections = visibleNav(can, settings?.features);
  useLiveUpdates();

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
          {sections.map((section) => (
            <NavSection key={section.label} section={section} path={location.pathname} />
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
        <TopBar
          onMenu={() => setOpen(true)}
          onTour={() => setTour(true)}
          onSearch={() => setPalette(true)}
          onShortcuts={() => setShortcuts(true)}
        />
        <main className="mx-auto w-full max-w-[1400px] flex-1 p-4 lg:p-6">
          <Suspense
            fallback={
              <div className="grid place-items-center py-24 text-ink-3">
                <Spinner />
              </div>
            }
          >
            {/* Each page slides in softly; the key restarts the motion on every move to another page. */}
            <div key={location.pathname} className="animate-page-in">
              <Outlet />
            </div>
          </Suspense>
        </main>
      </div>
      {tour && <WelcomeTour onClose={() => setTour(false)} />}
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <ShortcutsDialog open={shortcuts} onClose={() => setShortcuts(false)} />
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

function TopBar({
  onMenu,
  onTour,
  onSearch,
  onShortcuts,
}: {
  onMenu: () => void;
  onTour: () => void;
  onSearch: () => void;
  onShortcuts: () => void;
}) {
  const { can } = useSession();
  return (
    <header className="no-print sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-line bg-surface/90 px-3 backdrop-blur-md lg:px-6">
      <IconButton label="منو" className="lg:hidden" onClick={onMenu}>
        <Menu className="size-5" />
      </IconButton>
      <SearchTrigger onOpen={onSearch} />
      <div className="mr-auto flex items-center gap-1.5">
        <ConnectionStatus />
        <OnlineBell />
        <QuickCreate />
        {can('pos.sell') && (
          <a
            href="/pos"
            aria-label="صندوق فروش"
            className="inline-flex h-9 items-center gap-2 rounded-xl bg-primary px-3 text-sm font-semibold text-primary-ink shadow-xs hover:bg-primary-hover max-sm:size-10 max-sm:justify-center max-sm:px-0 pointer-coarse:h-11"
          >
            <ScanBarcode className="size-4.5" />
            <span className="max-sm:hidden">صندوق فروش</span>
          </a>
        )}
        <HelpButton onTour={onTour} />
        <AccountMenu onShortcuts={onShortcuts} />
      </div>
    </header>
  );
}

/** Silent while the server answers; says so when it does not, or when writes wait to be resent. */
export function ConnectionStatus() {
  const connection = useConnection();
  // Writes wait in two places: resent by the request layer when the server does not answer, and
  // held by the query library while the browser knows it is offline (sent when it is back).
  const paused = useMutationState({ filters: { predicate: (m) => m.state.isPaused } }).length;
  const pending = connection.pending + paused;
  const online = connection.online && navigator.onLine;
  return (
    <span role="status" className="empty:hidden">
      {pending > 0 ? (
        <Badge tone="info" icon={<CloudUpload className="size-3.5" />}>
          <span className="max-sm:hidden">در صف ارسال:</span> {fa(pending)}
        </Badge>
      ) : !online ? (
        <Badge tone="warn" icon={<CloudOff className="size-3.5" />}>
          <span className="max-sm:hidden">اتصال به سرور قطع است</span>
          <span className="sm:hidden">قطع</span>
        </Badge>
      ) : null}
    </span>
  );
}

/** Everything about the person and this computer, in one place: the top bar stays quiet. */
function AccountMenu({ onShortcuts }: { onShortcuts: () => void }) {
  const { me, can, logout } = useSession();
  const settings = useSettings();
  const { confirm, toast } = useFeedback();
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<'password' | 'update' | 'preferences' | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [dark, setDark] = useState(
    () =>
      document.documentElement.dataset.theme === 'dark' ||
      (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches),
  );
  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const [large, setLarge] = useState(() => document.documentElement.dataset.size === 'large');
  const toggleSize = () => {
    const next = !large;
    if (next) document.documentElement.dataset.size = 'large';
    else delete document.documentElement.dataset.size;
    localStorage.setItem('text-size', next ? 'large' : 'normal');
    setLarge(next);
  };
  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  const toggleTheme = () => {
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('theme', next);
    setDark(!dark);
  };
  const inDemo = settings?.demo ?? false;
  const demoStore = async () => {
    if (
      inDemo &&
      !(await confirm({
        title: 'شروع دوباره فروشگاه نمونه',
        message: 'هر چه در فروشگاه نمونه ثبت کرده‌اید پاک می‌شود و داده‌های نمونه از نو ساخته می‌شود.',
        confirmLabel: 'شروع دوباره',
      }))
    )
      return;
    if (!inDemo) toast('فروشگاه نمونه در پنجره‌ای جدا باز می‌شود (بار اول حدود نیم دقیقه)', 'info');
    await desktop('open_demo_store', { reset: inDemo }).catch((e) => toast(String(e), 'error'));
  };
  const changeMode = async () => {
    if (
      await confirm({
        title: 'تغییر حالت این رایانه',
        message:
          'برنامه به صفحه انتخاب حالت برمی‌گردد. اگر این رایانه سرور فروشگاه است، تا انتخاب دوباره صندوق‌ها به آن دسترسی ندارند. داده‌ها پاک نمی‌شوند.',
        confirmLabel: 'تغییر حالت',
      })
    )
      await desktop('reset_mode').catch((e) => toast(`تغییر حالت انجام نشد: ${String(e)}`, 'error'));
  };
  const item =
    'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-start text-sm hover:bg-surface-2 pointer-coarse:py-3 [&_svg]:size-4.5 [&_svg]:text-ink-3';
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`حساب کاربری: ${me.fullName}`}
        onClick={() => setOpen((o) => !o)}
        className="flex h-10 items-center gap-2 rounded-lg px-1.5 hover:bg-surface-2"
      >
        <span className="grid size-8 place-items-center rounded-full bg-primary-soft text-sm font-bold text-primary-soft-ink">
          {me.fullName.trim().charAt(0) || '؟'}
        </span>
        <span className="hidden text-start leading-tight sm:block">
          <span className="block text-sm font-medium">{me.fullName}</span>
          <span className="block text-xs text-ink-3">{me.role.name}</span>
        </span>
        <ChevronDown className="hidden size-4 text-ink-3 sm:block" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute top-full left-0 z-50 mt-1 w-64 animate-pop-in rounded-xl border border-line bg-surface p-1.5 shadow-pop"
        >
          <div className="px-3 pt-1.5 pb-2 sm:hidden">
            <div className="text-sm font-medium">{me.fullName}</div>
            <div className="text-xs text-ink-3">{me.role.name}</div>
          </div>
          {can('visitor.orders') && (
            <a role="menuitem" href="/visitor" className={item}>
              <Smartphone />
              اپ ویزیتور
            </a>
          )}
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={run(() => setDialog('preferences'))}
          >
            <SlidersHorizontal />
            ترجیحات من
          </button>
          <button type="button" role="menuitem" className={item} onClick={run(() => setDialog('password'))}>
            <KeyRound />
            تغییر رمز عبور
          </button>
          {!onMobile() && (
            <button type="button" role="menuitem" className={item} onClick={run(onShortcuts)}>
              <Keyboard />
              میانبرهای صفحه‌کلید
            </button>
          )}
          <button type="button" role="menuitem" className={item} onClick={run(toggleSize)}>
            <ALargeSmall />
            {large ? 'متن معمولی' : 'متن درشت'}
          </button>
          <button type="button" role="menuitem" className={item} onClick={run(toggleTheme)}>
            {dark ? <Sun /> : <Moon />}
            {dark ? 'حالت روشن' : 'حالت تیره'}
          </button>
          {isDesktop() && (
            <>
              <div className="my-1 border-t border-line" />
              <button type="button" role="menuitem" className={item} onClick={run(() => setDialog('update'))}>
                <Download />
                بررسی به‌روزرسانی
              </button>
              <button type="button" role="menuitem" className={item} onClick={run(() => void demoStore())}>
                <GraduationCap />
                {inDemo ? 'شروع دوباره فروشگاه نمونه' : 'فروشگاه نمونه'}
              </button>
              {/* The demo store's window is not where this computer's mode is chosen. */}
              {!inDemo && (
                <button type="button" role="menuitem" className={item} onClick={run(() => void changeMode())}>
                  <MonitorCog />
                  حالت این رایانه (سرور یا صندوق)
                </button>
              )}
            </>
          )}
          <div className="my-1 border-t border-line" />
          <button
            type="button"
            role="menuitem"
            className={cx(item, 'text-bad-ink [&_svg]:text-bad-ink')}
            onClick={run(() => void logout())}
          >
            <LogOut />
            خروج
          </button>
        </div>
      )}
      <ChangePassword open={dialog === 'password'} onClose={() => setDialog(null)} />
      <MyPreferences open={dialog === 'preferences'} onClose={() => setDialog(null)} />
      <UpdateDialog open={dialog === 'update'} onClose={() => setDialog(null)} />
    </div>
  );
}

/** A menu section: a single page is a plain link; several fold away until their section is opened. */
function NavSection({ section, path }: { section: (typeof NAV)[number]; path: string }) {
  const here = section.items.some((i) => path === i.to || path.startsWith(`${i.to}/`));
  const [open, setOpen] = useState(() => here || openSections().has(section.label));
  useEffect(() => {
    if (here) setOpen(true);
  }, [here]);
  const link = (to: string, children: ReactNode, nested: boolean) => (
    <NavLink
      key={to}
      to={to}
      end
      className={({ isActive }) =>
        cx(
          'flex items-center gap-2.5 rounded-lg py-2 text-sm transition-colors [&_svg]:size-4.5',
          nested ? 'pr-10 pl-3' : 'px-3',
          isActive
            ? 'bg-primary-soft font-medium text-primary-soft-ink'
            : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
        )
      }
    >
      {children}
    </NavLink>
  );
  if (section.items.length === 1) {
    const only = section.items[0]!;
    // A section of one page is named after the section («داشبورد», «اشخاص»).
    const single = NAV.find((n) => n.label === section.label)?.items.length === 1;
    return (
      <div className="mb-0.5">
        {link(
          only.to,
          <>
            <section.icon />
            {single ? section.label : only.label}
          </>,
          false,
        )}
      </div>
    );
  }
  const toggle = () => {
    const next = !open;
    setOpen(next);
    const all = openSections();
    if (next) all.add(section.label);
    else all.delete(section.label);
    localStorage.setItem('nav-open', JSON.stringify([...all]));
  };
  return (
    <div className="mb-0.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className={cx(
          'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-surface-2 [&_svg]:size-4.5',
          here ? 'font-medium text-ink' : 'text-ink-2',
        )}
      >
        <section.icon />
        {section.label}
        <ChevronDown
          className={cx('mr-auto !size-4 text-ink-3 transition-transform', open && 'rotate-180')}
        />
      </button>
      {open && (
        <div className="mt-0.5 flex flex-col gap-0.5">
          {section.items.map((i) => link(i.to, i.label, true))}
        </div>
      )}
    </div>
  );
}

function openSections(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem('nav-open') ?? '[]') as string[]);
  } catch {
    return new Set();
  }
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
