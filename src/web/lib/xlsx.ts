// Excel workbooks (.xlsx) in the browser, both ways, no library (an .xlsx is a zip of XML files).
// Writing: right-to-left sheets with a bold header that stays in view and filters, numbers Excel can
// sum (with thousands separators), text kept as text (codes and barcodes keep their leading zeros),
// dates as dates, and an optional totals row of SUBTOTAL formulas that follow Excel's filter.
// Reading: every sheet in the workbook's order, each cell as text, a number, true/false or a date.

import { unzip, zip } from './zip.ts';

/** A day (yyyy-mm-dd) or a moment (yyyy-mm-ddThh:mm, seconds when they are not zero). */
export type DateCell = { date: string };
export type XlsxCell = string | number | boolean | DateCell | null | undefined;
/** `number`: numbers as numbers and the rest as text; `text`: all as text; `auto`: each by its type. */
export type XlsxKind = 'text' | 'number' | 'auto';
export type XlsxColumn = { header: string; kind?: XlsxKind; width?: number };
export type XlsxSheet = {
  name: string;
  columns: XlsxColumn[];
  rows: XlsxCell[][];
  /** Add a row that sums every number column (and says «جمع» in the first column). */
  totals?: boolean;
  /** Right to left, as Persian reads; on by default. */
  rtl?: boolean;
  /** The columns' headers make the first row, bold, kept in view and with filters; on by default. */
  header?: boolean;
};

export const isDateCell = (v: unknown): v is DateCell =>
  typeof v === 'object' && v !== null && typeof (v as DateCell).date === 'string';

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const SHEET_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml';

// ── Writing ──────────────────────────────────────────────────────────────────────────

/** Styles by index into cellXfs below. */
const S = {
  text: 0,
  header: 1,
  int: 2,
  dec: 3,
  totalText: 4,
  totalInt: 5,
  totalDec: 6,
  date: 7,
  datetime: 8,
} as const;

export function writeXlsx(sheet: XlsxSheet): Promise<Uint8Array> {
  return writeWorkbook([sheet]);
}

/** A workbook of these sheets in this order (Excel needs at least one, so none gives one empty sheet). */
export function writeWorkbook(sheets: XlsxSheet[]): Promise<Uint8Array> {
  const list: XlsxSheet[] = sheets.length ? sheets : [{ name: 'Sheet1', columns: [], rows: [] }];
  const names = uniqueNames(list.map((s) => sheetName(s.name)));
  const enc = new TextEncoder();
  const files: [string, string][] = [
    [
      '[Content_Types].xml',
      `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${list.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${SHEET_TYPE}"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    ],
    [
      '_rels/.rels',
      `${HEAD}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      'xl/workbook.xml',
      `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets>${names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    ],
    [
      'xl/_rels/workbook.xml.rels',
      `${HEAD}<Relationships xmlns="${PKG}">${list.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${list.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    ],
    ['xl/styles.xml', STYLES],
    ...list.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, worksheet(s)]),
  ];
  return zip(files.map(([name, text]) => [name, enc.encode(text)]));
}

