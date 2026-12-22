import { inflateSync } from 'fflate';

export interface ZipEntryMeta {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
  isDirectory: boolean;
}

export interface ZipByteSource {
  readonly byteLength: number;
  readSlice(offset: number, length: number): Promise<Uint8Array>;
}

export interface ZipArchiveIndex {
  bytes?: Uint8Array;
  fileSize: number;
  source?: ZipByteSource;
  entries: ZipEntryMeta[];
  byLowerPath: Map<string, ZipEntryMeta>;
}

export function createMemoryZipSource(bytes: Uint8Array): ZipByteSource {
  return {
    byteLength: bytes.byteLength,
    async readSlice(offset: number, length: number): Promise<Uint8Array> {
      if (offset >= bytes.byteLength || length <= 0) return new Uint8Array(0);
      const end = Math.min(bytes.byteLength, offset + length);
      return bytes.subarray(offset, end);
    },
  };
}

export function createBlobZipSource(blob: Blob): ZipByteSource {
  return {
    byteLength: blob.size,
    async readSlice(offset: number, length: number): Promise<Uint8Array> {
      if (offset >= blob.size || length <= 0) return new Uint8Array(0);
      const end = Math.min(blob.size, offset + length);
      const ab = await blob.slice(offset, end).arrayBuffer();
      return new Uint8Array(ab);
    },
  };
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

function locateEocdInTail(tail: Uint8Array): number {
  const len = tail.length;
  const minOffset = Math.max(0, len - 22 - 65535);
  const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  for (let i = len - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === SIG_EOCD) {
      const commentLen = view.getUint16(i + 20, true);
      if (i + 22 + commentLen <= len) {
        return i;
      }
    }
  }
  return -1;
}

function parseCentralDirectoryEntries(
  cdBytes: Uint8Array,
  totalEntries: number
): { entries: ZipEntryMeta[]; byLowerPath: Map<string, ZipEntryMeta> } {
  const view = new DataView(cdBytes.buffer, cdBytes.byteOffset, cdBytes.byteLength);
  const cdEnd = cdBytes.length;
  const entries: ZipEntryMeta[] = [];
  const byLowerPath = new Map<string, ZipEntryMeta>();

  let pos = 0;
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
    if (nextPos > cdEnd) break;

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

    const rawName = utf8Decoder.decode(cdBytes.subarray(nameStart, nameStart + nameLen));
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

  return { entries, byLowerPath };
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
  const eocdOffset = locateEocdInTail(bytes);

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
  const { entries, byLowerPath } = parseCentralDirectoryEntries(
    bytes.subarray(cdOffset, cdEnd),
    totalEntries
  );

  return { bytes, fileSize: len, entries, byLowerPath };
}

/**
 * Streaming / random-access ZIP indexer that reads ONLY the EOCD tail (<=64KB)
 * and the Central Directory table, avoiding loading 200MB-1GB+ packages into RAM.
 */
