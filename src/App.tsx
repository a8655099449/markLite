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
import {
  GlobalSearchModal,
  type GlobalSearchHit,
} from './components/GlobalSearchModal';
import { SettingsModal } from './components/SettingsModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import {
  Sidebar,
  type WorkspaceFolderState,
} from './components/Sidebar';
import { SourceEditor, type SourceEditorHandle } from './components/SourceEditor';
import { TopHeader } from './components/TopHeader';
import { UpdateDialog } from './components/UpdateDialog';
import { WordEditor, type WordEditorHandle } from './components/WordEditor';
import { PdfViewer } from './components/PdfViewer';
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
  loadDocxPreservedContext,
  removeBinaryAssetsForDoc,
  saveDocxPreservedContext,
  savePdfBytesForDoc,
} from './utils/docBinaryStore';
import {
  detectDocKindFromName,
  getDocumentKind,
  stripDocExtension,
} from './utils/docType';
import {
  buildDocxBytes,
  createBlankDocxHtml,
  extractPlainTextFromHtml,
  parseDocxBytes,
  wordHtmlToMarkdown,
} from './utils/docxCodec';
import {
  compressImageFile,
  loadAllImageAssetsFromDb,
  loadBrowserWorkspaceFolders,
  saveBrowserWorkspaceFolders,
} from './utils/imageStore';
import {
  bindBrowserDocWorkspaceRoot,
  bindBrowserFileHandle,
  clearCustomImageDirectory,
  clearDefaultDocDirectory,
  closeNativeWindow,
  createWorkspaceMarkdownFile,
  exportHtmlDocumentToLocal,
  hasBoundBrowserWorkspaceRoot,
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
  readBrowserWorkspaceRelativeImage,
  readLocalBinaryFile,
  readLocalFileContent,
  readLocalImageForDocument,
  refreshWorkspaceFolder,
  releaseBrowserFileHandle,
  renameLocalMarkdownFile,
  revealLocalFileInFolder,
  saveDocxDocumentToLocal,
  saveMarkdownDocumentToLocal,
  subscribeOpenFilesEvent,
  takePendingOpenFiles,
  type OpenedLocalFile,
  type WorkspaceTreeEntry,
} from './utils/localFileBridge';
import { extractPdfContent } from './utils/pdfReader';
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
  sidebarOpen: 'marklite_sidebar_open_v1',
  sidebarWidth: 'marklite_sidebar_width_v1',
  workspaceFolders: 'marklite_workspace_folders_v1',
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

