// @vitest-environment jsdom
// Workbooks both ways: what the writer puts in comes back from the reader with its types, and files
// other programs write (namespace prefixes, date formats, the 1904 calendar) read as Excel shows them.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  columnName,
  dateToSerial,
  isDateFormat,
  type ReadCell,
  readWorkbook,
  serialToDate,
  writeWorkbook,
} from './xlsx.ts';
import { unzip, zip } from './zip.ts';

const enc = new TextEncoder();
const book = (files: Record<string, string>) =>
  zip(Object.entries(files).map(([name, text]) => [name, enc.encode(text)]));

describe('writing and reading back', () => {
  it('keeps every sheet, in order, with text, numbers, yes/no and dates as they were', async () => {
    const rows: ReadCell[][] = [
      ['شیر', 52_000, true, { date: '2026-12-17' }],
      ['00123', 12.5, false, { date: '2026-12-17T08:30' }],
      [null, -3, null, null],
    ];
    const bytes = await writeWorkbook([
      {
        name: 'کالا',
        columns: ['نام', 'قیمت', 'موجود', 'تاریخ'].map((header) => ({ header, kind: 'auto' as const })),
        rows,
      },
      { name: 'خلاصه', columns: [{ header: '', kind: 'auto' }], rows: [['فقط یک خانه']], header: false },
    ]);
    const sheets = await readWorkbook(bytes);
    expect(sheets.map((s) => s.name)).toEqual(['کالا', 'خلاصه']);
    expect(sheets[0]!.rows).toEqual([['نام', 'قیمت', 'موجود', 'تاریخ'], ...rows.slice(0, 2), [null, -3]]);
    expect(sheets[1]!.rows).toEqual([['فقط یک خانه']]);
  });

  it('gives sheets of the same name their own names, as Excel requires', async () => {
    const sheet = (name: string) => ({ name, columns: [], rows: [] });
    const names = (await readWorkbook(await writeWorkbook([sheet('فروش'), sheet('فروش'), sheet('a:b')]))).map(
      (s) => s.name,
    );
    expect(names).toEqual(['فروش', 'فروش (2)', 'a b']);
  });

  it('a sheet without a header row has no frozen row and no filters', async () => {
    const bytes = await writeWorkbook([
      { name: 'x', columns: [{ header: '', kind: 'auto' }], rows: [[1], [2]], header: false },
    ]);
    const files = await unzip(bytes, () => true);
    const sheet = new TextDecoder().decode(files.get('xl/worksheets/sheet1.xml'));
    expect(sheet).not.toContain('state="frozen"');
    expect(sheet).not.toContain('autoFilter');
    expect(sheet).toContain('<row r="1"><c r="A1" s="2"><v>1</v></c></row>');
  });
});

describe('files other programs write', () => {
  it('reads tags with a namespace prefix, date formats, errors, escapes and phonetic guides', async () => {
    const bytes = await book({
      'xl/workbook.xml':
        '<x:workbook xmlns:x="m" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><x:sheets><x:sheet name="دوم" r:id="rId2"/><x:sheet name="اول" r:id="rId1"/></x:sheets></x:workbook>',
      'xl/_rels/workbook.xml.rels':
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
      'xl/styles.xml':
        '<styleSheet><numFmts><numFmt numFmtId="170" formatCode="[$-fa-IR,16]yyyy/mm/dd;@"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="170"/><xf numFmtId="4"/></cellXfs></styleSheet>',
      'xl/sharedStrings.xml': '<sst><si><t>خط_x000D_دوم</t><rPh><t>guide</t></rPh></si></sst>',
      'xl/worksheets/sheet1.xml':
        '<x:worksheet xmlns:x="m"><x:sheetData><x:row r="1"><x:c r="A1" s="1"><x:v>46373</x:v></x:c><x:c r="B1" s="2"><x:v>46373.5</x:v></x:c><x:c r="C1" s="3"><x:v>1234.5</x:v></x:c><x:c r="D1" t="e"><x:v>#N/A</x:v></x:c></x:row></x:sheetData></x:worksheet>',
      'xl/worksheets/sheet2.xml':
        '<worksheet><sheetData><row><c t="s"><v>0</v></c><c t="d"><v>2026-12-17T00:00:00Z</v></c><c t="b"><v>1</v></c></row></sheetData></worksheet>',
    });
    const [second, first] = await readWorkbook(bytes);
    expect(second).toEqual({ name: 'دوم', rows: [['خط\rدوم', { date: '2026-12-17' }, true]] });
    expect(first).toEqual({
      name: 'اول',
      rows: [[{ date: '2026-12-17' }, { date: '2026-12-17T12:00' }, 1234.5, '#N/A']],
    });
  });

  it('counts days from 1904 when the workbook says so', async () => {
    const bytes = await book({
      'xl/workbook.xml':
        '<workbook><workbookPr date1904="1"/><sheets><sheet name="a" r:id="rId1" xmlns:r="r"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/styles.xml': '<styleSheet><cellXfs><xf numFmtId="14"/></cellXfs></styleSheet>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData><row r="1"><c r="A1"><v>0</v></c></row></sheetData></worksheet>',
    });
    expect((await readWorkbook(bytes))[0]!.rows).toEqual([[{ date: '1904-01-01' }]]);
  });

  it('a zip that is not a workbook is refused in Persian', async () => {
    await expect(readWorkbook(await book({ 'readme.txt': 'hi' }))).rejects.toThrow(
      'برگه‌ای در فایل اکسل پیدا نشد',
    );
  });
});

describe('dates', () => {
  it('Excel day numbers, including its first days and the missing leap day', () => {
    expect(serialToDate(1)).toEqual({ date: '1900-01-01' });
    expect(serialToDate(59)).toEqual({ date: '1900-02-28' });
    expect(serialToDate(61)).toEqual({ date: '1900-03-01' });
    expect(serialToDate(46373)).toEqual({ date: '2026-12-17' });
    expect(serialToDate(46373.75)).toEqual({ date: '2026-12-17T18:00' });
    expect(serialToDate(46373 + 1 / 86400)).toEqual({ date: '2026-12-17T00:00:01' });
    expect(dateToSerial('2026-12-17')).toBe(46373);
    expect(dateToSerial('1900-01-01')).toBe(1);
    expect(dateToSerial('۱۴۰۵/۰۹/۲۶')).toBeNull();
  });

  it('a day number and its date turn into each other', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 61, max: 2_958_465 }),
        fc.integer({ min: 0, max: 1439 }),
        (day, minute) => {
          const serial = day + minute / 1440;
          const back = dateToSerial(serialToDate(serial).date)!;
          expect(Math.abs(back - serial)).toBeLessThan(1e-6);
        },
      ),
    );
  });

  it('knows a date format from a number format', () => {
    for (const code of ['yyyy/mm/dd', 'd-mmm-yy', 'hh:mm', '[$-fa-IR,16]yyyy/mm/dd;@', '[h]:mm:ss'])
      expect(isDateFormat(code), code).toBe(true);
    for (const code of ['General', '#,##0', '0.00%', '"day "0', '[Red]0.00', '#,##0 "تومان"', undefined])
      expect(isDateFormat(code), String(code)).toBe(false);
  });
});

describe('column names', () => {
  it('run A…Z, AA…', () => {
    expect([0, 25, 26, 51, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'AZ', 'ZZ', 'AAA']);
  });
});
