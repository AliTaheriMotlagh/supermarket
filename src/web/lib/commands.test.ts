// The command palette finds what a user means: by label, by another word for it, in any letters,
// even typed with the keyboard left on English, and only what their role may open.
import { describe, expect, it } from 'vitest';
import type { Permission } from '#contracts/permissions.ts';
import { ACTIONS, commandsFor, fromEnglishLayout, rankCommands } from './commands.ts';
import { NAV } from './nav.ts';

const all = commandsFor(() => true);
const labels = (q: string) => rankCommands(all, q).map((c) => c.label);

describe('the command palette', () => {
  it('lists every page and new document for a manager, and only the register for a cashier', () => {
    expect(all.length).toBe(ACTIONS.length + NAV.flatMap((s) => s.items).length);
    const cashier = commandsFor((p: Permission) => p === 'pos.sell' || p === 'pos.shifts');
    expect(cashier.map((c) => c.to)).toEqual(['/pos', '/shifts']);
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
