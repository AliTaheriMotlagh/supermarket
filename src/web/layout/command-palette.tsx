// Ctrl+K: one box to open any page, start a new document, or find a product or person by name, code,
// barcode or mobile. ↑↓ move, Enter opens, Esc closes. Beside it: the «+ جدید» menu of new documents,
// the keyboard shortcuts guide («?»), and «/» to jump to the page's own search box.

import { CornerDownLeft, FileText, Keyboard, Package, Plus, Search, User } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { ProductRow } from '#contracts/catalog.ts';
import type { Page } from '#contracts/common.ts';
import type { PartyOption } from '#contracts/parties.ts';
import { cx, Dialog, fa, Kbd } from '#ui/index.ts';
import { partyRoles } from '../components/pickers.tsx';
import { api } from '../lib/api.ts';
import { ACTIONS, commandsFor, fromEnglishLayout, rankCommands } from '../lib/commands.ts';
import { useSettings } from '../lib/hooks.ts';
import { shows } from '../lib/nav.ts';
import { useSession } from '../lib/session.tsx';

type Hit = { key: string; label: string; hint?: string; section: string; to: string; icon: ReactNode };

const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) ||
    el.getAttribute('role') === 'combobox');

/**
 * The shell's keys: Ctrl+K (any keyboard layout) opens the palette, «/» jumps to the page's search box
 * (or opens the palette when the page has none), «?» shows the shortcuts. Typing in a field is left alone.
 */
