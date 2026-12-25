#!/usr/bin/env node
/**
 * Pure-Node high-DPI per-file-type OS icon generator for MarkLite (Windows .ico & macOS .icns).
 * Generates 14 crisp, color-coded, 2x-supersampled document icons matching MarkLite's semantic
 * FileTypeIcon palette so associated files in Windows Explorer and macOS Finder show distinct,
 * unmistakable document icons instead of a single uniform app icon.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const FILETYPE_ICONS_DIR = path.resolve(
  __dirname,
  '..',
  'src-tauri',
  'icons',
  'filetypes'
);

export const FILE_TYPE_ICON_SPECS = [
  {
    id: 'markdown',
    progId: 'MarkLite.Markdown',
    badge: 'MD',
    labelZh: 'MarkLite Markdown 文档',
    labelEn: 'Markdown Document',
    extensions: ['md', 'markdown'],
    accent: '#0284c7',
    accentDark: '#0369a1',
    tint: '#e0f2fe',
    fold: '#7dd3fc',
    motif: 'markdown',
  },
  {
    id: 'docx',
    progId: 'MarkLite.Word',
    badge: 'DOC',
    labelZh: 'MarkLite Word 文档',
    labelEn: 'Word Document',
    extensions: ['docx'],
    accent: '#2563eb',
    accentDark: '#1d4ed8',
    tint: '#dbeafe',
    fold: '#93c5fd',
    motif: 'docx',
  },
  {
    id: 'sheet',
    progId: 'MarkLite.Spreadsheet',
    badge: 'XLS',
    labelZh: 'MarkLite 表格文档',
    labelEn: 'Spreadsheet Document',
    extensions: ['xlsx', 'csv', 'tsv'],
    accent: '#16a34a',
    accentDark: '#15803d',
    tint: '#dcfce7',
    fold: '#86efac',
    motif: 'sheet',
  },
  {
    id: 'pdf',
    progId: 'MarkLite.PDF',
    badge: 'PDF',
    labelZh: 'MarkLite PDF 文档',
    labelEn: 'PDF Document',
    extensions: ['pdf'],
    accent: '#dc2626',
    accentDark: '#b91c1c',
    tint: '#fee2e2',
    fold: '#fca5a5',
    motif: 'pdf',
  },
  {
    id: 'epub',
    progId: 'MarkLite.EPUB',
    badge: 'EPUB',
    labelZh: 'MarkLite EPUB 电子书',
    labelEn: 'EPUB E-Book',
    extensions: ['epub'],
    accent: '#d97706',
    accentDark: '#b45309',
    tint: '#fef3c7',
    fold: '#fcd34d',
    motif: 'epub',
  },
  {
    id: 'text',
    progId: 'MarkLite.Text',
    badge: 'TXT',
    labelZh: 'MarkLite 纯文本文档',
    labelEn: 'Plain Text Document',
    extensions: ['txt', 'log'],
    accent: '#475569',
    accentDark: '#334155',
    tint: '#f1f5f9',
    fold: '#cbd5e1',
    motif: 'text',
  },
  {
    id: 'config',
    progId: 'MarkLite.Config',
    badge: 'CFG',
    labelZh: 'MarkLite 配置文件',
    labelEn: 'Structured Config File',
    extensions: ['json', 'yaml', 'yml', 'toml', 'ini'],
    accent: '#6366f1',
    accentDark: '#4f46e5',
    tint: '#e0e7ff',
    fold: '#c7d2fe',
    motif: 'config',
  },
  {
    id: 'image',
    progId: 'MarkLite.Image',
    badge: 'IMG',
    labelZh: 'MarkLite 图片文件',
    labelEn: 'Image File',
    extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'avif'],
    accent: '#0d9488',
    accentDark: '#0f766e',
    tint: '#ccfbf1',
    fold: '#5eead4',
    motif: 'image',
  },
  {
    id: 'todo',
    progId: 'MarkLite.Todo',
    badge: 'TODO',
    labelZh: 'MarkLite 待办清单',
    labelEn: 'Todo Checklist',
    extensions: ['todo'],
    accent: '#059669',
    accentDark: '#047857',
    tint: '#d1fae5',
    fold: '#6ee7b7',
    motif: 'todo',
  },
  {
    id: 'diary',
    progId: 'MarkLite.Diary',
    badge: 'DIARY',
    labelZh: 'MarkLite 日记文档',
    labelEn: 'Diary Journal',
    extensions: ['diary'],
    accent: '#e11d48',
    accentDark: '#be123c',
    tint: '#ffe4e6',
    fold: '#fda4af',
    motif: 'diary',
  },
  {
    id: 'dxf',
    progId: 'MarkLite.DXF',
    badge: 'DXF',
    labelZh: 'MarkLite CAD 图纸',
    labelEn: 'DXF CAD Drawing',
    extensions: ['dxf'],
    accent: '#0369a1',
    accentDark: '#075985',
    tint: '#e0f2fe',
    fold: '#7dd3fc',
    motif: 'dxf',
  },
  {
    id: 'har',
    progId: 'MarkLite.HAR',
    badge: 'HAR',
    labelZh: 'MarkLite 网络抓包日志',
    labelEn: 'HTTP Archive File',
    extensions: ['har'],
    accent: '#7c3aed',
    accentDark: '#6d28d9',
    tint: '#ede9fe',
    fold: '#c4b5fd',
    motif: 'har',
  },
  {
    id: 'apk',
    progId: 'MarkLite.APK',
    badge: 'APK',
    labelZh: 'MarkLite Android 安装包',
    labelEn: 'Android Package',
    extensions: ['apk'],
    accent: '#16a34a',
    accentDark: '#15803d',
    tint: '#dcfce7',
    fold: '#86efac',
    motif: 'apk',
  },
  {
    id: 'ipa',
    progId: 'MarkLite.IPA',
    badge: 'IPA',
    labelZh: 'MarkLite iOS 安装包',
    labelEn: 'iOS App Package',
    extensions: ['ipa'],
    accent: '#0284c7',
    accentDark: '#0369a1',
    tint: '#e0f2fe',
    fold: '#7dd3fc',
    motif: 'ipa',
  },
];

export function resolveFileTypeIconByExt(ext) {
  const clean = String(ext || '')
    .trim()
    .toLowerCase()
    .replace(/^\./, '');
  return (
    FILE_TYPE_ICON_SPECS.find((spec) => spec.extensions.includes(clean)) || null
  );
}

function parseHexRgb(hex) {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixRgb(a, b, t) {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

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
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, dataBuf])), 0);
  return Buffer.concat([lenBuf, typeBuf, dataBuf, crcBuf]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

function filterScanlinesAdaptive(pixels, width, height, bpp) {
  const rowBytes = width * bpp;
  const out = Buffer.alloc((rowBytes + 1) * height);
  const cands = [0, 1, 2, 3, 4].map(() => Buffer.alloc(rowBytes));
  let prev = Buffer.alloc(rowBytes);
  for (let y = 0; y < height; y++) {
    const cur = pixels.subarray(y * rowBytes, (y + 1) * rowBytes);
    let bestType = 0;
    let bestScore = Infinity;
    for (let t = 0; t < 5; t++) {
      const dst = cands[t];
      let score = 0;
      for (let i = 0; i < rowBytes; i++) {
        const x = cur[i];
        const a = i >= bpp ? cur[i - bpp] : 0;
        const b = prev[i];
        const c = i >= bpp ? prev[i - bpp] : 0;
        let v;
        if (t === 0) v = x;
        else if (t === 1) v = (x - a) & 255;
        else if (t === 2) v = (x - b) & 255;
        else if (t === 3) v = (x - ((a + b) >> 1)) & 255;
        else v = (x - paethPredictor(a, b, c)) & 255;
        dst[i] = v;
        score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) {
        bestScore = score;
        bestType = t;
      }
    }
    const off = y * (rowBytes + 1);
    out[off] = bestType;
    cands[bestType].copy(out, off + 1);
    prev = cur;
  }
  return out;
}

function quantizeRgbaPalette(width, height, rgba, maxColors = 64) {
  const hist = new Map();
  let hasFullyTransparent = false;
  const pixelCount = width * height;
  for (let i = 0; i < pixelCount; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    const a = rgba[i * 4 + 3];
    if (a === 0) {
      hasFullyTransparent = true;
      continue;
    }
    const key = (((r << 24) >>> 0) | (g << 16) | (b << 8) | a) >>> 0;
    hist.set(key, (hist.get(key) || 0) + 1);
  }

  const palette = [];
  if (hasFullyTransparent) {
    palette.push([0, 0, 0, 0]);
  }
  const slots = Math.max(1, Math.min(256, maxColors) - palette.length);
  const entries = [];
  for (const [key, count] of hist) {
    entries.push([
      (key >>> 24) & 255,
      (key >>> 16) & 255,
      (key >>> 8) & 255,
      key & 255,
      count,
    ]);
  }

  if (entries.length <= slots) {
    for (const e of entries) {
      palette.push([e[0], e[1], e[2], e[3]]);
    }
  } else {
    const makeBox = (arr) => {
      let min0 = 255, min1 = 255, min2 = 255, min3 = 255;
      let max0 = 0, max1 = 0, max2 = 0, max3 = 0;
      let pop = 0;
      for (const e of arr) {
        pop += e[4];
        if (e[0] < min0) min0 = e[0];
        if (e[0] > max0) max0 = e[0];
        if (e[1] < min1) min1 = e[1];
        if (e[1] > max1) max1 = e[1];
        if (e[2] < min2) min2 = e[2];
        if (e[2] > max2) max2 = e[2];
        if (e[3] < min3) min3 = e[3];
        if (e[3] > max3) max3 = e[3];
      }
      const ranges = [
        max0 - min0,
        max1 - min1,
        max2 - min2,
        (max3 - min3) * 1.4,
      ];
      let axis = 0;
      for (let c = 1; c < 4; c++) {
        if (ranges[c] > ranges[axis]) axis = c;
      }
      const spread = ranges[axis];
      return {
        arr,
        axis,
        spread,
        score: spread * spread * Math.pow(pop, 0.3),
        pop,
      };
    };

    const boxes = [makeBox(entries)];
    while (boxes.length < slots) {
      boxes.sort((a, b) => b.score - a.score);
      const box = boxes.shift();
      if (!box || box.arr.length <= 1 || box.spread === 0) {
        if (box) boxes.push(box);
        break;
      }
      const ax = box.axis;
      box.arr.sort((a, b) => a[ax] - b[ax]);
      const half = box.pop / 2;
      let acc = 0;
      let split = 1;
      for (let i = 0; i < box.arr.length - 1; i++) {
        acc += box.arr[i][4];
        if (acc >= half) {
          split = i + 1;
          break;
        }
      }
      boxes.push(makeBox(box.arr.slice(0, split)), makeBox(box.arr.slice(split)));
    }

    const centroids = boxes.map((box) => {
      let sr = 0, sg = 0, sb = 0, sa = 0, sp = 0;
      for (const e of box.arr) {
        sr += e[0] * e[4];
        sg += e[1] * e[4];
        sb += e[2] * e[4];
        sa += e[3] * e[4];
        sp += e[4];
      }
      return [
        Math.round(sr / sp),
        Math.round(sg / sp),
        Math.round(sb / sp),
        Math.round(sa / sp),
      ];
    });

    // Two Lloyd k-means refinement iterations to minimize edge/text quantization error
    for (let iter = 0; iter < 2; iter++) {
      const sums = centroids.map(() => [0, 0, 0, 0, 0]);
      for (const e of entries) {
        let best = 0;
        let bestD = Infinity;
        for (let p = 0; p < centroids.length; p++) {
          const c = centroids[p];
          const dr = e[0] - c[0];
          const dg = e[1] - c[1];
          const db = e[2] - c[2];
          const da = e[3] - c[3];
          const d = dr * dr + dg * dg + db * db + da * da * 2;
          if (d < bestD) {
            bestD = d;
            best = p;
            if (d === 0) break;
          }
        }
        const s = sums[best];
        s[0] += e[0] * e[4];
        s[1] += e[1] * e[4];
        s[2] += e[2] * e[4];
        s[3] += e[3] * e[4];
        s[4] += e[4];
      }
      for (let p = 0; p < centroids.length; p++) {
        const s = sums[p];
        if (s[4] > 0) {
          centroids[p] = [
            Math.round(s[0] / s[4]),
            Math.round(s[1] / s[4]),
            Math.round(s[2] / s[4]),
            Math.round(s[3] / s[4]),
          ];
        }
      }
    }

    for (const c of centroids) {
      palette.push(c);
    }
  }

  // Sort translucent entries first (compact tRNS), then by luminance for smooth scanline runs
  const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  palette.sort(
    (a, b) =>
      (a[3] === 255 ? 1 : 0) - (b[3] === 255 ? 1 : 0) ||
      a[3] - b[3] ||
      lum(a) - lum(b)
  );

  const lookup = new Map();
  const indices = Buffer.alloc(pixelCount);
  const transIdx = palette.length > 0 && palette[0][3] === 0 ? 0 : -1;
  for (let i = 0; i < pixelCount; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    const a = rgba[i * 4 + 3];
    if (a === 0 && transIdx === 0) {
      indices[i] = 0;
      continue;
    }
    const key = (((r << 24) >>> 0) | (g << 16) | (b << 8) | a) >>> 0;
    let best = lookup.get(key);
    if (best === undefined) {
      let bestD = Infinity;
      best = 0;
      for (let p = 0; p < palette.length; p++) {
        const c = palette[p];
        const dr = r - c[0];
        const dg = g - c[1];
        const db = b - c[2];
        const da = a - c[3];
        const d = dr * dr + dg * dg + db * db + da * da * 2;
        if (d < bestD) {
          bestD = d;
          best = p;
          if (d === 0) break;
        }
      }
      lookup.set(key, best);
    }
    indices[i] = best;
  }

  return { palette, indices };
}

export function encodeRectRgbaToPng(
  width,
  height,
  rgba,
  { maxColors = 64, physChunk = null } = {}
) {
  const { palette, indices } = quantizeRgbaPalette(width, height, rgba, maxColors);
  const bitDepth = palette.length <= 16 ? 4 : 8;
  let packed = indices;
  let rowLen = width;

  if (bitDepth === 4) {
    rowLen = Math.ceil(width / 2);
    packed = Buffer.alloc(rowLen * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const bi = y * rowLen + (x >> 1);
        const idx = indices[y * width + x] & 15;
        if ((x & 1) === 0) packed[bi] = idx << 4;
        else packed[bi] |= idx;
      }
    }
  }

  const rawNone = Buffer.alloc((rowLen + 1) * height);
  for (let y = 0; y < height; y++) {
    rawNone[y * (rowLen + 1)] = 0;
    packed.copy(rawNone, y * (rowLen + 1) + 1, y * rowLen, (y + 1) * rowLen);
  }
  const idatNone = deflateSync(rawNone, { level: 9 });
  const idatAdaptive =
    bitDepth === 8
      ? deflateSync(filterScanlinesAdaptive(packed, rowLen, height, 1), { level: 9 })
      : idatNone;
  const idat = idatNone.length <= idatAdaptive.length ? idatNone : idatAdaptive;

  const plte = Buffer.alloc(palette.length * 3);
  let lastTrans = -1;
  for (let p = 0; p < palette.length; p++) {
    plte[p * 3] = palette[p][0];
    plte[p * 3 + 1] = palette[p][1];
    plte[p * 3 + 2] = palette[p][2];
    if (palette[p][3] < 255) lastTrans = p;
  }
  const trns =
    lastTrans >= 0
      ? Buffer.from(palette.slice(0, lastTrans + 1).map((c) => c[3]))
      : null;

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = bitDepth;
  ihdr[9] = 3; // Indexed-color (PLTE + optional tRNS with full 8-bit alpha)

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const chunks = [signature, pngChunk('IHDR', ihdr)];
  if (physChunk) chunks.push(pngChunk('pHYs', physChunk));
  chunks.push(pngChunk('PLTE', plte));
  if (trns) chunks.push(pngChunk('tRNS', trns));
  chunks.push(pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(chunks);
}

export function buildIcoFromRenderer(renderRgbaFn) {
  // Windows Vista/7/10/11 Shell natively decodes PNG-compressed ICO frames for all sizes
  // (16/32/48/256), cutting total 14-icon payload from ~316 KB to ~62 KB with full alpha.
  const entries = [
    { size: 16, payload: encodeRectRgbaToPng(16, 16, renderRgbaFn(16), { maxColors: 64 }) },
    { size: 32, payload: encodeRectRgbaToPng(32, 32, renderRgbaFn(32), { maxColors: 64 }) },
    { size: 48, payload: encodeRectRgbaToPng(48, 48, renderRgbaFn(48), { maxColors: 64 }) },
    { size: 256, payload: encodeRectRgbaToPng(256, 256, renderRgbaFn(256), { maxColors: 64 }) },
  ];

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let dataOffset = 6 + entries.length * 16;
  for (const { size, payload } of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = size >= 256 ? 0 : size;
    dir[1] = size >= 256 ? 0 : size;
    dir.writeUInt16LE(1, 4);
    dir.writeUInt16LE(32, 6);
    dir.writeUInt32LE(payload.length, 8);
    dir.writeUInt32LE(dataOffset, 12);
    dirEntries.push(dir);
    dataOffset += payload.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.payload)]);
}

export function buildIcnsFromRenderer(renderRgbaFn) {
  const chunks = [
    { type: 'ic07', png: encodeRectRgbaToPng(128, 128, renderRgbaFn(128)) },
    { type: 'ic08', png: encodeRectRgbaToPng(256, 256, renderRgbaFn(256)) },
    { type: 'ic09', png: encodeRectRgbaToPng(512, 512, renderRgbaFn(512)) },
  ];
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

// ============================================================================
// Pure-Node 2D Vector + SDF Canvas (Normalized [0..1] coordinate space)
// ============================================================================

function createCanvas(size) {
  const rgba = Buffer.alloc(size * size * 4);

  const blendPx = (x, y, rgb, alpha) => {
    if (x < 0 || x >= size || y < 0 || y >= size || alpha <= 0) return;
    const sa = Math.min(1, alpha);
    const idx = (y * size + x) * 4;
    const da = rgba[idx + 3] / 255;
    const outA = sa + da * (1 - sa);
    if (outA <= 0) return;
    rgba[idx] = Math.round((rgb[0] * sa + rgba[idx] * da * (1 - sa)) / outA);
    rgba[idx + 1] = Math.round((rgb[1] * sa + rgba[idx + 1] * da * (1 - sa)) / outA);
    rgba[idx + 2] = Math.round((rgb[2] * sa + rgba[idx + 2] * da * (1 - sa)) / outA);
    rgba[idx + 3] = Math.round(outA * 255);
  };

  const clampPx = (v) => Math.max(0, Math.min(size - 1, v));

  const fillSdf = (minX, minY, maxX, maxY, sdfFn, colorOrFn, alpha = 1) => {
    const x0 = clampPx(Math.floor(minX * size) - 2);
    const y0 = clampPx(Math.floor(minY * size) - 2);
    const x1 = clampPx(Math.ceil(maxX * size) + 2);
    const y1 = clampPx(Math.ceil(maxY * size) + 2);
    const inv = 1 / size;
    for (let y = y0; y <= y1; y++) {
      const ny = (y + 0.5) * inv;
      for (let x = x0; x <= x1; x++) {
        const nx = (x + 0.5) * inv;
        const dPx = sdfFn(nx, ny) * size;
        if (dPx <= 0.75) {
          const cov = Math.max(0, Math.min(1, 0.5 - dPx));
          if (cov > 0) {
            const col = typeof colorOrFn === 'function' ? colorOrFn(nx, ny) : colorOrFn;
            blendPx(x, y, col, cov * alpha);
          }
        }
      }
    }
  };

  const strokeSdf = (minX, minY, maxX, maxY, sdfFn, widthNorm, rgb, alpha = 1) => {
    const halfPx = (widthNorm * size) / 2;
    const pad = Math.ceil(halfPx) + 2;
    const x0 = clampPx(Math.floor(minX * size) - pad);
    const y0 = clampPx(Math.floor(minY * size) - pad);
    const x1 = clampPx(Math.ceil(maxX * size) + pad);
    const y1 = clampPx(Math.ceil(maxY * size) + pad);
    const inv = 1 / size;
    for (let y = y0; y <= y1; y++) {
      const ny = (y + 0.5) * inv;
      for (let x = x0; x <= x1; x++) {
        const nx = (x + 0.5) * inv;
        const dPx = Math.abs(sdfFn(nx, ny) * size) - halfPx;
        if (dPx <= 0.75) {
          const cov = Math.max(0, Math.min(1, 0.5 - dPx));
          if (cov > 0) {
            blendPx(x, y, rgb, cov * alpha);
          }
        }
      }
    }
  };

  const drawSegment = (x1, y1, x2, y2, widthNorm, rgb, alpha = 1) => {
    const half = widthNorm / 2;
    const minX = Math.min(x1, x2) - half;
    const maxX = Math.max(x1, x2) + half;
    const minY = Math.min(y1, y2) - half;
    const maxY = Math.max(y1, y2) + half;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    fillSdf(
      minX,
      minY,
      maxX,
      maxY,
      (nx, ny) => {
        const t =
          lenSq === 0
            ? 0
            : Math.max(0, Math.min(1, ((nx - x1) * dx + (ny - y1) * dy) / lenSq));
        return Math.hypot(nx - (x1 + t * dx), ny - (y1 + t * dy)) - half;
      },
      rgb,
      alpha
    );
  };

  const drawPolyline = (pts, widthNorm, rgb, alpha = 1) => {
    for (let i = 0; i < pts.length - 1; i++) {
      drawSegment(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], widthNorm, rgb, alpha);
    }
  };

  const fillCircle = (cx, cy, r, rgb, alpha = 1) => {
    fillSdf(cx - r, cy - r, cx + r, cy + r, (nx, ny) => Math.hypot(nx - cx, ny - cy) - r, rgb, alpha);
  };

  const strokeCircle = (cx, cy, r, widthNorm, rgb, alpha = 1) => {
    strokeSdf(
      cx - r,
      cy - r,
      cx + r,
      cy + r,
      (nx, ny) => Math.hypot(nx - cx, ny - cy) - r,
      widthNorm,
      rgb,
      alpha
    );
  };

  const roundedRectSdf = (x, y, l, t, r, b, rad) => {
    const cx = Math.max(l + rad, Math.min(r - rad, x));
    const cy = Math.max(t + rad, Math.min(b - rad, y));
    return Math.hypot(x - cx, y - cy) - rad;
  };

  const fillRoundedRect = (l, t, r, b, rad, colorOrFn, alpha = 1) => {
    fillSdf(l, t, r, b, (nx, ny) => roundedRectSdf(nx, ny, l, t, r, b, rad), colorOrFn, alpha);
  };

  const strokeRoundedRect = (l, t, r, b, rad, widthNorm, rgb, alpha = 1) => {
    strokeSdf(
      l,
      t,
      r,
      b,
      (nx, ny) => roundedRectSdf(nx, ny, l, t, r, b, rad),
      widthNorm,
      rgb,
      alpha
    );
  };

  const fillTriangle = (ax, ay, bx, by, cx, cy, rgb, alpha = 1) => {
    const minX = Math.min(ax, bx, cx);
    const maxX = Math.max(ax, bx, cx);
    const minY = Math.min(ay, by, cy);
    const maxY = Math.max(ay, by, cy);
    const edgeDist = (px, py, x1, y1, x2, y2) => {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const lenSq = dx * dx + dy * dy;
      const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    };
    const cross = (px, py, x1, y1, x2, y2) => (px - x2) * (y1 - y2) - (x1 - x2) * (py - y2);
    fillSdf(
      minX,
      minY,
      maxX,
      maxY,
      (nx, ny) => {
        const d1 = cross(nx, ny, ax, ay, bx, by);
        const d2 = cross(nx, ny, bx, by, cx, cy);
        const d3 = cross(nx, ny, cx, cy, ax, ay);
        const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
        const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
        const inside = !(hasNeg && hasPos);
        const dist = Math.min(
          edgeDist(nx, ny, ax, ay, bx, by),
          edgeDist(nx, ny, bx, by, cx, cy),
          edgeDist(nx, ny, cx, cy, ax, ay)
        );
        return inside ? -dist : dist;
      },
      rgb,
      alpha
    );
  };

  return {
    rgba,
    fillSdf,
    strokeSdf,
    drawSegment,
    drawPolyline,
    fillCircle,
    strokeCircle,
    fillRoundedRect,
    strokeRoundedRect,
    fillTriangle,
    roundedRectSdf,
  };
}

// ============================================================================
// Crisp Geometric Vector Font for Uppercase Extension Badges
// Each letter defined in [0..1, 0..1] unit cell using clean stroke polylines
// ============================================================================

const VECTOR_FONT = {
  A: [[[0.08, 0.96], [0.5, 0.04], [0.92, 0.96]], [[0.24, 0.66], [0.76, 0.66]]],
  B: [
    [[0.16, 0.06], [0.16, 0.94]],
    [[0.16, 0.06], [0.62, 0.06], [0.82, 0.16], [0.82, 0.36], [0.62, 0.48], [0.16, 0.48]],
    [[0.16, 0.48], [0.66, 0.48], [0.86, 0.6], [0.86, 0.82], [0.66, 0.94], [0.16, 0.94]],
  ],
  C: [[[0.88, 0.22], [0.68, 0.06], [0.34, 0.06], [0.12, 0.28], [0.12, 0.72], [0.34, 0.94], [0.68, 0.94], [0.88, 0.78]]],
  D: [[[0.14, 0.06], [0.14, 0.94]], [[0.14, 0.06], [0.56, 0.06], [0.84, 0.24], [0.88, 0.5], [0.84, 0.76], [0.56, 0.94], [0.14, 0.94]]],
  E: [[[0.84, 0.06], [0.16, 0.06], [0.16, 0.94], [0.86, 0.94]], [[0.16, 0.49], [0.74, 0.49]]],
  F: [[[0.84, 0.06], [0.16, 0.06], [0.16, 0.94]], [[0.16, 0.49], [0.74, 0.49]]],
  G: [[[0.86, 0.22], [0.66, 0.06], [0.34, 0.06], [0.12, 0.28], [0.12, 0.72], [0.34, 0.94], [0.72, 0.94], [0.88, 0.76], [0.88, 0.52], [0.52, 0.52]]],
  H: [[[0.15, 0.06], [0.15, 0.94]], [[0.85, 0.06], [0.85, 0.94]], [[0.15, 0.5], [0.85, 0.5]]],
  I: [[[0.26, 0.06], [0.74, 0.06]], [[0.5, 0.06], [0.5, 0.94]], [[0.26, 0.94], [0.74, 0.94]]],
  K: [[[0.16, 0.06], [0.16, 0.94]], [[0.84, 0.06], [0.18, 0.52], [0.86, 0.94]]],
  L: [[[0.18, 0.06], [0.18, 0.94], [0.86, 0.94]]],
  M: [[[0.08, 0.94], [0.08, 0.06], [0.5, 0.62], [0.92, 0.06], [0.92, 0.94]]],
  O: [[[0.5, 0.06], [0.22, 0.14], [0.1, 0.5], [0.22, 0.86], [0.5, 0.94], [0.78, 0.86], [0.9, 0.5], [0.78, 0.14], [0.5, 0.06]]],
  P: [[[0.16, 0.94], [0.16, 0.06], [0.62, 0.06], [0.84, 0.18], [0.84, 0.42], [0.62, 0.54], [0.16, 0.54]]],
  R: [[[0.16, 0.94], [0.16, 0.06], [0.62, 0.06], [0.84, 0.18], [0.84, 0.4], [0.62, 0.52], [0.16, 0.52]], [[0.54, 0.52], [0.86, 0.94]]],
  S: [[[0.84, 0.2], [0.66, 0.06], [0.34, 0.06], [0.14, 0.18], [0.14, 0.36], [0.32, 0.48], [0.68, 0.52], [0.86, 0.66], [0.86, 0.82], [0.66, 0.94], [0.32, 0.94], [0.14, 0.8]]],
  T: [[[0.1, 0.06], [0.9, 0.06]], [[0.5, 0.06], [0.5, 0.94]]],
  U: [[[0.14, 0.06], [0.14, 0.68], [0.3, 0.94], [0.7, 0.94], [0.86, 0.68], [0.86, 0.06]]],
  X: [[[0.14, 0.06], [0.86, 0.94]], [[0.86, 0.06], [0.14, 0.94]]],
  Y: [[[0.12, 0.06], [0.5, 0.5], [0.88, 0.06]], [[0.5, 0.5], [0.5, 0.94]]],
};

function drawBadgeLabel(ctx, text, centerX, centerY, maxWidth, height, strokeNorm, rgb) {
  const chars = text.toUpperCase().split('');
  const n = chars.length;
  const aspect = n >= 5 ? 0.58 : n === 4 ? 0.65 : 0.74;
  const gapRatio = n >= 5 ? 0.22 : n === 4 ? 0.26 : 0.3;
  const rawW = (n + (n - 1) * gapRatio) * height * aspect;
  const scale = rawW > maxWidth ? maxWidth / rawW : 1;
  const chH = height * scale;
  const chW = chH * aspect;
  const gap = chW * gapRatio;
  const totalW = n * chW + (n - 1) * gap;
  let cursorX = centerX - totalW / 2;
  const topY = centerY - chH / 2;

  for (const ch of chars) {
    const strokes = VECTOR_FONT[ch];
    if (strokes) {
      for (const poly of strokes) {
        const mapped = poly.map(([px, py]) => [cursorX + px * chW, topY + py * chH]);
        ctx.drawPolyline(mapped, strokeNorm * Math.max(0.82, scale), rgb, 1);
      }
    }
    cursorX += chW + gap;
  }
}

// ============================================================================
// Semantic Center Motif Renderer (Upper Paper Area: x in [0.24..0.76], y in [0.22..0.58])
// ============================================================================

function drawSemanticMotif(ctx, motif, accentRgb, darkRgb, tintRgb, compact) {
  const sw = compact ? 0.044 : 0.032;

  switch (motif) {
    case 'markdown': {
      // Bold M + downward arrow
      ctx.drawPolyline(
        [
          [0.29, 0.52],
          [0.29, 0.30],
          [0.42, 0.45],
          [0.55, 0.30],
          [0.55, 0.52],
        ],
        sw * 1.15,
        darkRgb,
        1
      );
      ctx.drawSegment(0.67, 0.30, 0.67, 0.51, sw * 1.05, accentRgb, 1);
      ctx.drawPolyline(
        [
          [0.60, 0.44],
          [0.67, 0.52],
          [0.74, 0.44],
        ],
        sw * 1.05,
        accentRgb,
        1
      );
      break;
    }
    case 'docx': {
      // Clean editorial document lines with highlighted heading bar
      ctx.fillRoundedRect(0.28, 0.28, 0.54, 0.335, 0.02, accentRgb, 0.95);
      ctx.fillRoundedRect(0.28, 0.385, 0.72, 0.425, 0.018, darkRgb, 0.78);
      ctx.fillRoundedRect(0.28, 0.465, 0.72, 0.505, 0.018, darkRgb, 0.58);
      ctx.fillRoundedRect(0.28, 0.54, 0.56, 0.575, 0.018, darkRgb, 0.42);
      break;
    }
    case 'sheet': {
      // Crisp 3x3 spreadsheet grid with tinted header band
      const l = 0.27;
      const t = 0.28;
      const r = 0.73;
      const b = 0.56;
      ctx.fillRoundedRect(l, t, r, t + 0.09, 0.02, accentRgb, 0.26);
      ctx.strokeRoundedRect(l, t, r, b, 0.025, sw * 0.9, accentRgb, 1);
      ctx.drawSegment(l, t + 0.095, r, t + 0.095, sw * 0.75, accentRgb, 0.95);
      ctx.drawSegment(l, t + 0.19, r, t + 0.19, sw * 0.65, accentRgb, 0.75);
      ctx.drawSegment(l + 0.155, t, l + 0.155, b, sw * 0.7, accentRgb, 0.85);
      ctx.drawSegment(l + 0.31, t, l + 0.31, b, sw * 0.7, accentRgb, 0.85);
      break;
    }
    case 'pdf': {
      // Stylized architectural PDF folded document ribbon loop
      ctx.fillCircle(0.50, 0.42, 0.155, tintRgb, 0.95);
      ctx.strokeCircle(0.50, 0.42, 0.155, sw * 0.85, accentRgb, 0.9);
      ctx.drawPolyline(
        [
          [0.42, 0.51],
          [0.50, 0.31],
          [0.58, 0.51],
        ],
        sw * 1.1,
        darkRgb,
        1
      );
      ctx.drawSegment(0.41, 0.46, 0.60, 0.43, sw * 0.95, accentRgb, 1);
      break;
    }
    case 'epub': {
      // Bookmark ribbon + clean reading lines shifted right of book spine
      ctx.fillRoundedRect(0.36, 0.22, 0.45, 0.42, 0.012, accentRgb, 0.92);
      ctx.fillTriangle(0.36, 0.42, 0.405, 0.37, 0.45, 0.42, [252, 251, 248], 1);
      ctx.fillRoundedRect(0.50, 0.31, 0.72, 0.35, 0.016, darkRgb, 0.82);
      ctx.fillRoundedRect(0.50, 0.39, 0.68, 0.425, 0.016, darkRgb, 0.6);
      ctx.fillRoundedRect(0.36, 0.48, 0.72, 0.515, 0.016, darkRgb, 0.48);
      break;
    }
    case 'text': {
      // Four clean monospace prose lines
      ctx.fillRoundedRect(0.28, 0.285, 0.66, 0.32, 0.015, darkRgb, 0.85);
      ctx.fillRoundedRect(0.28, 0.365, 0.72, 0.40, 0.015, darkRgb, 0.65);
      ctx.fillRoundedRect(0.28, 0.445, 0.72, 0.48, 0.015, darkRgb, 0.55);
      ctx.fillRoundedRect(0.28, 0.525, 0.50, 0.56, 0.015, accentRgb, 0.75);
      break;
    }
    case 'config': {
      // Crisp code braces { } with central slash / dot accent
      ctx.drawPolyline(
        [
          [0.41, 0.29],
          [0.34, 0.29],
          [0.34, 0.39],
          [0.28, 0.425],
          [0.34, 0.46],
          [0.34, 0.56],
          [0.41, 0.56],
        ],
        sw * 1.05,
        darkRgb,
        1
      );
      ctx.drawPolyline(
        [
          [0.59, 0.29],
          [0.66, 0.29],
          [0.66, 0.39],
          [0.72, 0.425],
          [0.66, 0.46],
          [0.66, 0.56],
          [0.59, 0.56],
        ],
        sw * 1.05,
        darkRgb,
        1
      );
      ctx.fillCircle(0.50, 0.38, 0.026, accentRgb, 1);
      ctx.fillCircle(0.50, 0.47, 0.026, accentRgb, 0.75);
      break;
    }
    case 'image': {
      // Framed landscape card with sun + twin mountain silhouettes
      const l = 0.26;
      const t = 0.26;
      const r = 0.74;
      const b = 0.56;
      ctx.fillRoundedRect(l, t, r, b, 0.032, tintRgb, 0.9);
      ctx.fillCircle(0.37, 0.35, 0.042, accentRgb, 0.9);
      ctx.fillTriangle(0.28, 0.545, 0.45, 0.37, 0.60, 0.545, darkRgb, 0.92);
      ctx.fillTriangle(0.47, 0.545, 0.60, 0.41, 0.72, 0.545, accentRgb, 0.95);
      ctx.strokeRoundedRect(l, t, r, b, 0.032, sw * 0.8, accentRgb, 0.95);
      break;
    }
    case 'todo': {
      // Crisp checked box + task bars
      ctx.fillRoundedRect(0.27, 0.29, 0.45, 0.47, 0.035, tintRgb, 1);
      ctx.strokeRoundedRect(0.27, 0.29, 0.45, 0.47, 0.035, sw * 0.9, accentRgb, 1);
      ctx.drawPolyline(
        [
          [0.315, 0.38],
          [0.352, 0.422],
          [0.415, 0.34],
        ],
        sw * 1.05,
        darkRgb,
        1
      );
      ctx.fillRoundedRect(0.50, 0.33, 0.73, 0.368, 0.016, darkRgb, 0.85);
      ctx.fillRoundedRect(0.50, 0.415, 0.67, 0.45, 0.016, darkRgb, 0.6);
      ctx.fillRoundedRect(0.27, 0.52, 0.73, 0.556, 0.016, accentRgb, 0.45);
      break;
    }
    case 'diary': {
      // Rose bookmark ribbon + warm journal lines
      ctx.fillRoundedRect(0.29, 0.27, 0.42, 0.50, 0.02, accentRgb, 0.95);
      ctx.fillTriangle(0.29, 0.50, 0.355, 0.445, 0.42, 0.50, [252, 251, 248], 1);
      ctx.fillRoundedRect(0.48, 0.31, 0.73, 0.348, 0.016, darkRgb, 0.85);
      ctx.fillRoundedRect(0.48, 0.395, 0.69, 0.43, 0.016, darkRgb, 0.62);
      ctx.fillRoundedRect(0.29, 0.535, 0.73, 0.57, 0.016, accentRgb, 0.45);
      break;
    }
    case 'dxf': {
      // Technical CAD blueprint grid + precision crosshair circle
      const gridCol = accentRgb;
      ctx.drawSegment(0.27, 0.33, 0.73, 0.33, 0.01, gridCol, 0.22);
      ctx.drawSegment(0.27, 0.51, 0.73, 0.51, 0.01, gridCol, 0.22);
      ctx.drawSegment(0.38, 0.26, 0.38, 0.57, 0.01, gridCol, 0.22);
      ctx.drawSegment(0.62, 0.26, 0.62, 0.57, 0.01, gridCol, 0.22);
      ctx.fillCircle(0.50, 0.42, 0.115, tintRgb, 0.9);
      ctx.strokeCircle(0.50, 0.42, 0.115, sw * 0.95, darkRgb, 1);
      ctx.drawSegment(0.50, 0.26, 0.50, 0.575, sw * 0.75, accentRgb, 1);
      ctx.drawSegment(0.32, 0.42, 0.68, 0.42, sw * 0.75, accentRgb, 1);
      break;
    }
    case 'har': {
      // Network waterfall cascade bars
      ctx.fillRoundedRect(0.27, 0.29, 0.50, 0.34, 0.02, accentRgb, 0.95);
      ctx.fillRoundedRect(0.36, 0.375, 0.64, 0.425, 0.02, darkRgb, 0.88);
      ctx.fillRoundedRect(0.46, 0.46, 0.73, 0.51, 0.02, accentRgb, 0.78);
      ctx.fillRoundedRect(0.32, 0.54, 0.58, 0.578, 0.018, darkRgb, 0.5);
      break;
    }
    case 'apk': {
      // Android robot dome head + dual antennae + crisp white eyes
      ctx.drawSegment(0.41, 0.36, 0.35, 0.265, sw * 0.9, darkRgb, 1);
      ctx.drawSegment(0.59, 0.36, 0.65, 0.265, sw * 0.9, darkRgb, 1);
      ctx.fillSdf(
        0.30,
        0.33,
        0.70,
        0.54,
        (nx, ny) => {
          const dCircle = Math.hypot(nx - 0.5, ny - 0.52) - 0.175;
          const dBottom = ny - 0.53;
          return Math.max(dCircle, dBottom);
        },
        accentRgb,
        0.96
      );
      ctx.fillCircle(0.43, 0.45, 0.024, [255, 255, 255], 1);
      ctx.fillCircle(0.57, 0.45, 0.024, [255, 255, 255], 1);
      break;
    }
    case 'ipa': {
      // Clean geometric iOS App Package emblem (rounded squircle + A-frame glyph)
      ctx.fillRoundedRect(0.34, 0.26, 0.66, 0.56, 0.08, tintRgb, 1);
      ctx.strokeRoundedRect(0.34, 0.26, 0.66, 0.56, 0.08, sw * 0.85, accentRgb, 1);
      ctx.drawPolyline(
        [
          [0.415, 0.49],
          [0.50, 0.325],
          [0.585, 0.49],
        ],
        sw * 1.0,
        darkRgb,
        1
      );
      ctx.drawSegment(0.40, 0.445, 0.60, 0.445, sw * 0.85, accentRgb, 1);
      break;
    }
    default:
      break;
  }
}

// ============================================================================
// Document Sheet Icon Renderer (2x Supersampled Box Downsampling)
// ============================================================================

function renderDocumentIconHighRes(spec, size, compactMode) {
  const ctx = createCanvas(size);
  const accentRgb = parseHexRgb(spec.accent);
  const darkRgb = parseHexRgb(spec.accentDark);
  const tintRgb = parseHexRgb(spec.tint);
  const foldRgb = parseHexRgb(spec.fold);

  const isBook = spec.motif === 'epub';
  const left = isBook ? 0.15 : 0.14;
  const right = isBook ? 0.85 : 0.86;
  const top = 0.06;
  const bottom = 0.93;
  const rad = 0.085;
  const foldSize = 0.21;
  const foldX = right - foldSize;
  const foldY = top + foldSize;

  // Document SDF: rounded sheet with dog-ear diagonal cut on top-right (except EPUB book)
  const docSdf = (nx, ny) => {
    const base = ctx.roundedRectSdf(nx, ny, left, top, right, bottom, rad);
    if (isBook) return base;
    // Diagonal half-plane cutting top-right corner: (nx - foldX) + (top - ny) <= 0 => ny - nx >= top - foldX
    // Outward normal is (+1, -1) / sqrt(2)
    const cut = (nx - foldX + (top - ny)) * Math.SQRT1_2;
    return Math.max(base, cut);
  };

  // 1. Soft drop shadow
  ctx.fillSdf(
    left - 0.04,
    top,
    right + 0.04,
    bottom + 0.06,
    (nx, ny) => docSdf(nx, ny - 0.025) - 0.015,
    [15, 23, 42],
    0.16
  );

  // 2. Warm white paper body with delicate top-to-bottom tint wash
  const paperTop = [255, 255, 255];
  const paperBot = mixRgb([249, 248, 245], tintRgb, 0.25);
  ctx.fillSdf(
    left,
    top,
    right,
    bottom,
    docSdf,
    (_nx, ny) => mixRgb(paperTop, paperBot, (ny - top) / (bottom - top)),
    1
  );

  // Subtle top accent hairline wash for visual richness
  ctx.fillSdf(
    left,
    top,
    right,
    top + 0.11,
    (nx, ny) => Math.max(docSdf(nx, ny), ny - (top + 0.095)),
    tintRgb,
    0.45
  );

  // 3. Book spine for EPUB, or folded dog-ear corner for all other document sheets
  if (isBook) {
    const spineRight = left + 0.135;
    ctx.fillSdf(
      left,
      top,
      spineRight,
      bottom,
      (nx, ny) => Math.max(docSdf(nx, ny), nx - spineRight),
      (_nx, ny) => mixRgb(accentRgb, darkRgb, (ny - top) / (bottom - top)),
      1
    );
    // Crisp highlight groove along spine edge
    ctx.drawSegment(spineRight + 0.012, top + 0.02, spineRight + 0.012, bottom - 0.02, 0.014, [255, 255, 255], 0.7);
  } else {
    // Soft shadow cast under dog-ear fold
    ctx.fillTriangle(
      foldX - 0.015,
      foldY + 0.03,
      right,
      foldY,
      right,
      foldY + 0.045,
      [15, 23, 42],
      0.11
    );
    // Folded dog-ear corner triangle with rounded inner bottom-left corner feel
    ctx.fillTriangle(foldX, top, right, foldY, foldX, foldY, foldRgb, 0.92);
    ctx.drawPolyline(
      [
        [foldX, top + 0.008],
        [foldX, foldY],
        [right - 0.008, foldY],
      ],
      compactMode ? 0.028 : 0.018,
      accentRgb,
      0.55
    );
  }

  // 4. Subtle crisp border stroke around paper silhouette
  const borderColor = mixRgb([196, 200, 208], accentRgb, 0.34);
  ctx.strokeSdf(
    left,
    top,
    right,
    bottom,
    docSdf,
    compactMode ? 0.036 : 0.022,
    borderColor,
    0.95
  );

  // 5. Semantic center motif in upper half
  drawSemanticMotif(ctx, spec.motif, accentRgb, darkRgb, tintRgb, compactMode);

  // 6. Vibrant color-coded bottom extension badge pill
  const badgeLeft = isBook ? left + 0.165 : left + 0.075;
  const badgeRight = right - 0.075;
  const badgeTop = 0.625;
  const badgeBottom = 0.855;
  const badgeRad = 0.055;

  ctx.fillRoundedRect(
    badgeLeft,
    badgeTop,
    badgeRight,
    badgeBottom,
    badgeRad,
    (_nx, ny) => mixRgb(accentRgb, darkRgb, (ny - badgeTop) / (badgeBottom - badgeTop)),
    1
  );

  // Crisp white uppercase label inside the badge (omitted only at extreme 16px where solid color bar + motif is cleaner)
  if (!compactMode) {
    drawBadgeLabel(
      ctx,
      spec.badge,
      (badgeLeft + badgeRight) / 2,
      (badgeTop + badgeBottom) / 2 + 0.002,
      (badgeRight - badgeLeft) * 0.8,
      (badgeBottom - badgeTop) * 0.56,
      spec.badge.length >= 5 ? 0.021 : spec.badge.length === 4 ? 0.023 : 0.026,
      [255, 255, 255]
    );
  } else {
    // At 16px, draw a crisp horizontal white indicator bar inside the badge so it stays sharp
    ctx.fillRoundedRect(
      badgeLeft + 0.12,
      (badgeTop + badgeBottom) / 2 - 0.028,
      badgeRight - 0.12,
      (badgeTop + badgeBottom) / 2 + 0.028,
      0.02,
      [255, 255, 255],
      0.92
    );
  }

  return ctx.rgba;
}

function downsample2x(srcRgba, dstSize) {
  const srcSize = dstSize * 2;
  const dst = Buffer.alloc(dstSize * dstSize * 4);
  for (let y = 0; y < dstSize; y++) {
    for (let x = 0; x < dstSize; x++) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const si = ((y * 2 + dy) * srcSize + (x * 2 + dx)) * 4;
          const a = srcRgba[si + 3] / 255;
          rSum += srcRgba[si] * a;
          gSum += srcRgba[si + 1] * a;
          bSum += srcRgba[si + 2] * a;
          aSum += a;
        }
      }
      const di = (y * dstSize + x) * 4;
      if (aSum > 0) {
        dst[di] = Math.round(rSum / aSum);
        dst[di + 1] = Math.round(gSum / aSum);
        dst[di + 2] = Math.round(bSum / aSum);
        dst[di + 3] = Math.round((aSum / 4) * 255);
      }
    }
  }
  return dst;
}

export function renderFileTypeIconRgba(spec, size) {
  const compactMode = size <= 16;
  // Supersample 2x up to 256px (512px renders directly with analytical SDF antialiasing)
  if (size <= 256) {
    const hi = renderDocumentIconHighRes(spec, size * 2, compactMode);
    return downsample2x(hi, size);
  }
  return renderDocumentIconHighRes(spec, size, false);
}

export function renderFileTypeIconPng(spec, size) {
  return encodeRectRgbaToPng(size, size, renderFileTypeIconRgba(spec, size));
}

export function buildFileTypeIco(spec) {
  return buildIcoFromRenderer((size) => renderFileTypeIconRgba(spec, size));
}

export function buildFileTypeIcns(spec) {
  return buildIcnsFromRenderer((size) => renderFileTypeIconRgba(spec, size));
}

export function hasCompleteFileTypeIcons(dir = FILETYPE_ICONS_DIR) {
  return FILE_TYPE_ICON_SPECS.every((spec) => {
    const icoPath = path.join(dir, `filetype-${spec.id}.ico`);
    const icnsPath = path.join(dir, `filetype-${spec.id}.icns`);
    return (
      fs.existsSync(icoPath) &&
      fs.statSync(icoPath).size >= 1500 &&
      fs.existsSync(icnsPath) &&
      fs.statSync(icnsPath).size >= 2500
    );
  });
}

export function ensureFileTypeIcons({ force = false, dir = FILETYPE_ICONS_DIR } = {}) {
  if (!force && hasCompleteFileTypeIcons(dir)) {
    return { generated: 0, total: FILE_TYPE_ICON_SPECS.length };
  }

  fs.mkdirSync(dir, { recursive: true });
  let generated = 0;

  for (const spec of FILE_TYPE_ICON_SPECS) {
    const icoPath = path.join(dir, `filetype-${spec.id}.ico`);
    const icnsPath = path.join(dir, `filetype-${spec.id}.icns`);
    if (force || !fs.existsSync(icoPath) || fs.statSync(icoPath).size < 1500) {
      fs.writeFileSync(icoPath, buildFileTypeIco(spec));
      generated++;
    }
    if (force || !fs.existsSync(icnsPath) || fs.statSync(icnsPath).size < 2500) {
      fs.writeFileSync(icnsPath, buildFileTypeIcns(spec));
      generated++;
    }
  }

  return { generated, total: FILE_TYPE_ICON_SPECS.length };
}

if (process.argv[1] === __filename) {
  const force = process.argv.includes('--force');
  const res = ensureFileTypeIcons({ force });
  console.log(
    `[FILE-ICONS] 14 类文档系统图标校验就绪 (src-tauri/icons/filetypes/, 本次生成 ${res.generated} 个文件)`
  );
}
