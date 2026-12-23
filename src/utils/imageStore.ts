const DB_NAME = 'marklite_assets_db';
const STORE_NAME = 'images';
const HANDLE_STORE_NAME = 'dir_handles';
const BROWSER_IMAGE_DIR_KEY = 'custom_image_dir_handle';
const BROWSER_DEFAULT_DOC_DIR_KEY = 'default_doc_dir_handle';
const BROWSER_WORKSPACE_FOLDERS_KEY = 'workspace_folders_handles';
const DB_VERSION = 2;

const memoryImageAssets = new Map<string, string>();

function openAssetDb(): Promise<IDBDatabase> {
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
        if (!db.objectStoreNames.contains(HANDLE_STORE_NAME)) {
          db.createObjectStore(HANDLE_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (err) {
      reject(err);
    }
  });
}

export async function saveImageAssetToDb(id: string, dataUrl: string): Promise<void> {
  memoryImageAssets.set(id, dataUrl);
  try {
    const db = await openAssetDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(dataUrl, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Fallback to session memory if IndexedDB is unavailable or blocked in iframe
  }
}

export async function loadAllImageAssetsFromDb(): Promise<Record<string, string>> {
  const memSnapshot = Object.fromEntries(memoryImageAssets);
  try {
    const db = await openAssetDb();
    const result = await new Promise<Record<string, string>>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const map: Record<string, string> = { ...memSnapshot };
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          if (typeof cursor.key === 'string' && typeof cursor.value === 'string') {
            map[cursor.key] = cursor.value;
            memoryImageAssets.set(cursor.key, cursor.value);
          }
          cursor.continue();
        } else {
          resolve(map);
        }
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
    db.close();
    return result;
  } catch {
    return memSnapshot;
  }
}

async function saveDirHandleByKey(key: string, handle: unknown): Promise<void> {
  try {
    const db = await openAssetDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite');
      tx.objectStore(HANDLE_STORE_NAME).put(handle, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore when IndexedDB or structured clone is unsupported
  }
}

async function loadDirHandleByKey(key: string): Promise<unknown | null> {
  try {
    const db = await openAssetDb();
    const result = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE_NAME, 'readonly');
      const req = tx.objectStore(HANDLE_STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

async function clearDirHandleByKey(key: string): Promise<void> {
  try {
    const db = await openAssetDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite');
      tx.objectStore(HANDLE_STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore
  }
}

export function saveBrowserImageDirHandle(handle: unknown): Promise<void> {
  return saveDirHandleByKey(BROWSER_IMAGE_DIR_KEY, handle);
}

export function loadBrowserImageDirHandle(): Promise<unknown | null> {
  return loadDirHandleByKey(BROWSER_IMAGE_DIR_KEY);
}

export function clearBrowserImageDirHandle(): Promise<void> {
  return clearDirHandleByKey(BROWSER_IMAGE_DIR_KEY);
}

export function saveBrowserDefaultDocDirHandle(handle: unknown): Promise<void> {
  return saveDirHandleByKey(BROWSER_DEFAULT_DOC_DIR_KEY, handle);
}

export function loadBrowserDefaultDocDirHandle(): Promise<unknown | null> {
  return loadDirHandleByKey(BROWSER_DEFAULT_DOC_DIR_KEY);
}

export function clearBrowserDefaultDocDirHandle(): Promise<void> {
  return clearDirHandleByKey(BROWSER_DEFAULT_DOC_DIR_KEY);
}

export interface StoredBrowserFolderRecord {
  id: string;
  folderName: string;
  handle: unknown;
  allowedFileTypes?: string[];
  defaultFileType?: string;
  githubSync?: {
    repo: string;
    branch?: string;
    remoteUrl?: string;
    lastSyncedAt?: number;
  };
}

export function saveBrowserWorkspaceFolders(
  folders: StoredBrowserFolderRecord[]
): Promise<void> {
  return saveDirHandleByKey(BROWSER_WORKSPACE_FOLDERS_KEY, folders);
}

export async function loadBrowserWorkspaceFolders(): Promise<StoredBrowserFolderRecord[]> {
  const res = await loadDirHandleByKey(BROWSER_WORKSPACE_FOLDERS_KEY);
  return Array.isArray(res) ? (res as StoredBrowserFolderRecord[]) : [];
}

export interface CompressedImageResult {
  assetId: string;
  assetUri: string;
  altText: string;
  dataUrl: string;
  extension: 'webp' | 'png' | 'jpg' | 'gif';
}

function inferExtensionFromDataUrl(dataUrl: string): CompressedImageResult['extension'] {
  const lower = dataUrl.slice(0, 40).toLowerCase();
  if (lower.startsWith('data:image/webp')) return 'webp';
  if (lower.startsWith('data:image/jpeg') || lower.startsWith('data:image/jpg')) return 'jpg';
  if (lower.startsWith('data:image/gif')) return 'gif';
  return 'png';
}

export async function compressImageFile(
  file: File,
  options?: { persistToDb?: boolean }
): Promise<CompressedImageResult> {
  const cleanAlt =
    file.name
      .replace(/\.[^.]+$/, '')
      .replace(/[[\]()]/g, '')
      .trim() || '图片';

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read image'));
      }
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

  // Preserve animated GIF as-is; optimize other raster images via offscreen canvas (max 1400px)
  const optimizedDataUrl =
    file.type === 'image/gif'
      ? rawDataUrl
      : await new Promise<string>((resolve) => {
          const img = new Image();
          img.onload = () => {
            const maxDim = 1400;
            let { width, height } = img;
            if (width > maxDim || height > maxDim) {
              const ratio = Math.min(maxDim / width, maxDim / height);
              width = Math.round(width * ratio);
              height = Math.round(height * ratio);
            }
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, width);
            canvas.height = Math.max(1, height);
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve(rawDataUrl);
              return;
            }
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const webp = canvas.toDataURL('image/webp', 0.86);
            if (webp.startsWith('data:image/webp')) {
              resolve(webp);
            } else {
              resolve(canvas.toDataURL('image/png'));
            }
          };
          img.onerror = () => resolve(rawDataUrl);
          img.src = rawDataUrl;
        });

  const shortHash = Math.random().toString(36).slice(2, 7);
  const assetId = `img-${Date.now().toString(36)}-${shortHash}`;
  const assetUri = `asset://${assetId}`;
  const extension = inferExtensionFromDataUrl(optimizedDataUrl);

  if (options?.persistToDb !== false) {
    await saveImageAssetToDb(assetId, optimizedDataUrl);
  }

  return {
    assetId,
    assetUri,
    altText: cleanAlt,
    dataUrl: optimizedDataUrl,
    extension,
  };
}
