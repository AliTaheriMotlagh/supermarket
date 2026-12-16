// Reads a table from a file another program saved: Excel (.xlsx) or text (.csv, .tsv, .txt) in any
// of the encodings Iranian accounting programs use (UTF-8, UTF-16, Windows-1256 «عربی ویندوز»).
// Everything happens in the browser; only the rows the user maps are sent to the server.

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

export async function readTableBytes(
  bytes: Uint8Array,
  name: string,
  encoding: TextEncoding = 'auto',
): Promise<TableFile> {
  if (/\.xls$/i.test(name) && !isZip(bytes))
    throw new Error(
      'فایل اکسل قدیمی (xls) خوانده نمی‌شود. در اکسل «ذخیره با نام» را بزنید و قالب xlsx یا CSV را انتخاب کنید.',
    );
  if (isZip(bytes)) return { rows: trimTable(await readXlsx(bytes)), encoding: 'xlsx' };
  const text = decodeText(bytes, encoding);
  return { rows: trimTable(parseDelimited(text.text)), encoding: text.encoding };
}

const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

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

// ── Excel (.xlsx): a zip of XML files ───────────────────────────────────────────────────

async function readXlsx(bytes: Uint8Array): Promise<string[][]> {
  const files = await unzip(bytes, (name) =>
    /^xl\/(sharedStrings\.xml|workbook\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(name),
  );
  const xml = (name: string) => {
    const b = files.get(name);
    return b ? new DOMParser().parseFromString(new TextDecoder().decode(b), 'application/xml') : null;
  };
  const shared = [...(xml('xl/sharedStrings.xml')?.getElementsByTagName('si') ?? [])].map((si) =>
    [...si.getElementsByTagName('t')].map((t) => t.textContent ?? '').join(''),
  );
  const sheet = xml(firstSheet(xml('xl/workbook.xml'), xml('xl/_rels/workbook.xml.rels'), files));
  if (!sheet) throw new Error('برگه‌ای در فایل اکسل پیدا نشد');
  const rows: string[][] = [];
  for (const r of sheet.getElementsByTagName('row')) {
    const row: string[] = [];
    let next = 0;
    for (const c of r.getElementsByTagName('c')) {
      const ref = c.getAttribute('r');
      const col = ref ? columnIndex(ref) : next;
      next = col + 1;
      const type = c.getAttribute('t');
      const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
      row[col] =
        type === 's'
          ? (shared[Number(v)] ?? '')
          : type === 'inlineStr'
            ? [...c.getElementsByTagName('t')].map((t) => t.textContent ?? '').join('')
            : type === 'b'
              ? v === '1'
                ? 'TRUE'
                : 'FALSE'
              : type === 'str' || type === 'e'
                ? v
                : excelNumber(v);
    }
    rows[Number(r.getAttribute('r') ?? rows.length + 1) - 1] = Array.from(row, (x) => x ?? '');
  }
  return Array.from(rows, (r) => r ?? []);
}

/** The first sheet in the workbook's order (not necessarily sheet1.xml). */
function firstSheet(book: Document | null, rels: Document | null, files: Map<string, Uint8Array>): string {
  const id = book?.getElementsByTagName('sheet')[0]?.getAttribute('r:id');
  const target = id
    ? [...(rels?.getElementsByTagName('Relationship') ?? [])]
        .find((r) => r.getAttribute('Id') === id)
        ?.getAttribute('Target')
    : null;
  if (target) return target.startsWith('/') ? target.slice(1) : `xl/${target}`;
  return [...files.keys()].filter((n) => n.startsWith('xl/worksheets/')).sort()[0] ?? '';
}

const columnIndex = (ref: string) =>
  [...ref.replace(/\d+$/, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** Excel keeps long numbers such as barcodes as 6.2601E+12; written out in full here. */
function excelNumber(v: string): string {
  if (!/e/i.test(v)) return v;
  const n = Number(v);
  return Number.isFinite(n)
    ? n.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 10 })
    : v;
}

async function unzip(bytes: Uint8Array, want: (name: string) => boolean): Promise<Map<string, Uint8Array>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--)
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new Error('فایل اکسل خراب است یا کامل ذخیره نشده');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const out = new Map<string, Uint8Array>();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const skip = nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + skip;
    if (!want(name)) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    if (method === 0) out.set(name, data);
    else if (method === 8) out.set(name, await inflate(data));
  }
  return out;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined')
    throw new Error('این مرورگر فایل اکسل را باز نمی‌کند؛ فایل را در قالب CSV ذخیره کنید.');
  const stream = new Response(data as BodyInit).body!.pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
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
