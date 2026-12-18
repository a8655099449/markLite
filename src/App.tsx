/**
 * @license
 * SPDX-License-Identifier: MIT
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DirectPreview } from './components/DirectPreview';
import { LeftRail } from './components/LeftRail';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { SourceEditor, type SourceEditorHandle } from './components/SourceEditor';
import { TopHeader } from './components/TopHeader';
import { UpdateDialog } from './components/UpdateDialog';
import { INITIAL_DOCUMENTS, MINIMALIST_THEMES } from './constants/themes';
import {
  DEFAULT_GITHUB_REPO,
  detectRuntimeCarrier,
} from './constants/version';
import { useDesktopUpdate } from './hooks/useDesktopUpdate';
import type {
  EditorMode,
  EditorSettings,
  HeadingItem,
  MarkdownDocument,
  ThemeId,
} from './types/editor';
import {
  compressImageFile,
  loadAllImageAssetsFromDb,
} from './utils/imageStore';
import {
  bindBrowserFileHandle,
  clearCustomImageDirectory,
  hydrateBrowserImageDirHandle,
  isTauriNativeClient,
  openLocalMarkdownViaPicker,
  persistImageForDocument,
  pickCustomImageDirectory,
  readLocalFileContent,
  readLocalImageForDocument,
  releaseBrowserFileHandle,
  renameLocalMarkdownFile,
  revealLocalFileInFolder,
  saveMarkdownDocumentToLocal,
  subscribeOpenFilesEvent,
  takePendingOpenFiles,
  type OpenedLocalFile,
} from './utils/localFileBridge';
import {
  calculateStats,
  extractHeadings,
  extractImageSources,
  insertImageMarkdown,
} from './utils/markdown';

const STORAGE_KEYS = {
  docs: 'marklite_docs_v2',
  activeDocId: 'marklite_active_doc_v2',
  mode: 'marklite_mode_v2',
  theme: 'marklite_theme_v2',
  settings: 'marklite_settings_v2',
  splitPercent: 'marklite_split_ratio_v1',
};

function getDefaultSettings(): EditorSettings {
  const carrier = detectRuntimeCarrier();
  return {
    proseFont: 'auto',
    canvasWidth: 'standard',
    showWordCount: true,
    preferredEngine: carrier === 'compat-electron' ? 'compat' : 'lite',
    githubRepo: DEFAULT_GITHUB_REPO,
    autoCheckUpdates: false,
    customImageDir: '',
  };
}

function loadInitialSettings(): EditorSettings {
  const defaults = getDefaultSettings();
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.settings);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<EditorSettings>;
      return {
        proseFont:
          parsed.proseFont === 'sans' ||
          parsed.proseFont === 'serif' ||
          parsed.proseFont === 'auto'
            ? parsed.proseFont
            : defaults.proseFont,
        canvasWidth:
          parsed.canvasWidth === 'narrow' ||
          parsed.canvasWidth === 'standard' ||
          parsed.canvasWidth === 'wide'
            ? parsed.canvasWidth
            : defaults.canvasWidth,
        showWordCount:
          typeof parsed.showWordCount === 'boolean'
            ? parsed.showWordCount
            : defaults.showWordCount,
        preferredEngine:
          parsed.preferredEngine === 'compat' ||
          parsed.preferredEngine === 'lite'
            ? parsed.preferredEngine
            : defaults.preferredEngine,
        githubRepo:
          typeof parsed.githubRepo === 'string' && parsed.githubRepo.trim()
            ? parsed.githubRepo
            : defaults.githubRepo,
        autoCheckUpdates:
          typeof parsed.autoCheckUpdates === 'boolean'
            ? parsed.autoCheckUpdates
            : defaults.autoCheckUpdates,
        customImageDir:
          typeof parsed.customImageDir === 'string'
            ? parsed.customImageDir
            : defaults.customImageDir,
      };
    }
  } catch {
    // Fallback to defaults
  }
  return defaults;
}

function loadInitialDocuments(): MarkdownDocument[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.docs);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Fallback to initial documents
  }
  return INITIAL_DOCUMENTS;
}

function createBlankDocument(existingDocs: MarkdownDocument[]): MarkdownDocument {
  const untitledCount = existingDocs.filter((d) => d.title.startsWith('新文稿')).length;
  const title = untitledCount === 0 ? '新文稿' : `新文稿 ${untitledCount + 1}`;
  return {
    id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    content: `# ${title}\n\n`,
    updatedAt: Date.now(),
    isDirty: false,
  };
}

export default function App() {
  const [documents, setDocuments] = useState<MarkdownDocument[]>(loadInitialDocuments);
  const [activeDocId, setActiveDocId] = useState<string>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.activeDocId);
    return saved || INITIAL_DOCUMENTS[0].id;
  });

  const [mode, setMode] = useState<EditorMode>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.mode);
    if (saved === 'preview' || saved === 'source' || saved === 'split') {
      return saved;
    }
    return 'split';
  });

  const [theme, setTheme] = useState<ThemeId>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.theme);
    if (MINIMALIST_THEMES.some((t) => t.id === saved)) {
      return saved as ThemeId;
    }
    return 'pure';
  });

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [settings, setSettings] = useState<EditorSettings>(loadInitialSettings);
  const [scrollRatio, setScrollRatio] = useState<number>(0);
  const [splitPercent, setSplitPercent] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(STORAGE_KEYS.splitPercent));
      if (Number.isFinite(saved) && saved >= 20 && saved <= 80) {
        return saved;
      }
    } catch {
      // Fallback to 50%
    }
    return 50;
  });
  const [isDraggingSplit, setIsDraggingSplit] = useState<boolean>(false);
  const [imageAssets, setImageAssets] = useState<Record<string, string>>({});
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const [pendingCloseDocId, setPendingCloseDocId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const sourceEditorRef = useRef<SourceEditorHandle>(null);
  const browserFileInputRef = useRef<HTMLInputElement>(null);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const attemptedLocalImagesRef = useRef<Set<string>>(new Set());
  const statusTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setStatusMessage(msg);
    if (statusTimerRef.current !== null) {
      window.clearTimeout(statusTimerRef.current);
    }
    statusTimerRef.current = window.setTimeout(() => {
      setStatusMessage(null);
      statusTimerRef.current = null;
    }, 2600);
  }, []);

  // Hydrate persisted local images from IndexedDB & browser dir handle on boot
  useEffect(() => {
    loadAllImageAssetsFromDb().then((stored) => {
      if (Object.keys(stored).length > 0) {
        setImageAssets((prev) => ({ ...stored, ...prev }));
      }
    });

    if (!isTauriNativeClient()) {
      hydrateBrowserImageDirHandle().then((dirName) => {
        if (dirName) {
          setSettings((prev) =>
            prev.customImageDir ? prev : { ...prev, customImageDir: dirName }
          );
        }
      });
    } else {
      // Refresh disk-backed clean documents on native desktop startup
      documents.forEach((doc) => {
        if (doc.filePath && !doc.isDirty) {
          readLocalFileContent(doc.filePath).then((diskContent) => {
            if (diskContent !== null && diskContent !== doc.content) {
              setDocuments((prev) =>
                prev.map((d) =>
                  d.id === doc.id && !d.isDirty
                    ? { ...d, content: diskContent }
                    : d
                )
              );
            }
          });
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    const themeMeta = MINIMALIST_THEMES.find((t) => t.id === theme);
    if (themeMeta?.isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem(STORAGE_KEYS.theme, theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.docs, JSON.stringify(documents));
  }, [documents]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.activeDocId, activeDocId);
  }, [activeDocId]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.mode, mode);
  }, [mode]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.splitPercent, String(splitPercent));
  }, [splitPercent]);

  useEffect(() => {
    if (!isDraggingSplit) return;
    const onMouseMove = (e: MouseEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rawPct = ((e.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(80, Math.max(20, Math.round(rawPct * 10) / 10));
      setSplitPercent(clamped);
    };
    const onMouseUp = () => {
      setIsDraggingSplit(false);
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [isDraggingSplit]);

  const handleUpdateSettings = useCallback((patch: Partial<EditorSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handlePickCustomImageDir = useCallback(async () => {
    try {
      const selected = await pickCustomImageDirectory(settings.customImageDir);
      if (selected) {
        setSettings((prev) => ({ ...prev, customImageDir: selected }));
        showToast(`图片保存目录已设为：${selected}`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '选择图片目录失败');
    }
  }, [settings.customImageDir, showToast]);

  const handleResetCustomImageDir = useCallback(async () => {
    await clearCustomImageDirectory();
    setSettings((prev) => ({ ...prev, customImageDir: '' }));
    showToast('已恢复默认：保存在文稿同级 /images 目录');
  }, [showToast]);

  const updateController = useDesktopUpdate({
    githubRepo: settings.githubRepo,
    preferredEngine: settings.preferredEngine,
    autoCheckUpdates: settings.autoCheckUpdates,
  });

  const activeDoc = useMemo(() => {
    return documents.find((d) => d.id === activeDocId) || documents[0];
  }, [documents, activeDocId]);

  const stats = useMemo(() => calculateStats(activeDoc.content), [activeDoc.content]);
  const headings = useMemo(() => extractHeadings(activeDoc.content), [activeDoc.content]);

  // Resolve local relative / custom-path images referenced in the active document on Tauri desktop
  useEffect(() => {
    if (!isTauriNativeClient()) return;
    const sources = extractImageSources(activeDoc.content);
    if (sources.length === 0) return;

    let cancelled = false;
    for (const rawSrc of sources) {
      const trimmed = rawSrc.trim();
      const lower = trimmed.toLowerCase();
      if (
        !trimmed ||
        lower.startsWith('http://') ||
        lower.startsWith('https://') ||
        lower.startsWith('data:') ||
        lower.startsWith('blob:') ||
        lower.startsWith('asset://')
      ) {
        continue;
      }

      const cacheKey = activeDoc.filePath
        ? `${activeDoc.filePath}::${trimmed}`
        : trimmed;
      if (imageAssets[cacheKey] || attemptedLocalImagesRef.current.has(cacheKey)) {
        continue;
      }
      attemptedLocalImagesRef.current.add(cacheKey);

      readLocalImageForDocument(activeDoc.filePath, trimmed).then((dataUrl) => {
        if (!cancelled && dataUrl) {
          setImageAssets((prev) => ({ ...prev, [cacheKey]: dataUrl }));
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [activeDoc.content, activeDoc.filePath, imageAssets]);

  const effectiveProseFontClass = useMemo(() => {
    if (settings.proseFont === 'serif') return 'font-prose-serif';
    if (settings.proseFont === 'sans') return 'font-prose-sans';
    const currentTheme = MINIMALIST_THEMES.find((t) => t.id === theme);
    return currentTheme?.defaultFont === 'serif' ? 'font-prose-serif' : 'font-prose-sans';
  }, [theme, settings.proseFont]);

  const updateActiveContent = useCallback(
    (nextContent: string) => {
      setDocuments((prev) =>
        prev.map((doc) =>
          doc.id === activeDoc.id
            ? { ...doc, content: nextContent, isDirty: true, updatedAt: Date.now() }
            : doc
        )
      );
    },
    [activeDoc.id]
  );

  const handleRenameDoc = useCallback(
    async (docId: string, nextTitle: string) => {
      const target = documents.find((d) => d.id === docId);
      if (!target) return;
      const trimmed = nextTitle.trim();
      if (!trimmed) return;

      if (target.filePath && isTauriNativeClient()) {
        try {
          const oldPath = target.filePath;
          const renamed = await renameLocalMarkdownFile(oldPath, trimmed);
          if (renamed.path !== oldPath) {
            setImageAssets((prev) => {
              const next = { ...prev };
              const oldPrefix = `${oldPath}::`;
              const newPrefix = `${renamed.path}::`;
              for (const key of Object.keys(prev)) {
                if (key.startsWith(oldPrefix)) {
                  next[newPrefix + key.slice(oldPrefix.length)] = prev[key];
                }
              }
              return next;
            });
          }
          setDocuments((prev) =>
            prev.map((doc) =>
              doc.id === docId
                ? {
                    ...doc,
                    title: renamed.name,
                    filePath: renamed.path,
                    updatedAt: Date.now(),
                  }
                : doc
            )
          );
          showToast(`已重命名为：${renamed.name}`);
        } catch (err) {
          showToast(err instanceof Error ? err.message : '重命名文件失败');
        }
        return;
      }

      setDocuments((prev) =>
        prev.map((doc) =>
          doc.id === docId
            ? {
                ...doc,
                title: trimmed,
                isDirty: doc.filePath ? doc.isDirty : true,
                updatedAt: Date.now(),
              }
            : doc
        )
      );
    },
    [documents, showToast]
  );

  const handleCopyDocPath = useCallback(
    async (doc: MarkdownDocument) => {
      if (!doc.filePath) {
        showToast('该文稿尚未保存到本地磁盘');
        return;
      }
      try {
        await navigator.clipboard.writeText(doc.filePath);
        showToast(`已复制路径：${doc.filePath}`);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = doc.filePath;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(`已复制路径：${doc.filePath}`);
      }
    },
    [showToast]
  );

  const handleRevealDoc = useCallback(
    (filePath: string) => {
      void revealLocalFileInFolder(filePath).catch((err) => {
        showToast(err instanceof Error ? err.message : '打开文件夹失败');
      });
    },
    [showToast]
  );

  const handleUploadImages = useCallback(
    async (files: File[]) => {
      const imageFiles = files.filter((f) => f.type.startsWith('image/'));
      if (imageFiles.length === 0) return;

      const compressedList = await Promise.all(
        imageFiles.map((f) => compressImageFile(f, { persistToDb: false }))
      );

      const persistedList = await Promise.all(
        compressedList.map(async (item) => {
          const persisted = await persistImageForDocument({
            doc: activeDoc,
            customImageDir: settings.customImageDir,
            compressed: item,
          });
          return {
            altText: item.altText,
            ...persisted,
          };
        })
      );

      setImageAssets((prev) => {
        const next = { ...prev };
        for (const item of persistedList) {
          next[item.cacheKey] = item.previewDataUrl;
        }
        return next;
      });

      if (persistedList.some((p) => p.savedToDisk)) {
        showToast(
          settings.customImageDir
            ? `图片已保存至指定目录`
            : `图片已保存至同级 /images 目录`
        );
      }

      // If single image and SourceEditor is mounted, insert right at cursor
      if (
        persistedList.length === 1 &&
        (mode === 'source' || mode === 'split') &&
        sourceEditorRef.current
      ) {
        const { altText, markdownSrc } = persistedList[0];
        sourceEditorRef.current.insertImage(altText, markdownSrc);
        return;
      }

      // Otherwise append cleanly to active document
      setDocuments((prev) =>
        prev.map((doc) => {
          if (doc.id !== activeDoc.id) return doc;
          let current = doc.content;
          for (const item of persistedList) {
            const res = insertImageMarkdown(
              current,
              current.length,
              current.length,
              item.altText,
              item.markdownSrc
            );
            current = res.value;
          }
          return { ...doc, content: current, isDirty: true, updatedAt: Date.now() };
        })
      );
    },
    [activeDoc, mode, settings.customImageDir, showToast]
  );

  const handleCreateDoc = useCallback(() => {
    setDocuments((prev) => {
      const newDoc = createBlankDocument(prev);
      setActiveDocId(newDoc.id);
      return [...prev, newDoc];
    });
  }, []);

  const triggerDownload = useCallback((filename: string, mimeType: string, content: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, []);

  const handleSaveDoc = useCallback(
    async (docId: string = activeDoc.id, forceSaveAs: boolean = false): Promise<boolean> => {
      const targetDoc = documents.find((d) => d.id === docId);
      if (!targetDoc) return false;

      try {
        const { result, migratedPreviewMap } = await saveMarkdownDocumentToLocal(targetDoc, {
          forceSaveAs,
          customImageDir: settings.customImageDir,
          imageAssets,
          onDownloadFallback: (filename, content) =>
            triggerDownload(filename, 'text/markdown;charset=utf-8', content),
        });

        if (!result.saved) return false;

        if (Object.keys(migratedPreviewMap).length > 0) {
          setImageAssets((prev) => ({ ...prev, ...migratedPreviewMap }));
        }

        setDocuments((prev) =>
          prev.map((d) =>
            d.id === targetDoc.id
              ? {
                  ...d,
                  filePath: result.path ?? d.filePath,
                  title: result.name || d.title,
                  content: result.content ?? d.content,
                  isDirty: false,
                  updatedAt: Date.now(),
                }
              : d
          )
        );

        showToast(
          result.path ? `已保存：${result.path}` : `已保存：${result.name || targetDoc.title}.md`
        );
        return true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : '保存文件失败');
        return false;
      }
    },
    [activeDoc.id, documents, imageAssets, settings.customImageDir, showToast, triggerDownload]
  );

  const openDocumentPayloads = useCallback((files: OpenedLocalFile[]) => {
    if (files.length === 0) return;
    setDocuments((prev) => {
      const nextDocs = [...prev];
      let targetActiveId: string | null = null;

      for (const payload of files) {
        if (payload.path && isTauriNativeClient()) {
          const existingIdx = nextDocs.findIndex(
            (d) => d.filePath === payload.path
          );
          if (existingIdx !== -1) {
            const existing = nextDocs[existingIdx];
            targetActiveId = existing.id;
            if (!existing.isDirty && existing.content !== payload.content) {
              nextDocs[existingIdx] = { ...existing, content: payload.content };
            }
            continue;
          }
        }

        const newDoc: MarkdownDocument = {
          id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: payload.name || '无标题',
          content: payload.content,
          filePath: payload.path,
          isDirty: false,
          updatedAt: Date.now(),
        };

        if (payload.browserHandle) {
          bindBrowserFileHandle(newDoc.id, payload.browserHandle);
        }

        nextDocs.push(newDoc);
        targetActiveId = newDoc.id;
      }

      if (targetActiveId) {
        setActiveDocId(targetActiveId);
      }
      return nextDocs;
    });
  }, []);

  const openDocumentPayload = useCallback(
    (payload: OpenedLocalFile) => {
      openDocumentPayloads([payload]);
    },
    [openDocumentPayloads]
  );

  // Open files passed via OS command-line ("打开方式" / "使用 MarkLite 打开") on cold start & hot launch
  useEffect(() => {
    if (!isTauriNativeClient()) return;
    void takePendingOpenFiles().then((files) => {
      if (files.length > 0) {
        openDocumentPayloads(files);
      }
    });
    return subscribeOpenFilesEvent((files) => {
      openDocumentPayloads(files);
    });
  }, [openDocumentPayloads]);

  const handleOpenLocalFile = useCallback(async () => {
    try {
      const res = await openLocalMarkdownViaPicker();
      if (res === 'unsupported-browser') {
        browserFileInputRef.current?.click();
        return;
      }
      if (res) {
        openDocumentPayload(res);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '打开文件失败');
    }
  }, [openDocumentPayload, showToast]);

  const handleImportFile = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        const content = typeof reader.result === 'string' ? reader.result : '';
        const rawTitle = file.name.replace(/\.(md|markdown|txt)$/i, '') || '导入文稿';
        openDocumentPayload({
          name: rawTitle,
          content,
        });
      };
      reader.readAsText(file, 'utf-8');
    },
    [openDocumentPayload]
  );

  const performCloseDoc = useCallback(
    (id: string) => {
      releaseBrowserFileHandle(id);
      setDocuments((prev) => {
        const idx = prev.findIndex((d) => d.id === id);
        if (idx === -1) return prev;
        const remaining = prev.filter((d) => d.id !== id);
        if (remaining.length === 0) {
          const fresh = createBlankDocument([]);
          setActiveDocId(fresh.id);
          return [fresh];
        }
        if (activeDocId === id) {
          const nextIdx = Math.min(idx, remaining.length - 1);
          setActiveDocId(remaining[nextIdx].id);
        }
        return remaining;
      });
    },
    [activeDocId]
  );

  const requestCloseDoc = useCallback(
    (id: string) => {
      const target = documents.find((d) => d.id === id);
      if (!target) return;
      if (target.isDirty) {
        setPendingCloseDocId(id);
        return;
      }
      performCloseDoc(id);
    },
    [documents, performCloseDoc]
  );

  const handleCloseOtherDocs = useCallback(
    (keepId: string) => {
      const others = documents.filter((d) => d.id !== keepId);
      const cleanIds = new Set(others.filter((d) => !d.isDirty).map((d) => d.id));
      for (const cid of cleanIds) {
        releaseBrowserFileHandle(cid);
      }
      if (cleanIds.size > 0) {
        setDocuments((prev) => prev.filter((d) => !cleanIds.has(d.id)));
      }
      setActiveDocId(keepId);
      const firstDirty = others.find((d) => d.isDirty);
      if (firstDirty) {
        setPendingCloseDocId(firstDirty.id);
      }
    },
    [documents]
  );

  // Global keyboard shortcuts & global clipboard image paste
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const isMod = e.metaKey || e.ctrlKey;
      if (isMod && !e.altKey) {
        const keyLower = e.key.toLowerCase();
        if (!e.shiftKey && keyLower === 'n') {
          e.preventDefault();
          handleCreateDoc();
        } else if (!e.shiftKey && keyLower === 'o') {
          e.preventDefault();
          handleOpenLocalFile();
        } else if (!e.shiftKey && keyLower === 's') {
          e.preventDefault();
          handleSaveDoc(activeDoc.id, false);
        } else if (e.shiftKey && keyLower === 's') {
          e.preventDefault();
          handleSaveDoc(activeDoc.id, true);
        } else if (!e.shiftKey && keyLower === 'w') {
          e.preventDefault();
          requestCloseDoc(activeDoc.id);
        } else if (!e.shiftKey && e.key === '1') {
          e.preventDefault();
          setMode('preview');
        } else if (!e.shiftKey && e.key === '2') {
          e.preventDefault();
          setMode('source');
        } else if (!e.shiftKey && e.key === '3') {
          e.preventDefault();
          setMode('split');
        } else if (!e.shiftKey && e.key === '\\') {
          e.preventDefault();
          setSidebarOpen((prev) => !prev);
        } else if (!e.shiftKey && e.key === ',') {
          e.preventDefault();
          setSettingsOpen((prev) => !prev);
        }
      }
    };

    const onWindowPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.tagName === 'TEXTAREA') {
        if (target.getAttribute('aria-label') === 'Markdown 源代码编辑器') {
          return;
        }
      }
      const imgs = Array.from(e.clipboardData?.files || []).filter((f) =>
        f.type.startsWith('image/')
      );
      if (imgs.length > 0) {
        e.preventDefault();
        handleUploadImages(imgs);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('paste', onWindowPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('paste', onWindowPaste);
    };
  }, [
    activeDoc.id,
    handleCreateDoc,
    handleOpenLocalFile,
    handleSaveDoc,
    handleUploadImages,
    requestCloseDoc,
  ]);

  const handleJumpToHeading = (heading: HeadingItem) => {
    if (mode === 'source') {
      sourceEditorRef.current?.jumpToLine(heading.line);
      return;
    }
    const targetEl = document.getElementById(heading.id);
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if (mode === 'split') {
      sourceEditorRef.current?.jumpToLine(heading.line);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOver(false);
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length === 0) return;

    const imageFiles = files.filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length > 0) {
      handleUploadImages(imageFiles);
      return;
    }

    const mdFile = files.find((f) => /\.(md|markdown|txt)$/i.test(f.name));
    if (mdFile) {
      handleImportFile(mdFile);
    }
  };

  const pendingCloseDoc = pendingCloseDocId
    ? documents.find((d) => d.id === pendingCloseDocId) || null
    : null;

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDraggingOver) setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setIsDraggingOver(false);
        }
      }}
      onDrop={handleDrop}
      className="h-full w-full flex overflow-hidden font-ui bg-canvas text-ink relative"
    >
      {/* Hidden input fallback for browsers without File System Access API */}
      <input
        ref={browserFileInputRef}
        type="file"
        accept=".md,.markdown,.txt"
        aria-label="打开本地 Markdown 文件"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            handleImportFile(file);
            e.target.value = '';
          }
        }}
      />

      {/* Subtle Minimalist Drag-and-Drop Overlay */}
      {isDraggingOver && (
        <div className="pointer-events-none fixed inset-3 z-50 rounded-2xl border-2 border-dashed border-accent bg-canvas/80 flex items-center justify-center">
          <span className="text-sm font-medium text-ink">
            松开以插入图片或打开 Markdown 文稿
          </span>
        </div>
      )}

      {/* Left Sidebar Rail (with Bottom-Left Settings) */}
      <LeftRail
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
        onOpenSettings={() => setSettingsOpen(true)}
        hasUpdateAvailable={
          updateController.updateResult?.status === 'update-available'
        }
      />

      {/* Right Workspace Column: Multi-Tab Top Bar + Drawer & Editor Canvas */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <TopHeader
          documents={documents}
          activeDocId={activeDoc.id}
          onSelectDoc={setActiveDocId}
          onCreateDoc={handleCreateDoc}
          onCloseDoc={requestCloseDoc}
          onCloseOtherDocs={handleCloseOtherDocs}
          onRenameDoc={(id, nextTitle) => {
            void handleRenameDoc(id, nextTitle);
          }}
          onSaveDoc={(id) => {
            void handleSaveDoc(id, false);
          }}
          onCopyDocPath={(doc) => {
            void handleCopyDocPath(doc);
          }}
          onRevealDoc={handleRevealDoc}
          mode={mode}
          onModeChange={setMode}
        />

        <div className="flex-1 flex min-h-0 relative">
          {sidebarOpen && (
            <div
              className="fixed inset-0 z-10 bg-black/25 md:hidden"
              onClick={() => setSidebarOpen(false)}
              aria-hidden="true"
            />
          )}

          <Sidebar
            open={sidebarOpen}
            onClose={() => setSidebarOpen(false)}
            documents={documents}
            activeDocId={activeDoc.id}
            onSelectDoc={(id) => {
              setActiveDocId(id);
              if (window.innerWidth < 768) {
                setSidebarOpen(false);
              }
            }}
            onCreateDoc={handleCreateDoc}
            onDeleteDoc={requestCloseDoc}
            headings={headings}
            onJumpToHeading={handleJumpToHeading}
            onOpenLocalFile={handleOpenLocalFile}
          />

          <main className="flex-1 flex min-w-0 min-h-0 relative">
            {mode === 'preview' && (
              <div className="flex-1 min-w-0 min-h-0">
                <DirectPreview
                  markdown={activeDoc.content}
                  onChange={updateActiveContent}
                  imageAssets={imageAssets}
                  docFilePath={activeDoc.filePath}
                  interactive={true}
                  proseFontClass={effectiveProseFontClass}
                  canvasWidth={settings.canvasWidth}
                />
              </div>
            )}

            {mode === 'source' && (
              <div className="flex-1 min-w-0 min-h-0">
                <SourceEditor
                  ref={sourceEditorRef}
                  value={activeDoc.content}
                  onChange={updateActiveContent}
                  onPasteImages={handleUploadImages}
                  canvasWidth={settings.canvasWidth}
                />
              </div>
            )}

            {mode === 'split' && (
              <div
                ref={splitContainerRef}
                style={{ '--split-left': `${splitPercent}%` } as React.CSSProperties}
                className={`flex-1 min-w-0 min-h-0 flex flex-col md:flex-row ${
                  isDraggingSplit ? 'select-none' : ''
                }`}
              >
                <div className="w-full h-1/2 md:h-full md:w-[var(--split-left)] shrink-0 min-w-0 min-h-0 border-b md:border-b-0 border-hairline overflow-hidden">
                  <SourceEditor
                    ref={sourceEditorRef}
                    value={activeDoc.content}
                    onChange={updateActiveContent}
                    onPasteImages={handleUploadImages}
                    isSplitPane={true}
                    onScrollRatio={setScrollRatio}
                  />
                </div>

                {/* Draggable Split Divider */}
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="拖动调整左右分栏宽度"
                  title="左右拖动调整栏宽（双击恢复 50:50）"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setIsDraggingSplit(true);
                  }}
                  onDoubleClick={() => setSplitPercent(50)}
                  className="hidden md:flex w-1.5 -mx-[2px] z-10 cursor-col-resize items-center justify-center shrink-0 group hover:bg-accent/15 transition-colors"
                >
                  <div
                    className={`w-px h-full transition-colors ${
                      isDraggingSplit
                        ? 'bg-accent'
                        : 'bg-hairline group-hover:bg-accent'
                    }`}
                  />
                </div>

                <div className="flex-1 min-w-0 min-h-0 h-1/2 md:h-full overflow-hidden">
                  <DirectPreview
                    markdown={activeDoc.content}
                    onChange={updateActiveContent}
                    imageAssets={imageAssets}
                    docFilePath={activeDoc.filePath}
                    interactive={false}
                    proseFontClass={effectiveProseFontClass}
                    isSplitPane={true}
                    scrollRatio={scrollRatio}
                  />
                </div>
              </div>
            )}

            {/* Quiet Status Toast */}
            {statusMessage && (
              <div
                role="status"
                aria-live="polite"
                className="fixed bottom-3 left-16 z-30 px-3 py-1.5 rounded-lg bg-surface border border-hairline text-xs text-ink-secondary shadow-sm pointer-events-none"
              >
                {statusMessage}
              </div>
            )}

            {/* Whisper-Quiet Corner Word Count */}
            {settings.showWordCount && (
              <div
                aria-live="polite"
                className="fixed bottom-3 right-5 text-[11px] text-ink-muted/60 tabular-nums select-none pointer-events-none"
              >
                {stats.totalUnits} 字
              </div>
            )}
          </main>
        </div>
      </div>

      {/* Minimalist Preferences & GitHub Release Update Modal */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        onThemeChange={setTheme}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        onPickCustomImageDir={handlePickCustomImageDir}
        onResetCustomImageDir={handleResetCustomImageDir}
        updateController={updateController}
      />

      {/* Automatic Update Available Dialog */}
      <UpdateDialog controller={updateController} />

      {/* Unsaved Changes Confirmation Dialog when closing a dirty tab */}
      {pendingCloseDoc && (
        <div
          className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setPendingCloseDocId(null);
            }
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="close-confirm-title"
            className="w-full max-w-sm rounded-2xl bg-surface border border-hairline p-5 space-y-4 text-ink"
          >
            <div className="space-y-1.5">
              <h2 id="close-confirm-title" className="text-sm font-semibold">
                保存对“{pendingCloseDoc.title || '无标题'}”的更改？
              </h2>
              <p className="text-xs text-ink-muted leading-relaxed">
                关闭后未保存到本地文件的修改将会丢失。
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setPendingCloseDocId(null)}
                className="px-3 py-1.5 rounded-lg border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = pendingCloseDoc.id;
                  setPendingCloseDocId(null);
                  performCloseDoc(id);
                }}
                className="px-3 py-1.5 rounded-lg border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
              >
                不保存
              </button>
              <button
                type="button"
                onClick={async () => {
                  const id = pendingCloseDoc.id;
                  const saved = await handleSaveDoc(id, false);
                  if (saved) {
                    setPendingCloseDocId(null);
                    performCloseDoc(id);
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-accent text-accent-fg font-medium hover:opacity-90 transition-opacity cursor-pointer"
              >
                保存并关闭
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
