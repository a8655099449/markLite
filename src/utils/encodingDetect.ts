import type { TextFileEncoding } from '../types/editor';

export interface DecodedTextResult {
  text: string;
  encoding: TextFileEncoding;
  truncatedBytes?: number;
}

/**
 * Soft DOM budget (1.5 MB) for giant `.log` / `.txt` files so rendering never freezes the UI.
 */
export const DEFAULT_LARGE_TEXT_MAX_BYTES = 1_536_000;

function hasUtf8Bom(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
}

function hasUtf16LeBom(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe;
}

function hasUtf16BeBom(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff;
}

/**
 * Heuristic check for BOM-less UTF-16LE / UTF-16BE (common in Windows PowerShell / event logs).
 */
function detectBomlessUtf16(bytes: Uint8Array): 'UTF-16LE' | 'UTF-16BE' | null {
  const sampleLen = Math.min(bytes.length, 512);
  if (sampleLen < 8 || sampleLen % 2 !== 0) return null;
  let evenNulls = 0;
  let oddNulls = 0;
  const pairs = sampleLen >> 1;
  for (let i = 0; i < sampleLen; i += 2) {
    if (bytes[i] === 0) evenNulls += 1;
    if (bytes[i + 1] === 0) oddNulls += 1;
  }
  if (oddNulls >= pairs * 0.6 && evenNulls <= pairs * 0.05) {
    return 'UTF-16LE';
  }
  if (evenNulls >= pairs * 0.6 && oddNulls <= pairs * 0.05) {
    return 'UTF-16BE';
  }
  return null;
}

/**
 * Auto-detects UTF-8, UTF-8 BOM, UTF-16LE, UTF-16BE, and Chinese GB18030/GBK text encodings
 * using native WebView / browser / Node `TextDecoder` without adding heavy CJK table dependencies.
 */
export function decodeTextBufferWithEncoding(
  rawBytes: Uint8Array,
  options?: { maxBytes?: number }
): DecodedTextResult {
  const maxBytes = options?.maxBytes ?? DEFAULT_LARGE_TEXT_MAX_BYTES;
  let bytes = rawBytes;
  let truncatedBytes: number | undefined;

  if (maxBytes > 0 && rawBytes.length > maxBytes) {
    // Align slice to even byte boundary in case of UTF-16
    const cut = maxBytes - (maxBytes % 2);
    bytes = rawBytes.subarray(0, cut);
    truncatedBytes = rawBytes.length;
  }

  if (bytes.length === 0) {
    return { text: '', encoding: 'UTF-8' };
  }

  if (hasUtf8Bom(bytes)) {
    const body = bytes.subarray(3);
    const text = new TextDecoder('utf-8', { fatal: false }).decode(body);
    return { text, encoding: 'UTF-8 BOM', truncatedBytes };
  }

  if (hasUtf16LeBom(bytes)) {
    const body = bytes.subarray(2);
    const text = new TextDecoder('utf-16le', { fatal: false }).decode(body);
    return { text, encoding: 'UTF-16LE', truncatedBytes };
  }

  if (hasUtf16BeBom(bytes)) {
    const body = bytes.subarray(2);
    const text = new TextDecoder('utf-16be', { fatal: false }).decode(body);
    return { text, encoding: 'UTF-16BE', truncatedBytes };
  }

  const bomless16 = detectBomlessUtf16(bytes);
  if (bomless16) {
    const decoderLabel = bomless16 === 'UTF-16LE' ? 'utf-16le' : 'utf-16be';
    const text = new TextDecoder(decoderLabel, { fatal: false }).decode(bytes);
    return { text, encoding: bomless16, truncatedBytes };
  }

  // Strict UTF-8 check (trim up to 3 trailing incomplete bytes if truncated)
  const probeBytes =
    truncatedBytes !== undefined && bytes.length > 4
      ? trimIncompleteUtf8Tail(bytes)
      : bytes;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(probeBytes);
    return { text, encoding: 'UTF-8', truncatedBytes };
  } catch {
    // Invalid UTF-8 sequence -> decode as GB18030 (superset of GBK & GB2312)
    try {
      const gbkText = new TextDecoder('gb18030', { fatal: false }).decode(bytes);
      return { text: gbkText, encoding: 'GB18030', truncatedBytes };
    } catch {
      const fallback = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      return { text: fallback, encoding: 'UTF-8', truncatedBytes };
    }
  }
}

function trimIncompleteUtf8Tail(bytes: Uint8Array): Uint8Array {
  const len = bytes.length;
  for (let back = 1; back <= 3 && back < len; back++) {
    const b = bytes[len - back];
    if ((b & 0xc0) === 0x80) {
      continue;
    }
    // Found leading byte
    let expectedLen = 1;
    if ((b & 0xe0) === 0xc0) expectedLen = 2;
    else if ((b & 0xf0) === 0xe0) expectedLen = 3;
    else if ((b & 0xf8) === 0xf0) expectedLen = 4;
    if (back < expectedLen) {
      return bytes.subarray(0, len - back);
    }
    break;
  }
  return bytes;
}

/**
 * Encodes text into bytes honoring UTF-8, UTF-8 BOM, UTF-16LE, or UTF-16BE.
 * Note: `TextEncoder` only natively outputs UTF-8; for GB18030 files edited in-app,
 * saving defaults to UTF-8 unless explicitly exported, or preserves UTF-8 BOM / UTF-16 BOM.
 */
export function encodeTextWithEncoding(
  text: string,
  encoding: TextFileEncoding = 'UTF-8'
): Uint8Array {
  if (encoding === 'UTF-8 BOM') {
    const utf8 = new TextEncoder().encode(text);
    const out = new Uint8Array(utf8.length + 3);
    out[0] = 0xef;
    out[1] = 0xbb;
    out[2] = 0xbf;
    out.set(utf8, 3);
    return out;
  }

  if (encoding === 'UTF-16LE') {
    const out = new Uint8Array(2 + text.length * 2);
    out[0] = 0xff;
    out[1] = 0xfe;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      out[2 + i * 2] = code & 0xff;
      out[2 + i * 2 + 1] = (code >> 8) & 0xff;
    }
    return out;
  }

  if (encoding === 'UTF-16BE') {
    const out = new Uint8Array(2 + text.length * 2);
    out[0] = 0xfe;
    out[1] = 0xff;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      out[2 + i * 2] = (code >> 8) & 0xff;
      out[2 + i * 2 + 1] = code & 0xff;
    }
    return out;
  }

  return new TextEncoder().encode(text);
}

/**
 * Formats or minifies a JSON document string cleanly. Throws a descriptive Chinese error if invalid JSON.
 */
export function formatJsonContent(source: string, minify: boolean = false): string {
  try {
    const parsed = JSON.parse(source);
    return minify ? `${JSON.stringify(parsed)}\n` : `${JSON.stringify(parsed, null, 2)}\n`;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '语法错误';
    throw new Error(`JSON 解析失败：${msg}`);
  }
}
