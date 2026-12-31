import { Gunzip, gunzipSync } from 'fflate';

export function isSvgzFileName(nameOrPath?: string): boolean {
  return /\.svgz$/i.test((nameOrPath || '').trim());
}

export function isGzipBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/**
 * Normalizes modest image bytes for browser rendering synchronously.
 * Browsers do not automatically gunzip local Blob/data URLs for `.svgz` files,
 * so gzip-compressed SVG bytes (magic header 0x1F 0x8B) are transparently decompressed
 * into standard UTF-8 SVG bytes with MIME type `image/svg+xml`.
 */
export function normalizeImageBytesForDisplay(
  bytes: Uint8Array,
  mimeType: string,
  fileNameOrPath?: string
): { bytes: Uint8Array; mimeType: string; wasSvgz: boolean } {
  const looksSvgz =
    isSvgzFileName(fileNameOrPath) ||
    (mimeType === 'image/svg+xml' && isGzipBytes(bytes));

  if (!looksSvgz) {
    return { bytes, mimeType, wasSvgz: false };
  }

  if (isGzipBytes(bytes)) {
    try {
      const decompressed = gunzipSync(bytes);
      return {
        bytes: decompressed,
        mimeType: 'image/svg+xml',
        wasSvgz: true,
      };
    } catch {
      return { bytes, mimeType: 'image/svg+xml', wasSvgz: true };
    }
  }

  return { bytes, mimeType: 'image/svg+xml', wasSvgz: true };
}

