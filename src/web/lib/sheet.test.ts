// The file viewer's sheet: showing and typing cells, editing, sorting, finding, adding up and undo.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  copyText,
  deleteColumns,
  deleteRows,
  displayCell,
  editText,
  findRows,
  historyOf,
  insertColumn,
  insertRows,
  looksLikeHeader,
  numberInput,
  parseInput,
  pastedRows,
  plainCell,
  record,
  redo,
  type Sheet,
  setCells,
  sortRows,
  statsOf,
  trimRows,
  undo,
} from './sheet.ts';

const sheet = (rows: Sheet['rows'], header = true): Sheet => ({ name: 'برگه', rows, header });

describe('cells on screen and in the editor', () => {
  it('shows Persian digits, grouped numbers, Jalali dates and yes or no', () => {
    expect(displayCell(52_000)).toBe('۵۲,۰۰۰');
    expect(displayCell(-12.5)).toBe('-۱۲٫۵');
    expect(displayCell(true)).toBe('بله');
    expect(displayCell({ date: '2026-12-17' })).toBe('۱۴۰۵/۰۹/۲۶');
    expect(displayCell({ date: '2026-12-17T08:30' })).toBe('۱۴۰۵/۰۹/۲۶ ۰۸:۳۰');
    expect(displayCell('AB-12')).toBe('AB-۱۲');
    expect(displayCell(null)).toBe('');
  });

  it('writes plain values for other programs', () => {
    expect([52_000, 0.1, true, { date: '2026-12-17T08:30' }, 'متن', null].map(plainCell)).toEqual([
      '52000',
      '0.1',
      'TRUE',
      '2026-12-17 08:30',
      'متن',
      '',
    ]);
  });

  it('reads what is typed as a number, a date, yes or no, or text', () => {
    expect(parseInput('۱۲٬۵۰۰', null)).toBe(12_500);
    expect(parseInput('12,500.5', null)).toBe(12_500.5);
    expect(parseInput('۱۲٫۵', null)).toBe(12.5);
    expect(parseInput('00123', null)).toBe('00123');
    expect(parseInput("'6037991234567890", null)).toBe('6037991234567890');
    expect(parseInput('1405/09/26', null)).toBe('1405/09/26');
    expect(parseInput('۱۴۰۵/۰۹/۲۶', { date: '2026-01-01' })).toEqual({ date: '2026-12-17' });
    expect(parseInput('۱۴۰۵/۰۹/۲۶ ۸:۳۰', { date: '2026-01-01' })).toEqual({ date: '2026-12-17T08:30' });
    expect(parseInput('خیر', true)).toBe(false);
    expect(parseInput('  ', 'x')).toBeNull();
    expect(parseInput('شیر پگاه', 5)).toBe('شیر پگاه');
  });

  it('a number comes back from its editor text unchanged', () => {
    fc.assert(
      fc.property(fc.integer({ min: -1e12, max: 1e12 }), fc.integer({ min: 0, max: 4 }), (n, places) => {
        const value = n / 10 ** places;
        expect(parseInput(editText(value), value)).toBe(value);
      }),
    );
  });

  it('keeps codes with leading zeros and dates out of numbers', () => {
    expect(numberInput('0912')).toBeNull();
    expect(numberInput('0.5')).toBe(0.5);
    expect(numberInput('1,23')).toBeNull();
    expect(numberInput('۱۴۰۵/۰۹/۲۶')).toBeNull();
  });
});

