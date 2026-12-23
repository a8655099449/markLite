#!/usr/bin/env node
/**
 * Pure-Node RGBA PNG, Windows BMP/PNG ICO & Apple ICNS generator for MarkLite desktop packaging.
 * Preserves pre-generated official Tauri icons in src-tauri/icons/ when present, and falls back
 * to spec-compliant uncompressed 32-bit BGRA DIB BMP + PNG ICO & Retina 1024px ICNS generation.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { ensureFileTypeIcons } from './file-type-icons.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ICONS_DIR = path.resolve(__dirname, '..', 'src-tauri', 'icons');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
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

function pngChunk(typeStr, dataBuf) {
  const typeBuf = Buffer.from(typeStr, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(dataBuf.length, 0);
  const crcInput = Buffer.concat([typeBuf, dataBuf]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, dataBuf, crcBuf]);
}

/**
 * Renders raw top-down RGBA pixels (size * size * 4) for the minimalist dark-ink "M" icon.
 */
export function renderMarkLiteRgba(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const radius = Math.round(size * 0.22);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const pxOffset = (y * size + x) * 4;

      const dx =
        x < radius
          ? radius - x
          : x >= size - radius
            ? x - (size - radius - 1)
            : 0;
      const dy =
        y < radius
          ? radius - y
          : y >= size - radius
            ? y - (size - radius - 1)
            : 0;
      const outside = dx * dx + dy * dy > radius * radius;

      if (outside) {
        continue;
      }

      const nx = x / size;
      const ny = y / size;
      const stroke = 0.095;

      const inVertRange = ny >= 0.27 && ny <= 0.73;
      const leftBar = inVertRange && nx >= 0.23 && nx <= 0.23 + stroke;
      const rightBar = inVertRange && nx >= 0.77 - stroke && nx <= 0.77;

      const leftDiag =
        inVertRange &&
        nx >= 0.23 &&
        nx <= 0.505 &&
        Math.abs(ny - (0.27 + ((nx - 0.26) / 0.24) * 0.28)) <= stroke * 0.68;
      const rightDiag =
        inVertRange &&
        nx >= 0.495 &&
        nx <= 0.77 &&
        Math.abs(ny - (0.27 + ((0.74 - nx) / 0.24) * 0.28)) <= stroke * 0.68;

      if (leftBar || rightBar || leftDiag || rightDiag) {
        // Warm paper white glyph (#FAF9F6)
        rgba[pxOffset] = 250;
        rgba[pxOffset + 1] = 249;
        rgba[pxOffset + 2] = 246;
        rgba[pxOffset + 3] = 255;
      } else {
        // Deep obsidian ink background (#18181B)
        rgba[pxOffset] = 24;
        rgba[pxOffset + 1] = 24;
        rgba[pxOffset + 2] = 27;
        rgba[pxOffset + 3] = 255;
      }
    }
  }

  return rgba;
}

