import type { MarkdownDocument } from '../types/editor';

export interface DocxPreservedContext {
  /** Non-body XML/binary entries preserved from original .docx for high-fidelity round-trip */
  preservedEntries: Record<string, Uint8Array>;
}

export interface StoredImageBinary {
  bytes: Uint8Array;
  mimeType: string;
}

export interface ReadingProgressRecord {
  page?: number;
  scale?: number;
  rotation?: number;
  chapterIndex?: number;
  scrollRatio?: number;
  fontSize?: number;
  twoColumn?: boolean;
  updatedAt: number;
}

const DB_NAME = 'marklite_doc_binary_db';
const STORE_NAME = 'doc_binaries';
const DB_VERSION = 1;

const DOCS_SNAPSHOT_KEY = '__marklite_docs_snapshot_v1__';
const PROGRESS_KEY_PREFIX = '__reading_progress__:';

/**
 * Bounded LRU in-memory cache so opening multiple large PDFs/EPUBs/images
 * never causes unbounded RAM growth; evicted binaries reload seamlessly from IndexedDB.
 */
class LruBinaryCache<T> {
  private readonly maxEntries: number;
  private readonly map = new Map<string, T>();

  constructor(maxEntries: number) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  get(key: string): T | undefined {
    const val = this.map.get(key);
    if (val === undefined) return undefined;
    // Refresh recency
    this.map.delete(key);
    this.map.set(key, val);
    return val;
  }

  set(key: string, value: T): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    }
    this.map.set(key, value);
    while (this.map.size > this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      this.map.delete(oldestKey);
    }
  }

  delete(key: string): void {
    this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  entries(): IterableIterator<[string, T]> {
    return this.map.entries();
  }
}

export const MAX_IN_MEMORY_BINARIES_PER_KIND = 4;

const memoryPdfBytes = new LruBinaryCache<Uint8Array>(MAX_IN_MEMORY_BINARIES_PER_KIND);
const memoryEpubBytes = new LruBinaryCache<Uint8Array>(MAX_IN_MEMORY_BINARIES_PER_KIND);
const memoryAppPackageBytes = new LruBinaryCache<Uint8Array>(2);
const memoryAppPackageFiles = new LruBinaryCache<File>(4);
const memoryDxfBytes = new LruBinaryCache<Uint8Array>(MAX_IN_MEMORY_BINARIES_PER_KIND);
const memoryImageBytes = new LruBinaryCache<StoredImageBinary>(MAX_IN_MEMORY_BINARIES_PER_KIND);
const memoryImageFiles = new LruBinaryCache<File>(4);
const memoryDocxPreserved = new LruBinaryCache<DocxPreservedContext>(MAX_IN_MEMORY_BINARIES_PER_KIND);
const memoryProgressCache = new Map<string, ReadingProgressRecord>();

interface StoredRecord {
  kind: 'pdf' | 'epub' | 'app' | 'dxf' | 'docx-preserved' | 'image' | 'docs-snapshot' | 'reading-progress';
  pdfBytes?: Uint8Array;
  epubBytes?: Uint8Array;
  appBytes?: Uint8Array;
  dxfBytes?: Uint8Array;
  imageBytes?: Uint8Array;
  mimeType?: string;
  preservedEntries?: Record<string, Uint8Array>;
  documents?: MarkdownDocument[];
  progress?: ReadingProgressRecord;
}

function openBinaryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    try {
      const idb =
        typeof window !== 'undefined'
          ? window.indexedDB
          : typeof indexedDB !== 'undefined'
            ? indexedDB
            : undefined;
      if (!idb) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = idb.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (err) {
      reject(err);
    }
  });
}

async function putRecord(docId: string, record: StoredRecord): Promise<void> {
  try {
    const db = await openBinaryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record, docId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Fallback to in-memory cache when IndexedDB is unavailable (e.g. Node tests / private mode)
  }
}

