import { inflateSync, zlibSync } from 'fflate';

export type PlistValue =
  | null
  | boolean
  | number
  | string
  | Date
  | Uint8Array
  | PlistValue[]
  | { [key: string]: PlistValue };

const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
const asciiDecoder = new TextDecoder('ascii', { fatal: false });

function decodeUtf16Be(bytes: Uint8Array): string {
  const chars: string[] = [];
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    chars.push(String.fromCharCode((bytes[i] << 8) | bytes[i + 1]));
  }
  return chars.join('');
}

function readBigUint(bytes: Uint8Array, offset: number, length: number): number {
  let result = 0;
  for (let i = 0; i < length; i += 1) {
    result = result * 256 + bytes[offset + i];
  }
  return result;
}

function readSignedInt(bytes: Uint8Array, offset: number, length: number): number {
  if (length === 1) return bytes[offset];
  if (length === 2) return (bytes[offset] << 8) | bytes[offset + 1];
  if (length === 4) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 4);
    return view.getInt32(0, false);
  }
  if (length === 8) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 8);
    const hi = view.getInt32(0, false);
    const lo = view.getUint32(4, false);
    return hi * 0x100000000 + lo;
  }
  return readBigUint(bytes, offset, length);
}

/**
 * Parses an Apple Binary Property List (`bplist00`) buffer into JS values.
 */
export function parseBinaryPlist(bytes: Uint8Array): PlistValue {
  if (bytes.length < 40) {
    throw new Error('二进制 Plist 文件过短');
  }
  const magic = asciiDecoder.decode(bytes.subarray(0, 8));
  if (!magic.startsWith('bplist0')) {
    throw new Error('不是有效的 bplist00 格式');
  }

  // Trailer is the last 32 bytes
  const trailerOffset = bytes.length - 32;
  const offsetIntSize = bytes[trailerOffset + 6];
  const objectRefSize = bytes[trailerOffset + 7];
  const numObjects = readBigUint(bytes, trailerOffset + 8, 8);
  const topObject = readBigUint(bytes, trailerOffset + 16, 8);
  const offsetTableOffset = readBigUint(bytes, trailerOffset + 24, 8);

  if (
    offsetIntSize < 1 ||
    offsetIntSize > 8 ||
    objectRefSize < 1 ||
    objectRefSize > 8 ||
    numObjects <= 0 ||
    numObjects > 500000 ||
    offsetTableOffset + numObjects * offsetIntSize > trailerOffset
  ) {
    throw new Error('二进制 Plist 尾部元数据越界');
  }

  const offsets = new Array<number>(numObjects);
  for (let i = 0; i < numObjects; i += 1) {
    offsets[i] = readBigUint(bytes, offsetTableOffset + i * offsetIntSize, offsetIntSize);
  }

  const readLengthAndAdvance = (
    markerInfo: number,
    cursor: number
  ): { length: number; nextCursor: number } => {
    if (markerInfo !== 0x0f) {
      return { length: markerInfo, nextCursor: cursor };
    }
    const intMarker = bytes[cursor];
    const intType = (intMarker & 0xf0) >> 4;
    if (intType !== 0x1) {
      throw new Error('bplist 变长整数标记无效');
    }
    const byteCount = 1 << (intMarker & 0x0f);
    const length = readBigUint(bytes, cursor + 1, byteCount);
    return { length, nextCursor: cursor + 1 + byteCount };
  };

  const visiting = new Set<number>();
  const cache = new Map<number, PlistValue>();

  const parseObject = (objIndex: number): PlistValue => {
    if (objIndex < 0 || objIndex >= numObjects) return null;
    if (cache.has(objIndex)) return cache.get(objIndex)!;
    if (visiting.has(objIndex)) return null;
    visiting.add(objIndex);

    const offset = offsets[objIndex];
    if (offset < 8 || offset >= offsetTableOffset) {
      visiting.delete(objIndex);
      return null;
    }

    const marker = bytes[offset];
    const objType = (marker & 0xf0) >> 4;
    const objInfo = marker & 0x0f;
    let value: PlistValue = null;

    switch (objType) {
      case 0x0: {
        if (objInfo === 0x08) value = false;
        else if (objInfo === 0x09) value = true;
        else value = null;
        break;
      }
      case 0x1: {
        const byteCount = 1 << objInfo;
        if (offset + 1 + byteCount <= offsetTableOffset) {
          value = readSignedInt(bytes, offset + 1, byteCount);
        }
        break;
      }
      case 0x2: {
        const byteCount = 1 << objInfo;
        if (offset + 1 + byteCount <= offsetTableOffset) {
          const view = new DataView(bytes.buffer, bytes.byteOffset + offset + 1, byteCount);
          value = byteCount === 4 ? view.getFloat32(0, false) : view.getFloat64(0, false);
        }
        break;
      }
      case 0x3: {
        // Apple Cocoa epoch: 2001-01-01T00:00:00Z
        if (offset + 9 <= offsetTableOffset) {
          const view = new DataView(bytes.buffer, bytes.byteOffset + offset + 1, 8);
          const sec = view.getFloat64(0, false);
          value = new Date(Date.UTC(2001, 0, 1) + sec * 1000);
        }
        break;
      }
      case 0x4: {
        const { length, nextCursor } = readLengthAndAdvance(objInfo, offset + 1);
        const end = Math.min(offsetTableOffset, nextCursor + length);
        value = bytes.subarray(nextCursor, end).slice();
        break;
      }
      case 0x5: {
        const { length, nextCursor } = readLengthAndAdvance(objInfo, offset + 1);
        const end = Math.min(offsetTableOffset, nextCursor + length);
        value = utf8Decoder.decode(bytes.subarray(nextCursor, end));
        break;
      }
      case 0x6: {
        const { length, nextCursor } = readLengthAndAdvance(objInfo, offset + 1);
        const end = Math.min(offsetTableOffset, nextCursor + length * 2);
        value = decodeUtf16Be(bytes.subarray(nextCursor, end));
        break;
      }
      case 0x8: {
        // UID
        const byteCount = objInfo + 1;
        value = readBigUint(bytes, offset + 1, byteCount);
        break;
      }
      case 0xa:
      case 0xc: {
        const { length, nextCursor } = readLengthAndAdvance(objInfo, offset + 1);
        const arr: PlistValue[] = [];
        for (let i = 0; i < length; i += 1) {
          const refPos = nextCursor + i * objectRefSize;
          if (refPos + objectRefSize > offsetTableOffset) break;
          const ref = readBigUint(bytes, refPos, objectRefSize);
          arr.push(parseObject(ref));
        }
        value = arr;
        break;
      }
      case 0xd: {
        const { length, nextCursor } = readLengthAndAdvance(objInfo, offset + 1);
        const dict: { [key: string]: PlistValue } = {};
        const valuesStart = nextCursor + length * objectRefSize;
        for (let i = 0; i < length; i += 1) {
          const keyRefPos = nextCursor + i * objectRefSize;
          const valRefPos = valuesStart + i * objectRefSize;
          if (valRefPos + objectRefSize > offsetTableOffset) break;
          const keyRef = readBigUint(bytes, keyRefPos, objectRefSize);
          const valRef = readBigUint(bytes, valRefPos, objectRefSize);
          const keyVal = parseObject(keyRef);
          const keyStr = typeof keyVal === 'string' ? keyVal : String(keyVal ?? '');
          dict[keyStr] = parseObject(valRef);
        }
        value = dict;
        break;
      }
      default:
        value = null;
    }

    visiting.delete(objIndex);
    cache.set(objIndex, value);
    return value;
  };

  return parseObject(topObject);
}

