// Generates build/icon.png (512) + build/icon.ico (16/32/64/128/256) with no deps.
// Design: warm orange rounded tile + white waveform bars (matches the app palette).
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const MASTER = 512;
const SS = 4;                 // supersample factor
const S = MASTER * SS;
const OUT_DIR = resolve(process.cwd(), 'build');

// ---------- geometry helpers ----------
const insideRoundRect = (x, y, x0, y0, x1, y1, r) => {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
};

const lerp = (a, b, t) => a + (b - a) * t;

// bars: [xCenter, halfHeight] in 512-space
const BARS = [
  [144, 44],
  [200, 72],
  [256, 96],
  [312, 68],
  [368, 40],
];
const BAR_W = 34;
const BAR_R = BAR_W / 2;

// ---------- render at supersample ----------
const px = new Uint8Array(S * S * 4);

const tileX0 = 8 * SS;
const tileY0 = 8 * SS;
const tileX1 = 504 * SS;
const tileY1 = 504 * SS;
const tileR = 112 * SS;

const c0 = [0xff, 0xa6, 0x5c]; // top-left
const c1 = [0xf0, 0x53, 0x00]; // bottom-right

for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    const inTile = insideRoundRect(x, y, tileX0, tileY0, tileX1, tileY1, tileR);
    if (!inTile) continue;

    // diagonal gradient + soft top-left sheen
    const t = (x / S) * 0.45 + (y / S) * 0.55;
    let r = lerp(c0[0], c1[0], t);
    let g = lerp(c0[1], c1[1], t);
    let b = lerp(c0[2], c1[2], t);

    const sheenX = x / S;
    const sheenY = y / S;
    const sheen = Math.max(0, 1 - ((sheenX - 0.28) ** 2 + (sheenY - 0.18) ** 2) * 3.4) * 26;
    r += sheen;
    g += sheen;
    b += sheen;

    // waveform bars
    let inBar = false;
    for (const [bx, hh] of BARS) {
      const cx = bx * SS * 1.0;
      const h = hh * SS * 1.0;
      const cy = 256 * SS;
      const w = (BAR_W * SS) / 2;
      if (insideRoundRect(x, y, cx - w, cy - h, cx + w, cy + h, BAR_R * SS)) { inBar = true; break; }
    }
    if (inBar) {
      r = lerp(r, 255, 0.94);
      g = lerp(g, 255, 0.94);
      b = lerp(b, 252, 0.94);
    }

    px[i] = Math.min(255, r | 0);
    px[i + 1] = Math.min(255, g | 0);
    px[i + 2] = Math.min(255, b | 0);
    px[i + 3] = 255;
  }
}

// ---------- box downsample ----------
function downsample(src, srcSize, dstSize) {
  const f = srcSize / dstSize;
  const out = new Uint8Array(dstSize * dstSize * 4);
  for (let y = 0; y < dstSize; y++) {
    for (let x = 0; x < dstSize; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let dy = 0; dy < f; dy++) {
        for (let dx = 0; dx < f; dx++) {
          const i = (((y * f + dy) | 0) * srcSize + ((x * f + dx) | 0)) * 4;
          const al = src[i + 3] / 255;
          r += src[i] * al;
          g += src[i + 1] * al;
          b += src[i + 2] * al;
          a += al;
        }
      }
      const n = f * f;
      const o = (y * dstSize + x) * 4;
      const aAvg = a / n;
      if (aAvg > 0) {
        out[o] = Math.round(r / a);
        out[o + 1] = Math.round(g / a);
        out[o + 2] = Math.round(b / a);
      }
      out[o + 3] = Math.round(aAvg * 255);
    }
  }
  return out;
}

// ---------- PNG encoder ----------
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
function encodePng(rgba, size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const off = y * (size * 4 + 1);
    raw[off] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * size * 4, size * 4).copy(raw, off + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- ICO with PNG payloads ----------
function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + images.length * 16;
  const dirs = [];
  for (const { size, data } of images) {
    const d = Buffer.alloc(16);
    d[0] = size >= 256 ? 0 : size;
    d[1] = size >= 256 ? 0 : size;
    d[2] = 0;
    d[3] = 0;
    d.writeUInt16LE(1, 4);
    d.writeUInt16LE(32, 6);
    d.writeUInt32LE(data.length, 8);
    d.writeUInt32LE(offset, 12);
    dirs.push(d);
    offset += data.length;
  }
  return Buffer.concat([header, ...dirs, ...images.map((i) => i.data)]);
}

// ---------- emit ----------
mkdirSync(OUT_DIR, { recursive: true });

const master512 = downsample(px, S, MASTER);
writeFileSync(resolve(OUT_DIR, 'icon.png'), encodePng(master512, MASTER));

const sizes = [256, 128, 64, 32, 16];
const images = sizes.map((size) => ({
  size,
  data: encodePng(size === MASTER ? master512 : downsample(master512, MASTER, size), size),
}));
writeFileSync(resolve(OUT_DIR, 'icon.ico'), buildIco(images));

// also keep a 1024 master for marketing / future use
const big = downsample(px, S, 1024);
mkdirSync(dirname(resolve(OUT_DIR, 'icon@1024.png')), { recursive: true });
writeFileSync(resolve(OUT_DIR, 'icon@1024.png'), encodePng(big, 1024));

console.log('icon: build/icon.png (512), build/icon.ico (' + sizes.join('/') + '), build/icon@1024.png');
