import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const ICON_SIZES = [16, 32, 48, 64, 256];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(rgba, width, height) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function encodeBmpDib(rgba, size) {
  const header = Buffer.alloc(40);
  const andStride = Math.ceil(size / 32) * 4;
  const xorSize = size * size * 4;
  const andSize = size * andStride;

  header.writeInt32LE(40, 0); // biSize
  header.writeInt32LE(size, 4); // biWidth
  header.writeInt32LE(size * 2, 8); // biHeight (XOR + AND)
  header.writeInt16LE(1, 12); // biPlanes
  header.writeInt16LE(32, 14); // biBitCount
  header.writeInt32LE(0, 16); // biCompression = BI_RGB
  header.writeInt32LE(xorSize + andSize, 20); // biSizeImage

  const xorBuf = Buffer.alloc(xorSize);
  for (let y = 0; y < size; y++) {
    const srcY = size - 1 - y; // bottom-up
    for (let x = 0; x < size; x++) {
      const s = (srcY * size + x) * 4;
      const d = (y * size + x) * 4;
      xorBuf[d] = rgba[s + 2];     // B
      xorBuf[d + 1] = rgba[s + 1]; // G
      xorBuf[d + 2] = rgba[s];     // R
      xorBuf[d + 3] = rgba[s + 3]; // A
    }
  }

  const andBuf = Buffer.alloc(andSize); // all zeros -> 32-bit alpha controls transparency
  return Buffer.concat([header, xorBuf, andBuf]);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy;
  const t = lenSq > 0 ? clamp01((wx * vx + wy * vy) / lenSq) : 0;
  const cx = ax + vx * t;
  const cy = ay + vy * t;
  return Math.hypot(px - cx, py - cy);
}

function roundedBoxSdf(nx, ny, halfSize, radius) {
  const dx = Math.abs(nx) - (halfSize - radius);
  const dy = Math.abs(ny) - (halfSize - radius);
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - radius;
}

function sampleEmblemPixel(u, v) {
  // Normalized coords in [-1, 1]
  const nx = u * 2 - 1;
  const ny = v * 2 - 1;

  const boxD = roundedBoxSdf(nx, ny, 0.90, 0.28);
  if (boxD > 0.025) return [0, 0, 0, 0];

  const outerAlpha = clamp01((0.025 - boxD) / 0.05);

  // Navy background gradient (#0b101b -> #1b2847) with subtle top-center sheen
  const radial = clamp01(1 - Math.hypot(nx, ny + 0.15) * 0.65);
  let r = mix(11, 25, v) + radial * 14;
  let g = mix(16, 39, v) + radial * 18;
  let b = mix(27, 70, v) + radial * 26;

  // Golden border ring (#f59e0b -> #fbbf24)
  const borderMask = clamp01((0.045 - Math.abs(boxD + 0.065)) / 0.032);
  if (borderMask > 0) {
    const gr = mix(251, 217, v);
    const gg = mix(191, 119, v);
    const gb = mix(36, 6, v);
    r = mix(r, gr, borderMask);
    g = mix(g, gg, borderMask);
    b = mix(b, gb, borderMask);
  }

  // Subtle inner diamond aura
  const diamondD = Math.abs(nx) + Math.abs(ny) - 0.66;
  if (diamondD < 0.03 && diamondD > -0.05) {
    const aura = clamp01(1 - Math.abs(diamondD + 0.01) / 0.04) * 0.45;
    r = mix(r, 245, aura);
    g = mix(g, 158, aura);
    b = mix(b, 11, aura);
  }

  // Bold geometric "VL" monogram in gold/white-gold
  const stroke = 0.092;
  const dV1 = distToSegment(nx, ny, -0.46, -0.34, -0.22, 0.34);
  const dV2 = distToSegment(nx, ny, -0.22, 0.34, 0.02, -0.34);
  const dL1 = distToSegment(nx, ny, 0.16, -0.34, 0.16, 0.34);
  const dL2 = distToSegment(nx, ny, 0.16, 0.34, 0.48, 0.34);

  const glyphD = Math.min(dV1, dV2, dL1, dL2);
  const glyphMask = clamp01((stroke - glyphD) / 0.035);
  if (glyphMask > 0) {
    const lr = mix(254, 245, v);
    const lg = mix(240, 158, v);
    const lb = mix(138, 11, v);
    r = mix(r, lr, glyphMask);
    g = mix(g, lg, glyphMask);
    b = mix(b, lb, glyphMask);
  }

  // Small emerald status dot at top-right inside badge (represents 24/7 online)
  const dotD = Math.hypot(nx - 0.56, ny + 0.56) - 0.095;
  const dotMask = clamp01((0.02 - dotD) / 0.04);
  if (dotMask > 0) {
    r = mix(r, 16, dotMask);
    g = mix(g, 185, dotMask);
    b = mix(b, 129, dotMask);
  }

  return [
    Math.round(Math.min(255, Math.max(0, r))),
    Math.round(Math.min(255, Math.max(0, g))),
    Math.round(Math.min(255, Math.max(0, b))),
    Math.round(outerAlpha * 255)
  ];
}

