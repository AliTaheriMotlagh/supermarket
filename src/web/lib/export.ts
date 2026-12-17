// What «خروجی اکسل» writes: the columns a user chose, in their order, with amounts in Toman or Rial,
// quantities in units, dates in Jalali or Gregorian, and a totals row if wanted. The choices are kept
// per list in this browser, so the next export of the same list starts from them.

import { formatJalali, formatJalaliDateTime, todayIso } from '#iran/jalali.ts';
import { formatNumber, toFaDigits } from '#iran/text.ts';
import { type CsvCell, toCsv } from './csv.ts';
import { orientationFor, type TableJob } from './print-job.ts';
import type { Book } from './sheet.ts';
import { sheetName, writeXlsx, type XlsxColumn } from './xlsx.ts';

/**
 * How a column's values are given and written: `money` in Rial, `qty` in thousandths, `date` an ISO
 * date, `datetime` an instant; `number` and `percent` as they are; `text` always as text.
 */
export type ExportKind = 'text' | 'number' | 'money' | 'qty' | 'percent' | 'date' | 'datetime';

export type ExportColumn<T> = {
  key: string;
  header: string;
  kind?: ExportKind;
  value: (row: T) => string | number | boolean | null | undefined;
  /** Left out unless the user ticks it. */
  optional?: boolean;
  /** A running balance or a price: a number the totals row must not add up. */
  sum?: false;
};

export type ExportPrefs = {
  /** Column keys in the user's order; keys not listed follow in their own order. */
  order: string[];
  /** Keys of columns left out. */
  off: string[];
  money: 'toman' | 'rial';
  dates: 'jalali' | 'gregorian';
  totals: boolean;
  /** A file to download, the print dialog (which also saves a PDF), or the file viewer. */
  format: 'xlsx' | 'csv' | 'print' | 'view';
  /** How a print lies on the page; unset, wide tables print across. */
  orientation?: 'portrait' | 'landscape';
};

export const DEFAULT_PREFS: Omit<ExportPrefs, 'order' | 'off'> = {
  money: 'toman',
  dates: 'jalali',
  totals: true,
  format: 'xlsx',
};

const SUMMED: ExportKind[] = ['number', 'money', 'qty'];
const summed = (c: { kind?: ExportKind; sum?: false }) =>
  c.sum !== false && SUMMED.includes(c.kind ?? 'text');
const NUMERIC: ExportKind[] = ['number', 'money', 'qty', 'percent'];

/** The columns in the user's order, each marked on or off. */
export function arrange<T>(columns: ExportColumn<T>[], prefs: Pick<ExportPrefs, 'order' | 'off'>) {
  const byKey = new Map(columns.map((c) => [c.key, c]));
  const ordered = [
    ...prefs.order.filter((k) => byKey.has(k)).map((k) => byKey.get(k)!),
    ...columns.filter((c) => !prefs.order.includes(c.key)),
  ];
  return ordered.map((c) => ({ column: c, on: !prefs.off.includes(c.key) }));
}

/** Header, kinds and cells of the file, before it becomes .xlsx or .csv. */
export function exportTable<T>(columns: ExportColumn<T>[], rows: T[], prefs: ExportPrefs) {
  const chosen = arrange(columns, prefs)
    .filter((c) => c.on)
    .map((c) => c.column);
  const unit = prefs.money === 'toman' ? 'تومان' : 'ریال';
  const head: XlsxColumn[] = chosen.map((c) => ({
    header: c.kind === 'money' ? `${c.header} (${unit})` : c.header,
    kind: NUMERIC.includes(c.kind ?? 'text') ? 'number' : 'text',
  }));
  const cell = (c: ExportColumn<T>, row: T): string | number | null => {
    const v = c.value(row);
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'boolean') return v ? 'بله' : 'خیر';
    switch (c.kind) {
      case 'money':
        return prefs.money === 'toman' ? Number(v) / 10 : Number(v);
      case 'qty':
        return Number(v) / 1000;
      case 'number':
      case 'percent':
        return Number(v);
      case 'date':
        return prefs.dates === 'jalali' ? formatJalali(String(v), 'numeric', 'en') : String(v).slice(0, 10);
      case 'datetime':
        return prefs.dates === 'jalali'
          ? formatJalaliDateTime(String(v), 'en')
          : new Date(String(v)).toISOString().slice(0, 16).replace('T', ' ');
      default:
        return String(v);
    }
  };
  return {
    columns: head,
    rows: rows.map((r) => chosen.map((c) => cell(c, r))),
    totals: prefs.totals && chosen.some(summed),
    summed: chosen.map(summed),
  };
}