export function encodeRectRgbaToPng(width, height, rgba) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowOffset = y * stride;
    raw[rowOffset] = 0;
    rgba.copy(raw, rowOffset + 1, y * width * 4, (y + 1) * width * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export function encodeRgbaToPng(size, rgba) {
  return encodeRectRgbaToPng(size, size, rgba);
}

/**
 * Renders a minimalist 660x400 macOS DMG installer background (Paper theme) with
 * target drop zones aligned to (180, 170) -> (480, 170) and a crisp drag arrow.
 */
export function renderMacDmgBackgroundPng() {
  const W = 660;
  const H = 400;
  const rgba = Buffer.alloc(W * H * 4);

  const blend = (x, y, r, g, b, a) => {
    if (x < 0 || x >= W || y < 0 || y >= H || a <= 0) return;
    const idx = (y * W + x) * 4;
    const alpha = Math.min(1, a);
    const inv = 1 - alpha;
    rgba[idx] = Math.round(r * alpha + rgba[idx] * inv);
    rgba[idx + 1] = Math.round(g * alpha + rgba[idx + 1] * inv);
    rgba[idx + 2] = Math.round(b * alpha + rgba[idx + 2] * inv);
    rgba[idx + 3] = 255;
  };

  const roundedRectSdf = (x, y, left, top, right, bottom, radius) => {
    const cx = Math.max(left + radius, Math.min(right - radius, x));
    const cy = Math.max(top + radius, Math.min(bottom - radius, y));
    return Math.hypot(x - cx, y - cy) - radius;
  };

  const segmentDist = (px, py, x1, y1, x2, y2) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  };

  // Base warm paper gradient
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const r = Math.round(247 - t * 6);
    const g = Math.round(245 - t * 7);
    const b = Math.round(240 - t * 8);
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }

  // Centered white paper card + border
  for (let y = 20; y < H - 20; y++) {
    for (let x = 20; x < W - 20; x++) {
      const sd = roundedRectSdf(x, y, 24, 24, W - 24, H - 24, 20);
      if (sd <= 0.8) {
        const fillCov = Math.max(0, Math.min(1, 0.5 - sd));
        blend(x, y, 255, 255, 255, fillCov * 0.92);
        const borderCov = Math.max(0, 1 - Math.abs(sd) / 1.1);
        blend(x, y, 223, 217, 204, borderCov);
      }
    }
  }

  // Two subtle drop-zone wells aligned with (180, 170) and (480, 170)
  for (const cx of [180, 480]) {
    const cy = 170;
    const rad = 64;
    const isDest = cx === 480;
    for (let y = cy - rad - 4; y <= cy + rad + 4; y++) {
      for (let x = cx - rad - 4; x <= cx + rad + 4; x++) {
        const d = Math.hypot(x - cx, y - cy) - rad;
        if (d <= 1) {
          const fillCov = Math.max(0, Math.min(1, 0.5 - d));
          blend(x, y, 247, 245, 240, fillCov * 0.85);
          const ringCov = Math.max(0, 1 - Math.abs(d) / 1.2);
          if (isDest) {
            const angle = Math.atan2(y - cy, x - cx);
            const dash = Math.sin(angle * 18) > -0.15 ? 1 : 0.25;
            blend(x, y, 180, 173, 160, ringCov * dash);
          } else {
            blend(x, y, 226, 221, 211, ringCov);
          }
        }
      }
    }
  }

  // Top minimalist MarkLite emblem centered at (330, 56)
  const logoSize = 28;
  const logoRgba = renderMarkLiteRgba(logoSize);
  const logoX0 = Math.round(W / 2 - logoSize / 2);
  const logoY0 = 42;
  for (let ly = 0; ly < logoSize; ly++) {
    for (let lx = 0; lx < logoSize; lx++) {
      const si = (ly * logoSize + lx) * 4;
      const a = logoRgba[si + 3] / 255;
      if (a > 0) {
        blend(logoX0 + lx, logoY0 + ly, logoRgba[si], logoRgba[si + 1], logoRgba[si + 2], a);
      }
    }
  }

  // Crisp drag arrow from (276, 170) to (384, 170)
  for (let y = 148; y <= 192; y++) {
    for (let x = 270; x <= 392; x++) {
      const shaftD = segmentDist(x, y, 278, 170, 382, 170);
      const topTipD = segmentDist(x, y, 368, 157, 383, 170);
      const botTipD = segmentDist(x, y, 368, 183, 383, 170);
      const d = Math.min(shaftD, topTipD, botTipD);
      const cov = Math.max(0, Math.min(1, 1.8 - d));
      if (cov > 0) {
        blend(x, y, 87, 83, 78, cov * 0.9);
      }
    }
  }

  // Subtle bottom guide pill slot (y: 300..352)
  for (let y = 298; y <= 354; y++) {
    for (let x = 140; x <= W - 140; x++) {
      const sd = roundedRectSdf(x, y, 148, 302, W - 148, 350, 14);
      if (sd <= 0.8) {
        const fillCov = Math.max(0, Math.min(1, 0.5 - sd));
        blend(x, y, 244, 241, 234, fillCov * 0.85);
        const borderCov = Math.max(0, 1 - Math.abs(sd) / 1.1);
        blend(x, y, 226, 221, 211, borderCov * 0.9);
      }
    }
  }

  return encodeRectRgbaToPng(W, H, rgba);
}

export function renderMarkLitePng(size) {
  return encodeRgbaToPng(size, renderMarkLiteRgba(size));
}

/**
 * Encodes top-down RGBA pixels into an uncompressed Windows ICO 32-bit BGRA DIB (BITMAPINFOHEADER + XOR + AND mask).
 * Required by Windows rc.exe (tauri-winres) and NSIS makensis for icon sizes < 256x256.
 */
function encodeRgbaToIcoBmpDib(size, rgba) {
  const headerSize = 40;
  const xorSize = size * size * 4;
  const andRowBytes = Math.ceil(size / 32) * 4;
  const andSize = andRowBytes * size;
  const dib = Buffer.alloc(headerSize + xorSize + andSize);

  dib.writeUInt32LE(headerSize, 0);
  dib.writeInt32LE(size, 4);
  dib.writeInt32LE(size * 2, 8); // combined XOR + AND height
  dib.writeUInt16LE(1, 12); // planes
  dib.writeUInt16LE(32, 14); // 32 bpp BGRA
  dib.writeUInt32LE(0, 16); // BI_RGB uncompressed
  dib.writeUInt32LE(xorSize + andSize, 20);

  // Bottom-up BGRA XOR bitmap + 1-bit AND transparency mask
  const andOffsetBase = headerSize + xorSize;
  for (let y = 0; y < size; y++) {
    const srcY = size - 1 - y;
    for (let x = 0; x < size; x++) {
      const srcIdx = (srcY * size + x) * 4;
      const dstIdx = headerSize + (y * size + x) * 4;
      const r = rgba[srcIdx];
      const g = rgba[srcIdx + 1];
      const b = rgba[srcIdx + 2];
      const a = rgba[srcIdx + 3];
      dib[dstIdx] = b;
      dib[dstIdx + 1] = g;
      dib[dstIdx + 2] = r;
      dib[dstIdx + 3] = a;

      if (a === 0) {
        const byteIdx = andOffsetBase + y * andRowBytes + (x >> 3);
        dib[byteIdx] |= 0x80 >> (x & 7);
      }
    }
  }

  return dib;
}

