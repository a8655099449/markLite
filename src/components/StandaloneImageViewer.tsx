import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, ExternalLink, Minus, Square, X } from './ThemedIcons';
import { ErrorBoundary } from './ErrorBoundary';
import { FileTypeIcon } from './FileTypeIcon';
import { ImageViewer } from './ImageViewer';
import { useI18n } from '../i18n';
import {
  applyThemeToDocument,
  MINIMALIST_THEMES,
  setActiveThemeId,
} from '../constants/themes';
import { safeLocalStorage } from '../utils/safeStorage';
import {
  closeNativeWindow,
  getStandaloneImagePathNative,
  isTauriNativeClient,
  listSiblingImagePathsNative,
  minimizeNativeWindow,
  openInMainEditorNative,
  revealLocalFileInFolder,
  setNativeWindowTitle,
  setStandaloneImagePathNative,
  subscribeImageViewerOpenEvent,
  subscribeImageViewerResetEvent,
  subscribeNativeWindowMaximized,
  toggleMaximizeNativeWindow,
} from '../utils/localFileBridge';

const THEME_STORAGE_KEY = 'marklite_theme_v2';

function extractFileName(filePath: string, fallbackLabel: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || fallbackLabel;
}

function normalizePathCompare(filePath: string): string {
  return filePath.replace(/\\/g, '/').toLowerCase();
}