export function useShellKeys(open: { palette: () => void; shortcuts: () => void }) {
  const ref = useRef(open);
  ref.current = open;
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'KeyK' || e.key === 'k')) {
        e.preventDefault();
        ref.current.palette();
        return;
      }
      // Ctrl+S or Ctrl+Enter saves the page, even from inside one of its fields; a browser's own
      // «save page» never helps here.
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'KeyS' || e.key === 'Enter')) {
        if (document.querySelector('dialog[open]')) return;
        const save = pageButton('[data-page-save]', /^(ذخیره|ثبت)/);
        if (save || e.code === 'KeyS') e.preventDefault();
        save?.click();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || document.querySelector('dialog[open]'))
        return;
      if (e.code === 'Slash' && !e.shiftKey) {
        e.preventDefault();
        const box = document.querySelector<HTMLInputElement>('[data-page-search]');
        if (box) {
          box.focus();
          box.select();
        } else ref.current.palette();
      } else if (e.key === '?' || e.key === '؟' || (e.code === 'Slash' && e.shiftKey)) {
        e.preventDefault();
        ref.current.shortcuts();
      } else if (e.code === 'KeyN' && !e.shiftKey) {
        // «N» (the same key on a Persian keyboard) starts a new one of what the page lists.
        const add = pageButton('[data-page-new]', /جدید|^افزودن/);
        if (add) {
          e.preventDefault();
          add.click();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** The page's button marked for a key, else the header button whose words say it. */
function pageButton(marked: string, words: RegExp): HTMLElement | null {
  const own = document.querySelector<HTMLElement>(`${marked}:not(:disabled)`);
  if (own) return own;
  const header = [...document.querySelectorAll<HTMLElement>('[data-page-actions] :is(button, a)')];
  return (
    header.find((b) => !(b as HTMLButtonElement).disabled && words.test((b.textContent ?? '').trim())) ?? null
  );
}

/** Products and people that match, from the server; both spellings of an English-layout query. */
function useFound(q: string): Hit[] {
  const { can } = useSession();
  // Read through a ref: the search reruns when the text changes, not when `can` is a new function.
  const canRef = useRef(can);
  canRef.current = can;
  const [found, setFound] = useState<Hit[]>([]);
  useEffect(() => {
    const can = canRef.current;
    const text = q.trim();
    if (text.length < 2) {
      setFound((f) => (f.length ? [] : f));
      return;
    }
    let live = true;
    const t = setTimeout(async () => {
      const texts = [...new Set([text, fromEnglishLayout(text)].filter((x): x is string => !!x))];
      const jobs: Promise<Hit[]>[] = [];
      for (const x of texts) {
        if (can('catalog.read'))
          jobs.push(
            api.get<Page<ProductRow>>('/products', { q: x, pageSize: 5 }).then((p) =>
              p.rows.map((r) => ({
                key: `product-${r.id}`,
                label: r.name,
                hint: fa(r.barcode ?? r.code),
                section: 'کالاها',
                to: `/products/${r.id}`,
                icon: <Package />,
              })),
            ),
          );
        if (can('parties.read'))
          jobs.push(
            api.get<PartyOption[]>('/parties/options', { role: 'all', q: x }).then((list) =>
              list.slice(0, 5).map((p) => ({
                key: `party-${p.id}`,
                label: p.name,
                hint: [partyRoles(p), p.mobile && fa(p.mobile)].filter(Boolean).join(' · '),
                section: 'اشخاص',
                to: `/parties/${p.id}`,
                icon: <User />,
              })),
            ),
          );
      }
      const settled = await Promise.allSettled(jobs);
      if (!live) return;
      const seen = new Set<string>();
      setFound(
        settled
          .flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
          .filter((h) => !seen.has(h.key) && seen.add(h.key))
          .sort((a, b) => (a.section === b.section ? 0 : a.section === 'کالاها' ? -1 : 1)),
      );
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);
  return found;
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const nav = useNavigate();
  const { can } = useSession();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const features = useSettings()?.features;
  const commands = useMemo(() => commandsFor(can, features), [can, features]);
  const found = useFound(q);
  const hits: Hit[] = [
    ...rankCommands(commands, q)
      .slice(0, q.trim() ? 7 : 10)
      .map((c) => ({
        key: c.id,
        label: c.label,
        hint: c.group,
        section: q.trim() ? 'صفحه‌ها و کارها' : 'پرکاربرد',
        to: c.to,
        icon: c.create ? <Plus /> : <FileText />,
      })),
    ...found,
  ];
  const at = Math.min(active, Math.max(hits.length - 1, 0));

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      setQ('');
      setActive(0);
      el.showModal();
      input.current?.focus();
    }
    if (!open && el.open) el.close();
  }, [open]);
  useEffect(() => {
    document.getElementById(`${listId}-${at}`)?.scrollIntoView({ block: 'nearest' });
  }, [at, listId]);

  const go = (h: Hit | undefined) => {
    if (!h) return;
    onClose();
    nav(h.to);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (a + 1) % Math.max(hits.length, 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a - 1 + hits.length) % Math.max(hits.length, 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(hits[at]);
    }
  };

  let section = '';
  return (
    <dialog
      ref={ref}
      aria-label="جستجو و دسترسی سریع"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={onClose}
      onMouseDown={(e) => {
        // A press on the backdrop (the dialog element itself, outside its panel) closes it: nothing is lost.
        if (e.target === e.currentTarget) onClose();
      }}
      className="mx-auto mt-[10vh] w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-2xl border border-line bg-surface p-0 text-ink shadow-pop max-sm:mt-3"
    >
      {open && (
        <div className="flex max-h-[70dvh] flex-col">
          <div className="flex items-center gap-2 border-b border-line px-4">
            <Search className="size-5 shrink-0 text-ink-3" />
            <input
              ref={input}
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={hits.length ? `${listId}-${at}` : undefined}
              aria-label="جستجو"
              autoComplete="off"
              className="h-14 min-w-0 grow bg-transparent text-base outline-none placeholder:text-ink-3"
              placeholder="صفحه، کار، کالا یا شخص…"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
            />
            <Kbd>Esc</Kbd>
          </div>
          <div
            id={listId}
            role="listbox"
            aria-label="نتیجه‌ها"
            className="overflow-y-auto overscroll-contain p-2"
          >
            {hits.length === 0 && (
              <p className="px-3 py-8 text-center text-sm text-ink-3">
                {q.trim().length >= 2 ? 'چیزی پیدا نشد' : 'بنویسید تا پیدا کنیم'}
              </p>
            )}
            {hits.map((h, i) => {
              const head = h.section !== section;
              section = h.section;
              return (
                <div key={h.key}>
                  {head && <p className="px-3 pt-2 pb-1 text-xs font-semibold text-ink-3">{h.section}</p>}
                  <div
                    id={`${listId}-${i}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={i === at}
                    onMouseMove={() => setActive(i)}
                    onClick={() => go(h)}
                    className={cx(
                      'flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm pointer-coarse:py-3.5 [&_svg]:size-4.5',
                      i === at ? 'bg-primary-soft text-primary-soft-ink' : 'text-ink',
                    )}
                  >
                    <span className={cx('shrink-0', i === at ? 'text-primary-soft-ink' : 'text-ink-3')}>
                      {h.icon}
                    </span>
                    <span className="min-w-0 grow truncate font-medium">{h.label}</span>
                    {h.hint && <span className="shrink-0 truncate text-xs text-ink-3">{h.hint}</span>}
                    {i === at && <CornerDownLeft className="!size-4 shrink-0 opacity-60" aria-hidden />}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex items-center gap-4 border-t border-line bg-surface-2/60 px-4 py-2 text-xs text-ink-3 max-sm:hidden">
            <span className="flex items-center gap-1">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> جابه‌جایی
            </span>
            <span className="flex items-center gap-1">
              <Kbd>Enter</Kbd> باز کردن
            </span>
            <span className="flex items-center gap-1">
              <Kbd>/</Kbd> جستجوی همین صفحه
            </span>
          </div>
        </div>
      )}
    </dialog>
  );
}

/** The top bar's search: a wide pill on a computer, an icon on a phone. */
export function SearchTrigger({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="جستجو و دسترسی سریع"
      aria-keyshortcuts="Control+K"
      className="flex h-9 items-center gap-2 rounded-xl border border-line bg-surface-2 px-2.5 text-sm text-ink-3 transition-colors hover:border-line-strong hover:text-ink-2 max-md:size-10 max-md:justify-center max-md:border-transparent max-md:bg-transparent md:w-64 pointer-coarse:h-11"
    >
      <Search className="size-4.5 shrink-0" />
      <span className="grow text-start max-md:hidden">جستجو…</span>
      <Kbd className="max-md:hidden">Ctrl K</Kbd>
    </button>
  );
}

/** «+ جدید»: the new documents this user may start (QuickBooks' «+ New»). */
export function QuickCreate() {
  const { can } = useSession();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const features = useSettings()?.features;
  const items = ACTIONS.filter((a) => a.create && shows(can, features)(a));
  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  if (!items.length) return null;
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="ثبت جدید"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary-soft px-3 text-sm font-semibold text-primary-soft-ink transition-colors hover:ring-1 hover:ring-primary/30 hover:ring-inset max-sm:size-10 max-sm:justify-center max-sm:px-0 pointer-coarse:h-11"
      >
        <Plus className="size-4.5" />
        <span className="max-sm:hidden">جدید</span>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute top-full left-0 z-50 mt-1 grid w-72 animate-pop-in grid-cols-2 gap-1 rounded-xl border border-line bg-surface p-1.5 shadow-pop max-sm:-left-12"
        >
          {items.map((a) => (
            <button
              key={a.id}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                nav(a.to);
              }}
              className="rounded-lg px-3 py-2.5 text-start text-sm hover:bg-surface-2 pointer-coarse:py-3"
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const SHORTCUTS: { title: string; keys: [string, string][] }[] = [
  {
    title: 'همه صفحه‌ها',
    keys: [
      ['Ctrl K', 'جستجو و دسترسی سریع به صفحه‌ها، کارها، کالاها و اشخاص'],
      ['/', 'رفتن به جستجوی همین صفحه'],
      ['?', 'همین راهنمای میانبرها'],
      ['Esc', 'بستن پنجره یا فهرست باز'],
      ['Ctrl S / Ctrl Enter', 'ذخیره صفحه یا پنجره باز'],
      ['N', 'تعریف یا سند جدید در همان صفحه'],
    ],
  },
  {
    title: 'فهرست‌ها و فرم‌ها',
    keys: [
      ['↑ / ↓', 'رفتن به ردیف قبلی یا بعدی جدول'],
      ['Home / End', 'اولین یا آخرین ردیف'],
      ['Enter', 'باز کردن ردیف'],
      ['Tab', 'رفتن به فیلد بعدی؛ در فهرست پیشنهاد، انتخاب گزینه'],
      ['← / →', 'جابه‌جایی میان زبانه‌ها و گزینه‌ها'],
    ],
  },
  {
    title: 'صندوق فروش',
    keys: [
      ['F10', 'پرداخت'],
      ['F2', 'ویرایش ردیف انتخاب‌شده'],
      ['F3', 'مرجوعی'],
      ['F4', 'انتخاب مشتری'],
      ['F7', 'تخفیف فاکتور'],
      ['F8 / F9', 'نگه‌داشتن و فراخوانی سبد'],
      ['+ / −', 'یکی بیشتر یا کمتر'],
      ['Del', 'حذف ردیف'],
      ['۳*', 'پیش از بارکد: چند عدد از همان کالا'],
    ],
  },
  {
    title: 'پنجره دریافت وجه صندوق',
    keys: [
      ['F6', 'نقد'],
      ['F7', 'کارتخوان'],
      ['F8', 'کارت به کارت'],
      ['F9', 'نسیه'],
      ['Enter / F10', 'ثبت فروش'],
    ],
  },
];

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="میانبرهای صفحه‌کلید" size="lg">
      <div className="grid gap-5 md:grid-cols-2">
        {SHORTCUTS.map((g) => (
          <section key={g.title} className={g.title === 'صندوق فروش' ? 'md:row-span-2' : undefined}>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-bold">
              <Keyboard className="size-4 text-ink-3" />
              {g.title}
            </h3>
            <dl className="flex flex-col divide-y divide-line rounded-xl border border-line">
              {g.keys.map(([k, what]) => (
                <div key={k} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <dt className="text-ink-2">{what}</dt>
                  <dd className="shrink-0">
                    <Kbd>{k}</Kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