function loadInitialWorkspaceFolders(): WorkspaceFolderState[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.workspaceFolders);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .filter(
            (item): item is { id: string; folderName: string; rootPath?: string } =>
              item && typeof item.id === 'string' && typeof item.folderName === 'string'
          )
          .map((item) => ({
            id: item.id,
            folderName: item.folderName,
            rootPath: item.rootPath,
            entries: [],
          }));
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
    showLineNumbers: false,
    enableRichDiagrams: true,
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

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.sidebarOpen) === 'true';
    } catch {
      return false;
    }
  });
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(STORAGE_KEYS.sidebarWidth));
      if (Number.isFinite(saved) && saved >= 160 && saved <= 460) {
        return saved;
      }
    } catch {
      // Fallback 240
    }
    return 240;
  });
  const [isResizingSidebar, setIsResizingSidebar] = useState<boolean>(false);
  const [pendingRemoveFolderId, setPendingRemoveFolderId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);
  const [settings, setSettings] = useState<EditorSettings>(loadInitialSettings);
  const [recentFiles, setRecentFiles] = useState<RecentFileEntry[]>(loadInitialRecentFiles);
  const [workspaceFolders, setWorkspaceFolders] = useState<WorkspaceFolderState[]>(
    () => (isTauriNativeClient() ? loadInitialWorkspaceFolders() : [])
  );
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
  const [globalSearchOpen, setGlobalSearchOpen] = useState<boolean>(false);
  const [statsPopoverOpen, setStatsPopoverOpen] = useState<boolean>(false);

  const sourceEditorRef = useRef<SourceEditorHandle>(null);
  const directPreviewRef = useRef<DirectPreviewHandle>(null);
  const wordEditorRef = useRef<WordEditorHandle>(null);
  const browserFileInputRef = useRef<HTMLInputElement>(null);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const statsPopoverRef = useRef<HTMLDivElement>(null);
  const closedDocsRef = useRef<MarkdownDocument[]>([]);
  const attemptedLocalImagesRef = useRef<Set<string>>(new Set());
  const inFlightLocalImagesRef = useRef<Set<string>>(new Set());
  const imageAssetsRef = useRef<Record<string, string>>(imageAssets);
  imageAssetsRef.current = imageAssets;
  const documentsRef = useRef<MarkdownDocument[]>(documents);
  documentsRef.current = documents;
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
      loadBrowserWorkspaceFolders().then(async (records) => {
        if (records.length === 0) return;
        const hydrated: WorkspaceFolderState[] = [];
        for (const rec of records) {
          const refreshed = await refreshWorkspaceFolder({
            rootDirHandle: rec.handle,
          });
          if (refreshed) {
            hydrated.push({
              id: rec.id,
              folderName: refreshed.folderName || rec.folderName,
              rootDirHandle: rec.handle,
              entries: refreshed.entries,
            });
          }
        }
        if (hydrated.length > 0) {
          setWorkspaceFolders((prev) => (prev.length > 0 ? prev : hydrated));
        }
      });
    } else {
      // Refresh persisted workspace project trees on native desktop startup
      const savedFolders = loadInitialWorkspaceFolders();
      if (savedFolders.length > 0) {
        Promise.all(
          savedFolders.map(async (folder) => {
            if (!folder.rootPath) return folder;
            const refreshed = await refreshWorkspaceFolder({ rootPath: folder.rootPath });
            if (!refreshed) return null;
            return {
              ...folder,
              folderName: refreshed.folderName || folder.folderName,
              entries: refreshed.entries,
            };
          })
        ).then((resolved) => {
          const valid = resolved.filter((f): f is WorkspaceFolderState => f !== null);
          setWorkspaceFolders(valid);
        });
      }

      // Refresh disk-backed clean Markdown documents on native desktop startup
      documents.forEach((doc) => {
        if (getDocumentKind(doc) !== 'markdown') return;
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
    try {
      const compactDocs = documents.map((d) => {
        if (getDocumentKind(d) === 'pdf' && d.content.length > 24000) {
          return { ...d, content: d.content.slice(0, 24000) };
        }
        return d;
      });
      localStorage.setItem(STORAGE_KEYS.docs, JSON.stringify(compactDocs));
    } catch {
      // Ignore storage quota errors for large rich docs
    }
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

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.sidebarOpen, String(sidebarOpen));
    } catch {
      // Ignore storage quota errors
    }
  }, [sidebarOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.recentFiles, JSON.stringify(recentFiles));
    } catch {
      // Ignore storage quota errors
    }
  }, [recentFiles]);

  useEffect(() => {
    try {
      const meta = workspaceFolders.map((f) => ({
        id: f.id,
        folderName: f.folderName,
        rootPath: f.rootPath,
      }));
      localStorage.setItem(STORAGE_KEYS.workspaceFolders, JSON.stringify(meta));
    } catch {
      // Ignore storage quota errors
    }
    if (!isTauriNativeClient()) {
      void saveBrowserWorkspaceFolders(
        workspaceFolders
          .filter((f) => Boolean(f.rootDirHandle))
          .map((f) => ({
            id: f.id,
            folderName: f.folderName,
            handle: f.rootDirHandle,
          }))
      );
    }
  }, [workspaceFolders]);

  const recordRecentFile = useCallback((title: string, filePath?: string) => {
    if (!filePath) return;
    setRecentFiles((prev) => {
      const normNew = filePath.replace(/\\/g, '/').toLowerCase();
      const filtered = prev.filter(
        (item) => item.filePath.replace(/\\/g, '/').toLowerCase() !== normNew
      );
      return [{ title: title || '无标题', filePath, openedAt: Date.now() }, ...filtered].slice(
        0,
        15
      );
    });
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.sidebarWidth, String(sidebarWidth));
    } catch {
      // Ignore storage quota errors
    }
  }, [sidebarWidth]);

  useEffect(() => {
    if (!isResizingSidebar) return;
    document.body.style.cursor = 'col-resize';
    const onMouseMove = (e: MouseEvent) => {
      const clamped = Math.min(460, Math.max(160, Math.round(e.clientX)));
      setSidebarWidth(clamped);
    };
    const onMouseUp = () => {
      setIsResizingSidebar(false);
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      document.body.style.cursor = '';
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [isResizingSidebar]);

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
  const activeDocKind = getDocumentKind(activeDoc);

  const [splitPreviewMarkdown, setSplitPreviewMarkdown] = useState<string>(activeDoc.content);
  const splitPreviewDocIdRef = useRef<string>(activeDoc.id);

  useEffect(() => {
    if (mode !== 'split' || splitPreviewDocIdRef.current !== activeDoc.id) {
      splitPreviewDocIdRef.current = activeDoc.id;
      setSplitPreviewMarkdown(activeDoc.content);
      return;
    }
    const timer = window.setTimeout(() => {
      setSplitPreviewMarkdown(activeDoc.content);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [activeDoc.content, activeDoc.id, mode]);

  useEffect(() => {
    if (!statsPopoverOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        statsPopoverRef.current &&
        !statsPopoverRef.current.contains(e.target as Node)
      ) {
        setStatsPopoverOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setStatsPopoverOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [statsPopoverOpen]);

  const stats = useMemo(() => {
    const textForStats =
      activeDocKind === 'docx'
        ? extractPlainTextFromHtml(activeDoc.content)
        : activeDoc.content;
    return calculateStats(textForStats);
  }, [activeDoc.content, activeDocKind]);
  const headings = useMemo(
    () => (activeDocKind === 'markdown' ? extractHeadings(activeDoc.content) : []),
    [activeDoc.content, activeDocKind]
  );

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

  const [imageRetryTick, setImageRetryTick] = useState<number>(0);

  // Resolve local relative / custom-path images referenced in active doc (Tauri desktop or Browser workspace folder)
  useEffect(() => {
    if (activeDocKind !== 'markdown') return;
    const isDesktop = isTauriNativeClient();
    const hasBrowserWorkspace = !isDesktop && hasBoundBrowserWorkspaceRoot(activeDoc.id);
    if (!isDesktop && !hasBrowserWorkspace) return;
    const sources = extractImageSources(activeDoc.content);
    if (sources.length === 0) return;

    const currentDocPath = activeDoc.filePath;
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

      const cacheKey = currentDocPath ? `${currentDocPath}::${trimmed}` : trimmed;
      if (
        imageAssetsRef.current[cacheKey] ||
        attemptedLocalImagesRef.current.has(cacheKey) ||
        inFlightLocalImagesRef.current.has(cacheKey)
      ) {
        continue;
      }

      inFlightLocalImagesRef.current.add(cacheKey);
      const loader = isDesktop
        ? readLocalImageForDocument(currentDocPath, trimmed)
        : readBrowserWorkspaceRelativeImage(activeDoc.id, trimmed);
      void loader
        .then((dataUrl) => {
          if (dataUrl) {
            setImageAssets((prev) =>
              prev[cacheKey] === dataUrl ? prev : { ...prev, [cacheKey]: dataUrl }
            );
          } else {
            attemptedLocalImagesRef.current.add(cacheKey);
          }
        })
        .catch(() => {
          attemptedLocalImagesRef.current.add(cacheKey);
        })
        .finally(() => {
          inFlightLocalImagesRef.current.delete(cacheKey);
        });
    }
  }, [activeDoc.content, activeDoc.filePath, activeDoc.id, imageRetryTick]);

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

  const handleCreateWordDoc = useCallback(() => {
    setDocuments((prev) => {
      const wordCount = prev.filter((d) => getDocumentKind(d) === 'docx').length;
      const title = wordCount === 0 ? '新 Word 文档' : `新 Word 文档 ${wordCount + 1}`;
      const newDoc: MarkdownDocument = {
        id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title,
        docKind: 'docx',
        content: createBlankDocxHtml(title),
        updatedAt: Date.now(),
        isDirty: false,
      };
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

  const triggerBinaryDownload = useCallback(
    (filename: string, mimeType: string, bytes: Uint8Array) => {
      const blob = new Blob([bytes.slice().buffer], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    },
    []
  );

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
        getDocumentKind(targetDoc) !== 'pdf' &&
        (hasBoundLocalTarget(targetDoc) || Boolean(settings.defaultDocDir?.trim()));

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
        if (getDocumentKind(targetDoc) === 'docx') {
          if (!hasBoundLocalTarget(targetDoc)) return;
          const preserved = await loadDocxPreservedContext(targetDoc.id);
          const docxBytes = buildDocxBytes(targetDoc.content, targetDoc.title, preserved);
          const res = await saveDocxDocumentToLocal(targetDoc, docxBytes, {
            forceSaveAs: false,
            defaultDocDir: settings.defaultDocDir,
            onDownloadFallback: (filename, bytes) =>
              triggerBinaryDownload(
                filename,
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                bytes
              ),
          });
          if (res.saved) {
            lastAutoSavedSigRef.current.set(targetDoc.id, sig);
            setDocuments((prev) =>
              prev.map((d) =>
                d.id === targetDoc.id && d.updatedAt === targetDoc.updatedAt
                  ? {
                      ...d,
                      filePath: res.path ?? d.filePath,
                      title: res.name || d.title,
                      isDirty: false,
                    }
                  : d
              )
            );
            if (!options?.quiet) {
              showToast(`已自动保存：${res.name || targetDoc.title}.docx`);
            }
          }
          return;
        }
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
      if (attemptedLocalImagesRef.current.size > 0) {
        attemptedLocalImagesRef.current.clear();
        setImageRetryTick((n) => n + 1);
      }
      if (!isTauriNativeClient() || !activeDoc.filePath || activeDocKind !== 'markdown') return;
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

  const handleExportDocx = useCallback(
    async (doc: MarkdownDocument = activeDoc) => {
      const kind = getDocumentKind(doc);
      if (kind === 'pdf') {
        showToast('PDF 为只读格式，请点击「转为 Word 编辑」后再导出');
        return;
      }
      try {
        const htmlContent =
          kind === 'docx'
            ? doc.id === activeDoc.id && wordEditorRef.current
              ? wordEditorRef.current.getHtml()
              : doc.content
            : exportRichTextHtml(doc.content, imageAssets, doc.filePath);
        const preserved =
          kind === 'docx' ? await loadDocxPreservedContext(doc.id) : null;
        const docxBytes = buildDocxBytes(htmlContent, doc.title, preserved);
        const res = await saveDocxDocumentToLocal(
          { ...doc, filePath: kind === 'docx' ? doc.filePath : undefined },
          docxBytes,
          {
            forceSaveAs: kind !== 'docx',
            defaultDocDir: settings.defaultDocDir,
            onDownloadFallback: (filename, bytes) =>
              triggerBinaryDownload(
                filename,
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                bytes
              ),
          }
        );
        if (res.saved) {
          if (kind === 'docx') {
            setDocuments((prev) =>
              prev.map((d) =>
                d.id === doc.id
                  ? {
                      ...d,
                      filePath: res.path ?? d.filePath,
                      title: res.name || d.title,
                      content: htmlContent,
                      isDirty: false,
                      updatedAt: Date.now(),
                    }
                  : d
              )
            );
          }
          showToast(
            res.path
              ? `已导出 Word：${res.path}`
              : `已导出 Word：${res.name || doc.title || '新文档'}.docx`
          );
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '导出 Word 文档失败');
      }
    },
    [activeDoc, imageAssets, settings.defaultDocDir, showToast, triggerBinaryDownload]
  );

  const handleSaveDoc = useCallback(
    async (docId: string = activeDoc.id, forceSaveAs: boolean = false): Promise<boolean> => {
      const targetDoc = documents.find((d) => d.id === docId);
      if (!targetDoc) return false;

      const kind = getDocumentKind(targetDoc);
      if (kind === 'pdf') {
        showToast('PDF 为只读预览格式，可点击「转为 Word 编辑」或「提取 Markdown」');
        return false;
      }

      if (kind === 'docx') {
        try {
          const latestHtml =
            targetDoc.id === activeDoc.id && wordEditorRef.current
              ? wordEditorRef.current.getHtml()
              : targetDoc.content;
          const preserved = await loadDocxPreservedContext(targetDoc.id);
          const docxBytes = buildDocxBytes(latestHtml, targetDoc.title, preserved);
          const res = await saveDocxDocumentToLocal(targetDoc, docxBytes, {
            forceSaveAs,
            defaultDocDir: settings.defaultDocDir,
            onDownloadFallback: (filename, bytes) =>
              triggerBinaryDownload(
                filename,
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                bytes
              ),
          });
          if (!res.saved) return false;
          setDocuments((prev) =>
            prev.map((d) =>
              d.id === targetDoc.id
                ? {
                    ...d,
                    filePath: res.path ?? d.filePath,
                    title: res.name || d.title,
                    content: latestHtml,
                    isDirty: false,
                    updatedAt: Date.now(),
                  }
                : d
            )
          );
          showToast(
            res.path
              ? `已保存：${res.path}`
              : `已保存：${res.name || targetDoc.title}.docx`
          );
          return true;
        } catch (err) {
          showToast(err instanceof Error ? err.message : '保存 Word 文档失败');
          return false;
        }
      }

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

  const handleCopyPathString = useCallback(
    async (filePath: string | undefined) => {
      if (!filePath) {
        showToast('该文稿尚未保存到本地磁盘');
        return;
      }
      try {
        await navigator.clipboard.writeText(filePath);
        showToast(`已复制路径：${filePath}`);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = filePath;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(`已复制路径：${filePath}`);
      }
    },
    [showToast]
  );

  const openDocumentPayloads = useCallback(
    (
      files: Array<OpenedLocalFile & { pin?: boolean }>
    ): MarkdownDocument | null => {
      if (files.length === 0) return null;
      for (const payload of files) {
        if (payload.path) {
          recordRecentFile(payload.name || '无标题', payload.path);
        }
      }
      const nextDocs = [...documentsRef.current];
      let targetActiveId: string | null = null;
      let lastOpenedDoc: MarkdownDocument | null = null;

      for (const rawPayload of files) {
        const docKind =
          rawPayload.docKind || detectDocKindFromName(rawPayload.path || rawPayload.name);
        let payload: OpenedLocalFile & { pin?: boolean } = { ...rawPayload, docKind };
        let preserved: { preservedEntries: Record<string, Uint8Array> } | undefined;
        let pdfBytes: Uint8Array | undefined;

        if (docKind === 'docx' && rawPayload.binaryBytes) {
          const parsed = parseDocxBytes(rawPayload.binaryBytes);
          payload = { ...payload, content: parsed.html };
          preserved = parsed.preserved;
        } else if (docKind === 'pdf' && rawPayload.binaryBytes) {
          payload = { ...payload, content: rawPayload.content || '' };
          pdfBytes = rawPayload.binaryBytes;
        }

        let targetDocId: string | null = null;
        if (payload.path) {
          const normTarget = payload.path.replace(/\\/g, '/').toLowerCase();
          const existingIdx = nextDocs.findIndex(
            (d) =>
              d.filePath &&
              d.filePath.replace(/\\/g, '/').toLowerCase() === normTarget
          );
          if (existingIdx !== -1) {
            const existing = nextDocs[existingIdx];
            targetDocId = existing.id;
            targetActiveId = existing.id;
            if (docKind === 'markdown') {
              diskBaselineRef.current.set(existing.id, payload.content);
            }
            const updatedDoc: MarkdownDocument = {
              ...existing,
              docKind,
              readOnly: docKind === 'pdf',
              content:
                !existing.isDirty && existing.content !== payload.content
                  ? payload.content
                  : existing.content,
              isPinned: payload.pin ? true : existing.isPinned,
            };
            nextDocs[existingIdx] = updatedDoc;
            lastOpenedDoc = updatedDoc;
          }
        }

        if (!targetDocId) {
          targetDocId = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const newDoc: MarkdownDocument = {
            id: targetDocId,
            title: payload.name || '无标题',
            docKind,
            readOnly: docKind === 'pdf',
            content: payload.content,
            filePath: payload.path,
            isDirty: false,
            isPinned: Boolean(payload.pin),
            updatedAt: Date.now(),
          };
          if (payload.path && docKind === 'markdown') {
            diskBaselineRef.current.set(newDoc.id, payload.content);
          }
          nextDocs.push(newDoc);
          targetActiveId = newDoc.id;
          lastOpenedDoc = newDoc;
        }

        if (payload.browserHandle) {
          bindBrowserFileHandle(targetDocId, payload.browserHandle);
        }
        if (payload.browserRootHandle) {
          bindBrowserDocWorkspaceRoot(
            targetDocId,
            payload.browserRootHandle,
            payload.docRelDir || ''
          );
        }
        if (preserved) {
          void saveDocxPreservedContext(targetDocId, preserved);
        }
        if (pdfBytes) {
          const capturedId = targetDocId;
          const capturedBytes = pdfBytes;
          const capturedTitle = lastOpenedDoc?.title || 'PDF 文档';
          void savePdfBytesForDoc(capturedId, capturedBytes).then(() =>
            extractPdfContent(capturedBytes, capturedTitle)
              .then((extracted) => {
                if (!extracted.plainText) return;
                setDocuments((cur) =>
                  cur.map((d) =>
                    d.id === capturedId && !d.content
                      ? { ...d, content: extracted.plainText }
                      : d
                  )
                );
              })
              .catch(() => {})
          );
        }
      }

      documentsRef.current = nextDocs;
      setDocuments(nextDocs);
      if (targetActiveId) {
        setActiveDocId(targetActiveId);
      }
      return lastOpenedDoc;
    },
    [recordRecentFile]
  );

  const openDocumentPayload = useCallback(
    (payload: OpenedLocalFile & { pin?: boolean }) => {
      return openDocumentPayloads([payload]);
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

  const handlePickWorkspaceFolder = useCallback(async () => {
    try {
      const res = await pickWorkspaceMarkdownFolder();
      if (res) {
        const nextFolder: WorkspaceFolderState = {
          id: `ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          folderName: res.folderName,
          rootPath: res.rootPath,
          rootDirHandle: res.rootDirHandle,
          entries: res.entries,
        };
        setWorkspaceFolders((prev) => {
          const existingIdx = prev.findIndex((f) => f.folderName === res.folderName);
          if (existingIdx !== -1) {
            const copy = [...prev];
            copy[existingIdx] = nextFolder;
            return copy;
          }
          return [...prev, nextFolder];
        });
        setSidebarOpen(true);
        showToast(`已打开文件夹：${res.folderName}`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '打开文件夹失败');
    }
  }, [showToast]);

  const handleCreateFileInFolder = useCallback(
    async (folderId: string, fileName: string) => {
      const folder = workspaceFolders.find((f) => f.id === folderId);
      if (!folder) return;
      try {
        const { opened, entries } = await createWorkspaceMarkdownFile({
          rootPath: folder.rootPath,
          rootDirHandle: folder.rootDirHandle,
          fileName,
        });
        setWorkspaceFolders((prev) =>
          prev.map((f) => (f.id === folderId ? { ...f, entries } : f))
        );
        openDocumentPayload(opened);
        showToast(`已新建文稿：${opened.name}.md`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '新建文件失败');
      }
    },
    [openDocumentPayload, showToast, workspaceFolders]
  );

  const handleCloseWorkspaceFolder = useCallback((folderId: string) => {
    setWorkspaceFolders((prev) => prev.filter((f) => f.id !== folderId));
  }, []);

  const handleTogglePinDoc = useCallback((docId: string) => {
    setDocuments((prev) =>
      prev.map((d) => (d.id === docId ? { ...d, isPinned: !d.isPinned } : d))
    );
  }, []);

  const handleOpenWorkspaceEntry = useCallback(
    async (
      entry: WorkspaceTreeEntry,
      options?: {
        pin?: boolean;
        action?: 'export-html' | 'print-pdf' | 'copy-rich';
      }
    ) => {
      if (entry.isDir || (!entry.handle && !entry.fullPath)) return;
      try {
        const opened = await openWorkspaceFileHandle(entry);
        if (!opened) return;
        const targetDoc = openDocumentPayload({
          ...opened,
          pin: options?.pin,
        });
        if (options?.action === 'export-html') {
          await handleExportHtml({
            id: targetDoc?.id || 'temp',
            title: opened.name,
            content: opened.content,
            filePath: opened.path,
            updatedAt: Date.now(),
          });
        } else if (options?.action === 'copy-rich') {
          await handleCopyRichText({
            id: targetDoc?.id || 'temp',
            title: opened.name,
            content: opened.content,
            filePath: opened.path,
            updatedAt: Date.now(),
          });
        } else if (options?.action === 'print-pdf') {
          window.setTimeout(() => window.print(), 100);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '打开文稿失败');
      }
    },
    [handleCopyRichText, handleExportHtml, openDocumentPayload, showToast]
  );

  const handleOpenRecentFile = useCallback(
    async (
      entry: RecentFileEntry,
      options?: {
        pin?: boolean;
        action?: 'export-html' | 'print-pdf' | 'copy-rich';
      }
    ) => {
      const normEntry = entry.filePath.replace(/\\/g, '/').toLowerCase();
      const existing = documents.find(
        (d) => d.filePath && d.filePath.replace(/\\/g, '/').toLowerCase() === normEntry
      );
      if (existing) {
        setActiveDocId(existing.id);
        if (options?.pin && !existing.isPinned) {
          handleTogglePinDoc(existing.id);
        }
        if (options?.action === 'export-html') {
          await handleExportHtml(existing);
        } else if (options?.action === 'copy-rich') {
          await handleCopyRichText(existing);
        } else if (options?.action === 'print-pdf') {
          window.setTimeout(() => window.print(), 100);
        }
        return;
      }

      if (!isTauriNativeClient()) {
        // Also try locating matching file entry inside currently authorized workspaceFolders
        const findEntry = (items: WorkspaceTreeEntry[]): WorkspaceTreeEntry | null => {
          for (const it of items) {
            if (it.isDir && it.children) {
              const found = findEntry(it.children);
              if (found) return found;
            } else if (!it.isDir) {
              const p = (it.fullPath || it.relativePath).replace(/\\/g, '/').toLowerCase();
              if (p === normEntry) return it;
            }
          }
          return null;
        };
        for (const folder of workspaceFolders) {
          const hit = findEntry(folder.entries);
          if (hit) {
            await handleOpenWorkspaceEntry(hit, options);
            return;
          }
        }
        showToast('网页模式下请从菜单「打开文件」或所属项目文件夹重新授权访问');
        return;
      }

      const kind = detectDocKindFromName(entry.filePath);
      if (kind === 'docx' || kind === 'pdf') {
        const binaryBytes = await readLocalBinaryFile(entry.filePath);
        if (!binaryBytes) {
          showToast(`未找到文件：${entry.filePath}`);
          return;
        }
        openDocumentPayload({
          path: entry.filePath,
          name: entry.title,
          content: '',
          docKind: kind,
          binaryBytes,
          pin: options?.pin,
        });
        return;
      }

      const content = await readLocalFileContent(entry.filePath);
      if (content === null) {
        showToast(`未找到文件：${entry.filePath}`);
        return;
      }
      const doc = openDocumentPayload({
        path: entry.filePath,
        name: entry.title,
        content,
        pin: options?.pin,
      });
      if (options?.action === 'export-html') {
        await handleExportHtml({
          id: doc?.id || 'temp',
          title: entry.title,
          content,
          filePath: entry.filePath,
          updatedAt: Date.now(),
        });
      } else if (options?.action === 'copy-rich') {
        await handleCopyRichText({
          id: doc?.id || 'temp',
          title: entry.title,
          content,
          filePath: entry.filePath,
          updatedAt: Date.now(),
        });
      } else if (options?.action === 'print-pdf') {
        window.setTimeout(() => window.print(), 100);
      }
    },
    [
      documents,
      handleCopyRichText,
      handleExportHtml,
      handleOpenWorkspaceEntry,
      handleTogglePinDoc,
      openDocumentPayload,
      showToast,
      workspaceFolders,
    ]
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
    async (file: File) => {
      const kind = detectDocKindFromName(file.name);
      const rawTitle = stripDocExtension(file.name);
      try {
        if (kind === 'docx' || kind === 'pdf') {
          const binaryBytes = new Uint8Array(await file.arrayBuffer());
          openDocumentPayload({
            path: file.name,
            name: rawTitle,
            content: '',
            docKind: kind,
            binaryBytes,
          });
          return;
        }
        const content = await file.text();
        openDocumentPayload({
          path: file.name,
          name: rawTitle,
          content,
          docKind: 'markdown',
        });
      } catch (err) {
        showToast(err instanceof Error ? err.message : `读取文件 ${file.name} 失败`);
      }
    },
    [openDocumentPayload, showToast]
  );

  const handleOpenConvertedMarkdown = useCallback(
    (markdown: string, title: string) => {
      const newDoc: MarkdownDocument = {
        id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: title || '转换文稿',
        docKind: 'markdown',
        content: markdown,
        updatedAt: Date.now(),
        isDirty: true,
      };
      setDocuments((prev) => [...prev, newDoc]);
      setActiveDocId(newDoc.id);
      showToast(`已生成 Markdown 副本：${newDoc.title}`);
    },
    [showToast]
  );

  const handleOpenConvertedWord = useCallback(
    (wordHtml: string, title: string) => {
      const newDoc: MarkdownDocument = {
        id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: title || '转换 Word 文档',
        docKind: 'docx',
        content: wordHtml,
        updatedAt: Date.now(),
        isDirty: true,
      };
      setDocuments((prev) => [...prev, newDoc]);
      setActiveDocId(newDoc.id);
      showToast(`已生成可编辑 Word 副本：${newDoc.title}`);
    },
    [showToast]
  );

  const pushClosedDoc = useCallback((doc: MarkdownDocument) => {
    const snapshot: MarkdownDocument = {
      ...doc,
      isDirty: doc.filePath ? false : doc.isDirty,
    };
    const filtered = closedDocsRef.current.filter((d) => d.id !== doc.id);
    closedDocsRef.current = [snapshot, ...filtered].slice(0, 10);
  }, []);

  const performCloseDoc = useCallback(
    (id: string) => {
      releaseBrowserFileHandle(id);
      void removeBinaryAssetsForDoc(id);
      setDocuments((prev) => {
        const idx = prev.findIndex((d) => d.id === id);
        if (idx === -1) return prev;
        pushClosedDoc(prev[idx]);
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
    [activeDocId, pushClosedDoc]
  );

  const handleReopenClosedDoc = useCallback(async () => {
    const last = closedDocsRef.current.shift();
    if (!last) {
      showToast('没有可恢复的已关闭标签');
      return;
    }

    if (last.filePath && isTauriNativeClient()) {
      const already = documents.find((d) => d.filePath === last.filePath);
      if (already) {
        setActiveDocId(already.id);
        return;
      }
      const diskContent = await readLocalFileContent(last.filePath);
      if (diskContent !== null) {
        diskBaselineRef.current.set(last.id, diskContent);
        const restored: MarkdownDocument = {
          ...last,
          content: diskContent,
          isDirty: false,
          updatedAt: Date.now(),
        };
        setDocuments((prev) => [...prev, restored]);
        setActiveDocId(restored.id);
        showToast(`已恢复标签：${restored.title || '无标题'}`);
        return;
      }
    }

    const existsById = documents.some((d) => d.id === last.id);
    const restored: MarkdownDocument = existsById
      ? { ...last, id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` }
      : last;
    setDocuments((prev) => [...prev, restored]);
    setActiveDocId(restored.id);
    showToast(`已恢复标签：${restored.title || '无标题'}`);
  }, [documents, showToast]);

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
      for (const d of others) {
        if (cleanIds.has(d.id)) {
          pushClosedDoc(d);
        }
      }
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
        } else if (e.shiftKey && keyLower === 'f') {
          e.preventDefault();
          setGlobalSearchOpen(true);
        } else if (e.shiftKey && keyLower === 't') {
          e.preventDefault();
          void handleReopenClosedDoc();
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
      if (activeDocKind !== 'markdown') return;
      const target = e.target as HTMLElement | null;
      if (target && target.isContentEditable) return;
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
    activeDocKind,
    documents,
    handleAutoSaveDoc,
    handleCreateDoc,
    handleOpenLocalFile,
    handlePrintPdf,
    handleReopenClosedDoc,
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
      if (activeDocKind === 'docx') {
        void wordEditorRef.current?.insertImages(imageFiles);
      } else if (activeDocKind === 'pdf') {
        showToast('PDF 为只读预览格式，不支持直接插入图片');
      } else {
        void handleUploadImages(imageFiles);
      }
      return;
    }

    const docFile = files.find((f) => /\.(md|markdown|txt|docx|pdf)$/i.test(f.name));
    if (docFile) {
      void handleImportFile(docFile);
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
        accept=".md,.markdown,.txt,.docx,.pdf"
        aria-label="打开本地文档（Markdown / Word / PDF）"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleImportFile(file);
            e.target.value = '';
          }
        }}
      />

      {/* Subtle Minimalist Drag-and-Drop Overlay */}
      {isDraggingOver && (
        <div className="pointer-events-none fixed inset-3 z-50 rounded-2xl border-2 border-dashed border-accent bg-canvas/80 flex items-center justify-center">
          <span className="text-sm font-medium text-ink">
            松开以插入图片或打开 Markdown / Word / PDF 文档
          </span>
        </div>
      )}

      {/* Workspace Column: AGY-Style Top Nav + Drawer & Editor Canvas */}
      <div className="print-canvas flex-1 flex flex-col min-w-0 min-h-0">
        <TopHeader
          documents={documents}
          activeDocId={activeDoc.id}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onOpenLocalFile={handleOpenLocalFile}
          onPickWorkspaceFolder={() => {
            void handlePickWorkspaceFolder();
          }}
          onOpenGlobalSearch={() => setGlobalSearchOpen(true)}
          onCheckUpdates={() => {
            setSettingsOpen(true);
            void updateController.check(true);
          }}
          hasUpdateAvailable={
            updateController.updateResult?.status === 'update-available'
          }
          onSelectDoc={(id) => {
            if (id !== activeDoc.id) {
              void handleAutoSaveDoc(activeDoc.id);
            }
            setActiveDocId(id);
          }}
          onCreateDoc={handleCreateDoc}
          onCreateWordDoc={handleCreateWordDoc}
          onCloseDoc={requestCloseDoc}
          onCloseOtherDocs={handleCloseOtherDocs}
          onTogglePinDoc={handleTogglePinDoc}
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
          onExportDocx={(doc) => {
            void handleExportDocx(doc);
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

        <div
          className={`print-canvas flex-1 flex min-h-0 relative ${
            isResizingSidebar ? 'select-none' : ''
          }`}
        >
          {sidebarOpen && (
            <div
              className="no-print fixed inset-0 z-10 bg-black/25 sm:hidden"
              onClick={() => setSidebarOpen(false)}
              aria-hidden="true"
            />
          )}

          <Sidebar
            open={sidebarOpen}
            width={sidebarWidth}
            documents={documents}
            activeDocId={activeDoc.id}
            activeDocFilePath={activeDoc.filePath}
            onSelectDoc={(id) => {
              if (id !== activeDoc.id) {
                void handleAutoSaveDoc(activeDoc.id);
              }
              setActiveDocId(id);
              if (window.innerWidth < 640) {
                setSidebarOpen(false);
              }
            }}
            onCloseDoc={requestCloseDoc}
            onCloseOtherDocs={handleCloseOtherDocs}
            onTogglePinDoc={handleTogglePinDoc}
            onRenameDoc={(id, nextTitle) => {
              void handleRenameDoc(id, nextTitle);
            }}
            onSaveDoc={(id) => {
              void handleSaveDoc(id, false);
            }}
            onCopyDocPath={(filePath) => {
              void handleCopyPathString(filePath);
            }}
            onRevealDoc={handleRevealDoc}
            onExportHtml={(doc) => {
              void handleExportHtml(doc);
            }}
            onPrintPdf={handlePrintPdf}
            onCopyRichText={(doc) => {
              void handleCopyRichText(doc);
            }}
            recentFiles={recentFiles}
            onOpenRecentFile={(entry, options) => {
              void handleOpenRecentFile(entry, options);
            }}
            onClearRecentFiles={() => setRecentFiles([])}
            workspaceFolders={workspaceFolders}
            onPickWorkspaceFolder={() => {
              void handlePickWorkspaceFolder();
            }}
            onRequestRemoveWorkspaceFolder={(folderId) =>
              setPendingRemoveFolderId(folderId)
            }
            onCreateFileInFolder={handleCreateFileInFolder}
            onOpenWorkspaceEntry={(entry, options) => {
              void handleOpenWorkspaceEntry(entry, options);
            }}
          />

          {sidebarOpen && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="拖动调整侧边栏宽度"
              title="左右拖动调整侧栏宽度（双击恢复默认宽度）"
              onMouseDown={(e) => {
                e.preventDefault();
                setIsResizingSidebar(true);
              }}
              onDoubleClick={() => setSidebarWidth(240)}
              className="no-print hidden sm:flex w-2 -mx-1 z-30 cursor-col-resize items-center justify-center shrink-0 group hover:bg-accent/15 transition-colors"
            >
              <div
                className={`w-px h-full transition-colors ${
                  isResizingSidebar
                    ? 'bg-accent'
                    : 'bg-transparent group-hover:bg-accent'
                }`}
              />
            </div>
          )}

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

            {activeDocKind === 'docx' && (
              <div className="print-canvas flex-1 min-w-0 min-h-0 flex">
                <WordEditor
                  ref={wordEditorRef}
                  docId={activeDoc.id}
                  title={activeDoc.title}
                  html={activeDoc.content}
                  onChange={updateActiveContent}
                  onEditorBlur={() => {
                    void handleAutoSaveDoc(activeDoc.id);
                  }}
                  onExportDocx={() => {
                    void handleSaveDoc(activeDoc.id, !hasBoundLocalTarget(activeDoc));
                  }}
                  onConvertToMarkdown={() => {
                    const md = wordHtmlToMarkdown(
                      wordEditorRef.current?.getHtml() || activeDoc.content
                    );
                    handleOpenConvertedMarkdown(md, `${activeDoc.title || 'Word 文档'} (Markdown)`);
                  }}
                  onPrintPdf={() => handlePrintPdf(activeDoc.id)}
                  onNotify={showToast}
                />
              </div>
            )}

            {activeDocKind === 'pdf' && (
              <div className="print-canvas flex-1 min-w-0 min-h-0 flex">
                <PdfViewer
                  docId={activeDoc.id}
                  title={activeDoc.title}
                  onConvertToMarkdown={handleOpenConvertedMarkdown}
                  onConvertToWord={handleOpenConvertedWord}
                  onNotify={showToast}
                />
              </div>
            )}

            {activeDocKind === 'markdown' && mode === 'preview' && (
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
                  enableRichDiagrams={settings.enableRichDiagrams !== false}
                  searchQuery={findOpen ? findQuery : undefined}
                  searchCaseSensitive={findCaseSensitive}
                  activeSearchBlockId={activeSearchBlockId}
                />
              </div>
            )}

            {activeDocKind === 'markdown' && mode === 'source' && (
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
                    showLineNumbers={Boolean(settings.showLineNumbers)}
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
                    enableRichDiagrams={settings.enableRichDiagrams !== false}
                  />
                </div>
              </>
            )}

            {activeDocKind === 'markdown' && mode === 'split' && (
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
                    showLineNumbers={Boolean(settings.showLineNumbers)}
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
                    markdown={splitPreviewMarkdown}
                    onChange={updateActiveContent}
                    onOpenRelativeDoc={(href) => {
                      void handleOpenRelativeDoc(href);
                    }}
                    imageAssets={imageAssets}
                    docFilePath={activeDoc.filePath}
                    interactive={false}
                    proseFontClass={effectiveProseFontClass}
                    enableRichDiagrams={settings.enableRichDiagrams !== false}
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
                className="no-print fixed bottom-3 left-5 z-30 px-3 py-1.5 rounded-lg bg-surface border border-hairline text-xs text-ink-secondary shadow-sm pointer-events-none"
              >
                {statusMessage}
              </div>
            )}

            {/* Whisper-Quiet Clickable Corner Word Count & Detailed Stats Popover */}
            {settings.showWordCount && (
              <div
                ref={statsPopoverRef}
                aria-live="polite"
                className="no-print fixed bottom-3 right-5 z-20"
              >
                {statsPopoverOpen && (
                  <div
                    role="dialog"
                    aria-label="文稿字数与结构统计"
                    className="mb-2 w-56 rounded-xl border border-hairline bg-surface p-3 shadow-lg text-xs text-ink space-y-1.5"
                  >
                    <div className="text-[11px] font-semibold text-ink-secondary pb-1 border-b border-hairline/70">
                      文稿统计详情
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-ink-muted">中文 / 字符块</span>
                      <span className="tabular-nums font-medium">{stats.cjkChars} 字</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-ink-muted">英文 / 单词</span>
                      <span className="tabular-nums font-medium">{stats.latinWords} 词</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-ink-muted">预计阅读时间</span>
                      <span className="tabular-nums font-medium">
                        约 {stats.readingMinutes} 分钟
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-ink-muted">总行数</span>
                      <span className="tabular-nums font-medium">{stats.lineCount} 行</span>
                    </div>
                    {stats.taskTotal > 0 && (
                      <div className="flex items-center justify-between">
                        <span className="text-ink-muted">待办完成进度</span>
                        <span className="tabular-nums font-medium">
                          {stats.taskDone} / {stats.taskTotal}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <span className="text-ink-muted">体积占用</span>
                      <span className="tabular-nums font-medium">
                        {stats.byteSize >= 1024
                          ? `${(stats.byteSize / 1024).toFixed(1)} KB`
                          : `${stats.byteSize} B`}
                      </span>
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setStatsPopoverOpen((prev) => !prev)}
                  title="点击查看字数、行数、待办进度与阅读耗时详情"
                  className={`px-2 py-0.5 rounded-md text-[11px] tabular-nums transition-colors cursor-pointer ${
                    statsPopoverOpen
                      ? 'bg-subtle text-ink border border-hairline'
                      : 'text-ink-muted/70 hover:text-ink hover:bg-subtle/80'
                  }`}
                >
                  {stats.totalUnits} 字
                </button>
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

      {/* Cross-Document Global Search Palette */}
      <GlobalSearchModal
        open={globalSearchOpen}
        documents={documents}
        activeDocId={activeDoc.id}
        onClose={() => setGlobalSearchOpen(false)}
        onSelectHit={(hit: GlobalSearchHit) => {
          setGlobalSearchOpen(false);
          const switchedDoc = hit.docId !== activeDoc.id;
          if (switchedDoc) {
            void handleAutoSaveDoc(activeDoc.id);
            setActiveDocId(hit.docId);
          }
          window.setTimeout(
            () => {
              if (mode === 'preview') {
                directPreviewRef.current?.scrollToLineSilent(hit.line);
              } else {
                sourceEditorRef.current?.selectRange(hit.start, hit.end, true);
              }
            },
            switchedDoc ? 40 : 0
          );
        }}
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

      {/* Confirmation Dialog when removing an opened folder from Sidebar */}
      {(() => {
        const targetFolder = pendingRemoveFolderId
          ? workspaceFolders.find((f) => f.id === pendingRemoveFolderId) || null
          : null;
        if (!targetFolder) return null;
        return (
          <div
            className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setPendingRemoveFolderId(null);
              }
            }}
          >
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="remove-folder-confirm-title"
              className="w-full max-w-sm rounded-2xl bg-surface border border-hairline p-5 space-y-4 text-ink"
            >
              <div className="space-y-1.5">
                <h2 id="remove-folder-confirm-title" className="text-sm font-semibold">
                  移除文件夹“{targetFolder.folderName}”？
                </h2>
                <p className="text-xs text-ink-muted leading-relaxed">
                  仅会从左侧项目列表移除，不会删除本地磁盘上的任何文件。
                </p>
              </div>
              <div className="flex items-center justify-end gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setPendingRemoveFolderId(null)}
                  className="px-3 py-1.5 rounded-lg border border-hairline text-ink-secondary hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleCloseWorkspaceFolder(targetFolder.id);
                    setPendingRemoveFolderId(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-accent text-accent-fg font-medium hover:opacity-90 transition-opacity cursor-pointer"
                >
                  确认移除
                </button>
              </div>
            </div>
          </div>
        );
      })()}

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
