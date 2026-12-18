// Zip archives in the browser, for Excel files (an .xlsx is a zip of XML files). Writing deflates with
// the browser's CompressionStream; reading inflates with DecompressionStream. No library. Webviews
// without the raw-deflate streams (macOS before Safari 16.4) write the files uncompressed, which every
// program reads, and read with the plain decoder in inflate.ts.
import { inflateRaw } from './inflate.ts';

/** A zip of the given files, each deflated when that makes it smaller. */
export async function zip(files: [name: string, data: Uint8Array][]): Promise<Uint8Array> {
  return pack(await Promise.all(files.map(([name, data]) => entry(name, data))));
}

/** The files of a zip that `want` asks for, by name. */
export async function unzip(
  bytes: Uint8Array,
  want: (name: string) => boolean,
): Promise<Map<string, Uint8Array>> {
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
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) break;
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

export const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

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
  try {
    const stream = new Response(raw as BodyInit).body!.pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    // An older webview knows CompressionStream but not 'deflate-raw': the file is stored as it is.
    return null;
  }
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'undefined') {
    let stream: ReadableStream<Uint8Array> | null = null;
    try {
      stream = new Response(data as BodyInit).body!.pipeThrough(new DecompressionStream('deflate-raw'));
    } catch {
      // 'deflate-raw' unknown to this webview: decoded below.
    }
    if (stream) return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return inflateRaw(data);
}

function pack(entries: Entry[]): Uint8Array {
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
