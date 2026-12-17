// Writes an Excel workbook (.xlsx) in the browser: one right-to-left sheet with a bold header that
// stays in view and filters, numbers Excel can sum (with thousands separators), text kept as text
// (so codes and barcodes keep their leading zeros), and an optional totals row of SUBTOTAL formulas
// that follow Excel's filter. An .xlsx is a zip of XML files; both are written here, no library.

export type XlsxKind = 'text' | 'number';
export type XlsxColumn = { header: string; kind?: XlsxKind; width?: number };
export type XlsxCell = string | number | null | undefined;
export type XlsxSheet = {
  name: string;
  columns: XlsxColumn[];
  rows: XlsxCell[][];
  /** Add a row that sums every number column (and says «جمع» in the first column). */
  totals?: boolean;
  /** Right to left, as Persian reads; on by default. */
  rtl?: boolean;
};

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** Styles by index into cellXfs below. */
const S = { text: 0, header: 1, int: 2, dec: 3, totalText: 4, totalInt: 5, totalDec: 6 } as const;

export async function writeXlsx(sheet: XlsxSheet): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const files: [string, string][] = [
    [
      '[Content_Types].xml',
      `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    ],
    [
      '_rels/.rels',
      `${HEAD}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      'xl/workbook.xml',
      `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets><sheet name="${xml(sheetName(sheet.name))}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ],
    [
      'xl/_rels/workbook.xml.rels',
      `${HEAD}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    ],
    ['xl/styles.xml', STYLES],
    ['xl/worksheets/sheet1.xml', worksheet(sheet)],
  ];
  return zip(await Promise.all(files.map(async ([name, text]) => entry(name, enc.encode(text)))));
}

function worksheet({ columns, rows, totals, rtl = true }: XlsxSheet): string {
  const width = columns.length;
  const last = rows.length + 1; // the header is row 1
  const isNumber = (i: number) => columns[i]?.kind === 'number';
  const out: string[] = [];
  out.push(
    `<row r="1">${columns.map((c, i) => `<c r="${ref(i, 1)}" s="${S.header}" t="inlineStr"><is><t xml:space="preserve">${xml(c.header)}</t></is></c>`).join('')}</row>`,
  );
  rows.forEach((row, r) => {
    const cells: string[] = [];
    for (let i = 0; i < width; i++) {
      const v = row[i];
      if (v === null || v === undefined || v === '') continue;
      const at = ref(i, r + 2);
      if (typeof v === 'number' && Number.isFinite(v) && isNumber(i))
        cells.push(`<c r="${at}" s="${Number.isInteger(v) ? S.int : S.dec}"><v>${v}</v></c>`);
      else
        cells.push(`<c r="${at}" t="inlineStr"><is><t xml:space="preserve">${xml(String(v))}</t></is></c>`);
    }
    out.push(`<row r="${r + 2}">${cells.join('')}</row>`);
  });
  if (totals && rows.length) {
    const r = last + 1;
    const cells = columns.map((_, i) => {
      const at = ref(i, r);
      if (isNumber(i)) {
        const sum = rows.reduce((a, row) => a + (typeof row[i] === 'number' ? (row[i] as number) : 0), 0);
        const rounded = Math.round(sum * 1000) / 1000;
        return `<c r="${at}" s="${Number.isInteger(rounded) ? S.totalInt : S.totalDec}"><f>SUBTOTAL(9,${ref(i, 2)}:${ref(i, last)})</f><v>${rounded}</v></c>`;
      }
      return i === 0
        ? `<c r="${at}" s="${S.totalText}" t="inlineStr"><is><t>جمع</t></is></c>`
        : `<c r="${at}" s="${S.totalText}"/>`;
    });
    out.push(`<row r="${r}">${cells.join('')}</row>`);
  }
  const cols = columns
    .map(
      (c, i) =>
        `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? guessWidth(c, rows, i)}" customWidth="1"/>`,
    )
    .join('');
  const end = ref(Math.max(width - 1, 0), Math.max(last + (totals && rows.length ? 1 : 0), 1));
  return `${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><dimension ref="A1:${end}"/><sheetViews><sheetView${rtl ? ' rightToLeft="1"' : ''} workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${out.join('')}</sheetData>${width ? `<autoFilter ref="A1:${ref(width - 1, last)}"/>` : ''}</worksheet>`;
}

const STYLES = `${HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.###"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Tahoma"/><family val="2"/></font><font><b/><sz val="11"/><name val="Tahoma"/><family val="2"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF1F5"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFB8C0CA"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="3" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** «A1», «AB12»: column letters from a zero-based index. */
export function ref(col: number, row: number): string {
  let s = '';
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return `${s}${row}`;
}

/** Excel's sheet-name rules: at most 31 characters, none of []:*?/\ . */
export function sheetName(name: string): string {
  const s = name
    .replace(/[[\]:*?/\\]/g, ' ')
    .trim()
    .slice(0, 31);
  return s || 'Sheet1';
}

/** Characters XML 1.0 forbids are dropped; the five special ones escaped. */
function xml(s: string): string {
  return (
    s
      // biome-ignore lint/suspicious/noControlCharactersInRegex: these are the characters XML 1.0 forbids; dropping them is the point
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  );
}

/** Wide enough for the header and the longest of the first rows, within 8–60 characters. */
function guessWidth(c: XlsxColumn, rows: XlsxCell[][], i: number): number {
  let w = c.header.length;
  for (const r of rows.slice(0, 500)) {
    const v = r[i];
    const len = typeof v === 'number' ? v.toLocaleString('en-US').length : String(v ?? '').length;
    if (len > w) w = len;
  }
  return Math.min(Math.max(Math.ceil(w * 1.15) + 2, 8), 60);
}

// ── zip ───────────────────────────────────────────────────────────────────────────────

type Entry = { name: Uint8Array; data: Uint8Array; size: number; crc: number; method: 0 | 8 };

async function entry(name: string, raw: Uint8Array): Promise<Entry> {
  const packed = await deflate(raw);
  const useDeflate = packed !== null && packed.length < raw.length;
  return {
    name: new TextEncoder().encode(name),
    data: useDeflate ? packed : raw,
    size: raw.length,
    crc: crc32(raw),
    method: useDeflate ? 8 : 0,
  };
}

async function deflate(raw: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  const stream = new Response(raw as BodyInit).body!.pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function zip(entries: Entry[]): Uint8Array {
  const DOS_DATE = (1 << 5) | 1; // 1980-01-01: the files carry no date
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint16(6, 0x0800, true); // names in UTF-8
    head.setUint16(8, e.method, true);
    head.setUint16(12, DOS_DATE, true);
    head.setUint32(14, e.crc, true);
    head.setUint32(18, e.data.length, true);
    head.setUint32(22, e.size, true);
    head.setUint16(26, e.name.length, true);
    local.push(new Uint8Array(head.buffer), e.name, e.data);
    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true);
    dir.setUint16(4, 20, true);
    dir.setUint16(6, 20, true);
    dir.setUint16(8, 0x0800, true);
    dir.setUint16(10, e.method, true);
    dir.setUint16(14, DOS_DATE, true);
    dir.setUint32(16, e.crc, true);
    dir.setUint32(20, e.data.length, true);
    dir.setUint32(24, e.size, true);
    dir.setUint16(28, e.name.length, true);
    dir.setUint32(42, offset, true);
    central.push(new Uint8Array(dir.buffer), e.name);
    offset += 30 + e.name.length + e.data.length;
  }
  const dirSize = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, dirSize, true);
  end.setUint32(16, offset, true);
  const parts = [...local, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((a, b) => a + b.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
