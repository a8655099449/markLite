/**
 * @license
 * SPDX-License-Identifier: MIT
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DirectPreview } from './components/DirectPreview';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { SourceEditor, type SourceEditorHandle } from './components/SourceEditor';
import { TopHeader } from './components/TopHeader';
import { INITIAL_DOCUMENTS, MINIMALIST_THEMES } from './constants/themes';
import {
  APP_VERSION,
  DEFAULT_GITHUB_REPO,
  detectRuntimeCarrier,
} from './constants/version';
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
  calculateStats,
  exportStandaloneHtml,
  extractHeadings,
  insertImageMarkdown,
} from './utils/markdown';
import {
  checkGitHubLatestRelease,
  parseGitHubRepo,
  type ReleaseUpdateResult,
} from './utils/updater';

const STORAGE_KEYS = {
  docs: 'marklite_docs_v2',
  activeDocId: 'marklite_active_doc_v2',
  mode: 'marklite_mode_v2',
  theme: 'marklite_theme_v2',
  settings: 'marklite_settings_v2',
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
  const [checkingUpdate, setCheckingUpdate] = useState<boolean>(false);
  const [updateResult, setUpdateResult] = useState<ReleaseUpdateResult | null>(
    null
  );
  const [scrollRatio, setScrollRatio] = useState<number>(0);
  const [imageAssets, setImageAssets] = useState<Record<string, string>>({});
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);

  const sourceEditorRef = useRef<SourceEditorHandle>(null);

  // Hydrate persisted local images from IndexedDB on boot
  useEffect(() => {
    loadAllImageAssetsFromDb().then((stored) => {
      if (Object.keys(stored).length > 0) {
        setImageAssets((prev) => ({ ...stored, ...prev }));
      }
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

  const handleUpdateSettings = useCallback((patch: Partial<EditorSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleCheckUpdates = useCallback(async () => {
    setCheckingUpdate(true);
    try {
      const result = await checkGitHubLatestRelease(
        settings.githubRepo,
        APP_VERSION,
        settings.preferredEngine
      );
      setUpdateResult(result);
    } finally {
      setCheckingUpdate(false);
    }
  }, [settings.githubRepo, settings.preferredEngine]);

  // Optional silent auto-check on launch when enabled and a valid repo is configured
  useEffect(() => {
    if (!settings.autoCheckUpdates) return;
    if (!parseGitHubRepo(settings.githubRepo)) return;
    let cancelled = false;
    checkGitHubLatestRelease(
      settings.githubRepo,
      APP_VERSION,
      settings.preferredEngine
    ).then((res) => {
      if (!cancelled) {
        setUpdateResult(res);
      }
    });
    return () => {
      cancelled = true;
    };
    // Run once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeDoc = useMemo(() => {
    return documents.find((d) => d.id === activeDocId) || documents[0];
  }, [documents, activeDocId]);

  const stats = useMemo(() => calculateStats(activeDoc.content), [activeDoc.content]);
  const headings = useMemo(() => extractHeadings(activeDoc.content), [activeDoc.content]);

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
            ? { ...doc, content: nextContent, updatedAt: Date.now() }
            : doc
        )
      );
    },
    [activeDoc.id]
  );

  const updateActiveTitle = (nextTitle: string) => {
    setDocuments((prev) =>
      prev.map((doc) =>
        doc.id === activeDoc.id
          ? { ...doc, title: nextTitle, updatedAt: Date.now() }
          : doc
      )
    );
  };

  const handleUploadImages = useCallback(
    async (files: File[]) => {
      const imageFiles = files.filter((f) => f.type.startsWith('image/'));
      if (imageFiles.length === 0) return;

      const compressedList = await Promise.all(
        imageFiles.map((f) => compressImageFile(f))
      );

      setImageAssets((prev) => {
        const next = { ...prev };
        for (const item of compressedList) {
          next[item.assetId] = item.dataUrl;
        }
        return next;
      });

      // If single image and SourceEditor is mounted, insert right at cursor
      if (
        compressedList.length === 1 &&
        (mode === 'source' || mode === 'split') &&
        sourceEditorRef.current
      ) {
        const { altText, assetUri } = compressedList[0];
        sourceEditorRef.current.insertImage(altText, assetUri);
        return;
      }

      // Otherwise append cleanly to active document
      setDocuments((prev) =>
        prev.map((doc) => {
          if (doc.id !== activeDoc.id) return doc;
          let current = doc.content;
          for (const item of compressedList) {
            const res = insertImageMarkdown(
              current,
              current.length,
              current.length,
              item.altText,
              item.assetUri
            );
            current = res.value;
          }
          return { ...doc, content: current, updatedAt: Date.now() };
        })
      );
    },
    [activeDoc.id, mode]
  );

  // Global keyboard shortcuts & global clipboard image paste in Direct Preview mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const isMod = e.metaKey || e.ctrlKey;
      if (isMod && !e.shiftKey && !e.altKey) {
        if (e.key === '1') {
          e.preventDefault();
          setMode('preview');
        } else if (e.key === '2') {
          e.preventDefault();
          setMode('source');
        } else if (e.key === '3') {
          e.preventDefault();
          setMode('split');
        } else if (e.key === '\\') {
          e.preventDefault();
          setSidebarOpen((prev) => !prev);
        } else if (e.key === ',') {
          e.preventDefault();
          setSettingsOpen((prev) => !prev);
        }
      }
    };

    const onWindowPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.tagName === 'TEXTAREA') {
        // SourceEditor handles its own paste at cursor; handle inline preview textareas here too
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
  }, [handleUploadImages]);

  const handleCreateDoc = () => {
    const newId = `doc-${Date.now()}`;
    const untitledCount = documents.filter((d) => d.title.startsWith('新文稿')).length;
    const title = untitledCount === 0 ? '新文稿' : `新文稿 ${untitledCount + 1}`;
    const newDoc: MarkdownDocument = {
      id: newId,
      title,
      content: `# ${title}\n\n`,
      updatedAt: Date.now(),
    };
    setDocuments((prev) => [newDoc, ...prev]);
    setActiveDocId(newId);
  };

  const handleDeleteDoc = (id: string) => {
    if (documents.length <= 1) return;
    const remaining = documents.filter((d) => d.id !== id);
    setDocuments(remaining);
    if (activeDoc.id === id && remaining.length > 0) {
      setActiveDocId(remaining[0].id);
    }
  };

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

  const triggerDownload = (filename: string, mimeType: string, content: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportMarkdown = () => {
    const safeName = (activeDoc.title || '无标题').replace(/[\\/:*?"<>|]/g, '_');
    triggerDownload(`${safeName}.md`, 'text/markdown;charset=utf-8', activeDoc.content);
  };

  const handleExportHtml = () => {
    const safeName = (activeDoc.title || '无标题').replace(/[\\/:*?"<>|]/g, '_');
    const html = exportStandaloneHtml(
      activeDoc.title || '无标题',
      activeDoc.content,
      imageAssets
    );
    triggerDownload(`${safeName}.html`, 'text/html;charset=utf-8', html);
  };

  const handleImportFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const rawTitle = file.name.replace(/\.(md|markdown|txt)$/i, '') || '导入文稿';
      const newDoc: MarkdownDocument = {
        id: `doc-${Date.now()}`,
        title: rawTitle,
        content,
        updatedAt: Date.now(),
      };
      setDocuments((prev) => [newDoc, ...prev]);
      setActiveDocId(newDoc.id);
    };
    reader.readAsText(file, 'utf-8');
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
      className="h-full w-full flex flex-col overflow-hidden font-ui bg-canvas text-ink relative"
    >
      {/* Subtle Minimalist Drag-and-Drop Overlay (visible only while dragging files) */}
      {isDraggingOver && (
        <div className="pointer-events-none fixed inset-3 z-50 rounded-2xl border-2 border-dashed border-accent bg-canvas/80 flex items-center justify-center">
          <span className="text-sm font-medium text-ink">
            松开以插入图片或打开 Markdown 文稿
          </span>
        </div>
      )}

      {/* Single Minimalist Top Bar */}
      <TopHeader
        title={activeDoc.title}
        onTitleChange={updateActiveTitle}
        mode={mode}
        onModeChange={setMode}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
        onUploadImages={handleUploadImages}
        onExportMarkdown={handleExportMarkdown}
        onOpenSettings={() => setSettingsOpen(true)}
        hasUpdateAvailable={updateResult?.status === 'update-available'}
      />

      {/* Minimalist Preferences & GitHub Release Update Modal */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        onThemeChange={setTheme}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        checkingUpdate={checkingUpdate}
        updateResult={updateResult}
        onCheckUpdates={handleCheckUpdates}
        onExportMarkdown={handleExportMarkdown}
        onExportHtml={handleExportHtml}
      />

      {/* Main Writing Canvas */}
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
          onDeleteDoc={handleDeleteDoc}
          headings={headings}
          onJumpToHeading={handleJumpToHeading}
          onImportFile={handleImportFile}
          onExportHtml={handleExportHtml}
        />

        <main className="flex-1 flex min-w-0 min-h-0 relative">
          {mode === 'preview' && (
            <div className="flex-1 min-w-0 min-h-0">
              <DirectPreview
                markdown={activeDoc.content}
                onChange={updateActiveContent}
                imageAssets={imageAssets}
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
            <div className="flex-1 min-w-0 min-h-0 grid grid-cols-1 md:grid-cols-2">
              <div className="min-w-0 min-h-0 border-b md:border-b-0 md:border-r border-hairline h-full overflow-hidden">
                <SourceEditor
                  ref={sourceEditorRef}
                  value={activeDoc.content}
                  onChange={updateActiveContent}
                  onPasteImages={handleUploadImages}
                  isSplitPane={true}
                  onScrollRatio={setScrollRatio}
                />
              </div>
              <div className="min-w-0 min-h-0 h-full overflow-hidden">
                <DirectPreview
                  markdown={activeDoc.content}
                  onChange={updateActiveContent}
                  imageAssets={imageAssets}
                  interactive={false}
                  proseFontClass={effectiveProseFontClass}
                  isSplitPane={true}
                  scrollRatio={scrollRatio}
                />
              </div>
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
  );
}
