// @vitest-environment jsdom
// Files as other programs save them: Excel, and text in the encodings Iranian software uses.
import { crc32, deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  decodeText,
  parseDelimited,
  parseNumber,
  parseYesNo,
  readBookBytes,
  readTableBytes,
} from './table-file.ts';

/** A minimal zip (deflated entries) as Excel writes one. */
function zip(files: Record<string, string>): Uint8Array {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text);
    const data = deflateRawSync(raw);
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(raw), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(n.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(8, 10);
    dir.writeUInt32LE(crc32(raw), 16);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(raw.length, 24);
    dir.writeUInt16LE(n.length, 28);
    dir.writeUInt32LE(offset, 42);
    parts.push(local, n, data);
    central.push(dir, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, end]));
}

describe('text files', () => {
  it('decode as UTF-8, UTF-16 or Windows-1256 by themselves', () => {
    const text = 'نام کالا,قیمت\nشیر,52000';
    expect(decodeText(new TextEncoder().encode(text))).toEqual({ text, encoding: 'utf-8' });
    const utf16 = new Uint8Array([0xff, 0xfe, ...Buffer.from(text, 'utf16le')]);
    expect(decodeText(utf16).text).toBe(text);
    // «شیر» as an old Windows program writes it (Windows-1256: ش=0xD4 ي=0xED ر=0xD1).
    expect(decodeText(new Uint8Array([0xd4, 0xed, 0xd1]))).toEqual({ text: 'شير', encoding: 'windows-1256' });
  });

  it('read with Persian letters whatever the program wrote', async () => {
    // «شیر,1» and «بیسکویت,2» in Windows-1256, with Arabic ي.
    const bytes = new Uint8Array([
      0xd4, 0xed, 0xd1, 0x2c, 0x31, 0x0a, 0xc8, 0xed, 0xd3, 0xdf, 0xe6, 0xed, 0xca, 0x2c, 0x32,
    ]);
    expect((await readTableBytes(bytes, 'list.csv')).rows).toEqual([
      ['شیر', '1'],
      ['بیسکویت', '2'],
    ]);
  });

  it('split on the delimiter the file uses, with quoted cells', () => {
    expect(parseDelimited('a;b;c\n1;"x;y";3\n')).toEqual([
      ['a', 'b', 'c'],
      ['1', 'x;y', '3'],
    ]);
    expect(parseDelimited('نام\tقیمت\r\n"شیر ""پگاه"""\t52,000')).toEqual([
      ['نام', 'قیمت'],
      ['شیر "پگاه"', '52,000'],
    ]);
  });
});

describe('Excel files', () => {
  it('read the first sheet with shared and inline text, and long numbers in full', async () => {
    const bytes = zip({
      'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="کالا" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/sharedStrings.xml':
        '<sst><si><t>نام کالا</t></si><si><r><t>شیر </t></r><r><t>پگاه</t></r></si><si><t>بارکد</t></si></sst>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>2</v></c></row>' +
        '<row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3"><v>52000</v></c><c r="C3"><v>6.260100079199E+12</v></c></row>' +
        '<row r="4"><c r="A4" t="inlineStr"><is><t>ماست</t></is></c></row></sheetData></worksheet>',
    });
    const { rows, encoding } = await readTableBytes(bytes, 'products.xlsx');
    expect(encoding).toBe('xlsx');
    expect(rows).toEqual([
      ['نام کالا', '', 'بارکد'],
      ['شیر پگاه', '52000', '6260100079199'],
      ['ماست', '', ''],
    ]);
  });

  it('an old .xls is refused with what to do', async () => {
    await expect(readTableBytes(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]), 'old.xls')).rejects.toThrow(
      /xlsx یا CSV/,
    );
  });
});

describe('values', () => {
  it('numbers in any digits, with separators and currency words', () => {
    expect(parseNumber('۱۲٬۵۰۰')).toBe(12_500);
    expect(parseNumber('12,500 ریال')).toBe(12_500);
    expect(parseNumber('۲٫۵')).toBe(2.5);
    expect(parseNumber('(1,000)')).toBe(-1000);
    expect(parseNumber('ندارد')).toBeNull();
  });
  it('yes and no', () => {
    expect([parseYesNo('بله'), parseYesNo('خیر'), parseYesNo('TRUE'), parseYesNo('شاید')]).toEqual([
      true,
      false,
      true,
      null,
    ]);
  });
});

describe('files for the viewer', () => {
  it('a text table keeps codes as text and turns columns of amounts into numbers', async () => {
    const csv =
      'کد,نام,بارکد,قیمت,موبایل\r\n01010001,شیر,6260100079199,"52,000",09121234567\r\n2,ماست,,12.5,\r\n';
    const book = await readBookBytes(new TextEncoder().encode(csv), 'فهرست کالا.csv');
    expect(book.encoding).toBe('utf-8');
    expect(book.sheets).toEqual([
      {
        name: 'فهرست کالا',
        rows: [
          ['کد', 'نام', 'بارکد', 'قیمت', 'موبایل'],
          ['01010001', 'شیر', '6260100079199', 52_000, '09121234567'],
          ['2', 'ماست', null, 12.5, null],
        ],
      },
    ]);
  });

  it('a column with any word in it stays text', async () => {
    const book = await readBookBytes(new TextEncoder().encode('مبلغ\n12\nندارد\n'), 'x.csv');
    expect(book.sheets[0]!.rows).toEqual([['مبلغ'], ['12'], ['ندارد']]);
  });

  it('an old .xls is refused with what to do', async () => {
    await expect(readBookBytes(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]), 'old.xls')).rejects.toThrow(
      /xlsx یا CSV/,
    );
  });
});