describe('editing', () => {
  it('sets cells, growing the sheet, and leaves the old sheet as it was', () => {
    const before = sheet([['نام'], ['شیر']]);
    const after = setCells(before, [
      { row: 1, col: 2, value: 5 },
      { row: 3, col: 0, value: 'ماست' },
    ]);
    expect(after.rows).toEqual([['نام'], ['شیر', null, 5], [], ['ماست']]);
    expect(before.rows).toEqual([['نام'], ['شیر']]);
    expect(after.rows[0]).toBe(before.rows[0]);
  });

  it('inserts and deletes rows and columns', () => {
    const s = sheet([
      ['a', 'b', 'c'],
      [1, 2, 3],
    ]);
    expect(insertRows(s, 1).rows).toEqual([['a', 'b', 'c'], [], [1, 2, 3]]);
    expect(deleteRows(s, [0]).rows).toEqual([[1, 2, 3]]);
    expect(insertColumn(s, 1).rows).toEqual([
      ['a', null, 'b', 'c'],
      [1, null, 2, 3],
    ]);
    expect(deleteColumns(s, [0, 2]).rows).toEqual([['b'], [2]]);
  });

  it('sorts as Excel does: numbers by value, Persian text in order, empty cells last, header first', () => {
    const s = sheet([
      ['نام', 'قیمت'],
      ['ماست', 30],
      ['آب', null],
      ['شیر', 5],
      ['بستنی', '12'],
      ['پنیر', 30],
    ]);
    expect(sortRows(s, 1, 'asc').rows.map((r) => r[0])).toEqual([
      'نام',
      'شیر',
      'بستنی',
      'ماست',
      'پنیر',
      'آب',
    ]);
    expect(sortRows(s, 1, 'desc').rows.map((r) => r[0])).toEqual([
      'نام',
      'ماست',
      'پنیر',
      'بستنی',
      'شیر',
      'آب',
    ]);
    expect(sortRows(s, 0, 'asc').rows.map((r) => r[0])).toEqual([
      'نام',
      'آب',
      'بستنی',
      'پنیر',
      'شیر',
      'ماست',
    ]);
    expect(sortRows({ ...s, header: false }, 1, 'asc').rows[0]![0]).toBe('شیر');
  });

  it('trims empty edges and knows a header row', () => {
    expect(trimRows([['a', null, ''], [], [null, 'b'], [null, null]])).toEqual([
      ['a', null],
      [null, null],
      [null, 'b'],
    ]);
    expect(
      looksLikeHeader([
        ['نام', 'قیمت'],
        ['شیر', 5],
      ]),
    ).toBe(true);
    expect(
      looksLikeHeader([
        ['شیر', 5],
        ['ماست', 6],
      ]),
    ).toBe(false);
    expect(looksLikeHeader([['فقط یک ردیف']])).toBe(false);
  });
});

describe('finding and adding up', () => {
  const s = sheet([
    ['نام', 'مبلغ'],
    ['كيك شكلاتي', 12],
    ['شیر', '1,500'],
    ['ماست', 'ندارد'],
  ]);

  it('finds rows whatever letters and digits were typed, and never the header', () => {
    expect(findRows(s, 'کیک')).toEqual([1]);
    expect(findRows(s, '۱۲')).toEqual([1]);
    expect(findRows(s, '')).toEqual([1, 2, 3]);
    expect(findRows(s, 'نام')).toEqual([]);
  });

  it('adds up the numbers of a selection, text that reads as a number included', () => {
    expect(statsOf(s, [1, 2, 3], 0, 1)).toEqual({
      cells: 6,
      filled: 6,
      numbers: 2,
      sum: 1512,
      min: 12,
      max: 1500,
    });
  });

  it('copies cells as Excel does and reads pasted tables', () => {
    expect(copyText(s, [1, 2], 0, 1)).toBe('كيك شكلاتي\t12\r\nشیر\t1,500');
    expect(pastedRows('a\tb\r\nc\td\r\n')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(pastedRows('یک خط')).toEqual([['یک خط']]);
  });
});

describe('undo', () => {
  it('goes back and forward, and a new change forgets what was undone', () => {
    let h = historyOf('a');
    h = record(h, 'b');
    h = record(h, 'c');
    h = undo(h);
    expect(h.present).toBe('b');
    h = redo(h);
    expect(h.present).toBe('c');
    h = undo(undo(h));
    h = record(h, 'x');
    expect(h).toEqual({ past: ['a'], present: 'x', future: [] });
    expect(undo(historyOf('only'))).toEqual(historyOf('only'));
    expect(record(h, h.present)).toBe(h);
  });
});
