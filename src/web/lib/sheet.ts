// The file viewer's data: a workbook of sheets of cells, and what can be done to it (edit, insert and
// delete rows and columns, sort, find, add up a selection, undo). Pure functions that return a new
// sheet and leave the old one as it was, so undo keeps the old one and nothing is copied twice.

import { formatJalali, parseJalali } from '#iran/jalali.ts';
import { formatNumber, matchesSearch, parseNumber, searchKey, toEnDigits, toFaDigits } from '#iran/text.ts';
import { type DateCell, isDateCell, type ReadCell } from './xlsx.ts';

export type Cell = ReadCell;
export type Sheet = {
  name: string;
  rows: Cell[][];
  /** The first row names the columns: it stays on top, is left out of sorting, and prints as a header. */
  header: boolean;
};
export type Book = { name: string; sheets: Sheet[] };

export const isEmpty = (c: Cell | undefined): boolean => c === null || c === undefined || c === '';

/** The widest row's length. */
export const widthOf = (sheet: Pick<Sheet, 'rows'>): number =>
  sheet.rows.reduce((w, r) => Math.max(w, r.length), 0);

/** Drops trailing empty columns and rows (a file keeps empty rows between its data). */
export function trimRows(rows: Cell[][]): Cell[][] {
  const width = rows.reduce((w, r) => Math.max(w, r.findLastIndex((c) => !isEmpty(c)) + 1), 0);
  let height = rows.length;
  while (height > 0 && !rows[height - 1]!.slice(0, width).some((c) => !isEmpty(c))) height--;
  return rows
    .slice(0, height)
    .map((r) => Array.from({ length: width }, (_, i) => (isEmpty(r[i]) ? null : r[i]!)));
}

/** A first row of names only (no numbers or dates) above other rows looks like a header. */
export function looksLikeHeader(rows: Cell[][]): boolean {
  const first = rows[0];
  if (!first || rows.length < 2) return false;
  const filled = first.filter((c) => !isEmpty(c));
  return filled.length > 0 && filled.every((c) => typeof c === 'string' && parseNumber(c) === null);
}

// ── Showing and typing a cell ────────────────────────────────────────────────────────

/** A cell as the grid shows it: Persian digits, numbers grouped, dates in Jalali, «بله» and «خیر». */
export function displayCell(c: Cell): string {
  if (isEmpty(c)) return '';
  if (typeof c === 'number') return formatNumber(c, { maxDecimals: 10 });
  if (typeof c === 'boolean') return c ? 'بله' : 'خیر';
  if (isDateCell(c)) return dateText(c);
  return toFaDigits(c as string);
}

function dateText(c: DateCell): string {
  const time = c.date.length > 10 ? ` ${toFaDigits(c.date.slice(11, 16))}` : '';
  return `${formatJalali(c.date.slice(0, 10))}${time}`;
}

/** A cell as text other programs read (copying, CSV): plain digits, no grouping, ISO dates. */
export function plainCell(c: Cell): string {
  if (isEmpty(c)) return '';
  if (typeof c === 'number')
    return c.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 10 });
  if (typeof c === 'boolean') return c ? 'TRUE' : 'FALSE';
  if (isDateCell(c)) return c.date.replace('T', ' ');
  return c as string;
}

/** What the cell editor starts with. */
export function editText(c: Cell): string {
  if (isEmpty(c)) return '';
  if (typeof c === 'number')
    return toFaDigits(c.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 10 })).replace(
      '.',
      '٫',
    );
  return displayCell(c);
}

/** «۱۲٬۵۰۰»، «12500»، «-3.5»: a number to keep as a number (not «00123», a code that keeps its zeros). */
export function numberInput(text: string): number | null {
  const s = toEnDigits(text.trim());
  if (/^-?0\d/.test(s.replace(/[,٬]/g, ''))) return null;
  if (!/^-?(\d{1,3}([,٬]\d{3})+|\d+)([.٫]\d+)?$/.test(s)) return null;
  const n = parseNumber(s);
  return n !== null && Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER ? n : null;
}

/**
 * What the user typed, as a cell: a number when it reads as one, a date in a date column (Jalali or
 * ISO), yes or no in a yes/no column, and text otherwise. `like` is the cell's value before.
 */
