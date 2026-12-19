// The dashboard a manager arranges: it starts with the default widgets, a widget moves with the keys
// (and the new order is saved for this user), changes its chart, goes away, comes back from the
// catalogue, and the default layout returns on request.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '#ui/index.ts';
import { DashboardPage } from './dashboard.tsx';

const server = vi.hoisted(() => ({
  saved: [] as unknown[],
  prefs: {} as Record<string, unknown>,
}));

// The first-start checklist has its own tests; here it is out of the way.
vi.mock('../components/setup-checklist.tsx', () => ({ SetupChecklist: () => null }));

vi.mock('../lib/api.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/api.ts')>()),
  api: {
    get: async (path: string) => {
      switch (path) {
        case '/auth/preferences':
          return server.prefs;
        case '/dashboard':
          return {
            date: '2026-12-17',
            today: { sales: 12_000_000, receipts: 12, avgBasket: 1_000_000, profit: 3_000_000, returns: 0 },
            yesterday: {
              sales: 10_000_000,
              receipts: 10,
              avgBasket: 1_000_000,
              profit: 2_000_000,
              returns: 0,
            },
            last30: [],
            byHour: [],
            topProducts: [],
            lowStock: [],
            openShifts: 1,
            receivables: 5_000_000,
            payables: 2_000_000,
            cash: 40_000_000,
            chequesDue: [],
            pendingOrders: 0,
            expensesDue: 0,
          };
        case '/reports/daily':
          return [
            {
              date: '2026-12-16',
              sales: 10_000_000,
              profit: 2_000_000,
              receipts: 10,
              returns: 0,
              purchases: 0,
              expenses: 0,
            },
            {
              date: '2026-12-17',
              sales: 12_000_000,
              profit: 3_000_000,
              receipts: 12,
              returns: 0,
              purchases: 0,
              expenses: 0,
            },
          ];
        case '/reports/breakdown':
          return [
            { key: 'cash', label: 'نقد', amount: 8_000_000, profit: null, qty: null, count: 8 },
            { key: 'card', label: 'کارتخوان', amount: 4_000_000, profit: null, qty: null, count: 4 },
          ];
        default:
          return [];
      }
    },
    put: async (_path: string, body: unknown) => {
      server.saved.push(body);
      return body;
    },
  },
}));

beforeEach(() => {
  server.saved = [];
  server.prefs = {};
});
afterEach(cleanup);

function ui() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <FeedbackProvider>
        <MemoryRouter>
          <DashboardPage />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

const titles = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
const lastSaved = () =>
  server.saved.at(-1) as { dashboard: { widgets: { id: string; type?: string; chart?: string }[] } | null };

