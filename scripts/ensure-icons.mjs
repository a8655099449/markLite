#!/usr/bin/env node
/**
 * Pure-Node RGBA PNG & Windows ICO generator for MarkLite desktop packaging.
 * Ensures src-tauri/icons/ always contains valid minimalist icons without external native deps.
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
 * Renders a clean minimalist dark-ink rounded square icon with a crisp white "M" glyph.
 */
export function renderMarkLitePng(size) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  const radius = Math.round(size * 0.22);

  for (let y = 0; y < size; y++) {
    const rowOffset = y * stride;
    raw[rowOffset] = 0; // filter type 0

    for (let x = 0; x < size; x++) {
      const pxOffset = rowOffset + 1 + x * 4;

      // Rounded rectangle mask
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
        raw[pxOffset] = 0;
        raw[pxOffset + 1] = 0;
        raw[pxOffset + 2] = 0;
        raw[pxOffset + 3] = 0;
        continue;
      }

      // Normalized coordinates [0, 1] for minimalist "M" mark
      const nx = x / size;
      const ny = y / size;
      const stroke = 0.095;

      const inVertRange = ny >= 0.27 && ny <= 0.73;
      const leftBar = inVertRange && nx >= 0.23 && nx <= 0.23 + stroke;
      const rightBar = inVertRange && nx >= 0.77 - stroke && nx <= 0.77;

      // Two diagonals meeting at (0.50, 0.56)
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
        raw[pxOffset] = 250;
        raw[pxOffset + 1] = 249;
        raw[pxOffset + 2] = 246;
        raw[pxOffset + 3] = 255;
      } else {
        // Deep obsidian ink background (#18181B)
        raw[pxOffset] = 24;
        raw[pxOffset + 1] = 24;
        raw[pxOffset + 2] = 27;
        raw[pxOffset + 3] = 255;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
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

/**
 * Wraps PNG buffers into a standard Windows .ico file (Vista+ PNG-in-ICO format).
 */
export function buildIcoFromPngs(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let dataOffset = 6 + entries.length * 16;

  for (const { size, png } of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = size >= 256 ? 0 : size;
    dir[1] = size >= 256 ? 0 : size;
    dir[2] = 0;
    dir[3] = 0;
    dir.writeUInt16LE(1, 4); // color planes
    dir.writeUInt16LE(32, 6); // bits per pixel
    dir.writeUInt32LE(png.length, 8);
    dir.writeUInt32LE(dataOffset, 12);
    dirEntries.push(dir);
    dataOffset += png.length;
  }

  return Buffer.concat([
    header,
    ...dirEntries,
    ...entries.map((e) => e.png),
  ]);
}

/**
 * Wraps PNG buffers into a standard Apple .icns file (macOS 10.7+ PNG-in-ICNS format).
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

export function ensureDesktopIcons() {
  fs.mkdirSync(ICONS_DIR, { recursive: true });
  const png32 = renderMarkLitePng(32);
  const png128 = renderMarkLitePng(128);
  const png256 = renderMarkLitePng(256);
  const png512 = renderMarkLitePng(512);

  fs.writeFileSync(path.join(ICONS_DIR, '32x32.png'), png32);
  fs.writeFileSync(path.join(ICONS_DIR, '128x128.png'), png128);
  fs.writeFileSync(path.join(ICONS_DIR, '128x128@2x.png'), png256);
  fs.writeFileSync(path.join(ICONS_DIR, 'icon.png'), png512);

  const ico = buildIcoFromPngs([
    { size: 32, png: png32 },
    { size: 256, png: png256 },
  ]);
  fs.writeFileSync(path.join(ICONS_DIR, 'icon.ico'), ico);

  const icns = buildIcnsFromPngs([
    { type: 'ic07', png: png128 },
    { type: 'ic08', png: png256 },
    { type: 'ic09', png: png512 },
  ]);
  fs.writeFileSync(path.join(ICONS_DIR, 'icon.icns'), icns);
}

if (process.argv[1] === __filename) {
  ensureDesktopIcons();
  console.log('[ICONS] 已生成桌面端图标至 src-tauri/icons/');
}
