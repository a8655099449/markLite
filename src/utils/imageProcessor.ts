import { unzlibSync, zlibSync } from 'fflate';
import { compressImageLosslessNative } from './localFileBridge';

export interface LosslessCompressionResult {
  bytes: Uint8Array;
  mimeType: string;
  originalBytes: number;
  compressedBytes: number;
  savedBytes: number;
  savedPercent: number;
  engine: string;
}

const PNG_SIG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

// Precomputed IEEE 802.3 CRC-32 table for valid PNG chunks
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32Bytes(typeBytes: Uint8Array, data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < typeBytes.length; i++) {
    c = CRC32_TABLE[(c ^ typeBytes[i]) & 0xff] ^ (c >>> 8);
  }
  for (let i = 0; i < data.length; i++) {
    c = CRC32_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function readU32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] << 24) |
      (buf[offset + 1] << 16) |
      (buf[offset + 2] << 8) |
      buf[offset + 3]) >>>
    0
  );
}

function writeU32BE(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = (val >>> 24) & 0xff;
  buf[offset + 1] = (val >>> 16) & 0xff;
  buf[offset + 2] = (val >>> 8) & 0xff;
  buf[offset + 3] = val & 0xff;
}

function isPngSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIG[i]) return false;
  }
  return true;
}

function encodePngChunk(typeStr: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  writeU32BE(out, 0, data.length);
  const typeBytes = new Uint8Array(4);
  for (let i = 0; i < 4; i++) {
    typeBytes[i] = typeStr.charCodeAt(i) & 0xff;
    out[4 + i] = typeBytes[i];
  }
  out.set(data, 8);
  const crc = crc32Bytes(typeBytes, data);
  writeU32BE(out, 8 + data.length, crc);
  return out;
}

const PNG_STRIP_CHUNKS = new Set(['tEXt', 'zTXt', 'iTXt', 'tIME', 'eXIf', 'pHYs']);

/**
 * Pure-TS lossless PNG optimizer using fflate:
 * Strips safe non-visual metadata chunks and re-compresses consolidated IDAT streams at level 9.
 * Pixel data remains 100% bit-for-bit identical; output is never larger than input.
 */
export function optimizePngLosslessInBrowser(bytes: Uint8Array): Uint8Array {
  if (!isPngSignature(bytes)) return bytes;

  const keptBeforeIdat: Uint8Array[] = [];
  const keptAfterIdat: Uint8Array[] = [];
  const idatParts: Uint8Array[] = [];
  let seenIdat = false;
  let offset = 8;

  while (offset + 12 <= bytes.length) {
    const length = readU32BE(bytes, offset);
    const chunkEnd = offset + 12 + length;
    if (chunkEnd > bytes.length) return bytes;

    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7]
    );
    const data = bytes.subarray(offset + 8, offset + 8 + length);

    if (type === 'IDAT') {
      seenIdat = true;
      idatParts.push(data);
    } else if (!PNG_STRIP_CHUNKS.has(type)) {
      const rawChunk = bytes.subarray(offset, chunkEnd);
      if (seenIdat) {
        keptAfterIdat.push(rawChunk);
      } else {
        keptBeforeIdat.push(rawChunk);
      }
    }

    offset = chunkEnd;
    if (type === 'IEND') break;
  }

  if (idatParts.length === 0) return bytes;

  const totalIdatLen = idatParts.reduce((sum, p) => sum + p.length, 0);
  const mergedIdat = new Uint8Array(totalIdatLen);
  let pos = 0;
  for (const part of idatParts) {
    mergedIdat.set(part, pos);
    pos += part.length;
  }

  let bestIdat = mergedIdat;
  try {
    const rawScanlines = unzlibSync(mergedIdat);
    const recompressed = zlibSync(rawScanlines, { level: 9 });
    if (recompressed.length < bestIdat.length) {
      bestIdat = recompressed;
    }
  } catch {
    // Keep mergedIdat if stream uses non-standard zlib wrapper
  }

  const idatChunk = encodePngChunk('IDAT', bestIdat);
  const allParts = [PNG_SIG, ...keptBeforeIdat, idatChunk, ...keptAfterIdat];
  const totalLen = allParts.reduce((sum, p) => sum + p.length, 0);
  if (totalLen >= bytes.length) return bytes;

  const out = new Uint8Array(totalLen);
  let writePos = 0;
  for (const part of allParts) {
    out.set(part, writePos);
    writePos += part.length;
  }
  return out;
}