async function getRecord(docId: string): Promise<StoredRecord | null> {
  try {
    const db = await openBinaryDb();
    const record = await new Promise<StoredRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(docId);
      req.onsuccess = () => resolve((req.result as StoredRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}

async function deleteRecord(docId: string): Promise<void> {
  try {
    const db = await openBinaryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(docId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore
  }
}

export async function savePdfBytesForDoc(docId: string, bytes: Uint8Array): Promise<void> {
  memoryPdfBytes.set(docId, bytes);
  await putRecord(docId, { kind: 'pdf', pdfBytes: bytes });
}

export async function loadPdfBytesForDoc(docId: string): Promise<Uint8Array | null> {
  const mem = memoryPdfBytes.get(docId);
  if (mem) return mem;
  const rec = await getRecord(docId);
  if (rec?.kind === 'pdf' && rec.pdfBytes) {
    memoryPdfBytes.set(docId, rec.pdfBytes);
    return rec.pdfBytes;
  }
  return null;
}

export async function saveEpubBytesForDoc(docId: string, bytes: Uint8Array): Promise<void> {
  memoryEpubBytes.set(docId, bytes);
  await putRecord(docId, { kind: 'epub', epubBytes: bytes });
}

export async function loadEpubBytesForDoc(docId: string): Promise<Uint8Array | null> {
  const mem = memoryEpubBytes.get(docId);
  if (mem) return mem;
  const rec = await getRecord(docId);
  if (rec?.kind === 'epub' && rec.epubBytes) {
    memoryEpubBytes.set(docId, rec.epubBytes);
    return rec.epubBytes;
  }
  return null;
}

export async function saveDocxPreservedContext(
  docId: string,
  ctx: DocxPreservedContext
): Promise<void> {
  memoryDocxPreserved.set(docId, ctx);
  await putRecord(docId, {
    kind: 'docx-preserved',
    preservedEntries: ctx.preservedEntries,
  });
}

export async function loadDocxPreservedContext(
  docId: string
): Promise<DocxPreservedContext | null> {
  const mem = memoryDocxPreserved.get(docId);
  if (mem) return mem;
  const rec = await getRecord(docId);
  if (rec?.kind === 'docx-preserved' && rec.preservedEntries) {
    const ctx = { preservedEntries: rec.preservedEntries };
    memoryDocxPreserved.set(docId, ctx);
    return ctx;
  }
  return null;
}

export function saveImageFileForDoc(docId: string, file: File): void {
  memoryImageFiles.set(docId, file);
}

export function loadImageFileForDoc(docId: string): File | null {
  return memoryImageFiles.get(docId) ?? null;
}

export async function saveImageBytesForDoc(
  docId: string,
  bytes: Uint8Array,
  mimeType: string
): Promise<void> {
  const entry = { bytes, mimeType };
  memoryImageBytes.set(docId, entry);
  // Avoid stalling UI or overflowing IndexedDB quota for large images (> 24MB)
  if (bytes.byteLength <= 24 * 1024 * 1024) {
    await putRecord(docId, { kind: 'image', imageBytes: bytes, mimeType });
  }
}

export async function loadImageBytesForDoc(
  docId: string
): Promise<StoredImageBinary | null> {
  const mem = memoryImageBytes.get(docId);
  if (mem) return mem;
  const rec = await getRecord(docId);
  if (rec?.kind === 'image' && rec.imageBytes) {
    const entry = {
      bytes: rec.imageBytes,
      mimeType: rec.mimeType || 'image/png',
    };
    memoryImageBytes.set(docId, entry);
    return entry;
  }
  return null;
}

export function saveAppPackageFileForDoc(docId: string, file: File): void {
  memoryAppPackageFiles.set(docId, file);
}

export function loadAppPackageFileForDoc(docId: string): File | null {
  return memoryAppPackageFiles.get(docId) ?? null;
}

export async function saveAppPackageBytesForDoc(
  docId: string,
  bytes: Uint8Array
): Promise<void> {
  memoryAppPackageBytes.set(docId, bytes);
  // Skip persisting massive >50MB mobile packages to IndexedDB to avoid UI stalls/quota errors
  if (bytes.byteLength <= 50 * 1024 * 1024) {
    await putRecord(docId, { kind: 'app', appBytes: bytes });
  }
}

export async function loadAppPackageBytesForDoc(
  docId: string
): Promise<Uint8Array | null> {
  const mem = memoryAppPackageBytes.get(docId);
  if (mem) return mem;
  const rec = await getRecord(docId);
  if (rec?.kind === 'app' && rec.appBytes) {
    memoryAppPackageBytes.set(docId, rec.appBytes);
    return rec.appBytes;
  }
  return null;
}

export async function saveDxfBytesForDoc(
  docId: string,
  bytes: Uint8Array
): Promise<void> {
  memoryDxfBytes.set(docId, bytes);
  if (bytes.byteLength <= 40 * 1024 * 1024) {
    await putRecord(docId, { kind: 'dxf', dxfBytes: bytes });
  }
}

export async function loadDxfBytesForDoc(
  docId: string
): Promise<Uint8Array | null> {
  const mem = memoryDxfBytes.get(docId);
  if (mem) return mem;
  const rec = await getRecord(docId);
  if (rec?.kind === 'dxf' && rec.dxfBytes) {
    memoryDxfBytes.set(docId, rec.dxfBytes);
    return rec.dxfBytes;
  }
  return null;
}

export async function removeBinaryAssetsForDoc(docId: string): Promise<void> {
  memoryPdfBytes.delete(docId);
  memoryEpubBytes.delete(docId);
  memoryAppPackageBytes.delete(docId);
  memoryAppPackageFiles.delete(docId);
  memoryDxfBytes.delete(docId);
  memoryImageBytes.delete(docId);
  memoryDocxPreserved.delete(docId);
  memoryProgressCache.delete(docId);
  await deleteRecord(docId);
  await deleteRecord(`${PROGRESS_KEY_PREFIX}${docId}`);
}

/**
 * Persists full open documents (including large spreadsheets/Word HTML/logs) into IndexedDB
 * so MarkLite is no longer constrained by localStorage's ~5MB quota.
 */
export async function saveDocumentsSnapshotToIdb(docs: MarkdownDocument[]): Promise<void> {
  await putRecord(DOCS_SNAPSHOT_KEY, {
    kind: 'docs-snapshot',
    documents: docs,
  });
}

export async function loadDocumentsSnapshotFromIdb(): Promise<MarkdownDocument[] | null> {
  const rec = await getRecord(DOCS_SNAPSHOT_KEY);
  if (rec?.kind === 'docs-snapshot' && Array.isArray(rec.documents) && rec.documents.length > 0) {
    return rec.documents;
  }
  return null;
}

/**
 * Persists and restores per-document reading progress (PDF page/zoom, EPUB chapter/scroll/typography).
 */
export async function saveReadingProgress(
  docKey: string,
  progress: Omit<ReadingProgressRecord, 'updatedAt'>
): Promise<void> {
  const full: ReadingProgressRecord = { ...progress, updatedAt: Date.now() };
  memoryProgressCache.set(docKey, full);
  await putRecord(`${PROGRESS_KEY_PREFIX}${docKey}`, {
    kind: 'reading-progress',
    progress: full,
  });
}

export async function loadReadingProgress(
  docKey: string
): Promise<ReadingProgressRecord | null> {
  const mem = memoryProgressCache.get(docKey);
  if (mem) return mem;
  const rec = await getRecord(`${PROGRESS_KEY_PREFIX}${docKey}`);
  if (rec?.kind === 'reading-progress' && rec.progress) {
    memoryProgressCache.set(docKey, rec.progress);
    return rec.progress;
  }
  return null;
}

/**
 * Diagnostic / test helper reporting current bounded in-memory binary cache sizes.
 */
export function getInMemoryBinaryCacheStats(): {
  pdf: number;
  epub: number;
  image: number;
  docx: number;
} {
  return {
    pdf: memoryPdfBytes.size,
    epub: memoryEpubBytes.size,
    image: memoryImageBytes.size,
    docx: memoryDocxPreserved.size,
  };
}

export interface InMemoryBinaryCacheByteStats {
  totalBytes: number;
  totalEntries: number;
  pdfBytes: number;
  epubBytes: number;
  imageBytes: number;
  docxBytes: number;
  appBytes: number;
  dxfBytes: number;
}

function sumUint8CacheBytes(cache: LruBinaryCache<Uint8Array>): number {
  let sum = 0;
  for (const [, bytes] of cache.entries()) {
    sum += bytes.byteLength;
  }
  return sum;
}

function sumDocxContextBytes(cache: LruBinaryCache<DocxPreservedContext>): number {
  let sum = 0;
  for (const [, ctx] of cache.entries()) {
    for (const arr of Object.values(ctx.preservedEntries)) {
      sum += arr.byteLength;
    }
  }
  return sum;
}

function sumStoredImageCacheBytes(cache: LruBinaryCache<StoredImageBinary>): number {
  let sum = 0;
  for (const [, entry] of cache.entries()) {
    sum += entry.bytes.byteLength;
  }
  return sum;
}

export function getInMemoryBinaryCacheByteStats(): InMemoryBinaryCacheByteStats {
  const pdfBytes = sumUint8CacheBytes(memoryPdfBytes);
  const epubBytes = sumUint8CacheBytes(memoryEpubBytes);
  const imageBytes = sumStoredImageCacheBytes(memoryImageBytes);
  const docxBytes = sumDocxContextBytes(memoryDocxPreserved);
  const appBytes = sumUint8CacheBytes(memoryAppPackageBytes);
  const dxfBytes = sumUint8CacheBytes(memoryDxfBytes);
  const totalBytes = pdfBytes + epubBytes + imageBytes + docxBytes + appBytes + dxfBytes;
  const totalEntries =
    memoryPdfBytes.size +
    memoryEpubBytes.size +
    memoryImageBytes.size +
    memoryDocxPreserved.size +
    memoryAppPackageBytes.size +
    memoryAppPackageFiles.size +
    memoryDxfBytes.size;

  return {
    totalBytes,
    totalEntries,
    pdfBytes,
    epubBytes,
    imageBytes,
    docxBytes,
    appBytes,
    dxfBytes,
  };
}

/**
 * Releases in-memory LRU binary buffers for documents not currently visible in
 * `keepDocIds` (e.g. inactive tabs). Evicted buffers reload transparently from
 * IndexedDB or local disk whenever the user switches back to them.
 */
export function releaseInactiveBinaryCaches(keepDocIds: readonly string[]): {
  releasedBytes: number;
  releasedEntries: number;
} {
  const before = getInMemoryBinaryCacheByteStats();
  const keep = new Set(keepDocIds);

  const pruneMap = <T>(cache: LruBinaryCache<T>) => {
    const keysToDelete: string[] = [];
    for (const [key] of cache.entries()) {
      if (!keep.has(key)) {
        keysToDelete.push(key);
      }
    }
    for (const key of keysToDelete) {
      cache.delete(key);
    }
  };

  pruneMap(memoryPdfBytes);
  pruneMap(memoryEpubBytes);
  pruneMap(memoryAppPackageBytes);
  pruneMap(memoryAppPackageFiles);
  pruneMap(memoryDxfBytes);
  pruneMap(memoryImageBytes);
  pruneMap(memoryDocxPreserved);

  for (const key of Array.from(memoryProgressCache.keys())) {
    if (!keep.has(key)) {
      memoryProgressCache.delete(key);
    }
  }

  const after = getInMemoryBinaryCacheByteStats();
  return {
    releasedBytes: Math.max(0, before.totalBytes - after.totalBytes),
    releasedEntries: Math.max(0, before.totalEntries - after.totalEntries),
  };
}

export function clearInMemoryBinaryCache(): void {
  memoryPdfBytes.clear();
  memoryEpubBytes.clear();
  memoryAppPackageBytes.clear();
  memoryAppPackageFiles.clear();
  memoryDxfBytes.clear();
  memoryImageBytes.clear();
  memoryDocxPreserved.clear();
  memoryProgressCache.clear();
}
