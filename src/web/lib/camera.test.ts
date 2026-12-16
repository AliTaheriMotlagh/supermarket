// The camera's decoder, for real: the WebAssembly reader the phones use, reading bars drawn the way
// the store's labels draw them.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import { gtinCheckDigit, internalEan13 } from '#barcode/index.ts';
import { barcodeModules } from '#barcode/svg.ts';
import { decodeImage } from './camera.ts';

// Node has no fetch for local files: hand the reader its WebAssembly directly.
vi.mock('zxing-wasm/reader', async (original) => {
  const real = await original<typeof import('zxing-wasm/reader')>();
  const path = createRequire(import.meta.url).resolve('zxing-wasm/reader/zxing_reader.wasm');
  const wasmBinary = readFileSync(path).buffer;
  return {
    ...real,
    prepareZXingModule: () => real.prepareZXingModule({ overrides: { wasmBinary } as never }),
  };
});
vi.mock('zxing-wasm/reader/zxing_reader.wasm?url', () => ({ default: 'unused' }));

/** A grey photo of a label: dark bars on a slightly off-white card, a little noise, some blur. */
function photo(code: string, { scale = 3, noise = 30 } = {}): ImageData {
  const { modules } = barcodeModules(code);
  const quiet = 14;
  const width = (modules.length + quiet * 2) * scale;
  const height = 90;
  const data = new Uint8ClampedArray(width * height * 4);
  let seed = 7;
  const random = () => {
    seed = (seed * 16_807) % 2_147_483_647;
    return (seed / 2_147_483_647 - 0.5) * noise;
  };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const m = Math.floor(x / scale) - quiet;
      const bar = y > 8 && y < height - 8 && modules[m] === '1';
      const v = (bar ? 40 : 225) + random();
      const i = (y * width + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  return { data, width, height, colorSpace: 'srgb' } as ImageData;
}

describe('reading barcodes from the camera', () => {
  it('reads a product EAN-13 and the store’s own Code 128 labels', async () => {
    const body = '626012345678';
    const ean = body + gtinCheckDigit(body);
    expect(await decodeImage(photo(ean))).toBe(ean);
    const internal = internalEan13('20', 4321);
    expect(await decodeImage(photo(internal))).toBe(internal);
    expect(await decodeImage(photo('P-1024'))).toBe('P-1024');
  });

  it('reads small, noisy bars', async () => {
    const body = '626098765432';
    const ean = body + gtinCheckDigit(body);
    expect(await decodeImage(photo(ean, { scale: 2, noise: 60 }))).toBe(ean);
  });

  it('a picture without a barcode is null, not a guess', async () => {
    const blank = photo('X', { noise: 0 });
    blank.data.fill(200);
    expect(await decodeImage(blank)).toBeNull();
  });
});