function base64ToUint8Array(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Decodes an array of ASCII base64 string chunks into raw bytes without ever
 * concatenating them into one giant JS string (avoids V8 string length limits on >100MB PNGs).
 */
function decodeBase64ChunksToBytes(chunks: string[]): Uint8Array {
  const decodedParts: Uint8Array[] = [];
  let totalDecodedLen = 0;
  let carry = '';
  const SLICE_SIZE = 256 * 1024; // multiple of 4

  const flushClean = (clean: string) => {
    const usableLen = clean.length - (clean.length % 4);
    if (usableLen > 0) {
      const part = base64ToUint8Array(clean.slice(0, usableLen));
      decodedParts.push(part);
      totalDecodedLen += part.byteLength;
    }
    carry = clean.slice(usableLen);
  };

  for (const raw of chunks) {
    const cleaned = raw.replace(/\s+/g, '');
    if (!cleaned) continue;
    let combined = carry + cleaned;
    carry = '';
    while (combined.length >= SLICE_SIZE) {
      const piece = combined.slice(0, SLICE_SIZE);
      combined = combined.slice(SLICE_SIZE);
      const part = base64ToUint8Array(piece);
      decodedParts.push(part);
      totalDecodedLen += part.byteLength;
    }
    if (combined.length > 0) {
      flushClean(combined);
    }
  }

  if (carry.length > 0) {
    const padLen = (4 - (carry.length % 4)) % 4;
    const part = base64ToUint8Array(carry + '='.repeat(padLen));
    decodedParts.push(part);
    totalDecodedLen += part.byteLength;
  }

  const out = new Uint8Array(totalDecodedLen);
  let offset = 0;
  for (const part of decodedParts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

/**
 * If a `data:image/svg+xml;base64,...` (or `data:application/octet-stream;base64,...` from a `.svgz` file)
 * carries gzip-compressed SVG bytes, decompresses it into a browser-renderable `data:image/svg+xml;base64,...`.
 */
export function normalizeImageDataUrlForDisplay(
  dataUrl: string,
  fileNameOrPath?: string
): string {
  if (!dataUrl || !dataUrl.startsWith('data:')) return dataUrl;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return dataUrl;
  const header = dataUrl.slice(0, commaIdx);
  if (!header.includes(';base64')) return dataUrl;

  const isSvgMime = header.toLowerCase().includes('image/svg+xml');
  const isSvgzHint = isSvgzFileName(fileNameOrPath);
  if (!isSvgMime && !isSvgzHint) return dataUrl;

  const payload = dataUrl.slice(commaIdx + 1).trim();
  if (!payload) return dataUrl;

  try {
    const rawBytes = base64ToUint8Array(payload);
    if (!isGzipBytes(rawBytes)) {
      if (isSvgzHint && !isSvgMime) {
        return `data:image/svg+xml;base64,${payload}`;
      }
      return dataUrl;
    }
    const decompressed = gunzipSync(rawBytes);
    return `data:image/svg+xml;base64,${uint8ArrayToBase64(decompressed)}`;
  } catch {
    return dataUrl;
  }
}

export interface SvgzStreamProgress {
  decompressedBytes: number;
  embeddedImageCount: number;
  optimizedImageCount: number;
  savedBytes: number;
}

export interface SvgzStreamLoadResult {
  bytes: Uint8Array;
  mimeType: 'image/svg+xml';
  wasSvgz: boolean;
  decompressedBytes: number;
  embeddedImageCount: number;
  optimizedImageCount: number;
  savedBytes: number;
}

export type EmbeddedBitmapDownsampler = (
  rawImageBytes: Uint8Array,
  sourceMime: string,
  maxDimension: number
) => Promise<{ dataUrl: string } | null>;

/**
 * Browser-side bitmap downsampler for oversized embedded PNG/JPEG data URIs inside huge SVGs
 * (e.g. Adobe Illustrator exports containing 40-110MB 8K PNGs that break Chromium's 10MB libxml2 attribute limit).
 */
export async function downsampleEmbeddedBitmapInBrowser(
  rawImageBytes: Uint8Array,
  sourceMime: string,
  maxDimension = 1280
): Promise<{ dataUrl: string } | null> {
  if (typeof Blob === 'undefined' || typeof createImageBitmap === 'undefined') {
    return null;
  }
  const blob = new Blob([rawImageBytes.buffer as ArrayBuffer], { type: sourceMime });
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(blob);
    const srcW = bitmap.width;
    const srcH = bitmap.height;
    if (srcW <= 0 || srcH <= 0) return null;

    const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));

    let outBlob: Blob | null = null;
    if (typeof OffscreenCanvas !== 'undefined') {
      const canvas = new OffscreenCanvas(dstW, dstH);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, dstW, dstH);
        try {
          outBlob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 });
        } catch {
          outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
        }
      }
    } else if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = dstW;
      canvas.height = dstH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, dstW, dstH);
        outBlob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/webp', 0.8)
        );
      }
    }

    if (!outBlob) return null;
    const outBytes = new Uint8Array(await outBlob.arrayBuffer());
    const outMime = outBlob.type || 'image/webp';
    return {
      dataUrl: `data:${outMime};base64,${uint8ArrayToBase64(outBytes)}`,
    };
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