/**
 * Pure-TS lossless JPEG metadata stripper:
 * Removes EXIF/XMP (APP1), APP12, Photoshop IRB (APP13), and COM comments while keeping
 * JFIF (APP0), ICC profiles (APP2), tables, and scan bytes bit-for-bit intact.
 */
export function stripJpegMetadataLosslessInBrowser(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return bytes;
  }

  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let i = 2;

  while (i < bytes.length) {
    if (bytes[i] !== 0xff) return bytes;
    while (i < bytes.length && bytes[i] === 0xff) i++;
    if (i >= bytes.length) break;
    const marker = bytes[i++];

    if (marker === 0xda) {
      // SOS + remaining entropy-coded data untouched
      parts.push(new Uint8Array([0xff, marker]));
      parts.push(bytes.subarray(i));
      break;
    }
    if (marker === 0xd9) {
      parts.push(new Uint8Array([0xff, marker]));
      break;
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      parts.push(new Uint8Array([0xff, marker]));
      continue;
    }
    if (i + 2 > bytes.length) return bytes;
    const segLen = (bytes[i] << 8) | bytes[i + 1];
    if (segLen < 2 || i + segLen > bytes.length) return bytes;

    const shouldStrip =
      marker === 0xe1 || marker === 0xec || marker === 0xed || marker === 0xfe;
    if (!shouldStrip) {
      parts.push(new Uint8Array([0xff, marker]));
      parts.push(bytes.subarray(i, i + segLen));
    }
    i += segLen;
  }

  const totalLen = parts.reduce((sum, p) => sum + p.length, 0);
  if (totalLen >= bytes.length) return bytes;

  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

/**
 * Smart lossless image compression:
 * - On Desktop (Tauri): delegates to native Rust oxipng (PNG) / lossless JPEG optimizer
 * - On Web / Portable: runs pure-TS fflate lossless PNG / JPEG optimizer
 */
export async function compressImageLosslessSmart(
  bytes: Uint8Array,
  mimeType: string
): Promise<LosslessCompressionResult> {
  const originalBytes = bytes.byteLength;
  const nativeRes = await compressImageLosslessNative(bytes, mimeType);
  if (nativeRes) {
    const savedBytes = Math.max(0, originalBytes - nativeRes.compressedBytes);
    return {
      bytes: nativeRes.bytes,
      mimeType,
      originalBytes,
      compressedBytes: nativeRes.compressedBytes,
      savedBytes,
      savedPercent:
        originalBytes > 0 ? Math.round((savedBytes / originalBytes) * 1000) / 10 : 0,
      engine: nativeRes.engine,
    };
  }

  const lower = mimeType.toLowerCase();
  let optimized = bytes;
  let engine = 'passthrough';
  if (lower.includes('png') || isPngSignature(bytes)) {
    optimized = optimizePngLosslessInBrowser(bytes);
    engine = 'fflate-png-lossless';
  } else if (
    lower.includes('jpeg') ||
    lower.includes('jpg') ||
    (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8)
  ) {
    optimized = stripJpegMetadataLosslessInBrowser(bytes);
    engine = 'js-jpeg-lossless';
  }

  const compressedBytes = optimized.byteLength;
  const savedBytes = Math.max(0, originalBytes - compressedBytes);
  return {
    bytes: optimized,
    mimeType,
    originalBytes,
    compressedBytes,
    savedBytes,
    savedPercent:
      originalBytes > 0 ? Math.round((savedBytes / originalBytes) * 1000) / 10 : 0,
    engine,
  };
}

/**
 * Loads raw image bytes into an HTMLImageElement for Canvas operations.
 */
