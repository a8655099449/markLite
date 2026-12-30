import { gunzipSync } from 'fflate';

export function isSvgzFileName(nameOrPath?: string): boolean {
  return /\.svgz$/i.test((nameOrPath || '').trim());
}

export function isGzipBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/**
 * Normalizes image bytes for browser rendering.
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
      // Fallback gracefully if bytes are corrupted or not valid gzip
      return { bytes, mimeType: 'image/svg+xml', wasSvgz: true };
    }
  }

  // Plain uncompressed SVG saved with .svgz extension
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
