// Reads a table from a file another program saved: Excel (.xlsx) or text (.csv, .tsv, .txt) in any
// of the encodings Iranian accounting programs use (UTF-8, UTF-16, Windows-1256 «عربی ویندوز»).
// Everything happens in the browser; only the rows the user maps are sent to the server.

import { type ReadCell, readWorkbook } from './xlsx.ts';
import { isZip } from './zip.ts';

export type TextEncoding = 'auto' | 'utf-8' | 'windows-1256' | 'utf-16le' | 'utf-16be';

export const ENCODINGS: { value: TextEncoding; label: string }[] = [
  { value: 'auto', label: 'تشخیص خودکار' },
  { value: 'utf-8', label: 'UTF-8 (یونیکد)' },
  { value: 'windows-1256', label: 'Windows-1256 (فارسی ویندوز، برنامه‌های قدیمی)' },
  { value: 'utf-16le', label: 'UTF-16 (یونیکد اکسل)' },
];

export type TableFile = { rows: string[][]; encoding: TextEncoding | 'xlsx' };

export async function readTableFile(file: File, encoding: TextEncoding = 'auto'): Promise<TableFile> {
  return readTableBytes(new Uint8Array(await file.arrayBuffer()), file.name, encoding);
}

/** A whole file for the file viewer: every sheet with its cells' types. */
export type BookFile = { sheets: { name: string; rows: ReadCell[][] }[]; encoding: TextEncoding | 'xlsx' };

/**
 * Reads a file for the viewer: an Excel file's sheets as they are, or a text table whose columns of
 * numbers hold numbers (codes, phones and barcodes stay text, as their zeros and digits matter).
 */
export async function readBookBytes(
  bytes: Uint8Array,
  name: string,
  encoding: TextEncoding = 'auto',
): Promise<BookFile> {
  refuseOldExcel(bytes, name);
  if (isZip(bytes)) return { sheets: await readWorkbook(bytes), encoding: 'xlsx' };
  const text = decodeText(bytes, encoding);
  const title = name.replace(/\.[^.]+$/, '') || 'برگه ۱';
  return { sheets: [{ name: title, rows: typeColumns(parseDelimited(text.text)) }], encoding: text.encoding };
}

/** Headers that name codes rather than amounts: their numbers stay text. */
const CODE_HEADER =
  /کد|بارکد|شناسه|شماره|تلفن|موبایل|همراه|پستی|ملی|کارت|شبا|حساب|code|barcode|sku|\bid\b|phone|mobile|tel|zip|card|iban|account/i;
const PLAIN_NUMBER = /^-?(0|[1-9]\d{0,14})(\.\d{1,10})?$/;
const GROUPED_NUMBER = /^-?[1-9]\d{0,2}(,\d{3})+(\.\d{1,10})?$/;

function typeColumns(rows: string[][]): ReadCell[][] {
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
  const isNumber = (v: string) => PLAIN_NUMBER.test(v) || GROUPED_NUMBER.test(v);
  const header = rows.length > 1 && rows[0]!.some((c) => c.trim() && !isNumber(c.trim())) ? 1 : 0;
  const numeric = Array.from({ length: width }, (_, c) => {
    if (header && CODE_HEADER.test(rows[0]![c] ?? '')) return false;
    let any = false;
    for (let r = header; r < rows.length; r++) {
      const v = (rows[r]![c] ?? '').trim();
      if (!v) continue;
      if (!isNumber(v)) return false;
      any = true;
    }
    return any;
  });
  return rows.map((row, r) =>
    row.map((v, c) => {
      const t = v.trim();
      if (!t) return null;
      return r >= header && numeric[c] ? Number(t.replace(/,/g, '')) : v;
    }),
  );
}

function refuseOldExcel(bytes: Uint8Array, name: string) {
  if (/\.xls$/i.test(name) && !isZip(bytes))
    throw new Error(
      'فایل اکسل قدیمی (xls) خوانده نمی‌شود. در اکسل «ذخیره با نام» را بزنید و قالب xlsx یا CSV را انتخاب کنید.',
    );
}

export async function readTableBytes(
  bytes: Uint8Array,
  name: string,
  encoding: TextEncoding = 'auto',
): Promise<TableFile> {
  refuseOldExcel(bytes, name);
  if (isZip(bytes)) return { rows: trimTable(await readXlsx(bytes)), encoding: 'xlsx' };
  const text = decodeText(bytes, encoding);
  return { rows: trimTable(parseDelimited(text.text)), encoding: text.encoding };
}