function concatByteChunks(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

const DATA_IMAGE_MARKER = 'data:image/';
const TEXT_ENCODER = new TextEncoder();

/**
 * Streams a `.svgz` (or `.svg`) ReadableStream<Uint8Array>, transparently gunzipping it
 * using native C++ `DecompressionStream('gzip')` (with fflate streaming fallback) and
 * downsampling oversized embedded raster data URIs (>= 512KB) on the fly.
 *
 * This prevents OOM, avoids V8's ~512MB string length crash, and keeps every XML attribute
 * well below Chromium/libxml2's 10MB attribute parser limit so even 500MB+ Illustrator SVGZ
 * files render cleanly and smoothly.
 */
export async function loadSvgzStreamForDisplay(
  inputStream: ReadableStream<Uint8Array>,
  options?: {
    downsampleThresholdChars?: number;
    maxBitmapDimension?: number;
    downsampler?: EmbeddedBitmapDownsampler;
    onProgress?: (progress: SvgzStreamProgress) => void;
    signal?: AbortSignal;
  }
): Promise<SvgzStreamLoadResult> {
  const thresholdChars = options?.downsampleThresholdChars ?? 512 * 1024;
  const maxDim = options?.maxBitmapDimension ?? 1280;
  const downsampler = options?.downsampler ?? downsampleEmbeddedBitmapInBrowser;
  const signal = options?.signal;

  const reader = inputStream.getReader();
  const firstRead = await reader.read();
  if (firstRead.done || !firstRead.value) {
    return {
      bytes: new Uint8Array(0),
      mimeType: 'image/svg+xml',
      wasSvgz: false,
      decompressedBytes: 0,
      embeddedImageCount: 0,
      optimizedImageCount: 0,
      savedBytes: 0,
    };
  }

  const firstChunk = firstRead.value;
  const wasGzip = isGzipBytes(firstChunk);

  // Re-wrap stream with peeked first chunk
  const replayStream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(firstChunk);
    },
    async pull(controller) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => {});
        controller.error(new DOMException('Aborted', 'AbortError'));
        return;
      }
      const { done, value } = await reader.read();
      if (done) {
        controller.close();
      } else if (value) {
        controller.enqueue(value);
      }
    },
    cancel() {
      return reader.cancel().catch(() => {});
    },
  });

  // Pipe through native C++ DecompressionStream('gzip') when available; fallback to fflate streaming Gunzip
  let plainStream: ReadableStream<Uint8Array>;
  if (!wasGzip) {
    plainStream = replayStream;
  } else if (typeof DecompressionStream !== 'undefined') {
    plainStream = replayStream.pipeThrough(
      new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>
    );
  } else {
    const srcReader = replayStream.getReader();
    plainStream = new ReadableStream<Uint8Array>({
      start(controller) {
        const gunzip = new Gunzip((chunk) => {
          if (chunk.byteLength > 0) {
            controller.enqueue(chunk.slice());
          }
        });
        (async () => {
          try {
            while (true) {
              const { done, value } = await srcReader.read();
              if (done) {
                gunzip.push(new Uint8Array(0), true);
                controller.close();
                break;
              }
              if (value) {
                gunzip.push(value, false);
              }
            }
          } catch (err) {
            controller.error(err);
          }
        })();
      },
      cancel() {
        return srcReader.cancel().catch(() => {});
      },
    });
  }

  const outByteChunks: Uint8Array[] = [];
  let decompressedBytes = 0;
  let embeddedImageCount = 0;
  let optimizedImageCount = 0;
  let savedBytes = 0;
  let lastProgressAt = 0;

  const emitProgress = (force = false) => {
    if (!options?.onProgress) return;
    const now = Date.now();
    if (!force && now - lastProgressAt < 120) return;
    lastProgressAt = now;
    options.onProgress({
      decompressedBytes,
      embeddedImageCount,
      optimizedImageCount,
      savedBytes,
    });
  };

  // Native streaming UTF-8 decoder safely preserves multi-byte characters (e.g. Chinese layer names)
  // across arbitrary chunk boundaries, and TextEncoder is SIMD-accelerated in V8/Chromium.
  const utf8Decoder = new TextDecoder('utf-8');
  const writeUtf8 = (s: string) => {
    if (!s) return;
    outByteChunks.push(TEXT_ENCODER.encode(s));
  };

  let inDataUri = false;
  let dataUriQuote = '"';
  let dataUriHeader = '';
  let dataUriBase64Chunks: string[] = [];
  let dataUriBase64Len = 0;
  let pendingTail = '';

  const flushCompletedDataUri = async () => {
    embeddedImageCount++;
    const fullHeader = dataUriHeader;
    const rawChunks = dataUriBase64Chunks;
    const rawLen = dataUriBase64Len;

    // Reset state immediately so GC can reclaim if aborted
    inDataUri = false;
    dataUriHeader = '';
    dataUriBase64Chunks = [];
    dataUriBase64Len = 0;

    const mimeMatch = fullHeader.match(/^data:(image\/[a-z0-9.+-]+);base64,$/i);
    const sourceMime = mimeMatch?.[1]?.toLowerCase() || '';
    const isRasterBitmap =
      sourceMime === 'image/png' ||
      sourceMime === 'image/jpeg' ||
      sourceMime === 'image/jpg' ||
      sourceMime === 'image/webp' ||
      sourceMime === 'image/bmp';

    if (isRasterBitmap && rawLen >= thresholdChars) {
      // Adaptive dimension cap when file has many oversized images
      const effectiveMaxDim =
        rawLen > 20 * 1024 * 1024 ? Math.min(maxDim, 1024) : maxDim;
      try {
        const rawBytes = decodeBase64ChunksToBytes(rawChunks);
        const downsampled = await downsampler(rawBytes, sourceMime, effectiveMaxDim);
        if (downsampled && downsampled.dataUrl.length < fullHeader.length + rawLen) {
          optimizedImageCount++;
          savedBytes += fullHeader.length + rawLen - downsampled.dataUrl.length;
          outByteChunks.push(TEXT_ENCODER.encode(downsampled.dataUrl));
          emitProgress(true);
          return;
        }
      } catch {
        // Fall through to original data if downsampling fails
      }
    }

    // Keep small or non-raster data URI verbatim
    writeUtf8(fullHeader);
    for (const c of rawChunks) {
      writeUtf8(c);
    }
  };

  const plainReader = plainStream.getReader();
  try {
    while (true) {
      if (signal?.aborted) {
        await plainReader.cancel().catch(() => {});
        throw new DOMException('Aborted', 'AbortError');
      }
      const { done, value } = await plainReader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      decompressedBytes += value.byteLength;
      const chunkStr = utf8Decoder.decode(value, { stream: true });
      const s = pendingTail + chunkStr;
      pendingTail = '';

      let pos = 0;
      const len = s.length;

      while (pos < len) {
        if (!inDataUri) {
          const markerIdx = s.indexOf(DATA_IMAGE_MARKER, pos);
          if (markerIdx === -1) {
            // Keep last 48 chars as pendingTail in case `data:image/png;base64,` spans chunk boundary
            const keepFrom = Math.max(pos, len - 48);
            if (keepFrom > pos) {
              writeUtf8(s.slice(pos, keepFrom));
            }
            pendingTail = s.slice(keepFrom);
            pos = len;
            break;
          }

          // Need header up to comma (e.g. `data:image/png;base64,`)
          const commaIdx = s.indexOf(',', markerIdx);
          if (commaIdx === -1) {
            if (len - markerIdx < 64) {
              // Header might be split across chunks
              if (markerIdx > pos) writeUtf8(s.slice(pos, markerIdx));
              pendingTail = s.slice(markerIdx);
              pos = len;
              break;
            }
            // Not a valid data URI header; emit past marker
            writeUtf8(s.slice(pos, markerIdx + DATA_IMAGE_MARKER.length));
            pos = markerIdx + DATA_IMAGE_MARKER.length;
            continue;
          }

          const header = s.slice(markerIdx, commaIdx + 1);
          if (!/^data:image\/[a-z0-9.+-]+;base64,$/i.test(header)) {
            writeUtf8(s.slice(pos, commaIdx + 1));
            pos = commaIdx + 1;
            continue;
          }

          // Determine enclosing quote character (defaults to ")
          const prevChar = markerIdx > 0 ? s[markerIdx - 1] : '"';
          dataUriQuote = prevChar === "'" ? "'" : '"';

          if (markerIdx > pos) {
            writeUtf8(s.slice(pos, markerIdx));
          }
          inDataUri = true;
          dataUriHeader = header;
          dataUriBase64Chunks = [];
          dataUriBase64Len = 0;
          pos = commaIdx + 1;
        } else {
          // Inside base64 data URI — find closing quote or CSS `)`
          const quoteIdx = s.indexOf(dataUriQuote, pos);
          if (quoteIdx === -1) {
            const slice = s.slice(pos);
            if (slice.length > 0) {
              dataUriBase64Chunks.push(slice);
              dataUriBase64Len += slice.length;
            }
            pos = len;
            break;
          }

          const finalSlice = s.slice(pos, quoteIdx);
          if (finalSlice.length > 0) {
            dataUriBase64Chunks.push(finalSlice);
            dataUriBase64Len += finalSlice.length;
          }
          await flushCompletedDataUri();
          pos = quoteIdx;
        }
      }

      emitProgress(false);
    }

    const trailingDecoded = utf8Decoder.decode();
    if (trailingDecoded) {
      pendingTail += trailingDecoded;
    }
    if (inDataUri) {
      await flushCompletedDataUri();
    }
    if (pendingTail) {
      writeUtf8(pendingTail);
      pendingTail = '';
    }
  } finally {
    plainReader.releaseLock();
  }

  emitProgress(true);

  return {
    bytes: concatByteChunks(outByteChunks),
    mimeType: 'image/svg+xml',
    wasSvgz: wasGzip,
    decompressedBytes,
    embeddedImageCount,
    optimizedImageCount,
    savedBytes,
  };
}

