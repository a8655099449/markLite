import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Command,
  Copy,
  FileDown,
  FileText,
  Globe,
  Keyboard,
  MessageSquare,
  Minus,
  Printer,
  RefreshCw,
  Square,
  X,
} from './ThemedIcons';
import { APP_VERSION } from '../constants/version';
import { useI18n } from '../i18n';
import type { EditorMode, MarkdownDocument } from '../types/editor';
import { getDocumentKind } from '../utils/docType';
import { isFormattableMarkdownDoc } from '../utils/markdownFormat';
import {
  CREATABLE_FILE_TYPES,
  localizeCreatableFileType,
  type CreatableFileTypeId,
} from '../utils/newFileTemplates';
import {
  extractSidebarDragPayload,
  hasExceededPointerDragThreshold,
  hasSidebarOpenDrag,
  setActiveSidebarDragPayload,
  suppressNextWindowClickOnce,
  useSidebarPointerDragState,
  type SidebarDragOpenPayload,
} from '../utils/workspaceDragDrop';
import { BrandMark } from './BrandMark';
import { DocContextMenu } from './DocContextMenu';
import { FileTypeIcon } from './FileTypeIcon';
import { StyleIcon, type StyleIconName } from './StyleIcon';
import { TodoPendingBadge } from './TodoPendingBadge';
import {
  parseTodoFilePendingBadge,
  type TodoFilePendingBadge,
} from '../utils/todoCodec';
import {
  closeNativeWindow,
  isTauriNativeClient,
  minimizeNativeWindow,
  subscribeNativeWindowMaximized,
  supportsWorkspaceFolderPicker,
  toggleMaximizeNativeWindow,
} from '../utils/localFileBridge';

interface TopHeaderProps {
  documents: MarkdownDocument[];
  activeDocId: string;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onOpenSettings: () => void;
  onOpenShortcuts: () => void;
  onOpenLocalFile: () => void;
  onPickWorkspaceFolder: () => void;
  onOpenGlobalSearch: () => void;
  onCheckUpdates?: () => void;
  hasUpdateAvailable?: boolean;
  onSelectDoc: (id: string) => void;
  onCreateDoc: () => void;
  onCreateWordDoc: () => void;
  onCreateSheetDoc?: () => void;
  onCreateTodoDoc?: () => void;
  onCreateDiaryDoc?: () => void;
  onCreateDailyDoc?: () => void;
  onCreateLaunchDoc?: () => void;
  onCreateFileByType?: (typeId: CreatableFileTypeId) => void;
  onCloseDoc: (id: string) => void;
  onCloseOtherDocs: (keepId: string) => void;
  onCloseRightDocs?: (fromId: string) => void;
  canReopenClosedTab?: boolean;
  onReopenClosedTab?: () => void;
  onTogglePinDoc: (id: string) => void;
  onRenameDoc: (id: string, nextTitle: string) => void;
  onSaveDoc: (id: string) => void;
  onCopyDocPath: (doc: MarkdownDocument) => void;
  onRevealDoc: (filePath: string) => void;
  onExportHtml: (doc: MarkdownDocument) => void;
  onExportDocx: (doc: MarkdownDocument) => void;
  onExportEpub?: (doc: MarkdownDocument) => void;
  onExportZipBundle?: (doc: MarkdownDocument) => void;
  onExportMarkdownTablesToXlsx?: (doc: MarkdownDocument) => void;
  onConvertWordToMarkdown: (doc: MarkdownDocument) => void;
  onConvertSheetToMarkdown?: (doc: MarkdownDocument) => void;
  onPrintPdf: (docId: string) => void;
  onFormatMarkdown?: (doc: MarkdownDocument) => void;
  onCopyRichText: (doc: MarkdownDocument) => void;
  onCopyWeChatHtml?: (doc: MarkdownDocument) => void;
  onOpenCommandPalette?: (
    mode: 'files' | 'commands' | 'toolkit' | 'clipboard'
  ) => void;
  onOpenHistory?: (doc: MarkdownDocument) => void;
  outlineOpen?: boolean;
  onToggleOutline?: () => void;
  commentsOpen?: boolean;
  openCommentsCount?: number;
  onToggleComments?: () => void;
  secondarySplitOpen?: boolean;
  onToggleSecondarySplit?: () => void;
  zenMode?: boolean;
  onToggleZenMode?: () => void;
  onReorderDocs: (fromId: string, toId: string) => void;
  onDropSidebarPayload?: (payload: SidebarDragOpenPayload) => void;
  newFileTargetLabel?: string;
  onRequestCloseWindow?: () => void;
  mode: EditorMode;
  onModeChange: (nextMode: EditorMode) => void;
  todoViewMode?: 'outline' | 'board';
  onTodoViewModeChange?: (nextMode: 'outline' | 'board') => void;
}

interface TabContextMenuState {
  docId: string;
  x: number;
  y: number;
}

interface TabContextMenuHandle {
  open: (state: TabContextMenuState) => void;
  close: () => void;
}

interface TabContextMenuHostProps {
  documents: MarkdownDocument[];
  isNativeDesktop: boolean;
  canReopenClosedTab: boolean;
  onTogglePinDoc: (id: string) => void;
  onStartRenameTab: (doc: MarkdownDocument) => void;
  onCopyDocPath: (doc: MarkdownDocument) => void;
  onSaveDoc: (id: string) => void;
  onRevealDoc: (filePath: string) => void;
  onExportHtml: (doc: MarkdownDocument) => void;
  onConvertWordToMarkdown: (doc: MarkdownDocument) => void;
  onPrintPdf: (docId: string) => void;
  onFormatMarkdown?: (doc: MarkdownDocument) => void;
  onCopyRichText: (doc: MarkdownDocument) => void;
  onCopyWeChatHtml?: (doc: MarkdownDocument) => void;
  onOpenHistory?: (doc: MarkdownDocument) => void;
  onCloseDoc: (id: string) => void;
  onCloseOtherDocs: (keepId: string) => void;
  onCloseRightDocs?: (fromId: string) => void;
  onReopenClosedTab?: () => void;
}

