/**
 * @license
 * SPDX-License-Identifier: MIT
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DirectPreview,
  type DirectPreviewHandle,
  type PastedImageMarkdownItem,
} from './components/DirectPreview';
import { FindReplaceBar } from './components/FindReplaceBar';
import { LeftRail } from './components/LeftRail';
import { SettingsModal } from './components/SettingsModal';
import { ShortcutsModal } from './components/ShortcutsModal';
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
  RecentFileEntry,
  ThemeId,
} from './types/editor';
import {
  compressImageFile,
  loadAllImageAssetsFromDb,
} from './utils/imageStore';
import {
  bindBrowserFileHandle,
  clearCustomImageDirectory,
  clearDefaultDocDirectory,
  closeNativeWindow,
  exportHtmlDocumentToLocal,
  hasBoundLocalTarget,
  hydrateBrowserDefaultDocDirHandle,
  hydrateBrowserImageDirHandle,
  isTauriNativeClient,
  openLocalMarkdownViaPicker,
  openWorkspaceFileHandle,
  persistImageForDocument,
  pickCustomImageDirectory,
  pickDefaultDocDirectory,
  pickWorkspaceMarkdownFolder,
  readLocalFileContent,
  readLocalImageForDocument,
  releaseBrowserFileHandle,
  renameLocalMarkdownFile,
  revealLocalFileInFolder,
  saveMarkdownDocumentToLocal,
  subscribeOpenFilesEvent,
  takePendingOpenFiles,
  type OpenedLocalFile,
  type WorkspaceTreeEntry,
} from './utils/localFileBridge';
import {
  calculateStats,
  exportRichTextHtml,
  exportStandaloneHtml,
  extractHeadings,
  extractImageSources,
  findPreviewBlockMatches,
  findTextMatches,
  insertImageMarkdown,
  replaceAllTextMatches,
  replaceTextMatch,
  resolveRelativeMarkdownPath,
} from './utils/markdown';

const STORAGE_KEYS = {
  docs: 'marklite_docs_v2',
  activeDocId: 'marklite_active_doc_v2',
  mode: 'marklite_mode_v2',
  theme: 'marklite_theme_v2',
  settings: 'marklite_settings_v2',
  splitPercent: 'marklite_split_ratio_v1',
  recentFiles: 'marklite_recent_files_v1',
};

function loadInitialRecentFiles(): RecentFileEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.recentFiles);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is RecentFileEntry =>
            item && typeof item.filePath === 'string' && typeof item.title === 'string'
        );
      }
    }
  } catch {
    // Fallback empty
  }
  return [];
}

function getDefaultSettings(): EditorSettings {
  const carrier = detectRuntimeCarrier();
  return {
    proseFont: 'auto',
    canvasWidth: 'standard',
    showWordCount: true,
    typewriterScroll: false,
    saveMode: 'blur',
    defaultDocDir: '',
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
        typewriterScroll:
          typeof parsed.typewriterScroll === 'boolean'
            ? parsed.typewriterScroll
            : defaults.typewriterScroll,
        saveMode:
          parsed.saveMode === 'auto' ||
          parsed.saveMode === 'blur' ||
          parsed.saveMode === 'manual'
            ? parsed.saveMode
            : defaults.saveMode,
        defaultDocDir:
          typeof parsed.defaultDocDir === 'string'
            ? parsed.defaultDocDir
            : defaults.defaultDocDir,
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
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);
  const [settings, setSettings] = useState<EditorSettings>(loadInitialSettings);
  const [recentFiles, setRecentFiles] = useState<RecentFileEntry[]>(loadInitialRecentFiles);
  const [workspaceFolderName, setWorkspaceFolderName] = useState<string | null>(null);
  const [workspaceEntries, setWorkspaceEntries] = useState<WorkspaceTreeEntry[]>([]);
  const [pendingWindowClose, setPendingWindowClose] = useState<boolean>(false);
  const [externalChangePrompt, setExternalChangePrompt] = useState<{
    docId: string;
    title: string;
    diskContent: string;
  } | null>(null);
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
  const [findOpen, setFindOpen] = useState<boolean>(false);
  const [findFocusTarget, setFindFocusTarget] = useState<'find' | 'replace'>('find');
  const [findQuery, setFindQuery] = useState<string>('');
  const [findReplacement, setFindReplacement] = useState<string>('');
  const [findCaseSensitive, setFindCaseSensitive] = useState<boolean>(false);
  const [findMatchIndex, setFindMatchIndex] = useState<number>(0);
  const [findFocusTrigger, setFindFocusTrigger] = useState<number>(0);

  const sourceEditorRef = useRef<SourceEditorHandle>(null);
  const directPreviewRef = useRef<DirectPreviewHandle>(null);
  const browserFileInputRef = useRef<HTMLInputElement>(null);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const attemptedLocalImagesRef = useRef<Set<string>>(new Set());
  const statusTimerRef = useRef<number | null>(null);
  const autoSavingIdsRef = useRef<Set<string>>(new Set());
  const lastAutoSavedSigRef = useRef<Map<string, string>>(new Map());
  const diskBaselineRef = useRef<Map<string, string>>(new Map());
  const scrollSyncLockRef = useRef<'source' | 'preview' | null>(null);
  const scrollSyncTimerRef = useRef<number | null>(null);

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
      hydrateBrowserDefaultDocDirHandle().then((dirName) => {
        if (dirName) {
          setSettings((prev) =>
            prev.defaultDocDir ? prev : { ...prev, defaultDocDir: dirName }
          );
        }
      });
    } else {
      // Refresh disk-backed clean documents on native desktop startup
      documents.forEach((doc) => {
        if (doc.filePath) {
          diskBaselineRef.current.set(doc.id, doc.content);
        }
        if (doc.filePath && !doc.isDirty) {
          readLocalFileContent(doc.filePath).then((diskContent) => {
            if (diskContent !== null) {
              diskBaselineRef.current.set(doc.id, diskContent);
            }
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
    try {
      localStorage.setItem(STORAGE_KEYS.recentFiles, JSON.stringify(recentFiles));
    } catch {
      // Ignore storage quota errors
    }
  }, [recentFiles]);

  const recordRecentFile = useCallback((title: string, filePath?: string) => {
    if (!filePath) return;
    setRecentFiles((prev) => {
      const filtered = prev.filter((item) => item.filePath !== filePath);
      return [{ title: title || '无标题', filePath, openedAt: Date.now() }, ...filtered].slice(
        0,
        10
      );
    });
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

  const handlePickDefaultDocDir = useCallback(async () => {
    try {
      const selected = await pickDefaultDocDirectory(settings.defaultDocDir);
      if (selected) {
        setSettings((prev) => ({ ...prev, defaultDocDir: selected }));
        showToast(`默认新文稿目录已设为：${selected}`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '选择默认文稿目录失败');
    }
  }, [settings.defaultDocDir, showToast]);

  const handleResetDefaultDocDir = useCallback(async () => {
    await clearDefaultDocDirectory();
    setSettings((prev) => ({ ...prev, defaultDocDir: '' }));
    showToast('已取消默认新文稿目录，新建文稿将先暂存草稿');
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

  const sourceSearchMatches = useMemo(() => {
    if (!findOpen || !findQuery || mode === 'preview') return [];
    return findTextMatches(activeDoc.content, findQuery, {
      caseSensitive: findCaseSensitive,
    });
  }, [findOpen, activeDoc.content, findQuery, findCaseSensitive, mode]);

  const previewSearchMatches = useMemo(() => {
    if (!findOpen || !findQuery || mode !== 'preview') return [];
    return findPreviewBlockMatches(activeDoc.content, findQuery, findCaseSensitive);
  }, [findOpen, activeDoc.content, findQuery, findCaseSensitive, mode]);

  const activeMatchCount =
    mode === 'preview' ? previewSearchMatches.length : sourceSearchMatches.length;

  const safeMatchIndex =
    activeMatchCount === 0 ? 0 : Math.min(findMatchIndex, activeMatchCount - 1);

  const activeSearchBlockId = useMemo(() => {
    if (!findOpen || mode !== 'preview' || previewSearchMatches.length === 0) {
      return null;
    }
    return previewSearchMatches[safeMatchIndex]?.blockId || null;
  }, [findOpen, mode, previewSearchMatches, safeMatchIndex]);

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

  const persistImagesForActiveDoc = useCallback(
    async (files: File[]): Promise<PastedImageMarkdownItem[]> => {
      const imageFiles = files.filter((f) => f.type.startsWith('image/'));
      if (imageFiles.length === 0) return [];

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

      return persistedList.map((item) => ({
        altText: item.altText,
        markdownSrc: item.markdownSrc,
      }));
    },
    [activeDoc, settings.customImageDir, showToast]
  );

  const handleUploadImages = useCallback(
    async (files: File[]) => {
      const uploaded = await persistImagesForActiveDoc(files);
      if (uploaded.length === 0) return;

      // If single image and SourceEditor is mounted, insert right at cursor
      if (
        uploaded.length === 1 &&
        (mode === 'source' || mode === 'split') &&
        sourceEditorRef.current
      ) {
        const { altText, markdownSrc } = uploaded[0];
        sourceEditorRef.current.insertImage(altText, markdownSrc);
        return;
      }

      // Otherwise append cleanly to active document
      setDocuments((prev) =>
        prev.map((doc) => {
          if (doc.id !== activeDoc.id) return doc;
          let current = doc.content;
          for (const item of uploaded) {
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
    [activeDoc.id, mode, persistImagesForActiveDoc]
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

  const handleExportHtml = useCallback(
    async (doc: MarkdownDocument = activeDoc) => {
      try {
        const html = exportStandaloneHtml(
          doc.title || '无标题',
          doc.content,
          imageAssets,
          doc.filePath
        );
        const res = await exportHtmlDocumentToLocal({
          title: doc.title || '无标题',
          htmlContent: html,
          onDownloadFallback: (filename, content) =>
            triggerDownload(filename, 'text/html;charset=utf-8', content),
        });
        if (res.saved) {
          showToast(`已导出 HTML：${res.fileName || `${doc.title || '新文稿'}.html`}`);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '导出 HTML 失败');
      }
    },
    [activeDoc, imageAssets, showToast, triggerDownload]
  );

  const handlePrintPdf = useCallback(
    (docId: string = activeDoc.id) => {
      if (docId !== activeDoc.id) {
        setActiveDocId(docId);
        window.setTimeout(() => window.print(), 80);
      } else {
        window.print();
      }
    },
    [activeDoc.id]
  );

  const handleCopyRichText = useCallback(
    async (doc: MarkdownDocument = activeDoc) => {
      const html = exportRichTextHtml(doc.content, imageAssets, doc.filePath);
      try {
        if (
          typeof ClipboardItem !== 'undefined' &&
          navigator.clipboard &&
          typeof navigator.clipboard.write === 'function'
        ) {
          await navigator.clipboard.write([
            new ClipboardItem({
              'text/html': new Blob([html], { type: 'text/html' }),
              'text/plain': new Blob([doc.content], { type: 'text/plain' }),
            }),
          ]);
          showToast('已复制富文本排版（可直接粘贴到飞书 / Word / 公众号）');
          return;
        }
      } catch {
        // Fallback below
      }
      try {
        await navigator.clipboard.writeText(doc.content);
        showToast('当前环境不支持富文本剪贴板，已复制 Markdown 原文');
      } catch {
        showToast('复制失败，请检查剪贴板权限');
      }
    },
    [activeDoc, imageAssets, showToast]
  );

  const focusSourceOnMatch = useCallback(
    (match: { start: number; end: number } | undefined, focusEditor: boolean = false) => {
      if (!match) return;
      if (mode === 'source' || mode === 'split') {
        requestAnimationFrame(() => {
          sourceEditorRef.current?.selectRange(match.start, match.end, focusEditor);
        });
      }
    },
    [mode]
  );

  const handleFindNext = useCallback(() => {
    if (activeMatchCount === 0) return;
    const nextIdx = (safeMatchIndex + 1) % activeMatchCount;
    setFindMatchIndex(nextIdx);
    if (mode !== 'preview') {
      focusSourceOnMatch(sourceSearchMatches[nextIdx]);
    }
  }, [activeMatchCount, focusSourceOnMatch, mode, safeMatchIndex, sourceSearchMatches]);

  const handleFindPrev = useCallback(() => {
    if (activeMatchCount === 0) return;
    const prevIdx = (safeMatchIndex - 1 + activeMatchCount) % activeMatchCount;
    setFindMatchIndex(prevIdx);
    if (mode !== 'preview') {
      focusSourceOnMatch(sourceSearchMatches[prevIdx]);
    }
  }, [activeMatchCount, focusSourceOnMatch, mode, safeMatchIndex, sourceSearchMatches]);

  const handleReplaceOne = useCallback(() => {
    if (mode === 'preview' || sourceSearchMatches.length === 0) return;
    const currentMatch = sourceSearchMatches[safeMatchIndex];
    if (!currentMatch) return;
    const res = replaceTextMatch(activeDoc.content, currentMatch, findReplacement);
    updateActiveContent(res.value);
    const nextMatches = findTextMatches(res.value, findQuery, {
      caseSensitive: findCaseSensitive,
    });
    if (nextMatches.length > 0) {
      const nextIdx = safeMatchIndex % nextMatches.length;
      setFindMatchIndex(nextIdx);
      focusSourceOnMatch(nextMatches[nextIdx]);
    } else {
      setFindMatchIndex(0);
    }
  }, [
    activeDoc.content,
    findCaseSensitive,
    findQuery,
    findReplacement,
    focusSourceOnMatch,
    mode,
    safeMatchIndex,
    sourceSearchMatches,
    updateActiveContent,
  ]);

  const handleReplaceAll = useCallback(() => {
    if (mode === 'preview' || !findQuery) return;
    const res = replaceAllTextMatches(
      activeDoc.content,
      findQuery,
      findReplacement,
      { caseSensitive: findCaseSensitive }
    );
    if (res.count === 0) {
      showToast('未找到匹配内容');
      return;
    }
    updateActiveContent(res.value);
    setFindMatchIndex(0);
    showToast(`已替换 ${res.count} 处`);
  }, [
    activeDoc.content,
    findCaseSensitive,
    findQuery,
    findReplacement,
    mode,
    showToast,
    updateActiveContent,
  ]);

  const handleAutoSaveDoc = useCallback(
    async (docId: string = activeDoc.id, options?: { quiet?: boolean }) => {
      const effectiveSaveMode = settings.saveMode || 'blur';
      if (effectiveSaveMode === 'manual') return;

      const targetDoc = documents.find((d) => d.id === docId);
      if (!targetDoc || !targetDoc.isDirty) return;

      const sig = `${targetDoc.id}:${targetDoc.updatedAt}`;
      if (lastAutoSavedSigRef.current.get(targetDoc.id) === sig) {
        return;
      }

      const canPersistToLocal =
        hasBoundLocalTarget(targetDoc) || Boolean(settings.defaultDocDir?.trim());

      if (!canPersistToLocal) {
        try {
          localStorage.setItem(STORAGE_KEYS.docs, JSON.stringify(documents));
          lastAutoSavedSigRef.current.set(targetDoc.id, sig);
          if (!options?.quiet) {
            showToast('草稿已自动保存');
          }
        } catch {
          // Ignore storage quota errors
        }
        return;
      }

      if (autoSavingIdsRef.current.has(targetDoc.id)) return;
      autoSavingIdsRef.current.add(targetDoc.id);
      try {
        const { result, migratedPreviewMap } = await saveMarkdownDocumentToLocal(targetDoc, {
          forceSaveAs: false,
          defaultDocDir: settings.defaultDocDir,
          customImageDir: settings.customImageDir,
          imageAssets,
          onDownloadFallback: (filename, content) =>
            triggerDownload(filename, 'text/markdown;charset=utf-8', content),
        });
        if (result.saved) {
          lastAutoSavedSigRef.current.set(targetDoc.id, sig);
          if (Object.keys(migratedPreviewMap).length > 0) {
            setImageAssets((prev) => ({ ...prev, ...migratedPreviewMap }));
          }
          const savedContent = result.content ?? targetDoc.content;
          const savedTitle = result.name || targetDoc.title;
          const savedPath = result.path ?? targetDoc.filePath;
          if (savedPath) {
            diskBaselineRef.current.set(targetDoc.id, savedContent);
            recordRecentFile(savedTitle, savedPath);
          }
          setDocuments((prev) =>
            prev.map((d) =>
              d.id === targetDoc.id && d.updatedAt === targetDoc.updatedAt
                ? {
                    ...d,
                    filePath: savedPath,
                    title: savedTitle,
                    content: savedContent,
                    isDirty: false,
                  }
                : d
            )
          );
          if (!options?.quiet) {
            showToast(`已自动保存：${savedTitle || '新文稿'}`);
          }
        }
      } catch {
        // Silently skip auto-save failure if browser handle permission lapsed
      } finally {
        autoSavingIdsRef.current.delete(targetDoc.id);
      }
    },
    [
      activeDoc.id,
      documents,
      imageAssets,
      recordRecentFile,
      settings.customImageDir,
      settings.defaultDocDir,
      settings.saveMode,
      showToast,
      triggerDownload,
    ]
  );

  // Debounced auto-save when saveMode === 'auto'
  useEffect(() => {
    if ((settings.saveMode || 'blur') !== 'auto') return;
    if (!activeDoc.isDirty) return;
    if (!hasBoundLocalTarget(activeDoc) && !settings.defaultDocDir?.trim()) return;
    const timer = window.setTimeout(() => {
      void handleAutoSaveDoc(activeDoc.id, { quiet: true });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [
    activeDoc,
    activeDoc.content,
    activeDoc.id,
    activeDoc.isDirty,
    handleAutoSaveDoc,
    settings.defaultDocDir,
    settings.saveMode,
  ]);

  useEffect(() => {
    const onWindowBlur = () => {
      void handleAutoSaveDoc(activeDoc.id);
    };
    const onWindowFocus = () => {
      if (!isTauriNativeClient() || !activeDoc.filePath) return;
      const docId = activeDoc.id;
      const docPath = activeDoc.filePath;
      void readLocalFileContent(docPath).then((diskContent) => {
        if (diskContent === null) return;
        const lastKnown = diskBaselineRef.current.get(docId);
        if (lastKnown === undefined) {
          diskBaselineRef.current.set(docId, diskContent);
          return;
        }
        if (diskContent !== lastKnown && diskContent !== activeDoc.content) {
          if (!activeDoc.isDirty) {
            diskBaselineRef.current.set(docId, diskContent);
            setDocuments((prev) =>
              prev.map((d) =>
                d.id === docId && !d.isDirty ? { ...d, content: diskContent } : d
              )
            );
            showToast('检测到外部更新，已同步最新文件内容');
          } else {
            setExternalChangePrompt({
              docId,
              title: activeDoc.title || '无标题',
              diskContent,
            });
          }
        }
      });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void handleAutoSaveDoc(activeDoc.id);
      }
    };
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', onWindowFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [
    activeDoc.content,
    activeDoc.filePath,
    activeDoc.id,
    activeDoc.isDirty,
    activeDoc.title,
    handleAutoSaveDoc,
    showToast,
  ]);

  const handleSaveDoc = useCallback(
    async (docId: string = activeDoc.id, forceSaveAs: boolean = false): Promise<boolean> => {
      const targetDoc = documents.find((d) => d.id === docId);
      if (!targetDoc) return false;

      try {
        const { result, migratedPreviewMap } = await saveMarkdownDocumentToLocal(targetDoc, {
          forceSaveAs,
          defaultDocDir: settings.defaultDocDir,
          customImageDir: settings.customImageDir,
          imageAssets,
          onDownloadFallback: (filename, content) =>
            triggerDownload(filename, 'text/markdown;charset=utf-8', content),
        });

        if (!result.saved) return false;

        if (Object.keys(migratedPreviewMap).length > 0) {
          setImageAssets((prev) => ({ ...prev, ...migratedPreviewMap }));
        }

        const savedPath = result.path ?? targetDoc.filePath;
        const savedTitle = result.name || targetDoc.title;
        const savedContent = result.content ?? targetDoc.content;
        if (savedPath) {
          diskBaselineRef.current.set(targetDoc.id, savedContent);
          recordRecentFile(savedTitle, savedPath);
        }

        setDocuments((prev) =>
          prev.map((d) =>
            d.id === targetDoc.id
              ? {
                  ...d,
                  filePath: savedPath,
                  title: savedTitle,
                  content: savedContent,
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
    [
      activeDoc.id,
      documents,
      imageAssets,
      recordRecentFile,
      settings.customImageDir,
      showToast,
      triggerDownload,
    ]
  );

  const openDocumentPayloads = useCallback(
    (files: OpenedLocalFile[]) => {
      if (files.length === 0) return;
      for (const payload of files) {
        if (payload.path) {
          recordRecentFile(payload.name || '无标题', payload.path);
        }
      }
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
              diskBaselineRef.current.set(existing.id, payload.content);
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
          if (payload.path) {
            diskBaselineRef.current.set(newDoc.id, payload.content);
          }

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
    },
    [recordRecentFile]
  );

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

  const handleOpenRecentFile = useCallback(
    async (entry: RecentFileEntry) => {
      const existing = documents.find((d) => d.filePath === entry.filePath);
      if (existing) {
        setActiveDocId(existing.id);
        return;
      }
      if (!isTauriNativeClient()) {
        showToast('网页模式下请点击「打开本地」重新授权文件访问');
        return;
      }
      const content = await readLocalFileContent(entry.filePath);
      if (content === null) {
        showToast(`未找到文件：${entry.filePath}`);
        return;
      }
      openDocumentPayload({
        path: entry.filePath,
        name: entry.title,
        content,
      });
    },
    [documents, openDocumentPayload, showToast]
  );

  const handlePickWorkspaceFolder = useCallback(async () => {
    try {
      const res = await pickWorkspaceMarkdownFolder();
      if (res) {
        setWorkspaceFolderName(res.folderName);
        setWorkspaceEntries(res.entries);
        showToast(`已打开工作区：${res.folderName}`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '打开文件夹失败');
    }
  }, [showToast]);

  const handleOpenWorkspaceEntry = useCallback(
    async (entry: WorkspaceTreeEntry) => {
      if (entry.isDir || !entry.handle) return;
      try {
        const opened = await openWorkspaceFileHandle(entry.handle);
        if (opened) {
          openDocumentPayload(opened);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '打开文稿失败');
      }
    },
    [openDocumentPayload, showToast]
  );

  const handleOpenRelativeDoc = useCallback(
    async (href: string) => {
      if (!activeDoc.filePath || !isTauriNativeClient()) {
        showToast('相对链接跳转仅在桌面端已保存的本地文档中可用');
        return;
      }
      const resolved = resolveRelativeMarkdownPath(activeDoc.filePath, href);
      if (!resolved) return;

      const normTarget = resolved.replace(/\\/g, '/').toLowerCase();
      const alreadyOpen = documents.find(
        (d) => d.filePath && d.filePath.replace(/\\/g, '/').toLowerCase() === normTarget
      );
      if (alreadyOpen) {
        setActiveDocId(alreadyOpen.id);
        return;
      }

      const content = await readLocalFileContent(resolved);
      if (content === null) {
        showToast(`未找到关联文档：${resolved}`);
        return;
      }
      const fileName =
        resolved.split(/[\\/]/).pop()?.replace(/\.(md|markdown|txt)$/i, '') || '关联文档';
      openDocumentPayload({
        path: resolved,
        name: fileName,
        content,
      });
    },
    [activeDoc.filePath, documents, openDocumentPayload, showToast]
  );

  const handleReorderDocs = useCallback((fromId: string, toId: string) => {
    setDocuments((prev) => {
      const fromIdx = prev.findIndex((d) => d.id === fromId);
      const toIdx = prev.findIndex((d) => d.id === toId);
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  }, []);

  const handleSwitchMode = useCallback(
    (nextMode: EditorMode) => {
      if (nextMode === mode) return;
      let anchorLine = 1;
      if (mode === 'source' || mode === 'split') {
        anchorLine = sourceEditorRef.current?.getTopVisibleLine() ?? 1;
      } else if (mode === 'preview') {
        anchorLine = directPreviewRef.current?.getTopVisibleLine() ?? 1;
      }
      setMode(nextMode);
      requestAnimationFrame(() => {
        if (nextMode === 'source' || nextMode === 'split') {
          sourceEditorRef.current?.scrollToLineSilent(anchorLine);
        }
        if (nextMode === 'preview' || nextMode === 'split') {
          directPreviewRef.current?.scrollToLineSilent(anchorLine);
        }
      });
    },
    [mode]
  );

  const releaseSyncLockSoon = useCallback(() => {
    if (scrollSyncTimerRef.current !== null) {
      window.clearTimeout(scrollSyncTimerRef.current);
    }
    scrollSyncTimerRef.current = window.setTimeout(() => {
      scrollSyncLockRef.current = null;
      scrollSyncTimerRef.current = null;
    }, 80);
  }, []);

  const handleSourceScrollLine = useCallback(
    (lineOneBased: number) => {
      if (mode !== 'split') return;
      if (scrollSyncLockRef.current === 'preview') return;
      scrollSyncLockRef.current = 'source';
      directPreviewRef.current?.scrollToLineSilent(lineOneBased);
      releaseSyncLockSoon();
    },
    [mode, releaseSyncLockSoon]
  );

  const handlePreviewScrollLine = useCallback(
    (lineOneBased: number) => {
      if (mode !== 'split') return;
      if (scrollSyncLockRef.current === 'source') return;
      scrollSyncLockRef.current = 'preview';
      sourceEditorRef.current?.scrollToLineSilent(lineOneBased);
      releaseSyncLockSoon();
    },
    [mode, releaseSyncLockSoon]
  );

  const handleRequestCloseWindow = useCallback(async () => {
    const effectiveSaveMode = settings.saveMode || 'blur';
    const hasDefaultDir = Boolean(settings.defaultDocDir?.trim());
    if (effectiveSaveMode !== 'manual') {
      for (const doc of documents) {
        if (doc.isDirty && (hasBoundLocalTarget(doc) || hasDefaultDir)) {
          await handleAutoSaveDoc(doc.id, { quiet: true });
        }
      }
    }
    const stillDirty = documents.some((d) =>
      effectiveSaveMode === 'manual'
        ? d.isDirty
        : d.isDirty && !hasBoundLocalTarget(d) && !hasDefaultDir
    );
    if (stillDirty) {
      setPendingWindowClose(true);
      return;
    }
    void closeNativeWindow();
  }, [documents, handleAutoSaveDoc, settings.defaultDocDir, settings.saveMode]);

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
          handleSwitchMode('preview');
        } else if (!e.shiftKey && e.key === '2') {
          e.preventDefault();
          handleSwitchMode('source');
        } else if (!e.shiftKey && e.key === '3') {
          e.preventDefault();
          handleSwitchMode('split');
        } else if (!e.shiftKey && e.key === '\\') {
          e.preventDefault();
          setSidebarOpen((prev) => !prev);
        } else if (!e.shiftKey && e.key === '/') {
          e.preventDefault();
          setShortcutsOpen((prev) => !prev);
        } else if (!e.shiftKey && keyLower === 'f') {
          e.preventDefault();
          setFindOpen(true);
          setFindFocusTarget('find');
          setFindFocusTrigger((n) => n + 1);
        } else if (!e.shiftKey && keyLower === 'h') {
          e.preventDefault();
          setFindOpen(true);
          setFindFocusTarget('replace');
          setFindFocusTrigger((n) => n + 1);
        } else if (!e.shiftKey && keyLower === 'p') {
          e.preventDefault();
          handlePrintPdf(activeDoc.id);
        } else if (!e.shiftKey && e.key === ',') {
          e.preventDefault();
          setSettingsOpen((prev) => !prev);
        }
      } else if (e.altKey && !isMod && !e.shiftKey && /^[1-9]$/.test(e.key)) {
        const targetIdx = Number(e.key) - 1;
        if (targetIdx < documents.length) {
          e.preventDefault();
          const targetDoc = documents[targetIdx];
          if (targetDoc.id !== activeDoc.id) {
            void handleAutoSaveDoc(activeDoc.id);
            setActiveDocId(targetDoc.id);
          }
        }
      }
    };

    const onWindowPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.tagName === 'TEXTAREA') {
        if (target.dataset.mdImagePaste === 'true') {
          return;
        }
      }
      const imgs = Array.from(e.clipboardData?.files || []).filter((f) =>
        f.type.startsWith('image/')
      );
      if (imgs.length > 0) {
        e.preventDefault();
        void handleUploadImages(imgs);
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
    documents,
    handleAutoSaveDoc,
    handleCreateDoc,
    handleOpenLocalFile,
    handlePrintPdf,
    handleSaveDoc,
    handleSwitchMode,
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
      className="print-canvas h-full w-full flex overflow-hidden font-ui bg-canvas text-ink relative"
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

      {/* Left Sidebar Rail (with Bottom-Left Shortcuts & Settings) */}
      <LeftRail
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        hasUpdateAvailable={
          updateController.updateResult?.status === 'update-available'
        }
      />

      {/* Right Workspace Column: Multi-Tab Top Bar + Drawer & Editor Canvas */}
      <div className="print-canvas flex-1 flex flex-col min-w-0 min-h-0">
        <TopHeader
          documents={documents}
          activeDocId={activeDoc.id}
          onSelectDoc={(id) => {
            if (id !== activeDoc.id) {
              void handleAutoSaveDoc(activeDoc.id);
            }
            setActiveDocId(id);
          }}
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
          onExportHtml={(doc) => {
            void handleExportHtml(doc);
          }}
          onPrintPdf={handlePrintPdf}
          onCopyRichText={(doc) => {
            void handleCopyRichText(doc);
          }}
          onReorderDocs={handleReorderDocs}
          onRequestCloseWindow={() => {
            void handleRequestCloseWindow();
          }}
          mode={mode}
          onModeChange={handleSwitchMode}
        />

        <div className="print-canvas flex-1 flex min-h-0 relative">
          {sidebarOpen && (
            <div
              className="no-print fixed inset-0 z-10 bg-black/25 md:hidden"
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
              if (id !== activeDoc.id) {
                void handleAutoSaveDoc(activeDoc.id);
              }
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
            onExportHtml={() => {
              void handleExportHtml(activeDoc);
            }}
            onPrintPdf={() => handlePrintPdf(activeDoc.id)}
            onCopyRichText={() => {
              void handleCopyRichText(activeDoc);
            }}
            recentFiles={recentFiles}
            onOpenRecentFile={(entry) => {
              void handleOpenRecentFile(entry);
            }}
            onClearRecentFiles={() => setRecentFiles([])}
            workspaceFolderName={workspaceFolderName}
            workspaceEntries={workspaceEntries}
            onPickWorkspaceFolder={() => {
              void handlePickWorkspaceFolder();
            }}
            onOpenWorkspaceEntry={(entry) => {
              void handleOpenWorkspaceEntry(entry);
            }}
          />

          <main className="print-canvas flex-1 flex min-w-0 min-h-0 relative">
            {/* External Disk Change Banner */}
            {externalChangePrompt && externalChangePrompt.docId === activeDoc.id && (
              <div className="no-print absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 px-3.5 py-2 rounded-xl border border-hairline bg-surface shadow-lg text-xs text-ink">
                <span>磁盘上的「{externalChangePrompt.title}」已被外部修改</span>
                <button
                  type="button"
                  onClick={() => {
                    const { docId, diskContent } = externalChangePrompt;
                    diskBaselineRef.current.set(docId, diskContent);
                    setDocuments((prev) =>
                      prev.map((d) =>
                        d.id === docId
                          ? { ...d, content: diskContent, isDirty: false }
                          : d
                      )
                    );
                    setExternalChangePrompt(null);
                    showToast('已重新加载磁盘最新版本');
                  }}
                  className="px-2 py-1 rounded-md bg-accent text-accent-fg font-medium hover:opacity-90 cursor-pointer"
                >
                  重新加载
                </button>
                <button
                  type="button"
                  onClick={() => {
                    diskBaselineRef.current.set(
                      externalChangePrompt.docId,
                      externalChangePrompt.diskContent
                    );
                    setExternalChangePrompt(null);
                  }}
                  className="px-2 py-1 rounded-md border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle cursor-pointer"
                >
                  保留当前
                </button>
              </div>
            )}
            <FindReplaceBar
              open={findOpen}
              mode={mode}
              query={findQuery}
              replacement={findReplacement}
              caseSensitive={findCaseSensitive}
              matchCount={activeMatchCount}
              activeMatchIndex={safeMatchIndex}
              focusTarget={findFocusTarget}
              focusTrigger={findFocusTrigger}
              onQueryChange={(next) => {
                setFindQuery(next);
                setFindMatchIndex(0);
                if (next && mode !== 'preview') {
                  const nextMatches = findTextMatches(activeDoc.content, next, {
                    caseSensitive: findCaseSensitive,
                  });
                  if (nextMatches.length > 0) {
                    focusSourceOnMatch(nextMatches[0]);
                  }
                }
              }}
              onReplacementChange={setFindReplacement}
              onToggleCaseSensitive={() => {
                setFindCaseSensitive((prev) => !prev);
                setFindMatchIndex(0);
              }}
              onFindPrev={handleFindPrev}
              onFindNext={handleFindNext}
              onReplaceOne={handleReplaceOne}
              onReplaceAll={handleReplaceAll}
              onClose={() => {
                setFindOpen(false);
                if (mode !== 'preview') {
                  const currentMatch = sourceSearchMatches[safeMatchIndex];
                  if (currentMatch) {
                    focusSourceOnMatch(currentMatch, true);
                  } else {
                    sourceEditorRef.current?.focus();
                  }
                }
              }}
            />

            {mode === 'preview' && (
              <div className="print-canvas flex-1 min-w-0 min-h-0">
                <DirectPreview
                  ref={directPreviewRef}
                  markdown={activeDoc.content}
                  onChange={updateActiveContent}
                  onPasteImages={persistImagesForActiveDoc}
                  onEditorBlur={() => {
                    void handleAutoSaveDoc(activeDoc.id);
                  }}
                  onOpenRelativeDoc={(href) => {
                    void handleOpenRelativeDoc(href);
                  }}
                  imageAssets={imageAssets}
                  docFilePath={activeDoc.filePath}
                  interactive={true}
                  proseFontClass={effectiveProseFontClass}
                  canvasWidth={settings.canvasWidth}
                  searchQuery={findOpen ? findQuery : undefined}
                  searchCaseSensitive={findCaseSensitive}
                  activeSearchBlockId={activeSearchBlockId}
                />
              </div>
            )}

            {mode === 'source' && (
              <>
                <div className="no-print flex-1 min-w-0 min-h-0">
                  <SourceEditor
                    ref={sourceEditorRef}
                    docId={activeDoc.id}
                    value={activeDoc.content}
                    onChange={updateActiveContent}
                    onPasteImages={handleUploadImages}
                    onEditorBlur={() => {
                      void handleAutoSaveDoc(activeDoc.id);
                    }}
                    enableMultiCursorSelectWord={true}
                    typewriterScroll={Boolean(settings.typewriterScroll)}
                    canvasWidth={settings.canvasWidth}
                    searchMatches={sourceSearchMatches}
                    activeSearchMatchIndex={safeMatchIndex}
                  />
                </div>
                <div className="hidden print:block w-full">
                  <DirectPreview
                    markdown={activeDoc.content}
                    onChange={updateActiveContent}
                    imageAssets={imageAssets}
                    docFilePath={activeDoc.filePath}
                    interactive={false}
                    proseFontClass={effectiveProseFontClass}
                    canvasWidth={settings.canvasWidth}
                  />
                </div>
              </>
            )}

            {mode === 'split' && (
              <div
                ref={splitContainerRef}
                style={{ '--split-left': `${splitPercent}%` } as React.CSSProperties}
                className={`print-canvas flex-1 min-w-0 min-h-0 flex flex-col md:flex-row ${
                  isDraggingSplit ? 'select-none' : ''
                }`}
              >
                <div className="no-print w-full h-1/2 md:h-full md:w-[var(--split-left)] shrink-0 min-w-0 min-h-0 border-b md:border-b-0 border-hairline overflow-hidden">
                  <SourceEditor
                    ref={sourceEditorRef}
                    docId={activeDoc.id}
                    value={activeDoc.content}
                    onChange={updateActiveContent}
                    onPasteImages={handleUploadImages}
                    onEditorBlur={() => {
                      void handleAutoSaveDoc(activeDoc.id);
                    }}
                    enableMultiCursorSelectWord={false}
                    typewriterScroll={Boolean(settings.typewriterScroll)}
                    isSplitPane={true}
                    onScrollLine={handleSourceScrollLine}
                    searchMatches={sourceSearchMatches}
                    activeSearchMatchIndex={safeMatchIndex}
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
                  className="no-print hidden md:flex w-1.5 -mx-[2px] z-10 cursor-col-resize items-center justify-center shrink-0 group hover:bg-accent/15 transition-colors"
                >
                  <div
                    className={`w-px h-full transition-colors ${
                      isDraggingSplit
                        ? 'bg-accent'
                        : 'bg-hairline group-hover:bg-accent'
                    }`}
                  />
                </div>

                <div className="print-canvas flex-1 min-w-0 min-h-0 h-1/2 md:h-full overflow-hidden">
                  <DirectPreview
                    ref={directPreviewRef}
                    markdown={activeDoc.content}
                    onChange={updateActiveContent}
                    onOpenRelativeDoc={(href) => {
                      void handleOpenRelativeDoc(href);
                    }}
                    imageAssets={imageAssets}
                    docFilePath={activeDoc.filePath}
                    interactive={false}
                    proseFontClass={effectiveProseFontClass}
                    isSplitPane={true}
                    onScrollLine={handlePreviewScrollLine}
                  />
                </div>
              </div>
            )}

            {/* Quiet Status Toast */}
            {statusMessage && (
              <div
                role="status"
                aria-live="polite"
                className="no-print fixed bottom-3 left-16 z-30 px-3 py-1.5 rounded-lg bg-surface border border-hairline text-xs text-ink-secondary shadow-sm pointer-events-none"
              >
                {statusMessage}
              </div>
            )}

            {/* Whisper-Quiet Corner Word Count */}
            {settings.showWordCount && (
              <div
                aria-live="polite"
                className="no-print fixed bottom-3 right-5 text-[11px] text-ink-muted/60 tabular-nums select-none pointer-events-none"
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
        onPickDefaultDocDir={handlePickDefaultDocDir}
        onResetDefaultDocDir={handleResetDefaultDocDir}
        updateController={updateController}
      />

      {/* Keyboard Shortcuts Cheat-Sheet Modal */}
      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />

      {/* Automatic Update Available Dialog */}
      <UpdateDialog controller={updateController} />

      {/* Unsaved Drafts Confirmation Dialog when closing Native Window */}
      {pendingWindowClose && (
        <div
          className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingWindowClose(false);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="window-close-confirm-title"
            className="w-full max-w-sm rounded-2xl bg-surface border border-hairline p-5 space-y-4 text-ink"
          >
            <div className="space-y-1.5">
              <h2 id="window-close-confirm-title" className="text-sm font-semibold">
                仍有未保存到本地文件的文稿
              </h2>
              <p className="text-xs text-ink-muted leading-relaxed">
                存在尚未保存到磁盘路径的新建或修改文稿，确定直接退出吗？（草稿仍会保留在本地缓存中）
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setPendingWindowClose(false)}
                className="px-3 py-1.5 rounded-lg border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingWindowClose(false);
                  void closeNativeWindow();
                }}
                className="px-3 py-1.5 rounded-lg bg-accent text-accent-fg font-medium hover:opacity-90 transition-opacity cursor-pointer"
              >
                退出窗口
              </button>
            </div>
          </div>
        </div>
      )}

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
