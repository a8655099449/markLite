export interface DocxPreservedContext {
  /** Non-body XML/binary entries preserved from original .docx for high-fidelity round-trip */
  preservedEntries: Record<string, Uint8Array>;
}

export interface StoredImageBinary {
  bytes: Uint8Array;
  mimeType: string;
}

const DB_NAME = 'marklite_doc_binary_db';
const STORE_NAME = 'doc_binaries';
const DB_VERSION = 1;

const memoryPdfBytes = new Map<string, Uint8Array>();
const memoryEpubBytes = new Map<string, Uint8Array>();
const memoryImageBytes = new Map<string, StoredImageBinary>();
const memoryDocxPreserved = new Map<string, DocxPreservedContext>();

interface StoredRecord {
  kind: 'pdf' | 'epub' | 'docx-preserved' | 'image';
  pdfBytes?: Uint8Array;
  epubBytes?: Uint8Array;
  imageBytes?: Uint8Array;
  mimeType?: string;
  preservedEntries?: Record<string, Uint8Array>;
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
    // Fallback to in-memory map when IndexedDB is unavailable (e.g. Node tests / private mode)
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

export async function saveImageBytesForDoc(
  docId: string,
  bytes: Uint8Array,
  mimeType: string
): Promise<void> {
  const entry = { bytes, mimeType };
  memoryImageBytes.set(docId, entry);
  await putRecord(docId, { kind: 'image', imageBytes: bytes, mimeType });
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

export async function removeBinaryAssetsForDoc(docId: string): Promise<void> {
  memoryPdfBytes.delete(docId);
  memoryEpubBytes.delete(docId);
  memoryImageBytes.delete(docId);
  memoryDocxPreserved.delete(docId);
  await deleteRecord(docId);
}