function unescapeXmlEntities(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function escapeXmlText(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Lightweight zero-DOM XML Plist parser (works identically in browser & Node tests).
 */
export function parseXmlPlist(xml: string): PlistValue {
  const tokenRe = /<(\/?)([a-zA-Z0-9_-]+)(?:\s[^>]*)?(\/?)>|([^<]+)/g;
  type Token =
    | { kind: 'open'; tag: string; selfClosing: boolean }
    | { kind: 'close'; tag: string }
    | { kind: 'text'; text: string };

  const tokens: Token[] = [];
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(xml)) !== null) {
    if (m[4] !== undefined) {
      tokens.push({ kind: 'text', text: m[4] });
    } else if (m[1] === '/') {
      tokens.push({ kind: 'close', tag: m[2].toLowerCase() });
    } else {
      const tag = m[2].toLowerCase();
      if (tag === '?xml' || tag === '!doctype') continue;
      tokens.push({ kind: 'open', tag, selfClosing: m[3] === '/' });
    }
  }

  let idx = 0;
  const skipWhitespaceText = () => {
    while (idx < tokens.length) {
      const t = tokens[idx];
      if (t.kind === 'text' && !t.text.trim()) {
        idx += 1;
      } else {
        break;
      }
    }
  };

  const readInnerText = (tag: string): string => {
    let acc = '';
    while (idx < tokens.length) {
      const t = tokens[idx];
      if (t.kind === 'close' && t.tag === tag) {
        idx += 1;
        break;
      }
      if (t.kind === 'text') acc += t.text;
      idx += 1;
    }
    return unescapeXmlEntities(acc);
  };

  const parseNode = (): PlistValue => {
    skipWhitespaceText();
    if (idx >= tokens.length) return null;
    const tok = tokens[idx];
    if (tok.kind !== 'open') {
      idx += 1;
      return null;
    }
    idx += 1;

    switch (tok.tag) {
      case 'plist': {
        const inner = parseNode();
        skipWhitespaceText();
        if (idx < tokens.length && tokens[idx].kind === 'close') idx += 1;
        return inner;
      }
      case 'true':
        if (!tok.selfClosing) readInnerText('true');
        return true;
      case 'false':
        if (!tok.selfClosing) readInnerText('false');
        return false;
      case 'string':
        return tok.selfClosing ? '' : readInnerText('string');
      case 'integer': {
        const s = tok.selfClosing ? '0' : readInnerText('integer').trim();
        const n = Number.parseInt(s, 10);
        return Number.isNaN(n) ? 0 : n;
      }
      case 'real': {
        const s = tok.selfClosing ? '0' : readInnerText('real').trim();
        const n = Number.parseFloat(s);
        return Number.isNaN(n) ? 0 : n;
      }
      case 'date': {
        const s = tok.selfClosing ? '' : readInnerText('date').trim();
        return s ? new Date(s) : new Date(0);
      }
      case 'data': {
        const b64 = (tok.selfClosing ? '' : readInnerText('data')).replace(/\s+/g, '');
        if (!b64) return new Uint8Array(0);
        try {
          if (typeof Buffer !== 'undefined') {
            return new Uint8Array(Buffer.from(b64, 'base64'));
          }
          const bin = atob(b64);
          const out = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
          return out;
        } catch {
          return new Uint8Array(0);
        }
      }
      case 'array': {
        if (tok.selfClosing) return [];
        const arr: PlistValue[] = [];
        while (idx < tokens.length) {
          skipWhitespaceText();
          if (idx >= tokens.length) break;
          const next = tokens[idx];
          if (next.kind === 'close' && next.tag === 'array') {
            idx += 1;
            break;
          }
          arr.push(parseNode());
        }
        return arr;
      }
      case 'dict': {
        if (tok.selfClosing) return {};
        const dict: { [key: string]: PlistValue } = {};
        while (idx < tokens.length) {
          skipWhitespaceText();
          if (idx >= tokens.length) break;
          const next = tokens[idx];
          if (next.kind === 'close' && next.tag === 'dict') {
            idx += 1;
            break;
          }
          if (next.kind === 'open' && next.tag === 'key') {
            idx += 1;
            const key = next.selfClosing ? '' : readInnerText('key');
            const val = parseNode();
            dict[key] = val;
          } else {
            idx += 1;
          }
        }
        return dict;
      }
      default:
        return parseNode();
    }
  };

  // Skip to <plist> or root <dict>/<array>
  while (idx < tokens.length) {
    const t = tokens[idx];
    if (t.kind === 'open' && (t.tag === 'plist' || t.tag === 'dict' || t.tag === 'array')) {
      return parseNode();
    }
    idx += 1;
  }
  return null;
}

