import { useEffect, useRef } from 'react';
import { isTauriNativeClient } from '../utils/localFileBridge';

interface UseUnsavedGuardOptions {
  hasUnsavedChanges: boolean;
  onRequestTauriCloseConfirm: () => void;
}

/**
 * Protects unsaved local changes against accidental tab/window closure:
 * - Browser: standard beforeunload warning when any open document is dirty.
 * - Tauri desktop: intercepts native window CloseRequested and delegates to an in-app confirmation modal.
 */
export function useUnsavedGuard({
  hasUnsavedChanges,
  onRequestTauriCloseConfirm,
}: UseUnsavedGuardOptions): {
  allowNextTauriCloseRef: React.MutableRefObject<boolean>;
} {
  const dirtyRef = useRef(hasUnsavedChanges);
  const onConfirmRef = useRef(onRequestTauriCloseConfirm);
  const allowNextTauriCloseRef = useRef(false);

  dirtyRef.current = hasUnsavedChanges;
  onConfirmRef.current = onRequestTauriCloseConfirm;

  // Browser beforeunload guard
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current || allowNextTauriCloseRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, []);

  // Tauri native window close guard (zero extra npm deps via window.__TAURI__)
  useEffect(() => {
    if (!isTauriNativeClient()) return;
    let unlisten: (() => void) | null = null;
    let disposed = false;

    const attachTauriCloseListener = async () => {
      try {
        const tauriGlobal = (window as unknown as {
          __TAURI__?: {
            window?: {
              getCurrentWindow?: () => {
                onCloseRequested?: (
                  cb: (event: { preventDefault: () => void }) => void
                ) => Promise<() => void>;
              };
            };
          };
        }).__TAURI__;

        const win = tauriGlobal?.window?.getCurrentWindow?.();
        if (!win?.onCloseRequested) return;

        const stop = await win.onCloseRequested((event) => {
          if (allowNextTauriCloseRef.current || !dirtyRef.current) {
            return;
          }
          event.preventDefault();
          onConfirmRef.current();
        });
        if (disposed) {
          stop();
        } else {
          unlisten = stop;
        }
      } catch {
        // Gracefully ignore when Tauri window API is unavailable
      }
    };

    void attachTauriCloseListener();
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  return { allowNextTauriCloseRef };
}

/**
 * Explicitly closes the Tauri desktop window after user confirms discard or save-and-close.
 */
export async function forceCloseTauriWindow(): Promise<void> {
  try {
    const tauriGlobal = (window as unknown as {
      __TAURI__?: {
        window?: {
          getCurrentWindow?: () => {
            destroy?: () => Promise<void>;
            close?: () => Promise<void>;
          };
        };
      };
    }).__TAURI__;
    const win = tauriGlobal?.window?.getCurrentWindow?.();
    if (win?.destroy) {
      await win.destroy();
    } else if (win?.close) {
      await win.close();
    }
  } catch {
    // Ignore outside desktop runtime
  }
}