export async function decodeImageBytesToElement(
  bytes: Uint8Array,
  mimeType: string
): Promise<HTMLImageElement> {
  const blob = new Blob([bytes.slice().buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function canvasToBytes(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Uint8Array> {
  const safeMime =
    mimeType === 'image/jpeg' || mimeType === 'image/webp' || mimeType === 'image/png'
      ? mimeType
      : 'image/png';
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, safeMime, quality)
  );
  if (!blob) {
    throw new Error('浏览器导出图片数据失败');
  }
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Converts an image to high-quality visual-lossless WebP for maximum size reduction.
 */
export async function convertImageToWebp(
  bytes: Uint8Array,
  mimeType: string,
  quality: number = 0.88
): Promise<LosslessCompressionResult> {
  const img = await decodeImageBytesToElement(bytes, mimeType);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法初始化 Canvas 上下文');
  ctx.drawImage(img, 0, 0);

  const webpBytes = await canvasToBytes(canvas, 'image/webp', quality);
  const originalBytes = bytes.byteLength;
  const compressedBytes = webpBytes.byteLength;
  const savedBytes = Math.max(0, originalBytes - compressedBytes);
  return {
    bytes: webpBytes,
    mimeType: 'image/webp',
    originalBytes,
    compressedBytes,
    savedBytes,
    savedPercent:
      originalBytes > 0 ? Math.round((savedBytes / originalBytes) * 1000) / 10 : 0,
    engine: `webp-q${Math.round(quality * 100)}`,
  };
}

/**
 * Quantizes RGBA pixels into a compact 256-color indexed PNG (TinyPNG-style visual lossless)
 * using median-cut palette generation + fflate level-9 compression.
 * Preserves full alpha channel via tRNS chunk.
 */
export function quantizeRgbaToIndexedPng(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  maxColors: number = 256
): Uint8Array {
  const totalPixels = width * height;
  // Quantize into 5-bit per channel histogram buckets (15-bit key, max 32768 buckets) for fast median-cut
  const bucketMap = new Map<
    number,
    { rSum: number; gSum: number; bSum: number; aSum: number; count: number }
  >();
  const stride = totalPixels > 250_000 ? 2 : 1;
  for (let i = 0; i < totalPixels; i += stride) {
    const p = i * 4;
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    const a = rgba[p + 3];
    const key = ((r >> 3) << 12) | ((g >> 3) << 7) | ((b >> 3) << 2) | (a >> 6);
    const existing = bucketMap.get(key);
    if (existing) {
      existing.rSum += r;
      existing.gSum += g;
      existing.bSum += b;
      existing.aSum += a;
      existing.count += 1;
    } else {
      bucketMap.set(key, { rSum: r, gSum: g, bSum: b, aSum: a, count: 1 });
    }
  }

  interface ColorBucket {
    r: number;
    g: number;
    b: number;
    a: number;
    count: number;
  }

  const allBuckets: ColorBucket[] = [];
  for (const item of bucketMap.values()) {
    allBuckets.push({
      r: Math.round(item.rSum / item.count),
      g: Math.round(item.gSum / item.count),
      b: Math.round(item.bSum / item.count),
      a: Math.round(item.aSum / item.count),
      count: item.count,
    });
  }

  // Median-cut splitting boxes until <= maxColors
  const boxes: ColorBucket[][] = [allBuckets];
  while (boxes.length < maxColors) {
    let bestBoxIdx = -1;
    let bestScore = -1;
    let bestChannel: 'r' | 'g' | 'b' | 'a' = 'r';

    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (box.length <= 1) continue;
      let minR = 255,
        maxR = 0,
        minG = 255,
        maxG = 0,
        minB = 255,
        maxB = 0,
        minA = 255,
        maxA = 0;
      let pop = 0;
      for (const c of box) {
        if (c.r < minR) minR = c.r;
        if (c.r > maxR) maxR = c.r;
        if (c.g < minG) minG = c.g;
        if (c.g > maxG) maxG = c.g;
        if (c.b < minB) minB = c.b;
        if (c.b > maxB) maxB = c.b;
        if (c.a < minA) minA = c.a;
        if (c.a > maxA) maxA = c.a;
        pop += c.count;
      }
      const dR = maxR - minR;
      const dG = maxG - minG;
      const dB = maxB - minB;
      const dA = maxA - minA;
      const maxRange = Math.max(dR, dG, dB, dA);
      if (maxRange === 0) continue;
      const score = maxRange * Math.log2(pop + 1);
      if (score > bestScore) {
        bestScore = score;
        bestBoxIdx = i;
        bestChannel =
          maxRange === dG
            ? 'g'
            : maxRange === dR
              ? 'r'
              : maxRange === dB
                ? 'b'
                : 'a';
      }
    }

    if (bestBoxIdx === -1) break;
    const target = boxes[bestBoxIdx];
    target.sort((x, y) => x[bestChannel] - y[bestChannel]);
    const mid = Math.max(1, Math.floor(target.length / 2));
    boxes.splice(bestBoxIdx, 1, target.slice(0, mid), target.slice(mid));
  }

  const palette: Array<{ r: number; g: number; b: number; a: number }> = boxes.map(
    (box) => {
      let rS = 0,
        gS = 0,
        bS = 0,
        aS = 0,
        cnt = 0;
      for (const c of box) {
        rS += c.r * c.count;
        gS += c.g * c.count;
        bS += c.b * c.count;
        aS += c.a * c.count;
        cnt += c.count;
      }
      if (cnt === 0) return { r: 0, g: 0, b: 0, a: 255 };
      return {
        r: Math.round(rS / cnt),
        g: Math.round(gS / cnt),
        b: Math.round(bS / cnt),
        a: Math.round(aS / cnt),
      };
    }
  );
  if (palette.length === 0) palette.push({ r: 0, g: 0, b: 0, a: 255 });

  // Cache nearest palette index by 15-bit+2-bit alpha key for super-fast full-image mapping
  const nearestCache = new Map<number, number>();
  const findNearest = (r: number, g: number, b: number, a: number): number => {
    const key = ((r >> 3) << 12) | ((g >> 3) << 7) | ((b >> 3) << 2) | (a >> 6);
    const cached = nearestCache.get(key);
    if (cached !== undefined) return cached;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < palette.length; i++) {
      const c = palette[i];
      const dr = r - c.r;
      const dg = g - c.g;
      const db = b - c.b;
      const da = a - c.a;
      const dist = dr * dr * 2 + dg * dg * 4 + db * db + da * da * 3;
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
        if (dist === 0) break;
      }
    }
    nearestCache.set(key, bestIdx);
    return bestIdx;
  };

  // Encode PNG raw scanlines (1 filter byte 0 + width palette index bytes per row)
  const rowBytes = width + 1;
  const rawScanlines = new Uint8Array(height * rowBytes);
  for (let y = 0; y < height; y++) {
    const rowOff = y * rowBytes;
    rawScanlines[rowOff] = 0; // Filter None (best for indexed PNG)
    const srcRow = y * width * 4;
    for (let x = 0; x < width; x++) {
      const p = srcRow + x * 4;
      rawScanlines[rowOff + 1 + x] = findNearest(
        rgba[p],
        rgba[p + 1],
        rgba[p + 2],
        rgba[p + 3]
      );
    }
  }

  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, width);
  writeU32BE(ihdr, 4, height);
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 3; // color type 3 = indexed-color palette
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const plte = new Uint8Array(palette.length * 3);
  const trns = new Uint8Array(palette.length);
  let hasAlpha = false;
  for (let i = 0; i < palette.length; i++) {
    plte[i * 3] = palette[i].r;
    plte[i * 3 + 1] = palette[i].g;
    plte[i * 3 + 2] = palette[i].b;
    trns[i] = palette[i].a;
    if (palette[i].a < 255) hasAlpha = true;
  }

  const idat = zlibSync(rawScanlines, { level: 9 });
  const chunks = [
    PNG_SIG,
    encodePngChunk('IHDR', ihdr),
    encodePngChunk('PLTE', plte),
    ...(hasAlpha ? [encodePngChunk('tRNS', trns)] : []),
    encodePngChunk('IDAT', idat),
    encodePngChunk('IEND', new Uint8Array(0)),
  ];
  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/**
 * Visually lossless compression preserving original format:
 * - JPEG: high-quality re-encoding (default 82%, typically -60% to -80% with negligible visual diff)
 * - PNG: TinyPNG-style 256-color palette quantization (or lossless fallback if smaller)
 * - WebP: re-encoded at target quality
 * Never returns a file larger than the original.
 */