export async function indexZipEntriesAsync(
  source: ZipByteSource
): Promise<ZipArchiveIndex> {
  const fileSize = source.byteLength;
  if (fileSize < 22) {
    throw new Error('文件过小，不是有效的 ZIP / IPA / APK 归档');
  }

  const tailSize = Math.min(fileSize, 65535 + 22);
  const tailOffset = fileSize - tailSize;
  const tail = await source.readSlice(tailOffset, tailSize);
  const eocdRelOffset = locateEocdInTail(tail);

  if (eocdRelOffset === -1) {
    throw new Error('未找到 ZIP 中央目录结束标记，文件可能已损坏');
  }

  const tailView = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let totalEntries = tailView.getUint16(eocdRelOffset + 10, true);
  let cdSize = tailView.getUint32(eocdRelOffset + 12, true);
  let cdOffset = tailView.getUint32(eocdRelOffset + 16, true);

  // Handle ZIP64 EOCD when standard 32-bit/16-bit fields are saturated
  if (
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    const eocdAbsOffset = tailOffset + eocdRelOffset;
    const locatorAbsOffset = eocdAbsOffset - 20;
    if (locatorAbsOffset >= 0) {
      let locatorBuf: Uint8Array;
      if (locatorAbsOffset >= tailOffset) {
        const rel = locatorAbsOffset - tailOffset;
        locatorBuf = tail.subarray(rel, rel + 20);
      } else {
        locatorBuf = await source.readSlice(locatorAbsOffset, 20);
      }
      if (locatorBuf.length >= 20) {
        const locView = new DataView(
          locatorBuf.buffer,
          locatorBuf.byteOffset,
          locatorBuf.byteLength
        );
        if (locView.getUint32(0, true) === SIG_ZIP64_EOCD_LOCATOR) {
          const zip64EocdOffset = readUint64AsSafeNumber(locView, 8);
          if (zip64EocdOffset >= 0 && zip64EocdOffset + 56 <= fileSize) {
            const z64Buf = await source.readSlice(zip64EocdOffset, 56);
            if (z64Buf.length >= 56) {
              const z64View = new DataView(
                z64Buf.buffer,
                z64Buf.byteOffset,
                z64Buf.byteLength
              );
              if (z64View.getUint32(0, true) === SIG_ZIP64_EOCD) {
                totalEntries = readUint64AsSafeNumber(z64View, 32);
                cdSize = readUint64AsSafeNumber(z64View, 40);
                cdOffset = readUint64AsSafeNumber(z64View, 48);
              }
            }
          }
        }
      }
    }
  }

  if (cdOffset < 0 || cdOffset >= fileSize) {
    throw new Error('ZIP 中央目录偏移越界');
  }

  const safeCdSize = Math.min(cdSize, fileSize - cdOffset, 64 * 1024 * 1024);
  const cdBytes =
    cdOffset >= tailOffset && cdOffset + safeCdSize <= fileSize
      ? tail.subarray(cdOffset - tailOffset, cdOffset - tailOffset + safeCdSize)
      : await source.readSlice(cdOffset, safeCdSize);

  const { entries, byLowerPath } = parseCentralDirectoryEntries(cdBytes, totalEntries);

  return { fileSize, source, entries, byLowerPath };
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
  if (!bytes) {
    throw new Error('该压缩包处于按需流式读取模式，请使用 extractZipEntryAsync');
  }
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

/**
 * On-demand asynchronous extraction of a single ZIP entry using either an in-memory buffer
 * or a random-access ZipByteSource (disk range read / Blob.slice).
 */
export async function extractZipEntryAsync(
  archive: ZipArchiveIndex,
  entry: ZipEntryMeta,
  maxUncompressedBytes = 32 * 1024 * 1024
): Promise<Uint8Array> {
  if (archive.bytes) {
    return extractZipEntry(archive, entry, maxUncompressedBytes);
  }
  if (!archive.source) {
    throw new Error('安装包数据源不可用');
  }
  if (entry.isDirectory) return new Uint8Array(0);
  if (entry.uncompressedSize > maxUncompressedBytes) {
    throw new Error(
      `条目体积过大（${(entry.uncompressedSize / (1024 * 1024)).toFixed(1)} MB），已跳过加载`
    );
  }

  const off = entry.localHeaderOffset;
  if (off < 0 || off + 30 > archive.fileSize) {
    throw new Error(`条目「${entry.name}」的本地文件头无效`);
  }

  const header = await archive.source.readSlice(off, 30);
  if (header.length < 30) {
    throw new Error(`条目「${entry.name}」的本地文件头读取失败`);
  }
  const hView = new DataView(header.buffer, header.byteOffset, header.byteLength);
  if (hView.getUint32(0, true) !== SIG_LOCAL_HEADER) {
    throw new Error(`条目「${entry.name}」的本地文件头签名无效`);
  }

  const localNameLen = hView.getUint16(26, true);
  const localExtraLen = hView.getUint16(28, true);
  const dataStart = off + 30 + localNameLen + localExtraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataStart < 0 || dataEnd > archive.fileSize) {
    throw new Error(`条目「${entry.name}」的数据范围越界`);
  }

  const payload = await archive.source.readSlice(dataStart, entry.compressedSize);
  if (payload.length < entry.compressedSize) {
    throw new Error(`条目「${entry.name}」的数据读取不完整`);
  }
  if (entry.compressionMethod === 0) {
    return payload;
  }
  if (entry.compressionMethod === 8) {
    return inflateSync(payload);
  }
  throw new Error(`暂不支持该压缩方式 (method=${entry.compressionMethod})`);
}

/**
 * Reads only the leading N bytes of an uncompressed (Store) ZIP entry so huge
 * native libraries (.so / .tflite) can still show magic type & hex header instantly.
 */
export async function readZipEntryHeadBytesAsync(
  archive: ZipArchiveIndex,
  entry: ZipEntryMeta,
  maxBytes = 512
): Promise<Uint8Array | null> {
  if (entry.isDirectory || entry.compressionMethod !== 0) return null;
  const off = entry.localHeaderOffset;
  if (off < 0 || off + 30 > archive.fileSize) return null;

  if (archive.bytes) {
    const view = new DataView(
      archive.bytes.buffer,
      archive.bytes.byteOffset,
      archive.bytes.byteLength
    );
    if (view.getUint32(off, true) !== SIG_LOCAL_HEADER) return null;
    const dataStart = off + 30 + view.getUint16(off + 26, true) + view.getUint16(off + 28, true);
    const len = Math.min(maxBytes, entry.compressedSize, Math.max(0, archive.fileSize - dataStart));
    return archive.bytes.subarray(dataStart, dataStart + len);
  }

  if (!archive.source) return null;
  const header = await archive.source.readSlice(off, 30);
  if (header.length < 30) return null;
  const hView = new DataView(header.buffer, header.byteOffset, header.byteLength);
  if (hView.getUint32(0, true) !== SIG_LOCAL_HEADER) return null;
  const dataStart = off + 30 + hView.getUint16(26, true) + hView.getUint16(28, true);
  const len = Math.min(maxBytes, entry.compressedSize, Math.max(0, archive.fileSize - dataStart));
  if (len <= 0) return new Uint8Array(0);
  return archive.source.readSlice(dataStart, len);
}

export function findZipEntry(
  archive: ZipArchiveIndex,
  targetPath: string
): ZipEntryMeta | undefined {
  const clean = sanitizeZipEntryName(targetPath).toLowerCase();
  return archive.byLowerPath.get(clean);
}
