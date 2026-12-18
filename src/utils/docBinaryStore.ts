export interface DocxPreservedContext {
  /** Non-body XML/binary entries preserved from original .docx for high-fidelity round-trip */
  preservedEntries: Record<string, Uint8Array>;
}

const DB_NAME = 'marklite_doc_binary_db';
const STORE_NAME = 'doc_binaries';
const DB_VERSION = 1;

const memoryPdfBytes = new Map<string, Uint8Array>();
const memoryDocxPreserved = new Map<string, DocxPreservedContext>();

interface StoredRecord {
  kind: 'pdf' | 'docx-preserved';
  pdfBytes?: Uint8Array;
  preservedEntries?: Record<string, Uint8Array>;
}

function openBinaryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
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

export async function removeBinaryAssetsForDoc(docId: string): Promise<void> {
  memoryPdfBytes.delete(docId);
  memoryDocxPreserved.delete(docId);
  await deleteRecord(docId);
}