export async function compressImageVisuallyLossless(
  bytes: Uint8Array,
  mimeType: string,
  quality: number = 0.82
): Promise<LosslessCompressionResult> {
  const originalBytes = bytes.byteLength;
  const clampedQ = Math.max(0.5, Math.min(0.96, quality));
  const lower = mimeType.toLowerCase();

  const img = await decodeImageBytesToElement(bytes, mimeType);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法初始化压缩画布');
  ctx.drawImage(img, 0, 0);

  let candidateBytes: Uint8Array = bytes;
  let engine = 'visual-lossless';

  if (lower.includes('png') || isPngSignature(bytes)) {
    const imgData = ctx.getImageData(0, 0, w, h);
    const maxColors = Math.max(64, Math.min(256, Math.round(64 + ((clampedQ - 0.5) / 0.46) * 192)));
    const quantized = quantizeRgbaToIndexedPng(imgData.data, w, h, maxColors);
    const lossless = optimizePngLosslessInBrowser(bytes);
    if (quantized.byteLength < lossless.byteLength && quantized.byteLength < originalBytes) {
      candidateBytes = quantized;
      engine = `png-palette-${maxColors}c`;
    } else if (lossless.byteLength < originalBytes) {
      candidateBytes = lossless;
      engine = 'fflate-png-lossless';
    }
  } else if (lower.includes('webp')) {
    const reencoded = await canvasToBytes(canvas, 'image/webp', clampedQ);
    if (reencoded.byteLength < originalBytes) {
      candidateBytes = reencoded;
    }
    engine = `webp-q${Math.round(clampedQ * 100)}`;
  } else {
    const reencoded = await canvasToBytes(canvas, 'image/jpeg', clampedQ);
    if (reencoded.byteLength < originalBytes) {
      candidateBytes = reencoded;
    }
    engine = `jpeg-q${Math.round(clampedQ * 100)}`;
  }

  const compressedBytes = candidateBytes.byteLength;
  const savedBytes = Math.max(0, originalBytes - compressedBytes);
  return {
    bytes: candidateBytes,
    mimeType,
    originalBytes,
    compressedBytes,
    savedBytes,
    savedPercent:
      originalBytes > 0 ? Math.round((savedBytes / originalBytes) * 1000) / 10 : 0,
    engine,
  };
}