export function parseInput(text: string, like: Cell): Cell {
  const t = text.trim();
  if (!t) return null;
  // A leading apostrophe keeps what follows as text, as in Excel: «'0912…», «'6037…».
  if (t.startsWith("'")) return t.slice(1);
  if (isDateCell(like)) {
    const [day = '', time] = toEnDigits(t).split(/\s+/);
    const iso = parseJalali(day) ?? (/^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null);
    if (iso) return { date: time && /^\d{1,2}:\d{2}$/.test(time) ? `${iso}T${time.padStart(5, '0')}` : iso };
  }
  if (typeof like === 'boolean') {
    if (/^(بله|آری|درست|true|yes)$/i.test(t)) return true;
    if (/^(خیر|نه|نادرست|false|no)$/i.test(t)) return false;
  }
  return numberInput(t) ?? text;
}

/** A cell's value as a number, for sums and sorting: numbers, and text that reads as a number. */
export function numberOf(c: Cell): number | null {
  if (typeof c === 'number') return c;
  if (typeof c === 'string') return numberInput(c);
  return null;
}

// ── Changing a sheet ────────────────────────────────────────────────────────────────

export type CellChange = { row: number; col: number; value: Cell };

/** The sheet with these cells set; rows and columns grow to hold them. */
export function setCells(sheet: Sheet, changes: CellChange[]): Sheet {
  if (!changes.length) return sheet;
  const rows = sheet.rows.slice();
  const copied = new Set<number>();
  for (const { row, col, value } of changes) {
    while (rows.length <= row) rows.push([]);
    if (!copied.has(row)) {
      rows[row] = rows[row]!.slice();
      copied.add(row);
    }
    const r = rows[row]!;
    while (r.length < col) r.push(null);
    r[col] = isEmpty(value) ? null : value;
  }
  return { ...sheet, rows };
}

export function insertRows(sheet: Sheet, at: number, count = 1): Sheet {
  const rows = sheet.rows.slice();
  rows.splice(Math.min(Math.max(at, 0), rows.length), 0, ...Array.from({ length: count }, () => []));
  return { ...sheet, rows };
}

export function deleteRows(sheet: Sheet, which: Iterable<number>): Sheet {
  const gone = new Set(which);
  return { ...sheet, rows: sheet.rows.filter((_, i) => !gone.has(i)) };
}

export function insertColumn(sheet: Sheet, at: number): Sheet {
  return {
    ...sheet,
    rows: sheet.rows.map((r) => (r.length > at ? [...r.slice(0, at), null, ...r.slice(at)] : r)),
  };
}

export function deleteColumns(sheet: Sheet, which: Iterable<number>): Sheet {
  const gone = new Set(which);
  return { ...sheet, rows: sheet.rows.map((r) => r.filter((_, i) => !gone.has(i))) };
}

/**
 * Rows ordered by one column, as Excel sorts: numbers by value, text in Persian order, dates by day,
 * empty cells last whichever way; the header row stays first and ties keep their order.
 */
export function sortRows(sheet: Sheet, col: number, dir: 'asc' | 'desc'): Sheet {
  const top = sheet.header ? sheet.rows.slice(0, 1) : [];
  const body = sheet.header ? sheet.rows.slice(1) : sheet.rows.slice();
  const collator = new Intl.Collator('fa', { numeric: true, sensitivity: 'base' });
  const rank = (c: Cell) =>
    isEmpty(c) ? 3 : numberOf(c) !== null || isDateCell(c) ? 0 : typeof c === 'boolean' ? 2 : 1;
  const sign = dir === 'asc' ? 1 : -1;
  const sorted = body
    .map((row, i) => ({ row, i }))
    .sort((a, b) => {
      const x = a.row[col] ?? null;
      const y = b.row[col] ?? null;
      const rx = rank(x);
      const ry = rank(y);
      if (rx === 3 || ry === 3) return rx === ry ? a.i - b.i : rx === 3 ? 1 : -1;
      let d = rx - ry;
      if (d === 0) {
        if (rx === 0) {
          const nx = isDateCell(x) ? x.date : numberOf(x)!;
          const ny = isDateCell(y) ? y.date : numberOf(y)!;
          d =
            typeof nx === 'string' || typeof ny === 'string' ? String(nx).localeCompare(String(ny)) : nx - ny;
        } else if (rx === 1) d = collator.compare(String(x), String(y));
        else d = Number(x) - Number(y);
      }
      return d * sign || a.i - b.i;
    })
    .map((x) => x.row);
  return { ...sheet, rows: [...top, ...sorted] };
}

