// The customer club as the store uses it: its members by group, one member's points, the rules and a
// text to a group.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ClubMember, ClubRules, type ClubSummary, OPT_OUT } from '#contracts/loyalty.ts';
import { FeedbackProvider } from '#ui/index.ts';
import { ClubCampaignsPage, ClubMemberPage, ClubPage, ClubSettingsPage } from './club.tsx';

const member = (over: Partial<ClubMember> = {}): ClubMember => ({
  partyId: 5,
  code: '1005',
  name: 'سارا کریمی',
  mobile: '09120000001',
  tier: 'نقره‌ای',
  points: 1_250,
  spend12m: 60_000_000,
  purchases12m: 14,
  lastPurchaseAt: '2026-12-15T09:00:00.000Z',
  joinedAt: '2026-01-10T09:00:00.000Z',
  birthday: '07-15',
  smsOptOut: false,
  ...over,
});
const summary: ClubSummary = {
  members: 2,
  active30: 1,
  joined30: 1,
  points: 1_300,
  pointsValue: 1_300_000,
  earned30: 120,
  redeemed30: 40,
  redeemedValue30: 40_000,
  memberShare30: 35,
  byTier: [
    { name: 'برنزی', members: 1 },
    { name: 'نقره‌ای', members: 1 },
  ],
  segments: { all: 2, new: 1, loyal: 1, slipping: 0, asleep: 0, birthday: 0, top: 0 },
};
const rules = ClubRules.parse({ enabled: true });

const server = vi.hoisted(() => ({
  gets: [] as { path: string; query: unknown }[],
  writes: [] as { method: string; path: string; body: unknown }[],
  members: [] as unknown[],
  settings: null as unknown,
  rejectRules: null as null | { path: string; message: string },
}));

vi.mock('../lib/api.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/api.ts')>()),
  api: {
    get: async (path: string, query?: Record<string, unknown>) => {
      server.gets.push({ path, query });
      if (path === '/settings') return server.settings;
      if (path === '/club/summary') return summary;
      if (path === '/club/members')
        return {
          rows: query?.segment === 'loyal' ? server.members.slice(0, 1) : server.members,
          total: server.members.length,
          page: 1,
          pageSize: 50,
        };
      if (path === '/club/members/5')
        return {
          ...member(),
          nextTier: { name: 'طلایی', left: 140_000_000 },
          history: [
            {
              id: 2,
              kind: 'earn',
              points: 25,
              amount: 0,
              saleId: 9,
              saleNumber: 4012,
              note: null,
              at: '2026-12-15T09:00:00.000Z',
              expiresOn: '2027-12-15',
            },
            {
              id: 1,
              kind: 'redeem',
              points: -200,
              amount: 200_000,
              saleId: 8,
              saleNumber: 4001,
              note: null,
              at: '2026-12-10T09:00:00.000Z',
              expiresOn: null,
            },
          ],
        };
      if (path === '/club/sms') return { provider: 'kavenegar', apiKeyHint: '…1234', sender: '1000' };
      if (path === '/club/audience') return { count: query?.segment === 'loyal' ? 1 : 2 };
      if (path === '/club/campaigns') return { rows: [], total: 0, page: 1, pageSize: 30 };
      throw new Error(`unexpected GET ${path}`);
    },
    post: async (path: string, body?: unknown) => {
      server.writes.push({ method: 'POST', path, body });
      if (path === '/club/campaigns')
        return { id: 1, segment: 'loyal', text: '', recipients: 1, sent: 1, failed: 0, at: '', by: null };
      return { ok: true };
    },
    put: async (path: string, body?: unknown) => {
      if (path === '/club/rules' && server.rejectRules) {
        const { RequestError } = await import('../lib/api.ts');
        throw new RequestError(400, 'VALIDATION', 'ورودی نامعتبر است', [server.rejectRules]);
      }
      server.writes.push({ method: 'PUT', path, body });
      return body;
    },
  },
}));
vi.mock('../lib/session.tsx', () => ({ useSession: () => ({ can: () => true }) }));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});
beforeEach(() => {
  server.gets = [];
  server.writes = [];
  server.members = [member(), member({ partyId: 6, name: 'علی رضایی', tier: 'برنزی', points: 50 })];
  server.settings = { features: { club: true }, club: rules };
});
afterEach(cleanup);