function renderRgba(size) {
  const buf = Buffer.alloc(size * size * 4);
  const subSamples = size <= 48 ? 3 : 2;
  const inv = 1 / (subSamples * subSamples);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      for (let sy = 0; sy < subSamples; sy++) {
        for (let sx = 0; sx < subSamples; sx++) {
          const u = (x + (sx + 0.5) / subSamples) / size;
          const v = (y + (sy + 0.5) / subSamples) / size;
          const [pr, pg, pb, pa] = sampleEmblemPixel(u, v);
          sr += pr * pa;
          sg += pg * pa;
          sb += pb * pa;
          sa += pa;
        }
      }
      const outA = Math.round(sa * inv);
      const idx = (y * size + x) * 4;
      if (sa > 0) {
        buf[idx] = Math.round(sr / sa);
        buf[idx + 1] = Math.round(sg / sa);
        buf[idx + 2] = Math.round(sb / sa);
        buf[idx + 3] = outA;
      } else {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 0;
      }
    }
  }
  return buf;
}

export function generateAppIcon(outputPath) {
  const entries = ICON_SIZES.map((size) => {
    const rgba = renderRgba(size);
    const payload = size === 256 ? encodePng(rgba, size, size) : encodeBmpDib(rgba, size);
    return { size, payload };
  });

  const dirHeader = Buffer.alloc(6);
  dirHeader.writeUInt16LE(0, 0); // reserved
  dirHeader.writeUInt16LE(1, 2); // type = ICO
  dirHeader.writeUInt16LE(entries.length, 4);

  const entryTable = Buffer.alloc(entries.length * 16);
  let offset = 6 + entryTable.length;

  entries.forEach((entry, idx) => {
    const pos = idx * 16;
    entryTable[pos] = entry.size >= 256 ? 0 : entry.size;
    entryTable[pos + 1] = entry.size >= 256 ? 0 : entry.size;
    entryTable[pos + 2] = 0; // colorCount
    entryTable[pos + 3] = 0; // reserved
    entryTable.writeUInt16LE(1, pos + 4); // planes
    entryTable.writeUInt16LE(32, pos + 6); // bitCount
    entryTable.writeUInt32LE(entry.payload.length, pos + 8);
    entryTable.writeUInt32LE(offset, pos + 12);
    offset += entry.payload.length;
  });

  const icoBuffer = Buffer.concat([dirHeader, entryTable, ...entries.map((e) => e.payload)]);
  const absOut = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  fs.writeFileSync(absOut, icoBuffer);
  return absOut;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const target = process.argv[2] || path.resolve('build/assets/app.ico');
  const out = generateAppIcon(target);
  console.log(`Generated icon: ${out}`);
}