export interface NormalizedCropRect {
  /** Normalized 0..1 coordinates relative to displayed (oriented) image */
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Crops an image respecting current rotation/flip, returning encoded image bytes.
 */
export async function cropImageBytes(
  bytes: Uint8Array,
  mimeType: string,
  crop: NormalizedCropRect,
  options?: { rotation?: number; flipX?: boolean }
): Promise<{ bytes: Uint8Array; mimeType: string; width: number; height: number }> {
  const img = await decodeImageBytesToElement(bytes, mimeType);
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  const rotation = ((options?.rotation || 0) % 360 + 360) % 360;
  const flipX = Boolean(options?.flipX);

  const swapped = rotation === 90 || rotation === 270;
  const orientedW = swapped ? natH : natW;
  const orientedH = swapped ? natW : natH;

  // Render oriented source first so crop coordinates always match what the user sees
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = orientedW;
  srcCanvas.height = orientedH;
  const sCtx = srcCanvas.getContext('2d');
  if (!sCtx) throw new Error('无法初始化裁剪画布');

  sCtx.translate(orientedW / 2, orientedH / 2);
  if (flipX) sCtx.scale(-1, 1);
  if (rotation !== 0) sCtx.rotate((rotation * Math.PI) / 180);
  sCtx.drawImage(img, -natW / 2, -natH / 2);

  const sx = Math.max(0, Math.min(orientedW - 1, Math.round(crop.x * orientedW)));
  const sy = Math.max(0, Math.min(orientedH - 1, Math.round(crop.y * orientedH)));
  const sw = Math.max(1, Math.min(orientedW - sx, Math.round(crop.w * orientedW)));
  const sh = Math.max(1, Math.min(orientedH - sy, Math.round(crop.h * orientedH)));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = sw;
  outCanvas.height = sh;
  const oCtx = outCanvas.getContext('2d');
  if (!oCtx) throw new Error('无法初始化输出画布');
  oCtx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

  const outMime =
    mimeType === 'image/jpeg' || mimeType === 'image/webp' ? mimeType : 'image/png';
  const quality = outMime === 'image/png' ? undefined : 0.95;
  const outBytes = await canvasToBytes(outCanvas, outMime, quality);
  return { bytes: outBytes, mimeType: outMime, width: sw, height: sh };
}

/**
 * Pure pixel algorithm: removes light gray or colored semi-transparent watermarks
 * from white/light document scans & screenshots while keeping dark text & red official stamps sharp.
 */
export function removeDocumentWatermarkPixels(
  data: Uint8ClampedArray,
  options: { strength: number; preserveRedStamps?: boolean }
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data);
  const strength = Math.max(0, Math.min(100, options.strength));
  const preserveRedStamps = options.preserveRedStamps !== false;

