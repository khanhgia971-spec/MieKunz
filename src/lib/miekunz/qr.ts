/**
 * Minimal QR Code generator (byte mode, versions 1–10, ECC M).
 * Produces a boolean matrix that can be rendered as SVG.
 * Adapted from the public-domain qrcode-generator algorithm.
 */

const GF_EXP = new Uint8Array(256);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  GF_EXP[255] = GF_EXP[0];
})();

function gfMul(a: number, b: number): number {
  if (!a || !b) return 0;
  return GF_EXP[(GF_LOG[a]! + GF_LOG[b]!) % 255]!;
}

function rsGenerator(ecCount: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < ecCount; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= gfMul(poly[j]!, GF_EXP[i]!);
      next[j + 1] ^= poly[j]!;
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGenerator(ecCount);
  const res = new Uint8Array(data.length + ecCount);
  res.set(data);
  for (let i = 0; i < data.length; i += 1) {
    const coef = res[i]!;
    if (!coef) continue;
    for (let j = 0; j < gen.length; j += 1) res[i + j]! ^= gfMul(gen[j]!, coef);
  }
  return res.slice(data.length);
}

const VERSIONS: { ver: number; size: number; data: number; ec: number; blocks: number }[] = [
  { ver: 1, size: 21, data: 16, ec: 10, blocks: 1 },
  { ver: 2, size: 25, data: 28, ec: 16, blocks: 1 },
  { ver: 3, size: 29, data: 44, ec: 26, blocks: 1 },
  { ver: 4, size: 33, data: 64, ec: 18, blocks: 2 },
  { ver: 5, size: 37, data: 86, ec: 24, blocks: 2 },
  { ver: 6, size: 41, data: 108, ec: 16, blocks: 4 },
  { ver: 7, size: 45, data: 124, ec: 18, blocks: 4 },
  { ver: 8, size: 49, data: 154, ec: 22, blocks: 4 },
  { ver: 9, size: 53, data: 182, ec: 22, blocks: 5 },
  { ver: 10, size: 57, data: 216, ec: 26, blocks: 5 },
];

function bitsToBytes(bits: number[]): Uint8Array {
  const out = new Uint8Array(Math.ceil(bits.length / 8));
  for (let i = 0; i < bits.length; i += 1) {
    if (bits[i]) out[i >> 3]! |= 1 << (7 - (i & 7));
  }
  return out;
}

function placeFinder(mod: boolean[][], x: number, y: number) {
  for (let dy = -1; dy <= 7; dy += 1) {
    for (let dx = -1; dx <= 7; dx += 1) {
      const xx = x + dx;
      const yy = y + dy;
      if (yy < 0 || xx < 0 || yy >= mod.length || xx >= mod.length) continue;
      const in7 = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
      const ring = dx === 0 || dx === 6 || dy === 0 || dy === 6;
      const core = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
      mod[yy]![xx] = in7 && (ring || core);
    }
  }
}

export function qrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const needed = bytes.length + 3;
  const spec = VERSIONS.find((v) => v.data >= needed) ?? VERSIONS[VERSIONS.length - 1]!;
  const bits: number[] = [];
  const push = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, spec.ver < 10 ? 8 : 16);
  for (const b of bytes) push(b, 8);
  push(0, 4);
  while (bits.length % 8) bits.push(0);
  const data = bitsToBytes(bits);
  const padded = new Uint8Array(spec.data);
  padded.set(data.slice(0, spec.data));
  const padBytes = [0xec, 0x11];
  for (let i = data.length, k = 0; i < spec.data; i += 1, k += 1) padded[i] = padBytes[k & 1]!;

  const blockDataLen = Math.floor(spec.data / spec.blocks);
  const longBlocks = spec.data % spec.blocks;
  const blocks: { data: Uint8Array; ec: Uint8Array }[] = [];
  let offset = 0;
  for (let i = 0; i < spec.blocks; i += 1) {
    const len = blockDataLen + (i >= spec.blocks - longBlocks ? 1 : 0);
    const d = padded.slice(offset, offset + len);
    offset += len;
    blocks.push({ data: d, ec: rsEncode(d, spec.ec) });
  }
  const interleaved: number[] = [];
  const maxD = Math.max(...blocks.map((b) => b.data.length));
  for (let i = 0; i < maxD; i += 1)
    for (const b of blocks) if (i < b.data.length) interleaved.push(b.data[i]!);
  for (let i = 0; i < spec.ec; i += 1) for (const b of blocks) interleaved.push(b.ec[i]!);

  const size = spec.size;
  const mod: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const setRes = (x: number, y: number, v: boolean) => {
    mod[y]![x] = v;
    reserved[y]![x] = true;
  };

  placeFinder(mod, 0, 0);
  placeFinder(mod, size - 7, 0);
  placeFinder(mod, 0, size - 7);
  for (let y = 0; y < size; y += 1)
    for (let x = 0; x < size; x += 1)
      if (mod[y]![x] || (x < 8 && y < 8) || (x >= size - 8 && y < 8) || (x < 8 && y >= size - 8))
        reserved[y]![x] = true;

  for (let i = 0; i < 8; i += 1) {
    setRes(8, i, false);
    setRes(i, 8, false);
    setRes(8, size - 1 - i, false);
    setRes(size - 1 - i, 8, false);
  }
  setRes(8, 8, false);
  for (let i = 8; i < size - 8; i += 1) {
    setRes(i, 6, i % 2 === 0);
    setRes(6, i, i % 2 === 0);
  }

  let bit = 0;
  let dir = -1;
  let x = size - 1;
  const totalBits = interleaved.length * 8;
  while (x > 0) {
    if (x === 6) x -= 1;
    for (let i = 0; i < size; i += 1) {
      const y = dir < 0 ? size - 1 - i : i;
      for (let dx = 0; dx < 2; dx += 1) {
        const xx = x - dx;
        if (reserved[y]![xx]) continue;
        const b = bit < totalBits ? (interleaved[bit >> 3]! >>> (7 - (bit & 7))) & 1 : 0;
        const mask = (y + xx) % 2 === 0;
        mod[y]![xx] = (b === 1) !== mask;
        bit += 1;
      }
    }
    dir *= -1;
    x -= 2;
  }

  // format info for mask 0, ECC M (0b101010000010010 after BCH is commonly used)
  const format = 0b101010000010010;
  const coords: [number, number][] = [];
  for (let i = 0; i < 6; i += 1) coords.push([8, i]);
  coords.push([8, 7], [8, 8], [7, 8]);
  for (let i = 5; i >= 0; i -= 1) coords.push([i, 8]);
  for (let i = 0; i < 15; i += 1) {
    const v = ((format >> i) & 1) === 1;
    const [cx, cy] = coords[i]!;
    mod[cy]![cx] = v;
    reserved[cy]![cx] = true;
  }
  for (let i = 0; i < 8; i += 1) mod[8]![size - 1 - i] = ((format >> i) & 1) === 1;
  for (let i = 0; i < 7; i += 1) mod[size - 7 + i]![8] = ((format >> (14 - i)) & 1) === 1;
  mod[size - 8]![8] = true;
  return mod;
}

export function qrSvg(text: string, sizePx = 192): string {
  const m = qrMatrix(text);
  const n = m.length;
  const quiet = 2;
  const dim = n + quiet * 2;
  const cell = sizePx / dim;
  let path = "";
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      if (m[y]![x]) {
        path += `M${(x + quiet) * cell},${(y + quiet) * cell}h${cell}v${cell}h${-cell}z`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sizePx} ${sizePx}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#f7f8fb"/><path d="${path}" fill="#07080c"/></svg>`;
}