function worksheet({ columns, rows, totals, rtl = true, header = true }: XlsxSheet): string {
  const width = Math.max(columns.length, header ? 0 : rows.reduce((w, r) => Math.max(w, r.length), 0));
  const first = header ? 2 : 1; // the row number of the first data row
  const last = rows.length + first - 1;
  const kindOf = (i: number): XlsxKind => columns[i]?.kind ?? 'text';
  const out: string[] = [];
  if (header)
    out.push(
      `<row r="1">${columns.map((c, i) => `<c r="${ref(i, 1)}" s="${S.header}" t="inlineStr"><is><t xml:space="preserve">${xml(c.header)}</t></is></c>`).join('')}</row>`,
    );
  rows.forEach((row, r) => {
    const cells: string[] = [];
    for (let i = 0; i < width; i++) {
      const c = cell(row[i], kindOf(i), ref(i, r + first));
      if (c) cells.push(c);
    }
    out.push(`<row r="${r + first}">${cells.join('')}</row>`);
  });
  const withTotals = !!totals && rows.length > 0;
  if (withTotals) {
    const r = last + 1;
    const cells = Array.from({ length: width }, (_, i) => {
      const at = ref(i, r);
      if (kindOf(i) === 'number') {
        const sum = rows.reduce((a, row) => a + (typeof row[i] === 'number' ? (row[i] as number) : 0), 0);
        const rounded = Math.round(sum * 1000) / 1000;
        return `<c r="${at}" s="${Number.isInteger(rounded) ? S.totalInt : S.totalDec}"><f>SUBTOTAL(9,${ref(i, first)}:${ref(i, last)})</f><v>${rounded}</v></c>`;
      }
      return i === 0
        ? `<c r="${at}" s="${S.totalText}" t="inlineStr"><is><t>جمع</t></is></c>`
        : `<c r="${at}" s="${S.totalText}"/>`;
    });
    out.push(`<row r="${r}">${cells.join('')}</row>`);
  }
  const cols = Array.from(
    { length: width },
    (_, i) =>
      `<col min="${i + 1}" max="${i + 1}" width="${columns[i]?.width ?? guessWidth(header ? (columns[i]?.header ?? '') : '', rows, i)}" customWidth="1"/>`,
  ).join('');
  const end = ref(Math.max(width - 1, 0), Math.max(last + (withTotals ? 1 : 0), 1));
  const pane = header
    ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>'
    : '';
  const filter = header && width ? `<autoFilter ref="A1:${ref(width - 1, Math.max(last, 1))}"/>` : '';
  return `${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><dimension ref="A1:${end}"/><sheetViews><sheetView${rtl ? ' rightToLeft="1"' : ''} workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${out.join('')}</sheetData>${filter}</worksheet>`;
}

function cell(v: XlsxCell, kind: XlsxKind, at: string): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (kind !== 'text' && typeof v === 'number' && Number.isFinite(v))
    return `<c r="${at}" s="${Number.isInteger(v) ? S.int : S.dec}"><v>${v}</v></c>`;
  if (kind === 'auto') {
    if (typeof v === 'boolean') return `<c r="${at}" t="b"><v>${v ? 1 : 0}</v></c>`;
    if (isDateCell(v)) {
      const serial = dateToSerial(v.date);
      if (serial !== null)
        return `<c r="${at}" s="${v.date.length > 10 ? S.datetime : S.date}"><v>${serial}</v></c>`;
    }
  }
  const text = typeof v === 'boolean' ? (v ? 'بله' : 'خیر') : isDateCell(v) ? v.date : String(v);
  return `<c r="${at}" t="inlineStr"><is><t xml:space="preserve">${xml(text)}</t></is></c>`;
}