/** The file's bytes and its full name. */
export async function exportFile<T>(
  name: string,
  columns: ExportColumn<T>[],
  rows: T[],
  prefs: ExportPrefs,
): Promise<{ name: string; type: string; bytes: Uint8Array }> {
  const t = exportTable(columns, rows, prefs);
  if (prefs.format === 'csv') {
    const body: CsvCell[][] = [t.columns.map((c) => c.header), ...t.rows];
    if (t.totals) body.push(totalsRow(t));
    const text = new TextEncoder().encode(`﻿${toCsv(body)}`);
    return { name: `${name}.csv`, type: 'text/csv;charset=utf-8', bytes: text };
  }
  // Excel's totals row sums only the summed kinds; percent columns are numbers but not added up.
  const columnsForSheet = t.columns.map((c, i) => ({
    ...c,
    kind: t.summed[i] ? c.kind : c.kind === 'number' ? 'number' : 'text',
  }));
  const bytes = await writeXlsx({ name, columns: columnsForSheet, rows: t.rows, totals: t.totals });
  return {
    name: `${name}.xlsx`,
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes,
  };
}

/** Sums of the summed columns (null for the rest), with the first empty cell saying «جمع». */
function totalsRow(t: ReturnType<typeof exportTable>): (string | number | null)[] {
  return t.summed.map((on, i) =>
    on
      ? Math.round(t.rows.reduce((a, r) => a + (typeof r[i] === 'number' ? (r[i] as number) : 0), 0) * 1000) /
        1000
      : i === 0
        ? 'جمع'
        : null,
  );
}

/** The list as it prints: Persian digits, grouped amounts, its totals once at the end. */
export function printTable<T>(
  title: string,
  columns: ExportColumn<T>[],
  rows: T[],
  prefs: ExportPrefs,
): TableJob {
  const t = exportTable(columns, rows, prefs);
  const show = (v: string | number | null) =>
    v === null ? '' : typeof v === 'number' ? formatNumber(v, { maxDecimals: 3 }) : toFaDigits(v);
  return {
    title,
    subtitle: `${toFaDigits(rows.length)} ردیف`,
    columns: t.columns.map((c) => ({ header: c.header, numeric: c.kind === 'number' })),
    rows: t.rows.map((r) => r.map(show)),
    totals: t.totals ? totalsRow(t).map(show) : null,
    orientation: prefs.orientation ?? orientationFor(t.columns.length),
  };
}

/** The list as a workbook for the file viewer: its header row, then the rows as the file would hold them. */
export function viewBook<T>(name: string, columns: ExportColumn<T>[], rows: T[], prefs: ExportPrefs): Book {
  const t = exportTable(columns, rows, prefs);
  return {
    name: fileName(name),
    sheets: [{ name: sheetName(name), header: true, rows: [t.columns.map((c) => c.header), ...t.rows] }],
  };
}

/** «فروش-کالا ۱۴۰۵-۰۹-۲۶»: the list's name and today's Jalali date, safe as a file name. */
export function fileName(name: string, today = todayIso()): string {
  return `${name.replace(/[\\/:*?"<>|]/g, '-')} ${formatJalali(today, 'numeric', 'en').replace(/\//g, '-')}`;
}

const KEY = (list: string) => `export:${list}`;

export function loadPrefs(
  list: string,
  columns: { key: string; optional?: boolean }[],
  defaults: Partial<typeof DEFAULT_PREFS> = {},
): ExportPrefs {
  const fallback: ExportPrefs = {
    ...DEFAULT_PREFS,
    ...defaults,
    order: columns.map((c) => c.key),
    off: columns.filter((c) => c.optional).map((c) => c.key),
  };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY(list)) ?? 'null') as Partial<ExportPrefs> | null;
    if (!saved) return fallback;
    const known = new Set(saved.order ?? []);
    return {
      ...fallback,
      ...saved,
      order: saved.order ?? fallback.order,
      // A column added since the last export starts as its definition says.
      off: [...(saved.off ?? []), ...fallback.off.filter((k) => !known.has(k))],
    };
  } catch {
    return fallback;
  }
}

export function savePrefs(list: string, prefs: ExportPrefs): void {
  try {
    localStorage.setItem(KEY(list), JSON.stringify(prefs));
  } catch {
    // Private windows may refuse storage; the export itself still works.
  }
}

export function download(file: { name: string; type: string; bytes: Uint8Array }): void {
  const url = URL.createObjectURL(new Blob([file.bytes as BlobPart], { type: file.type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