const TabContextMenuHost = React.memo(
  React.forwardRef<TabContextMenuHandle, TabContextMenuHostProps>(
    (
      {
        documents,
        isNativeDesktop,
        canReopenClosedTab,
        onTogglePinDoc,
        onStartRenameTab,
        onCopyDocPath,
        onSaveDoc,
        onRevealDoc,
        onExportHtml,
        onConvertWordToMarkdown,
        onPrintPdf,
        onFormatMarkdown,
        onCopyRichText,
        onCopyWeChatHtml,
        onOpenHistory,
        onCloseDoc,
        onCloseOtherDocs,
        onCloseRightDocs,
        onReopenClosedTab,
      },
      ref
    ) => {
      const { tr } = useI18n();
      const [menu, setMenu] = useState<TabContextMenuState | null>(null);

      React.useImperativeHandle(
        ref,
        () => ({
          open: (next) => setMenu(next),
          close: () => setMenu(null),
        }),
        []
      );

      if (!menu) return null;
      const contextDoc = documents.find((d) => d.id === menu.docId);
      if (!contextDoc) return null;
      const docKind = getDocumentKind(contextDoc);

      return (
        <DocContextMenu
          target={{
            docId: contextDoc.id,
            title: contextDoc.title || tr('无标题', 'Untitled'),
            filePath: contextDoc.filePath,
            docKind,
            isPinned: Boolean(contextDoc.isPinned),
          }}
          position={{ x: menu.x, y: menu.y }}
          isNativeDesktop={isNativeDesktop}
          canCloseOthers={documents.length > 1}
          canCloseRight={
            documents.findIndex((d) => d.id === contextDoc.id) < documents.length - 1
          }
          canReopenClosedTab={canReopenClosedTab}
          onClose={() => setMenu(null)}
          onTogglePin={() => onTogglePinDoc(contextDoc.id)}
          onRename={() => onStartRenameTab(contextDoc)}
          onCopyPath={() => onCopyDocPath(contextDoc)}
          onSave={() => onSaveDoc(contextDoc.id)}
          onReveal={
            contextDoc.filePath ? () => onRevealDoc(contextDoc.filePath!) : undefined
          }
          onExportHtml={() => onExportHtml(contextDoc)}
          onConvertToMarkdown={
            docKind === 'docx'
              ? () => onConvertWordToMarkdown(contextDoc)
              : undefined
          }
          onPrintPdf={() => onPrintPdf(contextDoc.id)}
          onFormatMarkdown={
            onFormatMarkdown &&
            isFormattableMarkdownDoc(contextDoc) &&
            !contextDoc.readOnly
              ? () => onFormatMarkdown(contextDoc)
              : undefined
          }
          onCopyRichText={() => onCopyRichText(contextDoc)}
          onCopyWeChatHtml={
            onCopyWeChatHtml ? () => onCopyWeChatHtml(contextDoc) : undefined
          }
          onOpenHistory={
            onOpenHistory ? () => onOpenHistory(contextDoc) : undefined
          }
          onCloseTab={() => onCloseDoc(contextDoc.id)}
          onCloseOtherTabs={() => onCloseOtherDocs(contextDoc.id)}
          onCloseRightTabs={
            onCloseRightDocs ? () => onCloseRightDocs(contextDoc.id) : undefined
          }
          onReopenClosedTab={onReopenClosedTab}
        />
      );
    }
  )
);
TabContextMenuHost.displayName = 'TabContextMenuHost';

