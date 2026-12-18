// The shell's quick access: Ctrl+K to anything, «/» to the page's search, «?» for the keys, and the
// «+ جدید» menu, each showing only what the user's role may open.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Permission } from '#contracts/permissions.ts';
import { CommandPalette, QuickCreate, ShortcutsDialog, useShellKeys } from './command-palette.tsx';

const state = vi.hoisted(() => ({ perms: new Set<string>(), asked: [] as string[] }));
vi.mock('../lib/session.tsx', () => ({ useSession: () => ({ can: (p: Permission) => state.perms.has(p) }) }));
vi.mock('../lib/hooks.ts', () => ({ useSettings: () => undefined }));
vi.mock('../lib/api.ts', () => ({
  api: {
    get: async (path: string, q: { q: string }) => {
      state.asked.push(`${path}?${q.q}`);
      if (path === '/products')
        return { rows: q.q === 'ماست' ? [{ id: 5, name: 'ماست کم‌چرب', code: '1005', barcode: '626' }] : [] };
      return q.q === 'ماست' ? [] : [];
    },
  },
}));

beforeEach(() => {
  state.perms = new Set(['catalog.read', 'catalog.write', 'parties.read', 'treasury.write', 'treasury.read']);
  state.asked = [];
});
afterEach(cleanup);

function Where() {
  return <p data-testid="where">{useLocation().pathname + useLocation().search}</p>;
}

function Shell() {
  const [palette, setPalette] = useState(false);
  const [keys, setKeys] = useState(false);
  useShellKeys({ palette: () => setPalette(true), shortcuts: () => setKeys(true) });
  return (
    <>
      <input aria-label="جستجوی فهرست" data-page-search />
      <QuickCreate />
      <Where />
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <ShortcutsDialog open={keys} onClose={() => setKeys(false)} />
    </>
  );
}

const open = () =>
  render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <Routes>
        <Route path="*" element={<Shell />} />
      </Routes>
    </MemoryRouter>,
  );

describe('Ctrl+K', () => {
  it('opens a search that goes to a page or a new document with the keyboard', async () => {
    open();
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', ctrlKey: true });
    const box = screen.getByRole('combobox', { name: 'جستجو' });
    expect(document.activeElement).toBe(box);
    // Typed with the keyboard left on English: «هزینه» is i/cdki.
    await userEvent.type(box, 'icdki');
    expect(screen.getAllByRole('option')[0]!.textContent).toContain('ثبت هزینه');
    await userEvent.keyboard('{Enter}');
    expect(screen.getByTestId('where').textContent).toBe('/treasury/new?kind=payment&target=account');
  });

  it('finds products from the server and opens one', async () => {
    open();
    fireEvent.keyDown(window, { key: 'ک', code: 'KeyK', ctrlKey: true });
    await userEvent.type(screen.getByRole('combobox', { name: 'جستجو' }), 'ماست');
    const hit = await screen.findByRole('option', { name: /ماست کم‌چرب/ });
    await userEvent.click(hit);
    expect(screen.getByTestId('where').textContent).toBe('/products/5');
  });

  it('shows only what the role may open', async () => {
    state.perms = new Set(['pos.sell']);
    open();
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', metaKey: true });
    const options = screen.getAllByRole('option').map((o) => o.textContent);
    // The file viewer needs no permission: it never touches the server.
    expect(options).toHaveLength(3);
    expect(options[0]).toContain('صندوق فروش');
    expect(options[1]).toContain('باز کردن فایل اکسل');
    expect(options[2]).toContain('آزمایش دستگاه‌ها');
  });
});

describe('the other keys', () => {
  it('«/» jumps to the page’s search box, but not while typing in a field', async () => {
    open();
    fireEvent.keyDown(document.body, { key: '/', code: 'Slash' });
    const search = screen.getByRole('textbox', { name: 'جستجوی فهرست' });
    expect(document.activeElement).toBe(search);
    fireEvent.keyDown(search, { key: '?', code: 'Slash', shiftKey: true });
    expect(screen.queryByRole('dialog', { name: 'میانبرهای صفحه‌کلید' })).toBeNull();
  });

  it('«?» (or «؟» on the Persian layout) lists the shortcuts', async () => {
    open();
    fireEvent.keyDown(document.body, { key: '؟', code: 'Slash', shiftKey: true });
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'میانبرهای صفحه‌کلید' })).toBeTruthy());
    expect(screen.getByText('رفتن به جستجوی همین صفحه')).toBeTruthy();
  });
});

function Page({ onSave, onNew }: { onSave: () => void; onNew: () => void }) {
  useShellKeys({ palette: () => {}, shortcuts: () => {} });
  return (
    <div data-page-actions>
      <button type="button" onClick={onNew}>
        شخص جدید
      </button>
      <button type="button" onClick={onSave}>
        ذخیره
      </button>
      <input aria-label="نام" />
    </div>
  );
}

describe('page keys', () => {
  it('Ctrl+S saves the page even from a field, and «N» starts a new one outside fields', () => {
    const onSave = vi.fn();
    const onNew = vi.fn();
    render(<Page onSave={onSave} onNew={onNew} />);
    const name = screen.getByRole('textbox', { name: 'نام' });
    fireEvent.keyDown(name, { key: 's', code: 'KeyS', ctrlKey: true });
    expect(onSave).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(name, { key: 'د', code: 'KeyN' });
    expect(onNew).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'د', code: 'KeyN' });
    expect(onNew).toHaveBeenCalledTimes(1);
  });
});

describe('«+ جدید»', () => {
  it('offers the new documents of the role and opens one', async () => {
    open();
    await userEvent.click(screen.getByRole('button', { name: 'ثبت جدید' }));
    const items = screen.getAllByRole('menuitem').map((i) => i.textContent);
    expect(items).toEqual(['دریافت وجه', 'پرداخت وجه', 'ثبت هزینه', 'کالای جدید']);
    await userEvent.click(screen.getByRole('menuitem', { name: 'دریافت وجه' }));
    expect(screen.getByTestId('where').textContent).toBe('/treasury/new?kind=receipt');
  });

  it('is not there for a role that starts nothing', () => {
    state.perms = new Set(['reports.read']);
    open();
    expect(screen.queryByRole('button', { name: 'ثبت جدید' })).toBeNull();
  });
});