/**
 * Inspects an SVG byte buffer in an off-screen DOM node to compute the true visual bounding box
 * (`getBBox()`) of all rendered layers. Useful for Illustrator exports whose artboard `viewBox`
 * (e.g. `0 0 34 36`) clips artwork scattered across a much larger canvas.
 */
export function buildExpandedCanvasSvgBytes(
  svgBytes: Uint8Array
): { bytes: Uint8Array; origViewBox: string | null; expandedViewBox: string } | null {
  if (typeof document === 'undefined' || typeof DOMParser === 'undefined') return null;
  try {
    const svgText = new TextDecoder('utf-8').decode(svgBytes);
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgText, 'image/svg+xml');
    const svgEl = doc.documentElement;
    if (!svgEl || svgEl.tagName.toLowerCase() !== 'svg') return null;
    if (doc.querySelector('parsererror')) return null;

    const origViewBox = svgEl.getAttribute('viewBox');

    const host = document.createElement('div');
    host.style.cssText =
      'position:fixed;left:-99999px;top:-99999px;width:1000px;height:1000px;visibility:hidden;pointer-events:none;overflow:visible;';
    const imported = document.importNode(svgEl, true) as unknown as SVGSVGElement;
    host.appendChild(imported);
    document.body.appendChild(host);

    let bbox: DOMRect | null = null;
    try {
      bbox = imported.getBBox();
    } finally {
      document.body.removeChild(host);
    }

    if (!bbox || !Number.isFinite(bbox.width) || !Number.isFinite(bbox.height)) return null;
    if (bbox.width <= 0 || bbox.height <= 0) return null;

    const pad = Math.max(8, Math.round(Math.max(bbox.width, bbox.height) * 0.02));
    const vx = Math.floor(bbox.x - pad);
    const vy = Math.floor(bbox.y - pad);
    const vw = Math.ceil(bbox.width + pad * 2);
    const vh = Math.ceil(bbox.height + pad * 2);
    const expandedViewBox = `${vx} ${vy} ${vw} ${vh}`;

    // Rewrite root <svg ...> tag cleanly without serializing the entire huge DOM tree
    const nextText = svgText.replace(/<svg\b([^>]*)>/i, (full, attrs: string) => {
      let nextAttrs = attrs
        .replace(/\bviewBox\s*=\s*["'][^"']*["']/i, '')
        .replace(/\bwidth\s*=\s*["'][^"']*["']/i, '')
        .replace(/\bheight\s*=\s*["'][^"']*["']/i, '')
        .trim();
      const targetMax = 2400;
      const scale = Math.min(1, targetMax / Math.max(vw, vh));
      const renderW = Math.max(1, Math.round(vw * scale));
      const renderH = Math.max(1, Math.round(vh * scale));
      return `<svg ${nextAttrs} viewBox="${expandedViewBox}" width="${renderW}" height="${renderH}">`;
    });

    return {
      bytes: TEXT_ENCODER.encode(nextText),
      origViewBox,
      expandedViewBox,
    };
  } catch {
    return null;
  }
}
