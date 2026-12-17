// @vitest-environment jsdom
// «خروجی اکسل»: the chosen columns in the chosen order, amounts in Toman or Rial, Jalali or Gregorian
// dates, a totals row, and a real .xlsx that Excel (and this app's own import) reads back.
import { inflateRawSync, crc32 as zlibCrc } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  arrange,
  type ExportColumn,
  exportFile,
  exportTable,
  fileName,
  loadPrefs,
  savePrefs,
} from './export.ts';
import { readTableBytes } from './table-file.ts';
import { ref, sheetName, writeXlsx } from './xlsx.ts';
import { crc32 } from './zip.ts';

/** The files inside a zip, read with Node's own inflate (an independent check of the writer). */
function unzip(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Map<string, string>();
  let at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    const method = view.getUint16(at + 8, true);
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLength));
    const data = bytes.subarray(at + 30 + nameLength, at + 30 + nameLength + size);
    out.set(name, new TextDecoder().decode(method === 8 ? inflateRawSync(data) : data));
    at += 30 + nameLength + size;
  }
  return out;
}

describe('xlsx writer', () => {
  it('names cells as Excel does', () => {
    expect([ref(0, 1), ref(25, 1), ref(26, 2), ref(51, 3), ref(52, 4), ref(701, 5), ref(702, 6)]).toEqual([
      'A1',
      'Z1',
      'AA2',
      'AZ3',
      'BA4',
      'ZZ5',
      'AAA6',
    ]);
    expect(sheetName('فروش/کالا: [آذر]')).toBe('فروش کالا   آذر');
    expect(sheetName('')).toBe('Sheet1');
  });

  it('checksums agree with zlib', () => {
    const data = new TextEncoder().encode('سلام، دنیا — 12345');
    expect(crc32(data)).toBe(zlibCrc(data));
  });

  it('writes a right-to-left sheet whose header stays in view and filters', async () => {
    const files = unzip(
      await writeXlsx({
        name: 'کالاها',
        columns: [{ header: 'کد' }, { header: 'نام' }, { header: 'قیمت', kind: 'number' }],
        rows: [['0012', 'شیر', 25_000]],
        totals: true,
      }),
    );
    const sheet = files.get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toContain('rightToLeft="1"');
    expect(sheet).toContain('state="frozen"');
    expect(sheet).toContain('<autoFilter ref="A1:C2"/>');
    expect(sheet).toContain('<f>SUBTOTAL(9,C2:C2)</f><v>25000</v>');
    expect(files.get('xl/workbook.xml')).toContain('name="کالاها"');
    expect(files.has('xl/styles.xml')).toBe(true);
  });

  it('reads back as written: text stays text, numbers stay numbers, totals add up', async () => {
    const bytes = await writeXlsx({
      name: 'test',
      columns: [
        { header: 'بارکد' },
        { header: 'کالا' },
        { header: 'مقدار', kind: 'number' },
        { header: 'مبلغ', kind: 'number' },
      ],
      rows: [
        ['0062601234567', 'ماست «پرچرب» & خامه', 1.5, 120_000],
        ['00123', '<کره>', 2, 80_000.5],
        [null, 'بدون بارکد', 0, 0],
      ],
      totals: true,
    });
    const { rows, encoding } = await readTableBytes(bytes, 'list.xlsx');
    expect(encoding).toBe('xlsx');
    expect(rows).toEqual([
      ['بارکد', 'کالا', 'مقدار', 'مبلغ'],
      ['0062601234567', 'ماست «پرچرب» & خامه', '1.5', '120000'],
      ['00123', '<کره>', '2', '80000.5'],
      ['', 'بدون بارکد', '0', '0'],
      ['جمع', '', '3.5', '200000.5'],
    ]);
  });

  it('keeps a large list small: the XML is compressed', async () => {
    const rows = Array.from({ length: 5000 }, (_, i) => [`کالای شماره ${i}`, i * 1000]);
    const bytes = await writeXlsx({
      name: 'big',
      columns: [{ header: 'کالا' }, { header: 'مبلغ', kind: 'number' }],
      rows,
    });
    expect(bytes.length).toBeLessThan(120_000);
    const back = await readTableBytes(bytes, 'big.xlsx');
    expect(back.rows).toHaveLength(5001);
  });
});