/** Text from bytes: a byte-order mark decides; else valid UTF-8 is UTF-8, and anything else is Windows-1256. */
export function decodeText(
  bytes: Uint8Array,
  encoding: TextEncoding = 'auto',
): { text: string; encoding: TextEncoding } {
  let enc = encoding;
  let start = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    start = 3;
    if (enc === 'auto') enc = 'utf-8';
  } else if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    start = 2;
    if (enc === 'auto') enc = 'utf-16le';
  } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    start = 2;
    if (enc === 'auto') enc = 'utf-16be';
  }
  const body = bytes.subarray(start);
  if (enc === 'auto') {
    // UTF-16 without a mark: every other byte of plain text is zero.
    const sample = body.subarray(0, 400);
    let zeroOdd = 0;
    let zeroEven = 0;
    for (let i = 0; i < sample.length; i++) if (sample[i] === 0) i % 2 ? zeroOdd++ : zeroEven++;
    if (zeroOdd > sample.length / 4) enc = 'utf-16le';
    else if (zeroEven > sample.length / 4) enc = 'utf-16be';
    else {
      try {
        return { text: new TextDecoder('utf-8', { fatal: true }).decode(body), encoding: 'utf-8' };
      } catch {
        enc = 'windows-1256';
      }
    }
  }
  return { text: new TextDecoder(enc).decode(body), encoding: enc };
}

/** CSV/TSV with quotes (RFC 4180); the delimiter is the one that splits the first lines most evenly. */
export function parseDelimited(text: string): string[][] {
  const lines = text.split(/\r\n|\n|\r/, 20).filter((l) => l.trim());
  const candidates = ['\t', ',', ';', '|', '،'];
  const score = (d: string) => {
    const counts = lines.map((l) => l.split(d).length - 1);
    const min = Math.min(...counts);
    return min > 0 ? min * 10 - (Math.max(...counts) - min) : 0;
  };
  const delimiter = candidates.reduce((best, d) => (score(d) > score(best) ? d : best), ',');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Drops empty rows and trailing empty columns; trims cells; Arabic «ي ك» (old programs) become Persian. */
function trimTable(rows: string[][]): string[][] {
  const cell = (c: string) =>
    c
      .replace(/\u00a0/g, ' ')
      .replace(/[يى]/g, 'ی')
      .replace(/ك/g, 'ک')
      .trim();
  const clean = rows.map((r) => r.map(cell)).filter((r) => r.some(Boolean));
  const width = Math.max(0, ...clean.map((r) => r.reduceRight((w, c, i) => (w || !c ? w : i + 1), 0)));
  return clean.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''));
}

// ── Excel (.xlsx) ─────────────────────────────────────────────────────────────────────

/** The first sheet as text: numbers in full (Excel shows a long barcode as 6.2601E+12), dates as ISO. */
async function readXlsx(bytes: Uint8Array): Promise<string[][]> {
  const [first] = await readWorkbook(bytes);
  return (first?.rows ?? []).map((r) => r.map(cellText));
}

/** A cell as the import reads it. */
export function cellText(v: ReadCell): string {
  if (v === null) return '';
  if (typeof v === 'number')
    return v.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 10 });
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'object') return v.date;
  return v;
}

// ── Values ───────────────────────────────────────────────────────────────────────────

/** «۱۲٬۵۰۰»، «12,500.5»، «۱۲/۵» → number; null when the cell holds no number. */
export function parseNumber(raw: string): number | null {
  let s = raw
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\s‌‏‎,٬،'’]|ریال|تومان|ريال/g, '')
    .replace(/[٫/]/g, '.');
  const negative = /^\(.*\)$/.test(s) || /^[-−]|[-−]$/.test(s);
  s = s.replace(/[()\-−]/g, '');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return negative ? -n : n;
}

const YES = new Set(['بله', 'آری', 'اره', 'آره', 'معاف', 'دارد', '1', 'true', 'yes', 'y', '✓', '*']);
const NO = new Set(['خیر', 'نه', 'ندارد', '0', 'false', 'no', 'n', '']);
export function parseYesNo(raw: string): boolean | null {
  const s = raw.trim().toLowerCase();
  return YES.has(s) ? true : NO.has(s) ? false : null;
}
