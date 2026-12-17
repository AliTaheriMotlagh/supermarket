// What the customer sees as the register works: a welcome, each item with the amount to pay, then
// the change.
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '#contracts/settings.ts';
import type { DisplayState } from '../lib/customer-display.ts';
import { CustomerDisplayPage } from './customer-display.tsx';

const channel = vi.hoisted(() => ({ send: (_: unknown) => {} }));
vi.mock('../lib/customer-display.ts', () => ({
  subscribeDisplay: (fn: (s: unknown) => void) => {
    channel.send = fn;
    return () => {};
  },
}));
vi.mock('../lib/hooks.ts', () => ({
  useSettings: () => ({ ...DEFAULT_SETTINGS, store: { ...DEFAULT_SETTINGS.store, name: 'سوپرمارکت آفتاب' } }),
}));
afterEach(cleanup);

const show = (s: DisplayState) => act(() => channel.send(s));

describe('the customer display', () => {
  it('welcomes, follows the cart, then shows the change', () => {
    render(<CustomerDisplayPage />);
    expect(screen.getByText('به سوپرمارکت آفتاب خوش آمدید')).toBeTruthy();
    show({
      kind: 'cart',
      lines: [
        { key: 'a', name: 'شیر کم‌چرب', qty: 2000, unit: 'عدد', total: 300_000 },
        { key: 'b', name: 'نان سنگک', qty: 1000, unit: 'عدد', total: 150_000 },
      ],
      discount: 0,
      savings: 20_000,
      total: 450_000,
    });
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[1]!.textContent).toContain('نان سنگک');
    expect(screen.getByText('مبلغ قابل پرداخت').nextElementSibling!.textContent).toContain('۴۵,۰۰۰');
    expect(screen.getByText(/سود شما از این خرید/)).toBeTruthy();
    show({ kind: 'paid', total: 450_000, change: 50_000 });
    expect(screen.getByText('سپاس از خرید شما')).toBeTruthy();
    expect(screen.getByText(/باقی‌مانده شما/).textContent).toContain('۵,۰۰۰');
    show({ kind: 'idle' });
    expect(screen.getByText('به سوپرمارکت آفتاب خوش آمدید')).toBeTruthy();
  });

  it('shows the device check test card', () => {
    render(<CustomerDisplayPage />);
    show({ kind: 'test', at: 1 });
    expect(screen.getByText('نمایشگر مشتری کار می‌کند')).toBeTruthy();
  });
});
