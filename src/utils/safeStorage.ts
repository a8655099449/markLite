/**
 * Safe storage and iframe/sandbox compatibility utilities.
 *
 * When MarkLite runs inside an embedded cross-origin iframe (such as Google AI Studio
 * preview) or strict browser privacy modes where third-party storage/file-pickers are
 * restricted:
 *  1. Accessing `window.localStorage` or `window.indexedDB` can throw `SecurityError`.
 *  2. Calling `window.showOpenFilePicker` / `showSaveFilePicker` / `showDirectoryPicker`
 *     throws `SecurityError: Cross origin sub frames aren't allowed to show a file picker`.
 *
 * This module provides non-throwing storage backed by an in-memory fallback and
 * deterministic environment/error detectors so every feature degrades gracefully.
 */

export interface StorageBackendLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const memoryFallbackStore = new Map<string, string>();

export function createSafeStorage(
  resolveNativeStorage: () => StorageBackendLike | null | undefined = () =>
    typeof window !== 'undefined' ? window.localStorage : null
): StorageBackendLike & { isUsingMemoryFallback: () => boolean } {
  let memoryFallbackActive = false;

  return {
    getItem(key: string): string | null {
      try {
        const storage = resolveNativeStorage();
        if (storage) {
          const val = storage.getItem(key);
          if (val !== null) {
            return val;
          }
        }
      } catch {
        memoryFallbackActive = true;
      }
      return memoryFallbackStore.get(key) ?? null;
    },

    setItem(key: string, value: string): void {
      const str = String(value);
      memoryFallbackStore.set(key, str);
      try {
        const storage = resolveNativeStorage();
        if (storage) {
          storage.setItem(key, str);
        } else {
          memoryFallbackActive = true;
        }
      } catch {
        memoryFallbackActive = true;
      }
    },

    removeItem(key: string): void {
      memoryFallbackStore.delete(key);
      try {
        const storage = resolveNativeStorage();
        if (storage) {
          storage.removeItem(key);
        }
      } catch {
        memoryFallbackActive = true;
      }
    },

    isUsingMemoryFallback(): boolean {
      if (memoryFallbackActive) return true;
      try {
        const storage = resolveNativeStorage();
        if (!storage) return true;
        const probeKey = '__marklite_storage_probe__';
        storage.getItem(probeKey);
        return false;
      } catch {
        memoryFallbackActive = true;
        return true;
      }
    },
  };
}

export const safeLocalStorage = createSafeStorage();

/**
 * Returns true if the current window is rendered inside an `<iframe>` or subframe.
 */
export function isEmbeddedIframe(win?: Window | null): boolean {
  const target = win ?? (typeof window !== 'undefined' ? window : null);
  if (!target) return false;
  try {
    return target.self !== target.top;
  } catch {
    return true;
  }
}

/**
 * Returns true if running inside a cross-origin `<iframe>` (e.g. AI Studio preview)
 * where `window.top.location.origin` is inaccessible or differs from `window.location.origin`.
 */
export function isCrossOriginSubframe(win?: Window | null): boolean {
  const target = win ?? (typeof window !== 'undefined' ? window : null);
  if (!target || !isEmbeddedIframe(target)) return false;
  try {
    const topOrigin = target.top?.location?.origin;
    return !topOrigin || topOrigin !== target.location.origin;
  } catch {
    return true;
  }
}

/**
 * Returns true when Web Compatibility Mode is active:
 *  - Explicit `?compat=1` URL query parameter, OR
 *  - Embedded inside an `<iframe>` (such as AI Studio preview), OR
 *  - Browser `localStorage` is blocked by privacy/sandbox policy.
 */
export function isWebCompatibilityMode(win?: Window | null): boolean {
  const target = win ?? (typeof window !== 'undefined' ? window : null);
  if (!target) return false;
  const rawWin = target as unknown as Record<string, unknown>;
  if ('__TAURI_INTERNALS__' in rawWin || '__TAURI__' in rawWin) {
    return false;
  }
  try {
    const search = target.location?.search || '';
    if (new URLSearchParams(search).get('compat') === '1') {
      return true;
    }
  } catch {
    // Ignore URL parsing issues
  }
  if (isEmbeddedIframe(target)) {
    return true;
  }
  return safeLocalStorage.isUsingMemoryFallback();
}

/**
 * Distinguishes intentional user cancel (`AbortError`) from iframe/sandbox restrictions
 * (`SecurityError`, `NotAllowedError`, `NotSupportedError`, cross-origin subframe errors)
 * so file/folder operations seamlessly fall back to `<input type="file">` or Blob downloads.
 */
export function shouldFallbackFromBrowserPickerError(err: unknown): boolean {
  if (!err) return false;
  const name = typeof (err as { name?: unknown }).name === 'string'
    ? (err as { name: string }).name
    : '';
  if (name === 'AbortError') {
    return false;
  }
  if (
    name === 'SecurityError' ||
    name === 'NotAllowedError' ||
    name === 'NotSupportedError' ||
    name === 'InvalidStateError'
  ) {
    return true;
  }
  const msg =
    err instanceof Error
      ? err.message
      : typeof (err as { message?: unknown }).message === 'string'
        ? (err as { message: string }).message
        : String(err);
  return /cross[- ]origin|sub\s*frames?|sandbox|not allowed|security|denied|picker/i.test(
    msg
  );
}