export function parsePlistBytes(bytes: Uint8Array): {
  value: PlistValue;
  isBinary: boolean;
  xmlSource: string;
} {
  const isBinary =
    bytes.length >= 8 &&
    bytes[0] === 0x62 && // 'b'
    bytes[1] === 0x70 && // 'p'
    bytes[2] === 0x6c && // 'l'
    bytes[3] === 0x69 && // 'i'
    bytes[4] === 0x73 && // 's'
    bytes[5] === 0x74;   // 't'

  if (isBinary) {
    const value = parseBinaryPlist(bytes);
    return {
      value,
      isBinary: true,
      xmlSource: formatPlistAsXml(value),
    };
  }

  const rawText = utf8Decoder.decode(bytes);
  const value = parseXmlPlist(rawText);
  return {
    value,
    isBinary: false,
    xmlSource: rawText.trim() || formatPlistAsXml(value),
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

/**
 * Formats any parsed PlistValue tree into clean, readable Apple XML Plist source.
 */
export function formatPlistAsXml(value: PlistValue): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
  ];

  const emit = (val: PlistValue, depth: number) => {
    const pad = '  '.repeat(depth);
    if (val === null || val === undefined) {
      lines.push(`${pad}<string />`);
    } else if (typeof val === 'boolean') {
      lines.push(`${pad}<${val ? 'true' : 'false'} />`);
    } else if (typeof val === 'number') {
      if (Number.isInteger(val)) {
        lines.push(`${pad}<integer>${val}</integer>`);
      } else {
        lines.push(`${pad}<real>${val}</real>`);
      }
    } else if (typeof val === 'string') {
      lines.push(`${pad}<string>${escapeXmlText(val)}</string>`);
    } else if (val instanceof Date) {
      lines.push(`${pad}<date>${val.toISOString()}</date>`);
    } else if (val instanceof Uint8Array) {
      const b64 = bytesToBase64(val);
      lines.push(`${pad}<data>${b64}</data>`);
    } else if (Array.isArray(val)) {
      if (val.length === 0) {
        lines.push(`${pad}<array />`);
      } else {
        lines.push(`${pad}<array>`);
        for (const item of val) emit(item, depth + 1);
        lines.push(`${pad}</array>`);
      }
    } else {
      const entries = Object.entries(val);
      if (entries.length === 0) {
        lines.push(`${pad}<dict />`);
      } else {
        lines.push(`${pad}<dict>`);
        for (const [k, v] of entries) {
          lines.push(`${pad}  <key>${escapeXmlText(k)}</key>`);
          emit(v, depth + 1);
        }
        lines.push(`${pad}</dict>`);
      }
    }
  };

  emit(value, 0);
  lines.push('</plist>');
  return lines.join('\n');
}