  // Higher strength lowers luminance cutoff so darker watermarks get cleared
  const grayThreshold = 236 - strength * 1.05; // 50 -> ~183, 80 -> ~152
  const rampWidth = 28;
  const tintedThreshold = grayThreshold - 22;

  for (let i = 0; i < out.length; i += 4) {
    const a = out[i + 3];
    if (a === 0) continue;

    const r = out[i];
    const g = out[i + 1];
    const b = out[i + 2];

    // Preserve red official seals / handwritten red ink
    if (preserveRedStamps && r > 125 && r - g > 36 && r - b > 36) {
      continue;
    }

    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const chroma = maxC - minC;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;

    const isLightTintedWatermark = chroma > 14 && maxC > 160 && lum >= tintedThreshold;
    const effectiveThreshold = isLightTintedWatermark ? tintedThreshold : grayThreshold;

    if (lum >= effectiveThreshold) {
      const t = Math.min(1, (lum - effectiveThreshold) / rampWidth);
      const blend = t * t * (3 - 2 * t); // smoothstep for crisp anti-aliased text edges
      out[i] = Math.round(r + (255 - r) * blend);
      out[i + 1] = Math.round(g + (255 - g) * blend);
      out[i + 2] = Math.round(b + (255 - b) * blend);
    }
  }

  return out;
}

/**
 * Pure pixel algorithm: boundary-guided inward wavefront + harmonic diffusion inpainting.
 * Smoothly fills user-brushed watermark masks using surrounding image pixels.
 */
export function inpaintMaskedPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  mask: Uint8Array,
  refinementPasses: number = 16
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data);
  const total = width * height;
  if (mask.length < total) return out;

  // known[idx] === 1 means pixel has valid color; 0 means still needs filling
  const known = new Uint8Array(total);
  const maskedIndices: number[] = [];
  for (let idx = 0; idx < total; idx++) {
    if (mask[idx] > 0) {
      known[idx] = 0;
      maskedIndices.push(idx);
    } else {
      known[idx] = 1;
    }
  }
  if (maskedIndices.length === 0) return out;

  // Stage 1: peel boundary layer by layer inward until every masked pixel is initialized
  let remaining = maskedIndices;
  const dx = [-1, 1, 0, 0, -1, 1, -1, 1];
  const dy = [0, 0, -1, 1, -1, -1, 1, 1];
  const w8 = [1.4, 1.4, 1.4, 1.4, 1.0, 1.0, 1.0, 1.0];

  let safety = Math.max(width, height) + 2;
  while (remaining.length > 0 && safety-- > 0) {
    const nextRemaining: number[] = [];
    const filledThisRound: Array<{ idx: number; r: number; g: number; b: number; a: number }> = [];

    for (let k = 0; k < remaining.length; k++) {
      const idx = remaining[k];
      const x = idx % width;
      const y = (idx - x) / width;

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;
      let sumW = 0;

      for (let d = 0; d < 8; d++) {
        const nx = x + dx[d];
        const ny = y + dy[d];
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const nIdx = ny * width + nx;
        if (known[nIdx] === 1) {
          const wt = w8[d];
          const p = nIdx * 4;
          sumR += out[p] * wt;
          sumG += out[p + 1] * wt;
          sumB += out[p + 2] * wt;
          sumA += out[p + 3] * wt;
          sumW += wt;
        }
      }

      if (sumW > 0) {
        filledThisRound.push({
          idx,
          r: Math.round(sumR / sumW),
          g: Math.round(sumG / sumW),
          b: Math.round(sumB / sumW),
          a: Math.round(sumA / sumW),
        });
      } else {
        nextRemaining.push(idx);
      }
    }

    if (filledThisRound.length === 0) break;
    for (const item of filledThisRound) {
      const p = item.idx * 4;
      out[p] = item.r;
      out[p + 1] = item.g;
      out[p + 2] = item.b;
      out[p + 3] = item.a;
      known[item.idx] = 1;
    }
    remaining = nextRemaining;
  }

  // Stage 2: Jacobi harmonic diffusion strictly inside masked pixels for smooth transitions
  const buf = new Uint8ClampedArray(out);
  for (let pass = 0; pass < refinementPasses; pass++) {
    const src = pass % 2 === 0 ? out : buf;
    const dst = pass % 2 === 0 ? buf : out;

    for (let k = 0; k < maskedIndices.length; k++) {
      const idx = maskedIndices[k];
      const x = idx % width;
      const y = (idx - x) / width;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let count = 0;

      for (let d = 0; d < 4; d++) {
        const nx = x + dx[d];
        const ny = y + dy[d];
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const p = (ny * width + nx) * 4;
        sumR += src[p];
        sumG += src[p + 1];
        sumB += src[p + 2];
        count++;
      }
      if (count > 0) {
        const p = idx * 4;
        dst[p] = Math.round(sumR / count);
        dst[p + 1] = Math.round(sumG / count);
        dst[p + 2] = Math.round(sumB / count);
      }
    }
  }

  return refinementPasses % 2 === 1 ? buf : out;
}