type Row = { code: string; name: string; price: number; qty: number; date: string; active: boolean };
const columns: ExportColumn<Row>[] = [
  { key: 'code', header: 'کد', value: (r) => r.code },
  { key: 'name', header: 'نام', value: (r) => r.name },
  { key: 'price', header: 'قیمت', kind: 'money', value: (r) => r.price },
  { key: 'qty', header: 'موجودی', kind: 'qty', value: (r) => r.qty },
  { key: 'date', header: 'تاریخ', kind: 'date', value: (r) => r.date },
  { key: 'active', header: 'فعال', value: (r) => r.active, optional: true },
];
const rows: Row[] = [
  { code: '007', name: 'شیر', price: 250_000, qty: 12_500, date: '2026-12-17', active: true },
  { code: '008', name: 'ماست', price: 400_000, qty: 3_000, date: '2026-03-21', active: false },
];

describe('export table', () => {
  beforeEach(() => localStorage.clear());

  it('writes amounts in Toman, quantities in units and dates in Jalali by default', () => {
    const t = exportTable(columns, rows, loadPrefs('products', columns));
    expect(t.columns.map((c) => c.header)).toEqual(['کد', 'نام', 'قیمت (تومان)', 'موجودی', 'تاریخ']);
    expect(t.rows[0]).toEqual(['007', 'شیر', 25_000, 12.5, '1405/09/26']);
    expect(t.rows[1]![4]).toBe('1405/01/01');
    expect(t.totals).toBe(true);
  });

  it('follows the user’s order, columns left out, Rial and Gregorian dates', () => {
    const prefs = {
      ...loadPrefs('products', columns),
      order: ['price', 'name'],
      off: ['code', 'qty'],
      money: 'rial' as const,
      dates: 'gregorian' as const,
    };
    const t = exportTable(columns, rows, prefs);
    expect(t.columns.map((c) => c.header)).toEqual(['قیمت (ریال)', 'نام', 'تاریخ', 'فعال']);
    expect(t.rows[0]).toEqual([250_000, 'شیر', '2026-12-17', 'بله']);
    expect(t.rows[1]![3]).toBe('خیر');
  });

  it('remembers choices per list and starts a new column as its definition says', () => {
    const prefs = { ...loadPrefs('products', columns), order: ['name', 'code'], off: ['price'] };
    savePrefs('products', prefs);
    const more: ExportColumn<Row>[] = [
      ...columns,
      { key: 'extra', header: 'توضیح', value: () => '', optional: true },
    ];
    const back = loadPrefs('products', more);
    expect(back.order).toEqual(['name', 'code']);
    expect(back.off).toEqual(['price', 'active', 'extra']);
    expect(arrange(more, back).map((c) => [c.column.key, c.on])).toEqual([
      ['name', true],
      ['code', true],
      ['price', false],
      ['qty', true],
      ['date', true],
      ['active', false],
      ['extra', false],
    ]);
    expect(loadPrefs('other-list', columns).order).toEqual(columns.map((c) => c.key));
  });

  it('writes a CSV that Excel opens in Persian, with its totals row', async () => {
    const file = await exportFile('کالاها', columns, rows, { ...loadPrefs('x', columns), format: 'csv' });
    expect(file.name).toBe('کالاها.csv');
    expect([...file.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // the BOM Excel looks for
    const text = new TextDecoder().decode(file.bytes);
    expect(text.split('\r\n').at(-1)).toBe('جمع,,65000,15.5,');
  });

  it('writes an .xlsx that the import reads back', async () => {
    const file = await exportFile('کالاها', columns, rows, loadPrefs('y', columns));
    expect(file.name).toBe('کالاها.xlsx');
    const back = await readTableBytes(file.bytes, file.name);
    expect(back.rows[1]).toEqual(['007', 'شیر', '25000', '12.5', '1405/09/26']);
    expect(back.rows.at(-1)).toEqual(['جمع', '', '65000', '15.5', '']);
  });

  it('names the file after the list and today’s Jalali date', () => {
    expect(fileName('فروش/کالا', '2026-12-17')).toBe('فروش-کالا 1405-09-26');
  });
});