// ---------- Apple CgBI PNG -> Standard PNG Transcoder ----------

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

let crcTable: Uint32Array | null = null;
function getCrcTable(): Uint32Array {
  if (crcTable) return crcTable;
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  crcTable = table;
  return table;
}

function crc32(typeBytes: Uint8Array, data: Uint8Array): number {
  const table = getCrcTable();
  let c = 0xffffffff;
  for (let i = 0; i < typeBytes.length; i += 1) {
    c = table[(c ^ typeBytes[i]) & 0xff] ^ (c >>> 8);
  }
  for (let i = 0; i < data.length; i += 1) {
    c = table[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildPngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  const typeBytes = new Uint8Array(4);
  for (let i = 0; i < 4; i += 1) {
    typeBytes[i] = type.charCodeAt(i);
    out[4 + i] = typeBytes[i];
  }
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(typeBytes, data), false);
  return out;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Detects Apple's proprietary CgBI-crushed PNG format (used inside .ipa bundles)
 * and restores it into a standard browser-renderable PNG:
 * 1. Strips the `CgBI` chunk
 * 2. Inflates raw-deflate IDAT payload (no zlib header)
 * 3. Reconstructs PNG scanlines, swaps B<->R channels, un-premultiplies alpha
 * 4. Re-compresses with standard zlib header & valid CRC32 chunks
 *
 * Standard non-CgBI PNGs are returned unchanged.
 */
export function normalizeApplePng(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 33) return bytes;
  for (let i = 0; i < 8; i += 1) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return bytes;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  let isCgbi = false;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;

  const keptChunks: Array<{ type: string; data: Uint8Array }> = [];
  const idatParts: Uint8Array[] = [];

  while (pos + 12 <= bytes.length) {
    const chunkLen = view.getUint32(pos, false);
    const type = asciiDecoder.decode(bytes.subarray(pos + 4, pos + 8));
    const dataStart = pos + 8;
    const dataEnd = dataStart + chunkLen;
    if (dataEnd + 4 > bytes.length) break;
    const data = bytes.subarray(dataStart, dataEnd);

    if (type === 'CgBI') {
      isCgbi = true;
    } else if (type === 'IHDR') {
      if (chunkLen >= 13) {
        width = view.getUint32(dataStart, false);
        height = view.getUint32(dataStart + 4, false);
        bitDepth = bytes[dataStart + 8];
        colorType = bytes[dataStart + 9];
      }
      keptChunks.push({ type, data });
    } else if (type === 'IDAT') {
      idatParts.push(data);
    } else if (type === 'iDOT') {
      // Apple proprietary parallel-decode hint chunk; drop on restore
    } else {
      keptChunks.push({ type, data });
    }

    pos = dataEnd + 4;
    if (type === 'IEND') break;
  }

  if (!isCgbi || idatParts.length === 0 || width <= 0 || height <= 0) {
    return bytes;
  }

  // Only 8-bit RGB (2) or RGBA (6) are crushed with BGRA / premultiplied alpha
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  if (bitDepth !== 8 || bpp === 0 || width > 4096 || height > 4096) {
    return bytes;
  }

  const totalIdatLen = idatParts.reduce((s, p) => s + p.length, 0);
  const rawCompressed = new Uint8Array(totalIdatLen);
  let writeOff = 0;
  for (const part of idatParts) {
    rawCompressed.set(part, writeOff);
    writeOff += part.length;
  }

  let rawScanlines: Uint8Array;
  try {
    rawScanlines = inflateSync(rawCompressed);
  } catch {
    return bytes;
  }

  const stride = width * bpp;
  const expectedLen = height * (stride + 1);
  if (rawScanlines.length < expectedLen) {
    return bytes;
  }

  // Reconstruct filtered scanlines into raw pixel rows, then emit filter=0 standard rows
  const outScanlines = new Uint8Array(expectedLen);
  const prevRow = new Uint8Array(stride);
  const curRow = new Uint8Array(stride);

  for (let y = 0; y < height; y += 1) {
    const srcRowStart = y * (stride + 1);
    const filterType = rawScanlines[srcRowStart];

    for (let x = 0; x < stride; x += 1) {
      const rawByte = rawScanlines[srcRowStart + 1 + x];
      const left = x >= bpp ? curRow[x - bpp] : 0;
      const up = prevRow[x];
      const upLeft = x >= bpp ? prevRow[x - bpp] : 0;

      let recon = rawByte;
      if (filterType === 1) recon = (rawByte + left) & 0xff;
      else if (filterType === 2) recon = (rawByte + up) & 0xff;
      else if (filterType === 3) recon = (rawByte + ((left + up) >> 1)) & 0xff;
      else if (filterType === 4) recon = (rawByte + paethPredictor(left, up, upLeft)) & 0xff;
      curRow[x] = recon;
    }

    prevRow.set(curRow);

    const dstRowStart = y * (stride + 1);
    outScanlines[dstRowStart] = 0; // None filter for clean re-encode
    for (let px = 0; px < width; px += 1) {
      const i = px * bpp;
      const b = curRow[i];
      const g = curRow[i + 1];
      const r = curRow[i + 2];
      if (bpp === 4) {
        const a = curRow[i + 3];
        if (a > 0 && a < 255) {
          outScanlines[dstRowStart + 1 + i] = Math.min(255, Math.round((r * 255) / a));
          outScanlines[dstRowStart + 1 + i + 1] = Math.min(255, Math.round((g * 255) / a));
          outScanlines[dstRowStart + 1 + i + 2] = Math.min(255, Math.round((b * 255) / a));
        } else {
          outScanlines[dstRowStart + 1 + i] = r;
          outScanlines[dstRowStart + 1 + i + 1] = g;
          outScanlines[dstRowStart + 1 + i + 2] = b;
        }
        outScanlines[dstRowStart + 1 + i + 3] = a;
      } else {
        outScanlines[dstRowStart + 1 + i] = r;
        outScanlines[dstRowStart + 1 + i + 1] = g;
        outScanlines[dstRowStart + 1 + i + 2] = b;
      }
    }
  }

  const standardIdat = zlibSync(outScanlines, { level: 6 });

  const rebuiltChunks: Uint8Array[] = [PNG_SIGNATURE];
  let idatWritten = false;
  for (const ch of keptChunks) {
    if (ch.type === 'IEND' && !idatWritten) {
      rebuiltChunks.push(buildPngChunk('IDAT', standardIdat));
      idatWritten = true;
    }
    rebuiltChunks.push(buildPngChunk(ch.type, ch.data));
  }
  if (!idatWritten) {
    rebuiltChunks.push(buildPngChunk('IDAT', standardIdat));
    rebuiltChunks.push(buildPngChunk('IEND', new Uint8Array(0)));
  }

  const totalOut = rebuiltChunks.reduce((s, c) => s + c.length, 0);
  const finalPng = new Uint8Array(totalOut);
  let outPos = 0;
  for (const c of rebuiltChunks) {
    finalPng.set(c, outPos);
    outPos += c.length;
  }
  return finalPng;
}

/**
 * Helper to encode standard PNG bytes into a synthetic CgBI PNG (primarily for deterministic unit testing).
 */
export function isCgbiPng(bytes: Uint8Array): boolean {
  if (bytes.length < 24) return false;
  for (let i = 0; i < 8; i += 1) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return asciiDecoder.decode(bytes.subarray(12, 16)) === 'CgBI';
}