function show(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/club" element={<ClubPage />} />
            <Route path="/club/settings" element={<ClubSettingsPage />} />
            <Route path="/club/campaigns" element={<ClubCampaignsPage />} />
            <Route path="/club/:id" element={<ClubMemberPage />} />
          </Routes>
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

describe('the club', () => {
  it('shows its members by group, and opens one', async () => {
    show('/club');
    expect(await screen.findByText('سارا کریمی')).toBeTruthy();
    expect(screen.getByText('۳۵٪')).toBeTruthy();
    await userEvent.click(screen.getByRole('tab', { name: /وفادارها/ }));
    await waitFor(() =>
      expect(
        server.gets.some(
          (g) => g.path === '/club/members' && (g.query as { segment: string }).segment === 'loyal',
        ),
      ).toBe(true),
    );
    await waitFor(() => expect(screen.queryByText('علی رضایی')).toBeNull());
    await userEvent.click(screen.getByText('سارا کریمی'));
    expect(await screen.findByRole('heading', { name: 'سارا کریمی' })).toBeTruthy();
    expect(screen.getByText('رسید ۴۰۱۲')).toBeTruthy();
    expect(screen.getByText('−۲۰۰')).toBeTruthy();
  });

  it('when switched off, says how to switch it on', async () => {
    server.settings = { features: { club: true }, club: { ...rules, enabled: false } };
    show('/club');
    expect(await screen.findByText('باشگاه مشتریان خاموش است')).toBeTruthy();
    expect(screen.getByRole('link', { name: /روشنش کنید/ }).getAttribute('href')).toBe('/club/settings');
  });

  it('a member is adjusted with a reason', async () => {
    show('/club/5');
    await userEvent.click(await screen.findByRole('button', { name: 'اصلاح امتیاز' }));
    const dialog = screen.getByRole('dialog', { name: 'اصلاح امتیاز' });
    await userEvent.type(within(dialog).getByLabelText('تعداد امتیاز'), '۵۰');
    await userEvent.type(within(dialog).getByLabelText('دلیل'), 'جبران تأخیر ارسال');
    await userEvent.click(within(dialog).getByRole('button', { name: 'ثبت' }));
    await waitFor(() =>
      expect(server.writes).toContainEqual({
        method: 'POST',
        path: '/club/members/5/adjust',
        body: { points: 50, note: 'جبران تأخیر ارسال' },
      }),
    );
  });

  it('saves the rules and tells what a customer gets back', async () => {
    show('/club/settings');
    expect(await screen.findByText(/۱٪ خریدش را به صورت امتیاز پس می‌گیرد/)).toBeTruthy();
    // The rules are in parts; the levels have their own.
    expect(screen.getByRole('tablist', { name: 'بخش‌های باشگاه' })).toBeTruthy();
    await userEvent.click(screen.getByRole('tab', { name: 'سطح‌ها' }));
    await userEvent.click(screen.getByRole('button', { name: 'سطح تازه' }));
    expect(screen.getByText('قواعد باشگاه تغییر کرده است.')).toBeTruthy();
    await userEvent.click(screen.getAllByRole('button', { name: 'ذخیره' })[0]!);
    await waitFor(() => expect(server.writes.find((w) => w.path === '/club/rules')).toBeTruthy());
    const saved = server.writes.find((w) => w.path === '/club/rules')!.body as typeof rules;
    expect(saved.tiers).toHaveLength(4);
    expect(ClubRules.safeParse(saved).success).toBe(true);
    await waitFor(() => expect(screen.queryByText('قواعد باشگاه تغییر کرده است.')).toBeNull());
  });

  it('opens the part with a rule the server refused, and shows why under the field', async () => {
    server.rejectRules = { path: 'expiryMonths', message: 'انقضا حداکثر ۶۰ ماه است' };
    show('/club/settings');
    await screen.findByRole('tablist', { name: 'بخش‌های باشگاه' });
    await userEvent.click(screen.getByLabelText('ارزش هر امتیاز در خرید'));
    await userEvent.keyboard('200');
    expect(screen.getByText('دویست تومان')).toBeTruthy();
    await userEvent.click(screen.getAllByRole('button', { name: 'ذخیره' })[0]!);
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: /خرج امتیاز/ }).getAttribute('aria-selected')).toBe('true'),
    );
    expect(screen.getByText('انقضا حداکثر ۶۰ ماه است')).toBeTruthy();
    server.rejectRules = null;
  });

  it('texts a group after confirming, with the opt-out word counted in', async () => {
    show('/club/campaigns');
    await userEvent.click(await screen.findByRole('combobox', { name: 'به' }));
    await userEvent.click(await screen.findByRole('option', { name: /وفادارها/ }));
    await userEvent.type(screen.getByLabelText('متن'), 'جشنواره');
    expect(screen.getByText(new RegExp(`«${OPT_OUT}» خودکار`))).toBeTruthy();
    await userEvent.click(await screen.findByRole('button', { name: 'فرستادن به ۱ نفر' }));
    await userEvent.click(await screen.findByRole('button', { name: 'بفرست' }));
    await waitFor(() =>
      expect(server.writes).toContainEqual({
        method: 'POST',
        path: '/club/campaigns',
        body: { segment: 'loyal', text: 'جشنواره' },
      }),
    );
  });
});
