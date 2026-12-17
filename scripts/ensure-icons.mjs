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

export function encodeRgbaToPng(size, rgba) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    const rowOffset = y * stride;
    raw[rowOffset] = 0;
    rgba.copy(raw, rowOffset + 1, y * size * 4, (y + 1) * size * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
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
  ];
  return required.every(({ name, minBytes }) => {
    const full = path.join(ICONS_DIR, name);
    return fs.existsSync(full) && fs.statSync(full).size >= minBytes;
  });
}

export function ensureDesktopIcons({ force = false } = {}) {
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
