const DB_NAME = 'marklite_assets_db';
const STORE_NAME = 'images';
const DB_VERSION = 1;

function openAssetDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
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

export async function saveImageAssetToDb(id: string, dataUrl: string): Promise<void> {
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
    // Fallback to session memory if IndexedDB is unavailable
  }
}

export async function loadAllImageAssetsFromDb(): Promise<Record<string, string>> {
  try {
    const db = await openAssetDb();
    const result = await new Promise<Record<string, string>>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const map: Record<string, string> = {};
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          if (typeof cursor.key === 'string' && typeof cursor.value === 'string') {
            map[cursor.key] = cursor.value;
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
    return {};
  }
}

export async function compressImageFile(file: File): Promise<{
  assetId: string;
  assetUri: string;
  altText: string;
  dataUrl: string;
}> {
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

  // Optimize dimensions via offscreen canvas (max 1400px) so storage stays ultra-light
  const optimizedDataUrl = await new Promise<string>((resolve) => {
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
      // Prefer WebP for minimal footprint, fallback to PNG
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

  await saveImageAssetToDb(assetId, optimizedDataUrl);

  return {
    assetId,
    assetUri,
    altText: cleanAlt,
    dataUrl: optimizedDataUrl,
  };
}