/**
 * Builds a Windows rc.exe & NSIS compatible .ico file:
 * 16x16, 32x32, 48x48 as uncompressed 32-bit BGRA BMP DIBs + 256x256 as PNG.
 */
export function buildStandardWindowsIco() {
  const entries = [
    { size: 16, payload: encodeRgbaToIcoBmpDib(16, renderMarkLiteRgba(16)) },
    { size: 32, payload: encodeRgbaToIcoBmpDib(32, renderMarkLiteRgba(32)) },
    { size: 48, payload: encodeRgbaToIcoBmpDib(48, renderMarkLiteRgba(48)) },
    { size: 256, payload: renderMarkLitePng(256) },
  ];

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICO
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let dataOffset = 6 + entries.length * 16;

  for (const { size, payload } of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = size >= 256 ? 0 : size;
    dir[1] = size >= 256 ? 0 : size;
    dir[2] = 0;
    dir[3] = 0;
    dir.writeUInt16LE(1, 4);
    dir.writeUInt16LE(32, 6);
    dir.writeUInt32LE(payload.length, 8);
    dir.writeUInt32LE(dataOffset, 12);
    dirEntries.push(dir);
    dataOffset += payload.length;
  }

  return Buffer.concat([
    header,
    ...dirEntries,
    ...entries.map((e) => e.payload),
  ]);
}

/**
 * Wraps PNG buffers into an Apple .icns file including Retina 1024x1024 (ic10).
 */
export function buildIcnsFromPngs(chunks) {
  const encodedChunks = chunks.map(({ type, png }) => {
    const chunkHeader = Buffer.alloc(8);
    chunkHeader.write(type, 0, 4, 'ascii');
    chunkHeader.writeUInt32BE(8 + png.length, 4);
    return Buffer.concat([chunkHeader, png]);
  });

  const bodyLen = encodedChunks.reduce((acc, b) => acc + b.length, 0);
  const fileHeader = Buffer.alloc(8);
  fileHeader.write('icns', 0, 4, 'ascii');
  fileHeader.writeUInt32BE(8 + bodyLen, 4);

  return Buffer.concat([fileHeader, ...encodedChunks]);
}

function hasCompleteDesktopIcons() {
  const required = [
    { name: '32x32.png', minBytes: 150 },
    { name: '128x128.png', minBytes: 400 },
    { name: '128x128@2x.png', minBytes: 800 },
    { name: 'icon.png', minBytes: 1500 },
    { name: 'icon.ico', minBytes: 8000 },
    { name: 'icon.icns', minBytes: 15000 },
    { name: 'dmg-background.png', minBytes: 3000 },
  ];
  return required.every(({ name, minBytes }) => {
    const full = path.join(ICONS_DIR, name);
    return fs.existsSync(full) && fs.statSync(full).size >= minBytes;
  });
}

export function ensureDesktopIcons({ force = false } = {}) {
  ensureFileTypeIcons({ force });
  if (!force && hasCompleteDesktopIcons()) {
    return;
  }

  fs.mkdirSync(ICONS_DIR, { recursive: true });
  const png32 = renderMarkLitePng(32);
  const png128 = renderMarkLitePng(128);
  const png256 = renderMarkLitePng(256);
  const png512 = renderMarkLitePng(512);
  const png1024 = renderMarkLitePng(1024);

  fs.writeFileSync(path.join(ICONS_DIR, '32x32.png'), png32);
  fs.writeFileSync(path.join(ICONS_DIR, '128x128.png'), png128);
  fs.writeFileSync(path.join(ICONS_DIR, '128x128@2x.png'), png256);
  fs.writeFileSync(path.join(ICONS_DIR, 'icon.png'), png1024);
  fs.writeFileSync(path.join(ICONS_DIR, 'icon.ico'), buildStandardWindowsIco());
  fs.writeFileSync(path.join(ICONS_DIR, 'dmg-background.png'), renderMacDmgBackgroundPng());

  const icns = buildIcnsFromPngs([
    { type: 'ic07', png: png128 },
    { type: 'ic08', png: png256 },
    { type: 'ic09', png: png512 },
    { type: 'ic10', png: png1024 },
  ]);
  fs.writeFileSync(path.join(ICONS_DIR, 'icon.icns'), icns);
}

if (process.argv[1] === __filename) {
  const force = process.argv.includes('--force');
  ensureDesktopIcons({ force });
  console.log('[ICONS] 桌面端图标校验就绪 (src-tauri/icons/)');
}
