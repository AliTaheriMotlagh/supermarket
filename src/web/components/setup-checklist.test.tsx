// The new store's checklist and welcome tour: shown while setting up, gone when done or dismissed,
// and each step leads only where the user's role may go.
import { cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Permission } from '#contracts/permissions.ts';
import type { SetupProgress } from '#contracts/settings.ts';
import { useFirstVisitTour, WelcomeTour } from '../layout/page-help.tsx';
import { SetupChecklist } from './setup-checklist.tsx';

const state = vi.hoisted(() => ({
  progress: null as SetupProgress | null,
  perms: new Set<string>(),
  asked: [] as (string | null)[],
  staff: true,
}));
vi.mock('../lib/hooks.ts', () => ({
  useApi: (path: string | null) => {
    state.asked.push(path);
    return { data: path ? state.progress : undefined };
  },
  useSettings: () => ({ features: { staff: state.staff } }),
}));
vi.mock('../lib/session.tsx', () => ({ useSession: () => ({ can: (p: Permission) => state.perms.has(p) }) }));

const none: SetupProgress = {
  store: false,
  bank: false,
  users: false,
  products: false,
  parties: false,
  stock: false,
  sale: false,
};

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});
beforeEach(() => {
  localStorage.clear();
  state.asked = [];
  state.perms = new Set(['reports.read', 'settings.manage', 'catalog.write']);
  state.staff = true;
});
afterEach(cleanup);

const checklist = () =>
  render(
    <MemoryRouter>
      <SetupChecklist />
    </MemoryRouter>,
  );

describe('«شروع کار» checklist', () => {
  it('counts what is done and links the steps this role may do', () => {
    state.progress = { ...none, store: true };
    checklist();
    expect(screen.getByText('۱ از ۷ مرحله انجام شده؛ هر مرحله با انجام دادنش تیک می‌خورد.')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('1');
    expect(screen.getByRole('link', { name: /کالاها/ }).getAttribute('href')).toBe('/products/import');
    // Users are the administrator's: shown, not linked, for this role.
    expect(screen.getByText('کاربران')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /کاربران/ })).toBeNull();
    // A done step is not a link either.
    expect(screen.queryByRole('link', { name: /مشخصات فروشگاه/ })).toBeNull();
  });

  it('has no staff step in a store one person runs', () => {
    state.progress = { ...none, store: true };
    state.staff = false;
    checklist();
    expect(screen.getByText('۱ از ۶ مرحله انجام شده؛ هر مرحله با انجام دادنش تیک می‌خورد.')).toBeTruthy();
    expect(screen.queryByText('کاربران')).toBeNull();
  });

  it('is gone once every step is done', () => {
    state.progress = Object.fromEntries(Object.keys(none).map((k) => [k, true])) as SetupProgress;
    checklist();
    expect(screen.queryByText('شروع کار با فروشگاه')).toBeNull();
  });

  it('can be put away, and stays away', async () => {
    state.progress = none;
    checklist();
    await userEvent.click(screen.getByRole('button', { name: 'پنهان کردن شروع کار' }));
    expect(screen.queryByText('شروع کار با فروشگاه')).toBeNull();
    cleanup();
    checklist();
    expect(screen.queryByText('شروع کار با فروشگاه')).toBeNull();
  });
});

describe('welcome tour', () => {
  it('opens by itself for the manager of a new store, once', () => {
    state.progress = none;
    const first = renderHook(() => useFirstVisitTour());
    expect(first.result.current[0]).toBe(true);
    first.result.current[1](false);
    first.rerender();
    expect(first.result.current[0]).toBe(false);
    expect(renderHook(() => useFirstVisitTour()).result.current[0]).toBe(false);
  });

  it('stays closed in a store that is set up, and for roles without the dashboard', () => {
    state.progress = Object.fromEntries(Object.keys(none).map((k) => [k, true])) as SetupProgress;
    expect(renderHook(() => useFirstVisitTour()).result.current[0]).toBe(false);
    state.progress = none;
    state.perms = new Set(['pos.sell']);
    expect(renderHook(() => useFirstVisitTour()).result.current[0]).toBe(false);
    expect(state.asked.at(-1)).toBeNull();
  });

  it('walks forward and back, can jump to a step, and ends', async () => {
    const onClose = vi.fn();
    render(<WelcomeTour onClose={onClose} />);
    expect(screen.getByRole('heading', { name: 'خوش آمدید' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'بعدی' }));
    expect(screen.getByRole('heading', { name: 'منو' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'قبلی' }));
    expect(screen.getByRole('heading', { name: 'خوش آمدید' })).toBeTruthy();
    await userEvent.click(screen.getByRole('tab', { name: /مرحله ۵/ }));
    expect(screen.queryByRole('button', { name: 'رد شدن' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'شروع کنیم' }));
    expect(onClose).toHaveBeenCalled();
  });
});