describe('dashboard', () => {
  it('starts from the default widgets and draws their figures', async () => {
    ui();
    expect(await screen.findByRole('heading', { name: 'فروش امروز' })).toBeTruthy();
    expect(titles().slice(0, 3)).toEqual(['فروش امروز', 'شاخص‌های امروز', 'روند فروش و سود']);
    expect(await screen.findByText('۱,۲۰۰,۰۰۰')).toBeTruthy(); // 12,000,000 Rial in Toman
  });

  it('moves a widget with the keys and saves the order for this user', async () => {
    ui();
    await userEvent.click(await screen.findByRole('button', { name: 'چیدمان' }));
    const handle = screen.getByRole('button', { name: 'جابه‌جا کردن فروش امروز' });
    handle.focus();
    await userEvent.keyboard(' ');
    expect(handle.getAttribute('aria-pressed')).toBe('true');
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    await userEvent.keyboard(' ');
    expect(titles().slice(0, 3)).toEqual(['شاخص‌های امروز', 'روند فروش و سود', 'فروش امروز']);
    await userEvent.click(screen.getByRole('button', { name: 'پایان چیدمان' }));
    await waitFor(() =>
      expect(
        lastSaved()
          ?.dashboard?.widgets.slice(0, 3)
          .map((w) => w.id),
      ).toEqual(['kpis', 'trend', 'today']),
    );
  });

  it('moves a widget dragged by the mouse from anywhere on it, without «چیدمان», and saves the order', async () => {
    ui();
    await screen.findByRole('heading', { name: 'فروش امروز' });
    // jsdom lays nothing out: give each widget a place in a row of 300-pixel columns, by its order now.
    const place = () => {
      [...document.querySelectorAll<HTMLElement>('[data-widget-id]')].forEach((n, i) => {
        const left = i * 300;
        n.getBoundingClientRect = () =>
          ({
            left,
            top: 0,
            right: left + 280,
            bottom: 200,
            width: 280,
            height: 200,
            x: left,
            y: 0,
          }) as DOMRect;
      });
    };
    place();
    const card = screen.getByRole('heading', { name: 'فروش امروز' });
    fireEvent.pointerDown(card, { button: 0, pointerType: 'mouse', clientX: 100, clientY: 100 });
    // A press that has not moved is still a click.
    fireEvent.pointerMove(window, { pointerType: 'mouse', clientX: 103, clientY: 100 });
    expect(document.querySelector('[data-dragging]')).toBeNull();
    fireEvent.pointerMove(window, { pointerType: 'mouse', clientX: 140, clientY: 100 });
    expect(document.querySelector('[data-dragging]')?.getAttribute('data-widget-id')).toBe('today');
    expect(document.documentElement.classList.contains('dragging-widget')).toBe(true);
    // Over the third widget (columns at 600 to 880).
    fireEvent.pointerMove(window, { pointerType: 'mouse', clientX: 700, clientY: 100 });
    place();
    fireEvent.pointerUp(window, { pointerType: 'mouse', clientX: 700, clientY: 100 });
    expect(titles().slice(0, 3)).toEqual(['شاخص‌های امروز', 'روند فروش و سود', 'فروش امروز']);
    expect(document.documentElement.classList.contains('dragging-widget')).toBe(false);
    await waitFor(() =>
      expect(
        lastSaved()
          ?.dashboard?.widgets.slice(0, 3)
          .map((w) => w.id),
      ).toEqual(['kpis', 'trend', 'today']),
    );
  });

  it('selects no text and starts no native drag while a widget is pressed', async () => {
    ui();
    const card = await screen.findByRole('heading', { name: 'فروش امروز' });
    const select = () => {
      const ev = new Event('selectstart', { bubbles: true, cancelable: true });
      card.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    expect(select()).toBe(false);
    fireEvent.pointerDown(card, { button: 0, pointerType: 'mouse', clientX: 100, clientY: 100 });
    expect(select()).toBe(true);
    fireEvent.pointerUp(window, { pointerType: 'mouse' });
    expect(select()).toBe(false);
  });

  it('leaves a press on a widget’s button alone, and puts the widget back on Esc', async () => {
    ui();
    await screen.findByRole('heading', { name: 'فروش امروز' });
    await userEvent.click(screen.getByRole('button', { name: 'چیدمان' }));
    const handle = screen.getByRole('button', { name: 'جابه‌جا کردن فروش امروز' });
    // The press on a button inside the widget is the button's, not a drag of the widget.
    fireEvent.pointerDown(screen.getByRole('button', { name: 'حذف فروش امروز' }), {
      button: 0,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 10,
    });
    fireEvent.pointerMove(window, { pointerType: 'mouse', clientX: 400, clientY: 10 });
    expect(document.querySelector('[data-dragging]')).toBeNull();
    fireEvent.pointerUp(window, { pointerType: 'mouse' });
    // The handle picks it up at once, by finger too; Esc cancels.
    fireEvent.pointerDown(handle, { button: 0, pointerType: 'touch', clientX: 10, clientY: 10 });
    expect(document.querySelector('[data-dragging]')?.getAttribute('data-widget-id')).toBe('today');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.querySelector('[data-dragging]')).toBeNull();
    expect(titles()[0]).toBe('فروش امروز');
  });

  it('glides the widgets only when the layout changes, not on every draw', async () => {
    const animate = vi.fn();
    HTMLElement.prototype.animate = animate as unknown as HTMLElement['animate'];
    HTMLElement.prototype.getAnimations = () => [];
    ui();
    await screen.findByRole('heading', { name: 'فروش امروز' });
    // Each widget stands where its order puts it.
    const place = () =>
      [...document.querySelectorAll<HTMLElement>('[data-widget-id]')].forEach((n, i) => {
        n.getBoundingClientRect = () =>
          ({ left: i * 300, top: 0, right: i * 300 + 280, bottom: 200 }) as DOMRect;
      });
    place();
    await userEvent.click(screen.getByRole('button', { name: 'چیدمان' }));
    expect(animate).not.toHaveBeenCalled();
    const handle = screen.getByRole('button', { name: 'جابه‌جا کردن فروش امروز' });
    handle.focus();
    await userEvent.keyboard(' ');
    await userEvent.keyboard('{ArrowDown}');
    // The widget that made room glides; the one being moved does not.
    expect(animate).toHaveBeenCalled();
    const moved = animate.mock.contexts.map((n) => (n as HTMLElement).dataset.widgetId);
    expect(moved).not.toContain('today');
    animate.mockClear();
    await userEvent.keyboard(' ');
    // Opening a widget's settings changes no place: nothing glides.
    await userEvent.click(screen.getByRole('button', { name: 'تنظیم روند فروش و سود' }));
    expect(animate.mock.calls.length).toBeLessThanOrEqual(0);
    delete (HTMLElement.prototype as { animate?: unknown }).animate;
  });

  it('puts a widget back where it was when the move is cancelled', async () => {
    ui();
    await userEvent.click(await screen.findByRole('button', { name: 'چیدمان' }));
    screen.getByRole('button', { name: 'جابه‌جا کردن فروش امروز' }).focus();
    await userEvent.keyboard(' {ArrowDown}{Escape}');
    expect(titles()[0]).toBe('فروش امروز');
  });

  it('changes a widget’s chart, removes one and adds one from the catalogue', async () => {
    ui();
    await userEvent.click(await screen.findByRole('button', { name: 'چیدمان' }));
    await userEvent.click(screen.getByRole('button', { name: 'تنظیم روند فروش و سود' }));
    // A panel beside the widget, not a dialog over it: the widget stays in view while it changes.
    expect(screen.queryByRole('dialog')).toBeNull();
    const panel = screen.getByRole('complementary', { name: 'تنظیم «روند فروش و سود»' });
    await userEvent.click(within(panel).getByRole('radio', { name: 'ستونی' }));
    await userEvent.click(within(panel).getByRole('button', { name: 'تمام' }));
    await userEvent.click(screen.getByRole('button', { name: 'حذف شاخص‌های امروز' }));
    expect(titles()).not.toContain('شاخص‌های امروز');
    await userEvent.click(screen.getByRole('button', { name: 'افزودن ویجت' }));
    await userEvent.click(screen.getByRole('button', { name: /سود و زیان ماه به ماه/ }));
    expect(titles().at(-1)).toBe('سود و زیان ماه به ماه');
    await userEvent.click(screen.getByRole('button', { name: 'پایان چیدمان' }));
    await waitFor(() => {
      const widgets = lastSaved()?.dashboard?.widgets ?? [];
      expect(widgets.find((w) => w.id === 'trend')?.chart).toBe('column');
      expect(widgets.some((w) => w.id === 'kpis')).toBe(false);
    });
  });

  it('opens with the user’s own saved layout, and goes back to the default on request', async () => {
    server.prefs = { dashboard: { widgets: [{ id: 'x', type: 'tasks', size: 's' }] } };
    ui();
    expect(await screen.findByRole('heading', { name: 'کارهای امروز' })).toBeTruthy();
    expect(titles()).toEqual(['کارهای امروز']);
    await userEvent.click(screen.getByRole('button', { name: 'چیدمان' }));
    await userEvent.click(screen.getByRole('button', { name: 'چیدمان پیش‌فرض' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'برگرداندن' }));
    expect(titles()[0]).toBe('فروش امروز');
    await waitFor(() => expect(lastSaved()).toEqual({ dashboard: null }));
  });

  it('builds a widget of one’s own from a formula, renames it, and copies it', async () => {
    ui();
    await userEvent.click(await screen.findByRole('button', { name: 'چیدمان' }));
    await userEvent.click(screen.getByRole('button', { name: 'افزودن ویجت' }));
    await userEvent.click(screen.getByRole('button', { name: /ویجت سفارشی/ }));
    const panel = await screen.findByRole('complementary');
    const formula = within(panel).getByRole('textbox', { name: 'فرمول' });
    await userEvent.clear(formula);
    await userEvent.type(formula, 'سود / فروش');
    await userEvent.click(within(panel).getByRole('button', { name: '×' }));
    await userEvent.type(formula, '۱۰۰');
    await userEvent.click(within(panel).getByRole('radio', { name: 'درصد' }));
    await waitFor(() => expect(within(panel).getByRole('status').textContent).toContain('۲۲٫۷٪'));
    await userEvent.type(within(panel).getByRole('textbox', { name: 'نام ویجت' }), 'حاشیه سود');
    expect(titles().at(-1)).toBe('حاشیه سود');
    await userEvent.type(formula, ' +');
    expect(within(panel).getByRole('status').textContent).toBe('فرمول ناتمام است');
    await userEvent.type(formula, ' ۱');
    await userEvent.click(within(panel).getByRole('button', { name: 'نسخه دوم' }));
    expect(titles().slice(-2)).toEqual(['حاشیه سود', 'حاشیه سود']);
    await userEvent.click(screen.getByRole('button', { name: 'پایان چیدمان' }));
    await waitFor(() => {
      const custom = (lastSaved()?.dashboard?.widgets ?? []).filter((w) => w.type === 'custom');
      expect(custom).toHaveLength(2);
      expect(custom[0]).toMatchObject({
        title: 'حاشیه سود',
        format: 'percent',
        formula: 'سود / فروش × ۱۰۰ + ۱',
      });
    });
  });

  it('brings a removed widget back to its place from the message', async () => {
    ui();
    await userEvent.click(await screen.findByRole('button', { name: 'چیدمان' }));
    const before = titles();
    await userEvent.click(screen.getByRole('button', { name: 'حذف شاخص‌های امروز' }));
    expect(titles()).not.toContain('شاخص‌های امروز');
    await userEvent.click(await screen.findByRole('button', { name: 'برگرداندن' }));
    expect(titles()).toEqual(before);
  });
});