export async function runDocumentWatermarkRemovalOnBytes(
  bytes: Uint8Array,
  mimeType: string,
  options: { strength: number; preserveRedStamps?: boolean }
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const img = await decodeImageBytesToElement(bytes, mimeType);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法初始化去水印画布');
  ctx.drawImage(img, 0, 0);
  const imgData = ctx.getImageData(0, 0, w, h);
  const cleaned = removeDocumentWatermarkPixels(imgData.data, options);
  imgData.data.set(cleaned);
  ctx.putImageData(imgData, 0, 0);

  const outMime =
    mimeType === 'image/jpeg' || mimeType === 'image/webp' ? mimeType : 'image/png';
  const outBytes = await canvasToBytes(
    canvas,
    outMime,
    outMime === 'image/png' ? undefined : 0.94
  );
  return { bytes: outBytes, mimeType: outMime };
}

export interface BrushStroke {
  /** Normalized 0..1 coordinates relative to image dimensions */
  points: Array<{ x: number; y: number }>;
  /** Normalized brush radius relative to max(width, height) */
  radiusRatio: number;
}

export async function runBrushWatermarkRemovalOnBytes(
  bytes: Uint8Array,
  mimeType: string,
  strokes: BrushStroke[]
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  if (strokes.length === 0) return { bytes, mimeType };
  const img = await decodeImageBytesToElement(bytes, mimeType);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法初始化去水印画布');
  ctx.drawImage(img, 0, 0);

  // Rasterize brush strokes into an offscreen alpha mask at native image resolution
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = w;
  maskCanvas.height = h;
  const mCtx = maskCanvas.getContext('2d');
  if (!mCtx) throw new Error('无法初始化选区遮罩');
  mCtx.lineCap = 'round';
  mCtx.lineJoin = 'round';
  mCtx.strokeStyle = '#ffffff';
  mCtx.fillStyle = '#ffffff';

  const baseDim = Math.max(w, h);
  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    const radius = Math.max(3, stroke.radiusRatio * baseDim);
    mCtx.lineWidth = radius * 2;
    if (stroke.points.length === 1) {
      const pt = stroke.points[0];
      mCtx.beginPath();
      mCtx.arc(pt.x * w, pt.y * h, radius, 0, Math.PI * 2);
      mCtx.fill();
    } else {
      mCtx.beginPath();
      mCtx.moveTo(stroke.points[0].x * w, stroke.points[0].y * h);
      for (let i = 1; i < stroke.points.length; i++) {
        mCtx.lineTo(stroke.points[i].x * w, stroke.points[i].y * h);
      }
      mCtx.stroke();
    }
  }

  const maskRgba = mCtx.getImageData(0, 0, w, h).data;
  const binaryMask = new Uint8Array(w * h);
  for (let idx = 0; idx < w * h; idx++) {
    binaryMask[idx] = maskRgba[idx * 4 + 3] > 20 ? 1 : 0;
  }

  const imgData = ctx.getImageData(0, 0, w, h);
  const repaired = inpaintMaskedPixels(imgData.data, w, h, binaryMask, 18);
  imgData.data.set(repaired);
  ctx.putImageData(imgData, 0, 0);

  const outMime =
    mimeType === 'image/jpeg' || mimeType === 'image/webp' ? mimeType : 'image/png';
  const outBytes = await canvasToBytes(
    canvas,
    outMime,
    outMime === 'image/png' ? undefined : 0.94
  );
  return { bytes: outBytes, mimeType: outMime };
}