// ── Finding and adding up ───────────────────────────────────────────────────────────

/** A row's search key, kept with the row itself: rows are never changed in place, so it stays true. */
const keys = new WeakMap<Cell[], string>();
function rowKey(row: Cell[]): string {
  let key = keys.get(row);
  if (key === undefined) {
    key = searchKey(row.map((c) => `${displayCell(c)} ${plainCell(c)}`).join(' '));
    keys.set(row, key);
  }
  return key;
}

/** The rows (indexes) that hold every word of the query, Persian and Arabic letters and digits alike. */
export function findRows(sheet: Sheet, query: string): number[] {
  const all = sheet.rows.map((_, i) => i).filter((i) => !(sheet.header && i === 0));
  if (!searchKey(query)) return all;
  return all.filter((i) => matchesSearch(rowKey(sheet.rows[i]!), query));
}

export type Range = { top: number; bottom: number; left: number; right: number };

export const rangeOf = (a: { row: number; col: number }, b: { row: number; col: number }): Range => ({
  top: Math.min(a.row, b.row),
  bottom: Math.max(a.row, b.row),
  left: Math.min(a.col, b.col),
  right: Math.max(a.col, b.col),
});

export type Stats = { cells: number; filled: number; numbers: number; sum: number; min: number; max: number };

/**
 * What the status bar says about a selection: how many cells, and the sum, smallest and largest of
 * its numbers. `rows` are the sheet's rows the selection covers (a filtered list skips some).
 */
export function statsOf(sheet: Sheet, rows: number[], left: number, right: number): Stats {
  const out: Stats = {
    cells: 0,
    filled: 0,
    numbers: 0,
    sum: 0,
    min: Number.POSITIVE_INFINITY,
    max: Number.NEGATIVE_INFINITY,
  };
  for (const r of rows)
    for (let c = left; c <= right; c++) {
      out.cells++;
      const v = sheet.rows[r]?.[c] ?? null;
      if (isEmpty(v)) continue;
      out.filled++;
      const n = numberOf(v);
      if (n === null) continue;
      out.numbers++;
      out.sum += n;
      out.min = Math.min(out.min, n);
      out.max = Math.max(out.max, n);
    }
  out.sum = Math.round(out.sum * 1e6) / 1e6;
  return out;
}

/** Cells as tab-separated lines, as Excel copies them. */
export function copyText(sheet: Sheet, rows: number[], left: number, right: number): string {
  return rows
    .map((r) =>
      Array.from({ length: right - left + 1 }, (_, i) =>
        plainCell(sheet.rows[r]?.[left + i] ?? null).replace(/[\t\r\n]+/g, ' '),
      ).join('\t'),
    )
    .join('\r\n');
}

/** Pasted text (from Excel, a web page or a CSV) as rows of cells. */
export function pastedRows(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  const tab = lines.some((l) => l.includes('\t'));
  return lines.map((l) => (tab ? l.split('\t') : [l]));
}

// ── Undo ─────────────────────────────────────────────────────────────────────────────

export type History<T> = { past: T[]; present: T; future: T[] };

const LIMIT = 200;

export const historyOf = <T>(present: T): History<T> => ({ past: [], present, future: [] });

/** The history after a change; a change that changes nothing leaves it as it was. */
export function record<T>(h: History<T>, next: T): History<T> {
  if (next === h.present) return h;
  return { past: [...h.past, h.present].slice(-LIMIT), present: next, future: [] };
}

export function undo<T>(h: History<T>): History<T> {
  const prev = h.past.at(-1);
  return prev === undefined
    ? h
    : { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] };
}

export function redo<T>(h: History<T>): History<T> {
  const [next, ...rest] = h.future;
  return next === undefined ? h : { past: [...h.past, h.present], present: next, future: rest };
}

/** A sheet with one cell changed, in place of sheet `index` of the book. */
export const withSheet = (book: Book, index: number, sheet: Sheet): Book =>
  sheet === book.sheets[index]
    ? book
    : { ...book, sheets: book.sheets.map((s, i) => (i === index ? sheet : s)) };
