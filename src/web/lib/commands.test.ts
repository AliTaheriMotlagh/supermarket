// The command palette finds what a user means: by label, by another word for it, in any letters,
// even typed with the keyboard left on English, and only what their role may open.
import { describe, expect, it } from 'vitest';
import type { Permission } from '#contracts/permissions.ts';
import { DEFAULT_SETTINGS } from '#contracts/settings.ts';
import { ACTIONS, commandsFor, fromEnglishLayout, rankCommands } from './commands.ts';
import { NAV, visibleNav } from './nav.ts';
import { REPORTS } from './reports.ts';

const all = commandsFor(() => true);
const labels = (q: string) => rankCommands(all, q).map((c) => c.label);

describe('the command palette', () => {
  it('lists every page and new document for a manager, and only the register for a cashier', () => {
    const pages = new Set(NAV.flatMap((s) => s.items.map((i) => i.to)));
    const reports = REPORTS.filter((r) => !pages.has(r.to));
    expect(all.length).toBe(ACTIONS.length + pages.size + reports.length);
    const cashier = commandsFor((p: Permission) => p === 'pos.sell' || p === 'pos.shifts');
    expect(cashier.map((c) => c.to)).toEqual(['/pos', '/shifts', '/files', '/devices']);
  });

  it('leaves out the parts of the program the store switched off', () => {
    const features = {
      ...DEFAULT_SETTINGS.features,
      wholesale: false,
      visitors: false,
      cheques: false,
      staff: false,
    };
    const shown = commandsFor(() => true, features).map((c) => c.to);
    for (const to of ['/sales/invoice', '/orders', '/commissions', '/cheques', '/users', '/audit'])
      expect(shown).not.toContain(to);
    expect(shown).toContain('/sales');
    const menu = visibleNav(() => true, features);
    expect(menu.map((s) => s.label)).not.toContain('ویزیتورها');
    expect(menu.flatMap((s) => s.items.map((i) => i.to))).not.toContain('/sales/invoice');
    expect(visibleNav(() => true, DEFAULT_SETTINGS.features).length).toBe(NAV.length);
  });

  it('finds every report by its name or another word for it', () => {
    expect(labels('سن مطالبات').slice(0, 2)).toEqual(['سن مطالبات و بدهی‌ها', 'سن مطالبات']);
    expect(labels('روزنامه')).toContain('دفتر روزنامه');
    expect(labels('نقدینگی')).toContain('جریان وجوه نقد');
    expect(labels('راکد')).toContain('کالاهای راکد');
  });

  it('puts a label that starts with the words first', () => {
    expect(labels('دریافت')[0]).toBe('دریافت وجه');
    expect(labels('کالا')[0]).toBe('کالای جدید');
  });

  it('finds by another word for it, in Arabic letters or with the words swapped', () => {
    expect(labels('اجاره')).toContain('ثبت هزینه');
    expect(labels('مشتري')).toContain('شخص جدید'); // Arabic ي
    expect(labels('خرید فاکتور')).toContain('ثبت فاکتور خرید');
  });

  it('understands Persian typed on the English keyboard', () => {
    expect(fromEnglishLayout('ovdn')).toBe('خرید');
    expect(fromEnglishLayout('lhsj')).toBe('ماست');
    expect(fromEnglishLayout('ماست')).toBeNull();
    // «کالا» typed with English keys: ;hgh
    expect(labels(';hgh')[0]).toBe('کالای جدید');
  });

  it('finds nothing for nonsense, everything for nothing', () => {
    expect(labels('zzzzqqq')).toEqual([]);
    expect(rankCommands(all, '  ')).toHaveLength(all.length);
  });
});
