import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { inflateRaw } from './inflate.ts';

describe('the plain decoder older webviews use for Excel files', () => {
  it('reads what fixed, dynamic and stored blocks hold, byte for byte', () => {
    const xml = new TextEncoder().encode(
      `<sheetData>${Array.from({ length: 800 }, (_, i) => `<row r="${i}"><c t="s"><v>${i * 7}</v></c></row>`).join('')}</sheetData>`,
    );
    for (const level of [0, 1, 6, 9]) expect(inflateRaw(deflateRawSync(xml, { level }))).toEqual(xml);
    const tiny = new TextEncoder().encode('نان');
    expect(inflateRaw(deflateRawSync(tiny))).toEqual(tiny);
    expect(inflateRaw(deflateRawSync(new Uint8Array(0)))).toEqual(new Uint8Array(0));
  });

  it('refuses a cut-off file in Persian rather than giving half of it', () => {
    const data = deflateRawSync(new TextEncoder().encode('x'.repeat(5000) + Math.random()));
    expect(() => inflateRaw(data.subarray(0, data.length - 3))).toThrow('فایل اکسل');
  });
});