export const TopHeader: React.FC<TopHeaderProps> = React.memo(({
  documents,
  activeDocId,
  sidebarOpen,
  onToggleSidebar,
  onOpenSettings,
  onOpenShortcuts,
  onOpenLocalFile,
  onPickWorkspaceFolder,
  onOpenGlobalSearch,
  onCheckUpdates,
  hasUpdateAvailable = false,
  onSelectDoc,
  onCreateDoc,
  onCreateWordDoc,
  onCreateSheetDoc,
  onCreateTodoDoc,
  onCreateDiaryDoc,
  onCreateDailyDoc,
  onCreateLaunchDoc,
  onCreateFileByType,
  onCloseDoc,
  onCloseOtherDocs,
  onCloseRightDocs,
  canReopenClosedTab = false,
  onReopenClosedTab,
  onTogglePinDoc,
  onRenameDoc,
  onSaveDoc,
  onCopyDocPath,
  onRevealDoc,
  onExportHtml,
  onExportDocx,
  onExportEpub,
  onExportZipBundle,
  onExportMarkdownTablesToXlsx,
  onConvertWordToMarkdown,
  onConvertSheetToMarkdown,
  onPrintPdf,
  onFormatMarkdown,
  onCopyRichText,
  onCopyWeChatHtml,
  onOpenCommandPalette,
  onOpenHistory,
  outlineOpen = false,
  onToggleOutline,
  commentsOpen = false,
  openCommentsCount = 0,
  onToggleComments,
  secondarySplitOpen = false,
  onToggleSecondarySplit,
  zenMode = false,
  onToggleZenMode,
  onReorderDocs,
  onDropSidebarPayload,
  newFileTargetLabel,
  onRequestCloseWindow,
  mode,
  onModeChange,
  todoViewMode = 'outline',
  onTodoViewModeChange,
}) => {
  const { language, isEn, setLanguage, tr } = useI18n();
  const pointerDrag = useSidebarPointerDragState();
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [isMaximized, setIsMaximized] = useState(false);
  const [logoMenuOpen, setLogoMenuOpen] = useState(false);
  const [wordMenuOpen, setWordMenuOpen] = useState(false);
  const [newFileMenuOpen, setNewFileMenuOpen] = useState(false);
  const [draggedTabId, setDraggedTabId] = useState<string | null>(null);
  const [dragOverTabId, setDragOverTabId] = useState<string | null>(null);
  const tabContextMenuRef = useRef<TabContextMenuHandle>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const logoMenuRef = useRef<HTMLDivElement>(null);
  const wordMenuRef = useRef<HTMLDivElement>(null);
  const newFileMenuRef = useRef<HTMLDivElement>(null);
  const tabListRef = useRef<HTMLDivElement>(null);
  const isNativeDesktop = isTauriNativeClient();
  const supportsFolderPicker = supportsWorkspaceFolderPicker();

  const todoBadgesByDocId = useMemo(() => {
    const map = new Map<string, TodoFilePendingBadge>();
    for (const doc of documents) {
      if (getDocumentKind(doc) !== 'todo') continue;
      const badge = parseTodoFilePendingBadge(doc.content);
      if (badge && badge.showBadge) {
        map.set(doc.id, badge);
      }
    }
    return map;
  }, [documents]);

  useEffect(() => {
    if (!isNativeDesktop) return;
    return subscribeNativeWindowMaximized(setIsMaximized);
  }, [isNativeDesktop]);

  useEffect(() => {
    if (editingTabId) {
      requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
    }
  }, [editingTabId]);

  useEffect(() => {
    if (!logoMenuOpen && !wordMenuOpen && !newFileMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (logoMenuRef.current && !logoMenuRef.current.contains(e.target as Node)) {
        setLogoMenuOpen(false);
      }
      if (wordMenuRef.current && !wordMenuRef.current.contains(e.target as Node)) {
        setWordMenuOpen(false);
      }
      if (newFileMenuRef.current && !newFileMenuRef.current.contains(e.target as Node)) {
        setNewFileMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLogoMenuOpen(false);
        setWordMenuOpen(false);
        setNewFileMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [logoMenuOpen, wordMenuOpen, newFileMenuOpen]);

  const tabPointerCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      tabPointerCleanupRef.current?.();
    };
  }, []);

  // Automatically scroll the active document tab into view whenever selection or tab list changes
  useEffect(() => {
    if (!activeDocId || draggedTabId) return;
    const rafId = window.requestAnimationFrame(() => {
      const container = tabListRef.current;
      if (!container) return;
      const tabEls = container.querySelectorAll<HTMLElement>('[data-doc-tab-id]');
      let activeEl: HTMLElement | null = null;
      for (let i = 0; i < tabEls.length; i += 1) {
        if (tabEls[i].dataset.docTabId === activeDocId) {
          activeEl = tabEls[i];
          break;
        }
      }
      if (!activeEl) return;

      const containerRect = container.getBoundingClientRect();
      const tabRect = activeEl.getBoundingClientRect();
      if (containerRect.width <= 0 || tabRect.width <= 0) return;

      const margin = Math.min(28, Math.round(containerRect.width * 0.08));
      const isVisibleLeft = tabRect.left >= containerRect.left + margin;
      const isVisibleRight = tabRect.right <= containerRect.right - margin;
      if (isVisibleLeft && isVisibleRight) return;

      const relativeLeft = tabRect.left - containerRect.left + container.scrollLeft;
      let targetScrollLeft = container.scrollLeft;
      if (tabRect.width >= containerRect.width - margin * 2) {
        targetScrollLeft = relativeLeft;
      } else if (!isVisibleLeft) {
        targetScrollLeft = Math.max(0, relativeLeft - margin);
      } else if (!isVisibleRight) {
        targetScrollLeft = Math.max(
          0,
          relativeLeft + tabRect.width - containerRect.width + margin
        );
      }

      if (typeof container.scrollTo === 'function') {
        container.scrollTo({ left: targetScrollLeft, behavior: 'smooth' });
      } else {
        container.scrollLeft = targetScrollLeft;
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [activeDocId, documents.length, draggedTabId]);

  const startRenameTab = (doc: MarkdownDocument) => {
    setEditingTabId(doc.id);
    setDraftTitle(doc.title || '');
  };

  const commitRename = (docId: string) => {
    const trimmed = draftTitle.trim();
    setEditingTabId(null);
    if (trimmed) {
      onRenameDoc(docId, trimmed);
    }
  };

  const handleToggleMaximize = () => {
    if (!isNativeDesktop) return;
    void toggleMaximizeNativeWindow().then(setIsMaximized);
  };

  return (
    <>
      <header
        onContextMenu={(e) => e.preventDefault()}
        className="no-print relative z-30 h-11 pl-2 pr-0 border-b border-hairline bg-canvas flex items-center justify-between gap-2 select-none shrink-0"
      >
        {/* Leftmost AGY-Style Nav Controls: Logo Dropdown + Sidebar Toggle + Search */}
        <div className="flex items-center gap-0.5 shrink-0">
          <div ref={logoMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setLogoMenuOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={logoMenuOpen}
              aria-label={tr('MarkLite 主菜单', 'MarkLite Main Menu')}
              title={tr(
                'MarkLite 菜单（打开文件/文件夹、设置）',
                'MarkLite Menu (Open file/folder, Settings)'
              )}
              className={`relative h-8 px-1.5 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent ${
                logoMenuOpen
                  ? 'bg-subtle text-ink'
                  : 'text-ink-secondary hover:text-ink hover:bg-subtle/80'
              }`}
            >
              <BrandMark className="w-[18px] h-[18px] shrink-0" />
              <ChevronDown className="w-3 h-3 text-ink-muted" aria-hidden="true" />
              {hasUpdateAvailable && (
                <span
                  aria-hidden="true"
                  className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-accent"
                />
              )}
            </button>

            {logoMenuOpen && (
              <div
                role="menu"
                aria-label={tr('MarkLite 主菜单', 'MarkLite Main Menu')}
                className="absolute left-0 top-full mt-1.5 min-w-[216px] w-max max-w-[264px] max-h-[calc(100vh-3.5rem)] overflow-y-auto rounded-xl border border-hairline bg-surface p-1 shadow-lg text-xs text-ink z-50"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onCreateDoc();
                  }}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span className="flex items-center gap-2">
                    <FileTypeIcon kind="markdown" className="w-3.5 h-3.5 shrink-0" />
                    <span>{tr('新建 Markdown', 'New Markdown')}</span>
                  </span>
                  <span className="text-[10px] text-ink-muted shrink-0">Ctrl+N</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onCreateWordDoc();
                  }}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span className="flex items-center gap-2">
                    <FileTypeIcon kind="docx" className="w-3.5 h-3.5 shrink-0" />
                    <span>{tr('新建 Word (.docx)', 'New Word (.docx)')}</span>
                  </span>
                </button>

                {onCreateSheetDoc && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setLogoMenuOpen(false);
                      onCreateSheetDoc();
                    }}
                    className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span className="flex items-center gap-2">
                      <FileTypeIcon kind="sheet" className="w-3.5 h-3.5 shrink-0" />
                      <span>{tr('新建表格 (.xlsx)', 'New Spreadsheet (.xlsx)')}</span>
                    </span>
                  </button>
                )}

                {onCreateTodoDoc && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setLogoMenuOpen(false);
                      onCreateTodoDoc();
                    }}
                    className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span className="flex items-center gap-2">
                      <FileTypeIcon kind="todo" className="w-3.5 h-3.5 shrink-0" />
                      <span>{tr('新建待办清单 (.todo)', 'New Todo (.todo)')}</span>
                    </span>
                  </button>
                )}

                {(onCreateDiaryDoc || onCreateFileByType) && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setLogoMenuOpen(false);
                      if (onCreateDiaryDoc) {
                        onCreateDiaryDoc();
                      } else {
                        onCreateFileByType?.('diary');
                      }
                    }}
                    className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span className="flex items-center gap-2">
                      <FileTypeIcon kind="diary" className="w-3.5 h-3.5 shrink-0" />
                      <span>{tr('新建日记本 (.diary)', 'New Diary (.diary)')}</span>
                    </span>
                  </button>
                )}

                {(onCreateDailyDoc || onCreateFileByType) && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setLogoMenuOpen(false);
                      if (onCreateDailyDoc) {
                        onCreateDailyDoc();
                      } else {
                        onCreateFileByType?.('daily');
                      }
                    }}
                    className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span className="flex items-center gap-2">
                      <FileTypeIcon kind="daily" className="w-3.5 h-3.5 shrink-0" />
                      <span>{tr('新建工作日报 (.daily)', 'New Worklog (.daily)')}</span>
                    </span>
                  </button>
                )}

                {(onCreateLaunchDoc || onCreateFileByType) && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setLogoMenuOpen(false);
                      if (onCreateLaunchDoc) {
                        onCreateLaunchDoc();
                      } else {
                        onCreateFileByType?.('launch');
                      }
                    }}
                    className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span className="flex items-center gap-2">
                      <FileTypeIcon kind="launch" className="w-3.5 h-3.5 shrink-0" />
                      <span>{tr('新建项目启动台 (.launch)', 'New Launcher (.launch)')}</span>
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onOpenLocalFile();
                  }}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span className="flex items-center gap-2">
                    <StyleIcon name="folder-open" className="w-3.5 h-3.5 shrink-0" />
                    <span>{tr('打开文件...', 'Open File...')}</span>
                  </span>
                  <span className="text-[10px] text-ink-muted shrink-0">Ctrl+O</span>
                </button>

                {supportsFolderPicker && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setLogoMenuOpen(false);
                      onPickWorkspaceFolder();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <StyleIcon name="folder" className="w-3.5 h-3.5 shrink-0" />
                    <span>{tr('打开文件夹...', 'Open Folder...')}</span>
                  </button>
                )}

                <div className="my-1 h-px bg-hairline" aria-hidden="true" />

                {onOpenCommandPalette && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setLogoMenuOpen(false);
                      onOpenCommandPalette('files');
                    }}
                    className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span className="flex items-center gap-2">
                      <Command className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
                      <span>{tr('超级面板 / 找文件', 'Super Panel / Quick Open')}</span>
                    </span>
                    <span className="text-[10px] text-ink-muted shrink-0">Ctrl+P</span>
                  </button>
                )}

                {onToggleZenMode && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setLogoMenuOpen(false);
                      onToggleZenMode();
                    }}
                    className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span className="flex items-center gap-2">
                      <StyleIcon name="zen" active={zenMode} className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {zenMode
                          ? tr('退出禅模式', 'Exit Zen Mode')
                          : tr('全屏禅模式', 'Zen Mode')}
                      </span>
                    </span>
                    <span className="text-[10px] text-ink-muted shrink-0">Alt+Z</span>
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onOpenSettings();
                  }}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span className="flex items-center gap-2">
                    <StyleIcon name="settings" className="w-3.5 h-3.5 shrink-0" />
                    <span>{tr('设置', 'Settings')}</span>
                  </span>
                  <span className="text-[10px] text-ink-muted shrink-0">Ctrl+,</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onOpenShortcuts();
                  }}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span className="flex items-center gap-2">
                    <Keyboard className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
                    <span>{tr('快捷键速查', 'Keyboard Shortcuts')}</span>
                  </span>
                  <span className="text-[10px] text-ink-muted shrink-0">Ctrl+/</span>
                </button>

                <div
                  role="group"
                  aria-label={tr('界面语言切换', 'Interface Language')}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-1 rounded-lg whitespace-nowrap"
                >
                  <span className="flex items-center gap-2 text-ink-secondary">
                    <Globe className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
                    <span>{tr('界面语言', 'Language')}</span>
                  </span>
                  <div className="inline-flex items-center rounded-md border border-hairline bg-canvas p-0.5 shrink-0">
                    <button
                      type="button"
                      aria-pressed={!isEn}
                      onClick={() => {
                        setLanguage('zh-CN');
                        setLogoMenuOpen(false);
                      }}
                      className={`px-1.5 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                        !isEn
                          ? 'bg-accent text-white shadow-2xs'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      中文
                    </button>
                    <button
                      type="button"
                      aria-pressed={isEn}
                      onClick={() => {
                        setLanguage('en-US');
                        setLogoMenuOpen(false);
                      }}
                      className={`px-1.5 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                        isEn
                          ? 'bg-accent text-white shadow-2xs'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      EN
                    </button>
                  </div>
                </div>

                <div className="my-1 h-px bg-hairline" aria-hidden="true" />

                <div className="px-2.5 py-1 text-[11px] text-ink-muted">
                  {tr('版本', 'Version')} {APP_VERSION}
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setLogoMenuOpen(false);
                    if (onCheckUpdates) {
                      onCheckUpdates();
                    } else {
                      onOpenSettings();
                    }
                  }}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span className="flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
                    <span>{tr('检查更新', 'Check for Updates')}</span>
                  </span>
                  {hasUpdateAvailable && (
                    <span className="px-1.5 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-medium shrink-0">
                      {tr('新版本', 'New')}
                    </span>
                  )}
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleSidebar}
            aria-pressed={sidebarOpen}
            aria-label={tr('展开或收起侧边栏', 'Toggle sidebar')}
            title={tr('侧边栏 (Ctrl+\\)', 'Sidebar (Ctrl+\\)')}
            className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent ${
              sidebarOpen
                ? 'bg-subtle text-ink'
                : 'text-ink-muted hover:text-ink hover:bg-subtle/80'
            }`}
          >
            <StyleIcon name="sidebar" active={sidebarOpen} className="w-4 h-4 shrink-0" />
          </button>

          <button
            type="button"
            onClick={onOpenGlobalSearch}
            aria-label={tr('跨文稿全局搜索', 'Global search')}
            title={tr('全局搜索 (Ctrl+Shift+F)', 'Global Search (Ctrl+Shift+F)')}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle/80 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
          >
            <StyleIcon name="search" className="w-4 h-4 shrink-0" />
          </button>

          <div className="w-px h-4 bg-hairline mx-1" aria-hidden="true" />
        </div>

        {/* Left-Center: Multi-Document Tabs + Draggable Window Region */}
        <div
          data-sidebar-drop-target={onDropSidebarPayload ? 'header-tabs' : undefined}
          onDragOver={(e) => {
            if (!onDropSidebarPayload || !hasSidebarOpenDrag(e.dataTransfer)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }}
          onDrop={(e) => {
            if (!onDropSidebarPayload || !hasSidebarOpenDrag(e.dataTransfer)) return;
            const payload = extractSidebarDragPayload(e.dataTransfer);
            setActiveSidebarDragPayload(null);
            if (payload) {
              e.preventDefault();
              e.stopPropagation();
              onDropSidebarPayload(payload);
            }
          }}
          className={`flex-1 min-w-0 h-full flex items-center gap-1 rounded-md transition-colors ${
            pointerDrag?.hitTarget?.kind === 'header-tabs'
              ? 'bg-accent/10 ring-1 ring-dashed ring-accent'
              : ''
          }`}
        >
          <div
            ref={tabListRef}
            role="tablist"
            aria-label={tr('已打开文档标签页', 'Open document tabs')}
            onWheel={(e) => {
              if (tabListRef.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                tabListRef.current.scrollLeft += e.deltaY;
              }
            }}
            className="flex items-center gap-1 min-w-0 overflow-x-auto py-1"
          >
            {documents.map((doc) => {
              const isActive = doc.id === activeDocId;
              const isEditing = editingTabId === doc.id;
              const isDragTarget = dragOverTabId === doc.id && draggedTabId !== doc.id;
              const displayTitle = doc.title || tr('无标题', 'Untitled');

              return (
                <div
                  key={doc.id}
                  role="tab"
                  aria-selected={isActive}
                  data-tab-context-target="1"
                  data-doc-tab-id={doc.id}
                  onPointerDown={(e) => {
                    if (isEditing || e.button !== 0 || documents.length < 2) return;
                    const targetEl = e.target as HTMLElement | null;
                    if (targetEl?.closest('button, input')) return;

                    tabPointerCleanupRef.current?.();
                    const startX = e.clientX;
                    const startY = e.clientY;
                    let dragging = false;
                    let currentOverId: string | null = null;
                    let cleaned = false;

                    const resolveHoverTabId = (cx: number, cy: number): string | null => {
                      const hit = document.elementFromPoint(cx, cy);
                      const tabNode = hit instanceof HTMLElement
                        ? (hit.closest('[data-doc-tab-id]') as HTMLElement | null)
                        : null;
                      const id = tabNode?.dataset.docTabId || null;
                      return id && id !== doc.id ? id : null;
                    };

                    const cleanup = () => {
                      if (cleaned) return;
                      cleaned = true;
                      window.removeEventListener('pointermove', onMove, true);
                      window.removeEventListener('pointerup', onUp, true);
                      window.removeEventListener('pointercancel', cleanup, true);
                      if (tabPointerCleanupRef.current === cleanup) {
                        tabPointerCleanupRef.current = null;
                      }
                      setDraggedTabId(null);
                      setDragOverTabId(null);
                    };

                    const onMove = (mv: PointerEvent) => {
                      if (cleaned) return;
                      if (!dragging) {
                        if (!hasExceededPointerDragThreshold(startX, startY, mv.clientX, mv.clientY)) {
                          return;
                        }
                        dragging = true;
                        setDraggedTabId(doc.id);
                      }
                      mv.preventDefault();
                      const nextOver = resolveHoverTabId(mv.clientX, mv.clientY);
                      if (nextOver !== currentOverId) {
                        currentOverId = nextOver;
                        setDragOverTabId(nextOver);
                      }
                    };

                    const onUp = (up: PointerEvent) => {
                      if (cleaned) return;
                      const wasDragging = dragging;
                      const dropTargetId = wasDragging
                        ? resolveHoverTabId(up.clientX, up.clientY) ?? currentOverId
                        : null;
                      cleanup();
                      if (wasDragging) {
                        suppressNextWindowClickOnce();
                        if (dropTargetId && dropTargetId !== doc.id) {
                          onReorderDocs(doc.id, dropTargetId);
                        }
                      }
                    };

                    tabPointerCleanupRef.current = cleanup;
                    window.addEventListener('pointermove', onMove, true);
                    window.addEventListener('pointerup', onUp, true);
                    window.addEventListener('pointercancel', cleanup, true);
                  }}
                  title={
                    doc.filePath
                      ? tr(
                          `${displayTitle} (${doc.filePath})\n可拖动排序 · 右键更多操作`,
                          `${displayTitle} (${doc.filePath})\nDrag to reorder · Right-click for actions`
                        )
                      : tr(
                          `${displayTitle}（可拖动排序 · 双击重命名）`,
                          `${displayTitle} (Drag to reorder · Double-click to rename)`
                        )
                  }
                  onClick={() => {
                    if (!isActive) onSelectDoc(doc.id);
                  }}
                  onDoubleClick={() => startRenameTab(doc)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const menuWidth = 224;
                    const menuHeight = 325;
                    const clampedX = Math.min(
                      e.clientX,
                      Math.max(8, window.innerWidth - menuWidth - 8)
                    );
                    const clampedY = Math.min(
                      e.clientY,
                      Math.max(8, window.innerHeight - menuHeight - 8)
                    );
                    tabContextMenuRef.current?.open({
                      docId: doc.id,
                      x: clampedX,
                      y: clampedY,
                    });
                  }}
                  onMouseDown={(e) => {
                    if (e.button === 1) {
                      e.preventDefault();
                      onCloseDoc(doc.id);
                    } else if (e.button === 2) {
                      // Prevent right-click mousedown from blurring the active editor
                      // and triggering synchronous blur auto-save + full App re-renders.
                      e.preventDefault();
                      e.stopPropagation();
                    }
                  }}
                  className={`group flex items-center gap-1.5 h-8 pl-2.5 pr-1.5 rounded-lg border text-xs max-w-[190px] shrink-0 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-surface border-hairline text-ink font-medium'
                      : 'bg-transparent border-transparent text-ink-muted hover:text-ink hover:bg-subtle/70'
                  } ${isDragTarget ? 'ring-1 ring-accent' : ''}`}
                >
                  <FileTypeIcon
                    kind={doc.docKind}
                    fileName={doc.filePath || doc.title}
                    className="w-3.5 h-3.5 shrink-0"
                  />

                  {isEditing ? (
                    <input
                      ref={renameInputRef}
                      type="text"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      onBlur={() => commitRename(doc.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          commitRename(doc.id);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setEditingTabId(null);
                        }
                      }}
                      onMouseDown={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                      className="w-24 bg-subtle text-ink text-xs px-1 py-0.5 rounded focus:outline-none"
                    />
                  ) : (
                    <>
                      <span className="truncate min-w-0">{displayTitle}</span>
                      <TodoPendingBadge badge={todoBadgesByDocId.get(doc.id)} />
                    </>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseDoc(doc.id);
                    }}
                    aria-label={tr(`关闭标签 ${displayTitle}`, `Close tab ${displayTitle}`)}
                    title={tr('关闭标签 (Ctrl+W)', 'Close Tab (Ctrl+W)')}
                    className="w-4 h-4 rounded flex items-center justify-center shrink-0 text-ink-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer"
                  >
                    {doc.isDirty ? (
                      <>
                        <span
                          aria-hidden="true"
                          className="w-1.5 h-1.5 rounded-full bg-accent group-hover:hidden"
                        />
                        <X
                          className="w-3 h-3 hidden group-hover:block"
                          aria-hidden="true"
                        />
                      </>
                    ) : (
                      <X
                        className={`w-3 h-3 ${
                          isActive
                            ? 'opacity-70 hover:opacity-100'
                            : 'opacity-0 group-hover:opacity-80'
                        }`}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                </div>
              );
            })}
          </div>

          <div ref={newFileMenuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setNewFileMenuOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={newFileMenuOpen}
              aria-label={tr('新建文件（选择文件类型）', 'New file (select type)')}
              title={tr('新建文件（选择文件类型）', 'New file (select type)')}
              className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent ${
                newFileMenuOpen
                  ? 'bg-subtle text-accent'
                  : 'text-ink-muted hover:text-ink hover:bg-subtle'
              }`}
            >
              <StyleIcon
                name="plus"
                active={newFileMenuOpen}
                className="w-4 h-4 shrink-0"
              />
            </button>

            {newFileMenuOpen && (
              <div
                role="menu"
                aria-label={tr('选择新建文件类型', 'Select file type to create')}
                className="absolute left-0 top-full mt-1.5 w-56 rounded-xl border border-hairline bg-surface p-1 shadow-lg text-xs text-ink z-50"
              >
                <div className="px-2.5 py-1.5 border-b border-hairline/70 mb-0.5 space-y-0.5">
                  <div className="text-[10px] font-medium text-ink-muted">
                    {tr('选择新建文件类型', 'New File Type')}
                  </div>
                  {newFileTargetLabel && (
                    <div
                      className="text-[11px] text-ink-secondary truncate"
                      title={tr(`新建位置：${newFileTargetLabel}`, `Target: ${newFileTargetLabel}`)}
                    >
                      {tr(`位置：${newFileTargetLabel}`, `Target: ${newFileTargetLabel}`)}
                    </div>
                  )}
                </div>
                {CREATABLE_FILE_TYPES.map((item) => {
                  const localized = localizeCreatableFileType(item, language);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setNewFileMenuOpen(false);
                        if (onCreateFileByType) {
                          onCreateFileByType(item.id);
                        } else if (item.id === 'docx') {
                          onCreateWordDoc();
                        } else if (item.id === 'xlsx' && onCreateSheetDoc) {
                          onCreateSheetDoc();
                        } else if (item.id === 'todo' && onCreateTodoDoc) {
                          onCreateTodoDoc();
                        } else if (item.id === 'diary' && onCreateDiaryDoc) {
                          onCreateDiaryDoc();
                        } else if (item.id === 'daily' && onCreateDailyDoc) {
                          onCreateDailyDoc();
                        } else if (item.id === 'launch' && onCreateLaunchDoc) {
                          onCreateLaunchDoc();
                        } else {
                          onCreateDoc();
                        }
                      }}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <FileTypeIcon
                          kind={item.docKind}
                          fileName={item.sampleFileName}
                          className="w-3.5 h-3.5 shrink-0"
                        />
                        <span className="truncate">{localized.label}</span>
                      </span>
                      <span className="text-[10px] font-mono text-ink-muted shrink-0">
                        {item.ext}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Empty Flexible Drag Region for Custom Window Header */}
          <div
            data-tauri-drag-region
            onDoubleClick={handleToggleMaximize}
            className="flex-1 h-full min-w-[20px]"
            aria-hidden="true"
          />
        </div>

        {/* Right: 3 Core Modes (for Markdown) / Format Badge + Native Custom Window Controls */}
        <div className="flex items-center h-full shrink-0">
          {(() => {
            const activeDoc = documents.find((d) => d.id === activeDocId) || documents[0];
            const activeKind = getDocumentKind(activeDoc);
            if (activeKind === 'docx') {
              return (
                <div
                  ref={wordMenuRef}
                  className={`relative shrink-0 ${isNativeDesktop ? 'mr-1.5' : 'mr-2.5'}`}
                >
                  <button
                    type="button"
                    onClick={() => setWordMenuOpen((prev) => !prev)}
                    aria-haspopup="menu"
                    aria-expanded={wordMenuOpen}
                    title={tr(
                      'Word 文档操作（保存 .docx、转 Markdown、打印 PDF）',
                      'Word actions (Save .docx, Convert to Markdown, Print PDF)'
                    )}
                    className={`h-7 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      wordMenuOpen
                        ? 'bg-blue-500/20 text-blue-700 dark:text-blue-300'
                        : 'bg-blue-500/10 text-blue-600 dark:text-blue-400 hover:bg-blue-500/15'
                    }`}
                  >
                    <FileTypeIcon kind="docx" className="w-3.5 h-3.5" />
                    <span>{tr('Word 排版', 'Word Layout')}</span>
                    <ChevronDown className="w-3 h-3 opacity-75" aria-hidden="true" />
                  </button>

                  {wordMenuOpen && activeDoc && (
                    <div
                      role="menu"
                      aria-label={tr('Word 文档操作菜单', 'Word actions')}
                      className="absolute right-0 top-full mt-1.5 min-w-[184px] w-max rounded-xl border border-hairline bg-surface p-1 shadow-xl text-xs text-ink z-50"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setWordMenuOpen(false);
                          onSaveDoc(activeDoc.id);
                        }}
                        className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <span className="flex items-center gap-2">
                          <FileDown className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                          <span>{tr('保存 .docx', 'Save .docx')}</span>
                        </span>
                        <span className="text-[10px] text-ink-muted">Ctrl+S</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setWordMenuOpen(false);
                          onConvertWordToMarkdown(activeDoc);
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <FileText className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                        <span>{tr('转为 Markdown', 'Convert to Markdown')}</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setWordMenuOpen(false);
                          onPrintPdf(activeDoc.id);
                        }}
                        className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <span className="flex items-center gap-2">
                          <Printer className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                          <span>{tr('打印 / 导出 PDF', 'Print / Export PDF')}</span>
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              );
            }
            if (activeKind === 'pdf') {
              return (
                <div
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                    isNativeDesktop ? 'mr-1.5' : 'mr-2.5'
                  }`}
                >
                  <FileTypeIcon kind="pdf" className="w-3.5 h-3.5" />
                  <span>{tr('PDF 只读', 'PDF Read-only')}</span>
                </div>
              );
            }
            if (activeKind === 'image') {
              return (
                <div
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                    isNativeDesktop ? 'mr-1.5' : 'mr-2.5'
                  }`}
                >
                  <FileTypeIcon kind="image" className="w-3.5 h-3.5" />
                  <span>{tr('图片预览', 'Image View')}</span>
                </div>
              );
            }
            if (activeKind === 'sheet') {
              return (
                <div
                  ref={wordMenuRef}
                  className={`relative shrink-0 ${isNativeDesktop ? 'mr-1.5' : 'mr-2.5'}`}
                >
                  <button
                    type="button"
                    onClick={() => setWordMenuOpen((prev) => !prev)}
                    aria-haspopup="menu"
                    aria-expanded={wordMenuOpen}
                    title={tr(
                      '表格操作（保存表格、转为 Markdown 表格）',
                      'Spreadsheet actions (Save, Convert to Markdown table)'
                    )}
                    className={`h-7 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      wordMenuOpen
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                        : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/15'
                    }`}
                  >
                    <FileTypeIcon kind="sheet" className="w-3.5 h-3.5" />
                    <span>{tr('表格编辑', 'Spreadsheet')}</span>
                    <ChevronDown className="w-3 h-3 opacity-75" aria-hidden="true" />
                  </button>

                  {wordMenuOpen && activeDoc && (
                    <div
                      role="menu"
                      aria-label={tr('表格操作菜单', 'Spreadsheet actions')}
                      className="absolute right-0 top-full mt-1.5 min-w-[184px] w-max rounded-xl border border-hairline bg-surface p-1 shadow-xl text-xs text-ink z-50"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setWordMenuOpen(false);
                          onSaveDoc(activeDoc.id);
                        }}
                        className="w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <span className="flex items-center gap-2">
                          <FileDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                          <span>{tr('保存表格', 'Save Workbook')}</span>
                        </span>
                        <span className="text-[10px] text-ink-muted">Ctrl+S</span>
                      </button>

                      {onConvertSheetToMarkdown && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setWordMenuOpen(false);
                            onConvertSheetToMarkdown(activeDoc);
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <FileText className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                          <span>{tr('转为 Markdown 表格', 'Convert to Markdown Table')}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            }
            if (activeKind === 'epub') {
              return (
                <div
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-400 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                    isNativeDesktop ? 'mr-1.5' : 'mr-2.5'
                  }`}
                >
                  <FileTypeIcon kind="epub" className="w-3.5 h-3.5" />
                  <span>{tr('EPUB 阅读', 'EPUB Reader')}</span>
                </div>
              );
            }
            if (activeKind === 'dxf') {
              const dxfActiveMode: 'preview' | 'source' =
                mode === 'source' ? 'source' : 'preview';
              return (
                <div
                  role="tablist"
                  aria-label={tr('DXF 图纸查看模式', 'DXF view mode')}
                  className={`flex items-center gap-0.5 p-0.5 rounded-lg bg-subtle border border-hairline shrink-0 ${
                    isNativeDesktop ? 'mr-1.5' : 'mr-2.5'
                  }`}
                >
                  {(
                    [
                      {
                        id: 'preview',
                        label: tr('2D 图纸', '2D Drawing'),
                        shortcut: 'Ctrl+1',
                        iconName: 'preview',
                      },
                      {
                        id: 'source',
                        label: tr('DXF 源码', 'DXF Source'),
                        shortcut: 'Ctrl+2',
                        iconName: 'source',
                      },
                    ] as ReadonlyArray<{
                      id: 'preview' | 'source';
                      label: string;
                      shortcut: string;
                      iconName: StyleIconName;
                    }>
                  ).map((item) => {
                    const active = dxfActiveMode === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        aria-label={item.label}
                        title={`${item.label} (${item.shortcut})`}
                        onClick={() => onModeChange(item.id)}
                        className={`h-7 px-2 flex items-center gap-1 rounded-md text-[11px] font-medium transition-colors shrink-0 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-accent ${
                          active
                            ? 'bg-surface text-ink shadow-2xs'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        <StyleIcon
                          name={item.iconName}
                          active={active}
                          className="w-3.5 h-3.5 shrink-0"
                        />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              );
            }
            if (activeKind === 'app') {
              const appActiveMode: 'preview' | 'source' =
                mode === 'source' ? 'source' : 'preview';
              return (
                <div
                  role="tablist"
                  aria-label={tr('安装包查看模式', 'App package view mode')}
                  className={`flex items-center gap-0.5 p-0.5 rounded-lg bg-subtle border border-hairline shrink-0 ${
                    isNativeDesktop ? 'mr-1.5' : 'mr-2.5'
                  }`}
                >
                  {(
                    [
                      {
                        id: 'preview',
                        label: tr('概览', 'Overview'),
                        shortcut: 'Ctrl+1',
                        iconName: 'preview',
                      },
                      {
                        id: 'source',
                        label: tr('源码模式', 'Source'),
                        shortcut: 'Ctrl+2',
                        iconName: 'source',
                      },
                    ] as ReadonlyArray<{
                      id: 'preview' | 'source';
                      label: string;
                      shortcut: string;
                      iconName: StyleIconName;
                    }>
                  ).map((item) => {
                    const active = appActiveMode === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        aria-label={item.label}
                        title={`${item.label} (${item.shortcut})`}
                        onClick={() => onModeChange(item.id)}
                        className={`h-7 px-2 flex items-center gap-1 rounded-md text-[11px] font-medium transition-colors shrink-0 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-accent ${
                          active
                            ? 'bg-surface text-ink shadow-2xs'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        <StyleIcon
                          name={item.iconName}
                          active={active}
                          className="w-3.5 h-3.5 shrink-0"
                        />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              );
            }
            if (activeKind === 'todo') {
              return (
                <div
                  role="tablist"
                  aria-label={tr('待办视图模式', 'Todo view mode')}
                  className={`flex items-center gap-0.5 p-0.5 rounded-lg bg-subtle border border-hairline shrink-0 ${
                    isNativeDesktop ? 'mr-1.5' : 'mr-2.5'
                  }`}
                >
                  {(
                    [
                      {
                        id: 'outline',
                        label: tr('大纲', 'Outline'),
                        shortcut: 'Ctrl+1',
                        iconName: 'outline',
                      },
                      {
                        id: 'board',
                        label: tr('看板', 'Board'),
                        shortcut: 'Ctrl+2',
                        iconName: 'split',
                      },
                    ] as ReadonlyArray<{
                      id: 'outline' | 'board';
                      label: string;
                      shortcut: string;
                      iconName: StyleIconName;
                    }>
                  ).map((item) => {
                    const active = todoViewMode === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        aria-label={item.label}
                        title={`${item.label} (${item.shortcut})`}
                        onClick={() => onTodoViewModeChange?.(item.id)}
                        className={`h-7 px-2 flex items-center gap-1 rounded-md text-[11px] font-medium transition-colors shrink-0 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-accent ${
                          active
                            ? 'bg-surface text-ink shadow-2xs'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        <StyleIcon
                          name={item.iconName}
                          active={active}
                          className="w-3.5 h-3.5 shrink-0"
                        />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              );
            }
            if (activeKind === 'diary' || activeKind === 'daily' || activeKind === 'launch') {
              const boardActiveMode: 'preview' | 'source' =
                mode === 'source' ? 'source' : 'preview';
              return (
                <div
                  role="tablist"
                  aria-label={
                    activeKind === 'launch'
                      ? tr('启动台查看模式', 'Launcher view mode')
                      : activeKind === 'daily'
                        ? tr('工作日报查看模式', 'Worklog view mode')
                        : tr('日记查看模式', 'Diary view mode')
                  }
                  className={`flex items-center gap-0.5 p-0.5 rounded-lg bg-subtle border border-hairline shrink-0 ${
                    isNativeDesktop ? 'mr-1.5' : 'mr-2.5'
                  }`}
                >
                  {(
                    [
                      {
                        id: 'preview',
                        label:
                          activeKind === 'launch'
                            ? tr('看板', 'Board')
                            : activeKind === 'daily'
                              ? tr('日报', 'Worklog')
                              : tr('日记', 'Journal'),
                        shortcut: 'Ctrl+1',
                        iconName: 'preview',
                      },
                      {
                        id: 'source',
                        label: tr('源码', 'Source'),
                        shortcut: 'Ctrl+2',
                        iconName: 'source',
                      },
                    ] as ReadonlyArray<{
                      id: 'preview' | 'source';
                      label: string;
                      shortcut: string;
                      iconName: StyleIconName;
                    }>
                  ).map((item) => {
                    const active = boardActiveMode === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        aria-label={item.label}
                        title={`${item.label} (${item.shortcut})`}
                        onClick={() => onModeChange(item.id)}
                        className={`h-7 px-2 flex items-center gap-1 rounded-md text-[11px] font-medium transition-colors shrink-0 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-accent ${
                          active
                            ? 'bg-surface text-ink shadow-2xs'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        <StyleIcon
                          name={item.iconName}
                          active={active}
                          className="w-3.5 h-3.5 shrink-0"
                        />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              );
            }
            return (
              <div
                role="tablist"
                aria-label={tr('编辑模式', 'Editor mode')}
                className={`flex items-center gap-0.5 p-0.5 rounded-lg bg-subtle border border-hairline shrink-0 ${
                  isNativeDesktop ? 'mr-1.5' : 'mr-2.5'
                }`}
              >
                {(
                  [
                    {
                      id: 'preview',
                      label: tr('直接预览', 'Preview'),
                      shortcut: 'Ctrl+1',
                      iconName: 'preview',
                    },
                    {
                      id: 'source',
                      label: tr('源代码', 'Source'),
                      shortcut: 'Ctrl+2',
                      iconName: 'source',
                    },
                    {
                      id: 'split',
                      label: tr('双屏', 'Split'),
                      shortcut: 'Ctrl+3',
                      iconName: 'split',
                    },
                  ] as ReadonlyArray<{
                    id: EditorMode;
                    label: string;
                    shortcut: string;
                    iconName: StyleIconName;
                  }>
                ).map((item) => {
                  const active = mode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-label={item.label}
                      title={`${item.label} (${item.shortcut})`}
                      onClick={() => onModeChange(item.id)}
                      className={`w-7 h-7 flex items-center justify-center rounded-md transition-colors shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent ${
                        active
                          ? 'bg-surface text-ink shadow-2xs'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      <StyleIcon
                        name={item.iconName}
                        active={active}
                        className="w-4 h-4 shrink-0"
                      />
                    </button>
                  );
                })}
              </div>
            );
          })()}

          {(() => {
            const activeDoc = documents.find((d) => d.id === activeDocId) || documents[0];
            return (
              <div className="hidden sm:flex items-center gap-0.5 mr-1">
                {onOpenHistory &&
                  activeDoc &&
                  getDocumentKind(activeDoc) !== 'pdf' &&
                  getDocumentKind(activeDoc) !== 'image' &&
                  getDocumentKind(activeDoc) !== 'app' && (
                  <button
                    type="button"
                    onClick={() => onOpenHistory(activeDoc)}
                    aria-label={tr('本地历史快照', 'Local History')}
                    title={tr('本地历史快照', 'Local History')}
                    className="w-7 h-7 flex items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
                  >
                    <StyleIcon name="history" className="w-4 h-4 shrink-0" />
                  </button>
                )}
                {onToggleSecondarySplit && documents.length > 1 && (
                  <button
                    type="button"
                    onClick={onToggleSecondarySplit}
                    aria-pressed={secondarySplitOpen}
                    aria-label={tr('对照分栏', 'Reference Split')}
                    title={
                      secondarySplitOpen
                        ? tr('关闭双文档对照分栏', 'Close dual-document reference split')
                        : tr(
                            '双文档对照分栏（左看资料 · 右记笔记）',
                            'Dual-document split (view reference alongside notes)'
                          )
                    }
                    className={`w-7 h-7 flex items-center justify-center rounded-md transition-colors cursor-pointer ${
                      secondarySplitOpen
                        ? 'bg-subtle text-accent'
                        : 'text-ink-muted hover:text-ink hover:bg-subtle'
                    }`}
                  >
                    <StyleIcon
                      name="split"
                      active={secondarySplitOpen}
                      className="w-4 h-4 shrink-0"
                    />
                  </button>
                )}
                {onToggleOutline && (
                  <button
                    type="button"
                    onClick={onToggleOutline}
                    aria-pressed={outlineOpen}
                    aria-label={tr('文档大纲', 'Document Outline')}
                    title={tr('切换右侧大纲 (Ctrl+Shift+O)', 'Toggle Outline (Ctrl+Shift+O)')}
                    className={`w-7 h-7 flex items-center justify-center rounded-md transition-colors cursor-pointer ${
                      outlineOpen
                        ? 'bg-subtle text-accent'
                        : 'text-ink-muted hover:text-ink hover:bg-subtle'
                    }`}
                  >
                    <StyleIcon name="outline" active={outlineOpen} className="w-4 h-4 shrink-0" />
                  </button>
                )}
                {onToggleComments && (
                  <button
                    type="button"
                    onClick={onToggleComments}
                    aria-pressed={commentsOpen}
                    aria-label={tr('文档批注', 'Document Comments')}
                    title={
                      openCommentsCount > 0
                        ? tr(
                            `文档批注（${openCommentsCount} 条待处理）`,
                            `Document Comments (${openCommentsCount} open)`
                          )
                        : tr('打开右侧批注面板', 'Toggle Comments Panel')
                    }
                    className={`relative w-7 h-7 flex items-center justify-center rounded-md transition-colors cursor-pointer ${
                      commentsOpen
                        ? 'bg-subtle text-amber-600 dark:text-amber-400'
                        : 'text-ink-muted hover:text-ink hover:bg-subtle'
                    }`}
                  >
                    <MessageSquare
                      active={commentsOpen}
                      className="w-4 h-4 shrink-0"
                      aria-hidden="true"
                    />
                    {openCommentsCount > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-amber-500 text-white text-[9px] font-semibold leading-[14px] text-center tabular-nums">
                        {openCommentsCount > 99 ? '99+' : openCommentsCount}
                      </span>
                    )}
                  </button>
                )}
                {onToggleZenMode && (
                  <button
                    type="button"
                    onClick={onToggleZenMode}
                    aria-pressed={zenMode}
                    aria-label={tr('禅模式', 'Zen Mode')}
                    title={tr('全屏禅模式 (Alt+Z)', 'Zen Mode (Alt+Z)')}
                    className={`w-7 h-7 flex items-center justify-center rounded-md transition-colors cursor-pointer ${
                      zenMode
                        ? 'bg-subtle text-accent'
                        : 'text-ink-muted hover:text-ink hover:bg-subtle'
                    }`}
                  >
                    <StyleIcon name="zen" active={zenMode} className="w-4 h-4 shrink-0" />
                  </button>
                )}
              </div>
            );
          })()}

          {isNativeDesktop && (
            <div className="flex items-center h-full border-l border-hairline/70">
              <button
                type="button"
                onClick={() => void minimizeNativeWindow()}
                aria-label={tr('最小化窗口', 'Minimize window')}
                title={tr('最小化', 'Minimize')}
                className="w-10 h-full flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={handleToggleMaximize}
                aria-label={
                  isMaximized
                    ? tr('还原窗口', 'Restore window')
                    : tr('最大化窗口', 'Maximize window')
                }
                title={isMaximized ? tr('还原', 'Restore') : tr('最大化', 'Maximize')}
                className="w-10 h-full flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
              >
                {isMaximized ? (
                  <Copy className="w-3 h-3" aria-hidden="true" />
                ) : (
                  <Square className="w-3 h-3" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (onRequestCloseWindow) {
                    onRequestCloseWindow();
                  } else {
                    void closeNativeWindow();
                  }
                }}
                aria-label={tr('关闭窗口', 'Close window')}
                title={tr('关闭', 'Close')}
                className="w-10 h-full flex items-center justify-center text-ink-muted hover:bg-red-500 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Isolated Tab Context Menu Host (opens/closes with zero TopHeader re-renders) */}
      <TabContextMenuHost
        ref={tabContextMenuRef}
        documents={documents}
        isNativeDesktop={isNativeDesktop}
        canReopenClosedTab={canReopenClosedTab}
        onTogglePinDoc={onTogglePinDoc}
        onStartRenameTab={startRenameTab}
        onCopyDocPath={onCopyDocPath}
        onSaveDoc={onSaveDoc}
        onRevealDoc={onRevealDoc}
        onExportHtml={onExportHtml}
        onConvertWordToMarkdown={onConvertWordToMarkdown}
        onPrintPdf={onPrintPdf}
        onFormatMarkdown={onFormatMarkdown}
        onCopyRichText={onCopyRichText}
        onCopyWeChatHtml={onCopyWeChatHtml}
        onOpenHistory={onOpenHistory}
        onCloseDoc={onCloseDoc}
        onCloseOtherDocs={onCloseOtherDocs}
        onCloseRightDocs={onCloseRightDocs}
        onReopenClosedTab={onReopenClosedTab}
      />
    </>
  );
});
TopHeader.displayName = 'TopHeader';
