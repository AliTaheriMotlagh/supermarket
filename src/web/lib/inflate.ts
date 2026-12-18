// Raw DEFLATE decoding (RFC 1951) in plain code, for webviews without DecompressionStream('deflate-raw'):
// the macOS webview before Safari 16.4 has none, so an Excel file could not be opened there. Small and
// unhurried; the browser's own decoder is used wherever it exists (zip.ts).

const LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195,
  227, 258,
];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097,
  6145, 8193, 12289, 16385, 24577,
];
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
];
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

type Tree = { counts: Uint16Array; symbols: Uint16Array };

function tree(lengths: ArrayLike<number>, n: number): Tree {
  const counts = new Uint16Array(16);
  const symbols = new Uint16Array(n);
  for (let i = 0; i < n; i++) counts[lengths[i]!]!++;
  counts[0] = 0;
  const offsets = new Uint16Array(16);
  for (let i = 1; i < 16; i++) offsets[i] = offsets[i - 1]! + counts[i - 1]!;
  for (let i = 0; i < n; i++) if (lengths[i]) symbols[offsets[lengths[i]!]!++] = i;
  return { counts, symbols };
}

const FIXED_LIT = (() => {
  const l = new Uint8Array(288);
  l.fill(8, 0, 144);
  l.fill(9, 144, 256);
  l.fill(7, 256, 280);
  l.fill(8, 280, 288);
  return tree(l, 288);
})();
const FIXED_DIST = tree(new Uint8Array(30).fill(5), 30);

export function inflateRaw(input: Uint8Array): Uint8Array {
  let pos = 0;
  let bitBuf = 0;
  let bitCount = 0;
  let out = new Uint8Array(Math.max(1024, input.length * 4));
  let size = 0;

  const fail = (): never => {
    throw new Error('فایل اکسل خراب است یا کامل ذخیره نشده');
  };
  const bits = (n: number): number => {
    while (bitCount < n) {
      if (pos >= input.length) fail();
      bitBuf |= input[pos++]! << bitCount;
      bitCount += 8;
    }
    const v = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n;
    bitCount -= n;
    return v;
  };
  const decode = (t: Tree): number => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len < 16; len++) {
      code |= bits(1);
      const count = t.counts[len]!;
      if (code - first < count) return t.symbols[index + code - first]!;
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    return fail();
  };
  const ensure = (more: number) => {
    if (size + more <= out.length) return;
    let cap = out.length * 2;
    while (cap < size + more) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(out.subarray(0, size));
    out = next;
  };

  let last = 0;
  while (!last) {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      bitBuf = 0;
      bitCount = 0;
      if (pos + 4 > input.length) fail();
      const len = input[pos]! | (input[pos + 1]! << 8);
      pos += 4;
      if (pos + len > input.length) fail();
      ensure(len);
      out.set(input.subarray(pos, pos + len), size);
      size += len;
      pos += len;
      continue;
    }
    let lit = FIXED_LIT;
    let dist = FIXED_DIST;
    if (type === 2) {
      const hlit = bits(5) + 257;
      const hdist = bits(5) + 1;
      const hclen = bits(4) + 4;
      const lengths = new Uint8Array(19);
      for (let i = 0; i < hclen; i++) lengths[CODE_LENGTH_ORDER[i]!] = bits(3);
      const lenTree = tree(lengths, 19);
      const all = new Uint8Array(hlit + hdist);
      for (let i = 0; i < hlit + hdist; ) {
        const sym = decode(lenTree);
        if (sym < 16) all[i++] = sym;
        else {
          let repeat = 0;
          let value = 0;
          if (sym === 16) {
            if (i === 0) fail();
            value = all[i - 1]!;
            repeat = 3 + bits(2);
          } else if (sym === 17) repeat = 3 + bits(3);
          else repeat = 11 + bits(7);
          if (i + repeat > all.length) fail();
          all.fill(value, i, i + repeat);
          i += repeat;
        }
      }
      lit = tree(all.subarray(0, hlit), hlit);
      dist = tree(all.subarray(hlit), hdist);
    } else if (type !== 1) fail();
    for (;;) {
      const sym = decode(lit);
      if (sym < 256) {
        ensure(1);
        out[size++] = sym;
      } else if (sym === 256) break;
      else {
        const li = sym - 257;
        if (li >= 29) fail();
        const len = LENGTH_BASE[li]! + bits(LENGTH_EXTRA[li]!);
        const di = decode(dist);
        if (di >= 30) fail();
        const back = DIST_BASE[di]! + bits(DIST_EXTRA[di]!);
        if (back > size) fail();
        ensure(len);
        for (let k = 0; k < len; k++, size++) out[size] = out[size - back]!;
      }
    }
  }
  return out.slice(0, size);
}