const STYLES = `${HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0.###"/><numFmt numFmtId="165" formatCode="yyyy/mm/dd"/><numFmt numFmtId="166" formatCode="yyyy/mm/dd hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Tahoma"/><family val="2"/></font><font><b/><sz val="11"/><name val="Tahoma"/><family val="2"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF1F5"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFB8C0CA"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="9"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="3" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** «A1», «AB12»: column letters from a zero-based index. */
export function ref(col: number, row: number): string {
  return `${columnName(col)}${row}`;
}

/** «A», «Z», «AA»: a column's letters from its zero-based index. */
export function columnName(col: number): string {
  let s = '';
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Excel's sheet-name rules: at most 31 characters, none of []:*?/\ . */
export function sheetName(name: string): string {
  const s = name
    .replace(/[[\]:*?/\\]/g, ' ')
    .trim()
    .slice(0, 31);
  return s || 'Sheet1';
}

/** Excel refuses two sheets of the same name (in any case): later ones get «(۲)», «(۳)». */
function uniqueNames(names: string[]): string[] {
  const taken = new Set<string>();
  return names.map((n) => {
    let name = n;
    for (let i = 2; taken.has(name.toLowerCase()); i++)
      name = `${n.slice(0, 31 - `(${i})`.length - 1)} (${i})`;
    taken.add(name.toLowerCase());
    return name;
  });
}

/** Characters XML 1.0 forbids are dropped; the five special ones escaped. */
function xml(s: string): string {
  return (
    s
      // biome-ignore lint/suspicious/noControlCharactersInRegex: these are the characters XML 1.0 forbids; dropping them is the point
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  );
}

/** Wide enough for the header and the longest of the first rows, within 8–60 characters. */
function guessWidth(header: string, rows: XlsxCell[][], i: number): number {
  let w = header.length;
  for (const r of rows.slice(0, 500)) {
    const v = r[i];
    const len =
      typeof v === 'number'
        ? v.toLocaleString('en-US').length
        : isDateCell(v)
          ? v.date.length
          : String(v ?? '').length;
    if (len > w) w = len;
  }
  return Math.min(Math.max(Math.ceil(w * 1.15) + 2, 8), 60);
}

// ── Dates ────────────────────────────────────────────────────────────────────────────

const DAY_MS = 86_400_000;
/** Days from Excel's day zero (1899-12-30, given its 1900 leap-year slip) to 1970-01-01. */
const UNIX_DAY = 25_569;

/** Excel's day number (with the time as a fraction) → a date. */
export function serialToDate(serial: number, date1904 = false): DateCell {
  // Excel counts a 29 February 1900 that never was, so its first 59 days are one day off.
  const days = date1904 ? serial + 1462 : serial < 60 ? serial + 1 : serial;
  const iso = new Date(Math.round(((days - UNIX_DAY) * DAY_MS) / 1000) * 1000).toISOString();
  const time = iso.slice(11, 19);
  return {
    date: time === '00:00:00' ? iso.slice(0, 10) : time.endsWith(':00') ? iso.slice(0, 16) : iso.slice(0, 19),
  };
}

/** A date or moment → Excel's day number; null when it is not one. */
export function dateToSerial(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(iso);
  if (!m) return null;
  const ms = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
  if (Number.isNaN(ms)) return null;
  const days = Math.round((ms / DAY_MS + UNIX_DAY) * 86_400) / 86_400;
  return days < 61 ? days - 1 : days;
}

// ── Reading ──────────────────────────────────────────────────────────────────────────

export type ReadCell = string | number | boolean | DateCell | null;
export type ReadSheet = { name: string; rows: ReadCell[][] };

/** Every worksheet of the workbook, in the order its tabs show. */
export async function readWorkbook(bytes: Uint8Array): Promise<ReadSheet[]> {
  const files = await unzip(bytes, (name) =>
    /^xl\/(sharedStrings\.xml|styles\.xml|workbook\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(
      name,
    ),
  );
  const parse = (name: string) => {
    const b = files.get(name);
    return b ? new DOMParser().parseFromString(new TextDecoder().decode(b), 'application/xml') : null;
  };
  const book = parse('xl/workbook.xml');
  const rels = parse('xl/_rels/workbook.xml.rels');
  const date1904 = ['1', 'true'].includes(tags(book, 'workbookPr')[0]?.getAttribute('date1904') ?? '');
  const shared = tags(parse('xl/sharedStrings.xml'), 'si').map(text);
  const dates = dateStyles(parse('xl/styles.xml'));
  const targets = new Map(
    tags(rels, 'Relationship').map((r) => [r.getAttribute('Id') ?? '', r.getAttribute('Target') ?? '']),
  );
  const listed = tags(book, 'sheet').map((s) => {
    const id = s.getAttributeNS(REL, 'id') || s.getAttribute('r:id') || '';
    const target = targets.get(id) ?? '';
    return {
      name: s.getAttribute('name') ?? '',
      path: target.startsWith('/') ? target.slice(1) : `xl/${target}`,
    };
  });
  // A workbook without its list of sheets still has them: in their files' order.
  const sheets = listed.length
    ? listed
    : [...files.keys()]
        .filter((n) => n.startsWith('xl/worksheets/'))
        .sort()
        .map((path, i) => ({ name: `Sheet${i + 1}`, path }));
  const out: ReadSheet[] = [];
  for (const s of sheets) {
    const doc = parse(s.path);
    if (doc) out.push({ name: s.name, rows: readSheet(doc, shared, dates, date1904) });
  }
  if (!out.length) throw new Error('برگه‌ای در فایل اکسل پیدا نشد');
  return out;
}

function readSheet(doc: Document, shared: string[], dates: Set<number>, date1904: boolean): ReadCell[][] {
  const rows: ReadCell[][] = [];
  let nextRow = 0;
  for (const r of tags(doc, 'row')) {
    const at = Number(r.getAttribute('r'));
    const index = Number.isInteger(at) && at > 0 ? at - 1 : nextRow;
    nextRow = index + 1;
    const row: ReadCell[] = [];
    let nextCol = 0;
    for (const c of tags(r, 'c')) {
      const name = c.getAttribute('r');
      const col = name ? columnIndex(name) : nextCol;
      nextCol = col + 1;
      row[col] = value(c, shared, dates, date1904);
    }
    rows[index] = Array.from(row, (x) => x ?? null);
  }
  return Array.from(rows, (r) => r ?? []);
}

function value(c: Element, shared: string[], dates: Set<number>, date1904: boolean): ReadCell {
  const type = c.getAttribute('t');
  const v = tags(c, 'v')[0]?.textContent ?? null;
  switch (type) {
    case 's':
      return shared[Number(v)] ?? '';
    case 'inlineStr': {
      const is = tags(c, 'is')[0];
      return is ? text(is) : '';
    }
    case 'str':
    case 'e':
      return v ?? '';
    case 'b':
      return v === '1' || v === 'true';
    case 'd':
      return v ? { date: v.replace(/(T00:00(:00)?)?(\.\d+)?Z?$/, '').slice(0, 19) } : null;
    default: {
      if (v === null || v.trim() === '') return null;
      const n = Number(v);
      if (!Number.isFinite(n)) return v;
      return dates.has(Number(c.getAttribute('s') ?? 0)) ? serialToDate(n, date1904) : n;
    }
  }
}

/** A string item's text: its runs joined, without the phonetic guides some languages add. */
function text(item: Element): string {
  let s = '';
  for (const t of tags(item, 't'))
    if ((t.parentNode as Element | null)?.localName !== 'rPh') s += t.textContent ?? '';
  // Excel writes characters XML cannot hold as «_x000D_».
  return s.replace(/_x([0-9A-Fa-f]{4})_/g, (_, h: string) => String.fromCharCode(Number.parseInt(h, 16)));
}

/** Built-in number formats that show dates or times. */
const BUILTIN_DATES = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54,
  55, 56, 57, 58,
]);

/** The cell styles (by index) whose number format shows a date. */
function dateStyles(styles: Document | null): Set<number> {
  const custom = new Map(
    tags(styles, 'numFmt').map((f) => [
      Number(f.getAttribute('numFmtId')),
      f.getAttribute('formatCode') ?? '',
    ]),
  );
  const out = new Set<number>();
  const xfs = tags(styles, 'cellXfs')[0];
  if (!xfs) return out;
  [...xfs.children].forEach((xf, i) => {
    const id = Number(xf.getAttribute('numFmtId') ?? 0);
    if (BUILTIN_DATES.has(id) || isDateFormat(custom.get(id))) out.add(i);
  });
  return out;
}

/** «yyyy/mm/dd», «[$-fa-IR,16]yyyy/mm/dd;@», «hh:mm»: a format with day, month, year or time parts. */
export function isDateFormat(code: string | undefined): boolean {
  if (!code) return false;
  const first = code
    .replace(/"[^"]*"/g, '')
    .replace(/\\./g, '')
    .replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, '')
    .split(';')[0]!;
  return /[dmyhs]/i.test(first) && !/^general$/i.test(first.trim());
}

const columnIndex = (ref: string) =>
  [...ref.replace(/\d+$/, '').toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** Elements by local name, whatever namespace prefix the file uses («row», «x:row»). */
function tags(root: Document | Element | null | undefined, name: string): Element[] {
  return root ? [...root.getElementsByTagNameNS('*', name)] : [];
}
