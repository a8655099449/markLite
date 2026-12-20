import { inflateSync } from 'fflate';

export interface ZipEntryMeta {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
  isDirectory: boolean;
}

export interface ZipArchiveIndex {
  bytes: Uint8Array;
  entries: ZipEntryMeta[];
  byLowerPath: Map<string, ZipEntryMeta>;
}

const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_EOCD_LOCATOR = 0x07064b50;
const SIG_ZIP64_EOCD = 0x06064b50;
const SIG_CD_HEADER = 0x02014b50;
const SIG_LOCAL_HEADER = 0x04034b50;

const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

function readUint64AsSafeNumber(view: DataView, offset: number): number {
  const lo = view.getUint32(offset, true);
  const hi = view.getUint32(offset + 4, true);
  return hi * 0x100000000 + lo;
}

/**
 * Sanitizes ZIP entry names to prevent path traversal or control-character artifacts.
 */
function sanitizeZipEntryName(raw: string): string {
  return raw
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\0/g, '');
}

/**
 * Parses ONLY the ZIP End-of-Central-Directory & Central Directory table without
 * inflating any entry payload. Fast (milliseconds) even on 200MB+ .ipa / .apk packages.
 */
export function indexZipEntries(bytes: Uint8Array): ZipArchiveIndex {
  const len = bytes.length;
  if (len < 22) {
    throw new Error('文件过小，不是有效的 ZIP / IPA / APK 归档');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Locate EOCD record scanning backward from end (max comment size = 65535)
  const minEocdOffset = Math.max(0, len - 22 - 65535);
  let eocdOffset = -1;
  for (let i = len - 22; i >= minEocdOffset; i -= 1) {
    if (view.getUint32(i, true) === SIG_EOCD) {
      const commentLen = view.getUint16(i + 20, true);
      if (i + 22 + commentLen <= len) {
        eocdOffset = i;
        break;
      }
    }
  }

  if (eocdOffset === -1) {
    throw new Error('未找到 ZIP 中央目录结束标记，文件可能已损坏');
  }

  let totalEntries = view.getUint16(eocdOffset + 10, true);
  let cdSize = view.getUint32(eocdOffset + 12, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);

  // Handle ZIP64 EOCD when standard 32-bit/16-bit fields are saturated
  if (
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    const locatorOffset = eocdOffset - 20;
    if (
      locatorOffset >= 0 &&
      view.getUint32(locatorOffset, true) === SIG_ZIP64_EOCD_LOCATOR
    ) {
      const zip64EocdOffset = readUint64AsSafeNumber(view, locatorOffset + 8);
      if (
        zip64EocdOffset >= 0 &&
        zip64EocdOffset + 56 <= len &&
        view.getUint32(zip64EocdOffset, true) === SIG_ZIP64_EOCD
      ) {
        totalEntries = readUint64AsSafeNumber(view, zip64EocdOffset + 32);
        cdSize = readUint64AsSafeNumber(view, zip64EocdOffset + 40);
        cdOffset = readUint64AsSafeNumber(view, zip64EocdOffset + 48);
      }
    }
  }

  if (cdOffset < 0 || cdOffset >= len) {
    throw new Error('ZIP 中央目录偏移越界');
  }

  const cdEnd = Math.min(len, cdOffset + cdSize);
  const entries: ZipEntryMeta[] = [];
  const byLowerPath = new Map<string, ZipEntryMeta>();

  let pos = cdOffset;
  let guard = 0;
  const maxEntries = Math.min(Math.max(totalEntries, 1), 200000);

  while (pos + 46 <= cdEnd && guard < maxEntries) {
    if (view.getUint32(pos, true) !== SIG_CD_HEADER) {
      break;
    }
    const compressionMethod = view.getUint16(pos + 10, true);
    let compressedSize = view.getUint32(pos + 20, true);
    let uncompressedSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    let localHeaderOffset = view.getUint32(pos + 42, true);

    const nameStart = pos + 46;
    const extraStart = nameStart + nameLen;
    const nextPos = extraStart + extraLen + commentLen;
    if (nextPos > len) break;

    // Parse ZIP64 extra field (header ID 0x0001) if needed
    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      let ex = extraStart;
      const exEnd = extraStart + extraLen;
      while (ex + 4 <= exEnd) {
        const headerId = view.getUint16(ex, true);
        const dataSize = view.getUint16(ex + 2, true);
        const dataStart = ex + 4;
        if (headerId === 0x0001 && dataStart + dataSize <= exEnd) {
          let cursor = dataStart;
          if (uncompressedSize === 0xffffffff && cursor + 8 <= dataStart + dataSize) {
            uncompressedSize = readUint64AsSafeNumber(view, cursor);
            cursor += 8;
          }
          if (compressedSize === 0xffffffff && cursor + 8 <= dataStart + dataSize) {
            compressedSize = readUint64AsSafeNumber(view, cursor);
            cursor += 8;
          }
          if (localHeaderOffset === 0xffffffff && cursor + 8 <= dataStart + dataSize) {
            localHeaderOffset = readUint64AsSafeNumber(view, cursor);
          }
          break;
        }
        ex = dataStart + dataSize;
      }
    }

    const rawName = utf8Decoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
    const name = sanitizeZipEntryName(rawName);
    if (name) {
      const meta: ZipEntryMeta = {
        name,
        compressionMethod,
        compressedSize,
        uncompressedSize,
        localHeaderOffset,
        isDirectory: name.endsWith('/'),
      };
      entries.push(meta);
      const lower = name.toLowerCase();
      if (!byLowerPath.has(lower)) {
        byLowerPath.set(lower, meta);
      }
    }

    pos = nextPos;
    guard += 1;
  }

  return { bytes, entries, byLowerPath };
}

/**
 * On-demand extraction of a single ZIP entry without touching other entries in the archive.
 * Supports Store (0) and Deflate (8). Enforces an optional maximum uncompressed byte cap.
 */
export function extractZipEntry(
  archive: ZipArchiveIndex,
  entry: ZipEntryMeta,
  maxUncompressedBytes = 32 * 1024 * 1024
): Uint8Array {
  if (entry.isDirectory) return new Uint8Array(0);
  if (entry.uncompressedSize > maxUncompressedBytes) {
    throw new Error(
      `条目体积过大（${(entry.uncompressedSize / (1024 * 1024)).toFixed(1)} MB），已跳过加载`
    );
  }

  const { bytes } = archive;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const off = entry.localHeaderOffset;
  if (off < 0 || off + 30 > bytes.length || view.getUint32(off, true) !== SIG_LOCAL_HEADER) {
    throw new Error(`条目「${entry.name}」的本地文件头无效`);
  }

  const localNameLen = view.getUint16(off + 26, true);
  const localExtraLen = view.getUint16(off + 28, true);
  const dataStart = off + 30 + localNameLen + localExtraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataStart < 0 || dataEnd > bytes.length) {
    throw new Error(`条目「${entry.name}」的数据范围越界`);
  }

  const payload = bytes.subarray(dataStart, dataEnd);
  if (entry.compressionMethod === 0) {
    return payload.slice();
  }
  if (entry.compressionMethod === 8) {
    return inflateSync(payload);
  }
  throw new Error(`暂不支持该压缩方式 (method=${entry.compressionMethod})`);
}

export function findZipEntry(
  archive: ZipArchiveIndex,
  targetPath: string
): ZipEntryMeta | undefined {
  const clean = sanitizeZipEntryName(targetPath).toLowerCase();
  return archive.byLowerPath.get(clean);
}