export const StandaloneImageViewer: React.FC = () => {
  const { tr } = useI18n();
  const [currentPath, setCurrentPath] = useState<string>('');
  const [siblingPaths, setSiblingPaths] = useState<string[]>([]);
  const [loadingPath, setLoadingPath] = useState<boolean>(true);
  const [maximized, setMaximized] = useState<boolean>(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const isNative = isTauriNativeClient();

  // Apply persisted MarkLite theme so standalone window matches user preference
  useEffect(() => {
    const savedTheme = safeLocalStorage.getItem(THEME_STORAGE_KEY);
    const themeMeta =
      MINIMALIST_THEMES.find((t) => t.id === savedTheme) || MINIMALIST_THEMES[0];
    applyThemeToDocument(themeMeta);
    setActiveThemeId(themeMeta.id);
  }, []);

  // Track window maximize state for restore icon
  useEffect(() => {
    if (!isNative) return;
    return subscribeNativeWindowMaximized(setMaximized);
  }, [isNative]);

  // Load initial target image path from Rust state (or ?path=... fallback for dev preview)
  useEffect(() => {
    let active = true;
    const loadForPath = async (targetPath: string) => {
      setCurrentPath(targetPath);
      setSiblingPaths([]);
      if (targetPath) {
        const siblings = await listSiblingImagePathsNative(targetPath);
        if (active && siblings.length > 0) {
          setSiblingPaths(siblings);
        }
      }
    };
    const init = async () => {
      try {
        const nativePath = await getStandaloneImagePathNative();
        const urlPath = new URLSearchParams(window.location.search).get('path');
        const resolved = nativePath || (urlPath ? urlPath.trim() : '');
        if (!active) return;
        await loadForPath(resolved);
      } finally {
        if (active) setLoadingPath(false);
      }
    };
    void init();

    const unsubOpen = subscribeImageViewerOpenEvent((nextPath) => {
      if (!active) return;
      setLoadingPath(false);
      void loadForPath(nextPath);
    });
    const unsubReset = subscribeImageViewerResetEvent(() => {
      if (!active) return;
      setCurrentPath('');
      setSiblingPaths([]);
      setToast(null);
    });

    return () => {
      active = false;
      unsubOpen();
      unsubReset();
    };
  }, []);

  const defaultImageTitle = tr('图片预览', 'Image View');
  const fileName = useMemo(
    () => (currentPath ? extractFileName(currentPath, defaultImageTitle) : defaultImageTitle),
    [currentPath, defaultImageTitle]
  );

  // Sync window title & Rust dedup map when switching images
  useEffect(() => {
    const appTitle = tr('MarkLite 图片查看器', 'MarkLite Image Viewer');
    const title = currentPath ? `${fileName} - ${appTitle}` : appTitle;
    document.title = title;
    if (isNative) {
      void setNativeWindowTitle(title);
      if (currentPath) {
        void setStandaloneImagePathNative(currentPath);
      }
    }
  }, [currentPath, fileName, isNative, tr]);

  const siblingIndex = useMemo(() => {
    if (!currentPath || siblingPaths.length === 0) return -1;
    const targetKey = normalizePathCompare(currentPath);
    return siblingPaths.findIndex((p) => normalizePathCompare(p) === targetKey);
  }, [currentPath, siblingPaths]);

  const handleNotify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const handleNavigateSibling = useCallback(
    (delta: -1 | 1) => {
      if (siblingPaths.length < 2 || siblingIndex < 0) return;
      const nextIdx =
        (siblingIndex + delta + siblingPaths.length) % siblingPaths.length;
      const nextPath = siblingPaths[nextIdx];
      if (nextPath) {
        setCurrentPath(nextPath);
      }
    },
    [siblingIndex, siblingPaths]
  );

  const handleRevealDoc = useCallback(
    (filePath: string) => {
      if (!isNative) return;
      void revealLocalFileInFolder(filePath).catch((err) => {
        handleNotify(
          err instanceof Error
            ? err.message
            : tr('无法在文件夹中定位', 'Unable to reveal in folder')
        );
      });
    },
    [handleNotify, isNative, tr]
  );

  const handleOpenInMainEditor = useCallback(() => {
    if (!currentPath) return;
    void openInMainEditorNative(currentPath)
      .then(() => {
        handleNotify(tr('已在主编辑器中打开', 'Opened in main editor'));
      })
      .catch((err) => {
        handleNotify(
          err instanceof Error
            ? err.message
            : tr('打开主编辑器失败', 'Failed to open main editor')
        );
      });
  }, [currentPath, handleNotify, tr]);

  const docId = useMemo(
    () => `standalone-img:${currentPath || 'empty'}`,
    [currentPath]
  );

  const showFallbackHeader = loadingPath || !currentPath;

  const standaloneTrailingControls = isNative ? (
    <>
      {currentPath && (
        <button
          type="button"
          onClick={handleOpenInMainEditor}
          title={tr('在 MarkLite 主编辑器中打开此图片', 'Open this image in MarkLite main editor')}
          className="h-7 px-2 inline-flex items-center gap-1 rounded-md text-[11px] font-medium text-ink-muted hover:text-ink hover:bg-canvas border border-transparent hover:border-hairline transition-colors cursor-pointer"
        >
          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden xl:inline">{tr('主编辑器打开', 'Open in Editor')}</span>
        </button>
      )}
      <div className="flex items-center">
        <button
          type="button"
          onClick={() => void minimizeNativeWindow()}
          title={tr('最小化', 'Minimize')}
          aria-label={tr('最小化', 'Minimize')}
          className="w-8 h-7 inline-flex items-center justify-center rounded text-ink-muted hover:text-ink hover:bg-canvas transition-colors cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void toggleMaximizeNativeWindow()}
          title={maximized ? tr('还原', 'Restore') : tr('最大化', 'Maximize')}
          aria-label={maximized ? tr('还原', 'Restore') : tr('最大化', 'Maximize')}
          className="w-8 h-7 inline-flex items-center justify-center rounded text-ink-muted hover:text-ink hover:bg-canvas transition-colors cursor-pointer"
        >
          {maximized ? (
            <Copy className="w-3 h-3" />
          ) : (
            <Square className="w-3 h-3" />
          )}
        </button>
        <button
          type="button"
          onClick={() => void closeNativeWindow()}
          title={tr('关闭', 'Close')}
          aria-label={tr('关闭', 'Close')}
          className="w-8 h-7 inline-flex items-center justify-center rounded text-ink-muted hover:text-white hover:bg-rose-500 transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </>
  ) : null;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-canvas text-ink select-none">
      {/* Fallback frameless header only when loading or no image is active */}
      {showFallbackHeader && (
        <header
          data-testid="standalone-fallback-header"
          data-tauri-drag-region
          onDoubleClick={(e) => {
            if ((e.target as HTMLElement).closest('button, input, a')) return;
            if (isNative) void toggleMaximizeNativeWindow();
          }}
          className="h-10 shrink-0 flex items-center justify-between gap-2 px-3 bg-surface border-b border-hairline"
        >
          <div
            data-tauri-drag-region
            className="min-w-0 flex items-center gap-2 overflow-hidden"
          >
            <FileTypeIcon
              kind="image"
              fileName={fileName}
              className="w-4 h-4 shrink-0"
            />
            <span
              data-tauri-drag-region
              className="text-xs font-medium text-ink truncate"
              title={currentPath || undefined}
            >
              {fileName}
            </span>
          </div>

          {standaloneTrailingControls && (
            <div className="shrink-0 flex items-center gap-1">
              {standaloneTrailingControls}
            </div>
          )}
        </header>
      )}

      {/* Main image viewer canvas (renders single unified top bar when image is active) */}
      <main className="relative flex-1 min-h-0 flex flex-col overflow-hidden bg-canvas">
        {loadingPath ? (
          <div className="h-full w-full flex items-center justify-center text-xs text-ink-muted">
            {tr('正在打开图片…', 'Opening image...')}
          </div>
        ) : !currentPath ? (
          <div className="h-full w-full flex flex-col items-center justify-center gap-2 text-xs text-ink-muted px-6 text-center">
            <span>{tr('未找到要预览的图片文件路径', 'No image file path found to preview')}</span>
            {isNative && (
              <button
                type="button"
                onClick={() => void closeNativeWindow()}
                className="mt-2 px-3 py-1.5 rounded-md border border-hairline bg-surface hover:bg-canvas text-ink transition-colors cursor-pointer"
              >
                {tr('关闭窗口', 'Close Window')}
              </button>
            )}
          </div>
        ) : (
          <ErrorBoundary
            resetKey={currentPath}
            scopeLabel={tr('独立图片查看器', 'Standalone Image Viewer')}
          >
            <ImageViewer
              docId={docId}
              title={fileName}
              filePath={currentPath}
              siblingIndex={siblingIndex}
              siblingCount={siblingPaths.length}
              onNavigateSibling={
                siblingPaths.length > 1 ? handleNavigateSibling : undefined
              }
              onRevealDoc={isNative ? handleRevealDoc : undefined}
              onNotify={handleNotify}
              windowDragRegion
              onToolbarDoubleClick={
                isNative ? () => void toggleMaximizeNativeWindow() : undefined
              }
              trailingSlot={standaloneTrailingControls}
            />
          </ErrorBoundary>
        )}

        {toast && (
          <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-50 px-3 py-1.5 rounded-full bg-ink text-canvas text-xs shadow-lg">
            {toast}
          </div>
        )}
      </main>
    </div>
  );
};

export default StandaloneImageViewer;
