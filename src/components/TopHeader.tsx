import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  Command,
  Copy,
  FileArchive,
  FileCode,
  FileDown,
  FileText,
  Keyboard,
  MessageSquareShare,
  Minus,
  Printer,
  RefreshCw,
  Sparkles,
  Square,
  X,
} from './ThemedIcons';
import { APP_VERSION } from '../constants/version';
import type { EditorMode, MarkdownDocument } from '../types/editor';
import { getDocumentKind } from '../utils/docType';
import { isFormattableMarkdownDoc } from '../utils/markdownFormat';
import {
  CREATABLE_FILE_TYPES,
  type CreatableFileTypeId,
} from '../utils/newFileTemplates';
import { BrandMark } from './BrandMark';
import { DocContextMenu } from './DocContextMenu';
import { FileTypeIcon } from './FileTypeIcon';
import { StyleIcon, type StyleIconName } from './StyleIcon';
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
  onOpenCommandPalette?: (mode: 'files' | 'commands') => void;
  onOpenHistory?: (doc: MarkdownDocument) => void;
  outlineOpen?: boolean;
  onToggleOutline?: () => void;
  secondarySplitOpen?: boolean;
  onToggleSecondarySplit?: () => void;
  zenMode?: boolean;
  onToggleZenMode?: () => void;
  onReorderDocs: (fromId: string, toId: string) => void;
  onRequestCloseWindow?: () => void;
  mode: EditorMode;
  onModeChange: (nextMode: EditorMode) => void;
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
            title: contextDoc.title || '无标题',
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
  secondarySplitOpen = false,
  onToggleSecondarySplit,
  zenMode = false,
  onToggleZenMode,
  onReorderDocs,
  onRequestCloseWindow,
  mode,
  onModeChange,
}) => {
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
              aria-label="MarkLite 主菜单"
              title="MarkLite 菜单（打开文件/文件夹、设置）"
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
                aria-label="MarkLite 主菜单"
                className="absolute left-0 top-full mt-1.5 w-52 max-h-[calc(100vh-3.5rem)] overflow-y-auto rounded-xl border border-hairline bg-surface p-1 shadow-lg text-xs text-ink z-50"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onCreateDoc();
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <FileTypeIcon kind="markdown" className="w-3.5 h-3.5 shrink-0" />
                    <span>新建 Markdown</span>
                  </span>
                  <span className="text-[10px] text-ink-muted">Ctrl+N</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onCreateWordDoc();
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <FileTypeIcon kind="docx" className="w-3.5 h-3.5 shrink-0" />
                    <span>新建 Word (.docx)</span>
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
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <FileTypeIcon kind="sheet" className="w-3.5 h-3.5 shrink-0" />
                      <span>新建表格 (.xlsx)</span>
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
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <FileTypeIcon kind="todo" className="w-3.5 h-3.5 shrink-0" />
                      <span>新建待办卡片 (.todo)</span>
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
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <StyleIcon name="folder-open" className="w-3.5 h-3.5 shrink-0" />
                    <span>打开文件...</span>
                  </span>
                  <span className="text-[10px] text-ink-muted">Ctrl+O</span>
                </button>

                {supportsFolderPicker && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setLogoMenuOpen(false);
                      onPickWorkspaceFolder();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                  >
                    <StyleIcon name="folder" className="w-3.5 h-3.5 shrink-0" />
                    <span>打开文件夹...</span>
                  </button>
                )}

                <div className="my-1 h-px bg-hairline" aria-hidden="true" />

                {(() => {
                  const activeDoc = documents.find((d) => d.id === activeDocId) || documents[0];
                  if (!activeDoc) return null;
                  return (
                    <>
                      {onFormatMarkdown && isFormattableMarkdownDoc(activeDoc) && (
                        <button
                          type="button"
                          role="menuitem"
                          disabled={Boolean(activeDoc.readOnly)}
                          onClick={() => {
                            setLogoMenuOpen(false);
                            onFormatMarkdown(activeDoc);
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors ${
                            activeDoc.readOnly
                              ? 'text-ink-muted/50 cursor-not-allowed'
                              : 'hover:bg-subtle cursor-pointer'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
                            <span>整理 Markdown 格式</span>
                          </span>
                          <span className="text-[10px] text-ink-muted">Shift+Alt+F</span>
                        </button>
                      )}

                      {getDocumentKind(activeDoc) !== 'pdf' &&
                        getDocumentKind(activeDoc) !== 'image' &&
                        getDocumentKind(activeDoc) !== 'sheet' &&
                        getDocumentKind(activeDoc) !== 'epub' &&
                        getDocumentKind(activeDoc) !== 'app' &&
                        getDocumentKind(activeDoc) !== 'todo' && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setLogoMenuOpen(false);
                              onExportDocx(activeDoc);
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                          >
                            <FileTypeIcon kind="docx" className="w-3.5 h-3.5 shrink-0" />
                            <span>导出 Word (.docx)</span>
                          </button>
                        )}

                      {onExportEpub &&
                        (getDocumentKind(activeDoc) === 'markdown' ||
                          getDocumentKind(activeDoc) === 'docx') && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setLogoMenuOpen(false);
                              onExportEpub(activeDoc);
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                          >
                            <BookOpen className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                            <span>导出 EPUB 电子书 (.epub)</span>
                          </button>
                        )}

                      {onExportMarkdownTablesToXlsx &&
                        getDocumentKind(activeDoc) === 'markdown' &&
                        /\|.+\|/.test(activeDoc.content) && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setLogoMenuOpen(false);
                              onExportMarkdownTablesToXlsx(activeDoc);
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                          >
                            <FileTypeIcon kind="sheet" className="w-3.5 h-3.5 shrink-0" />
                            <span>提取表格为 .xlsx</span>
                          </button>
                        )}

                      {onExportZipBundle &&
                        getDocumentKind(activeDoc) === 'markdown' && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setLogoMenuOpen(false);
                              onExportZipBundle(activeDoc);
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                          >
                            <FileArchive className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
                            <span>打包导出 .zip（含图片）</span>
                          </button>
                        )}

                      {getDocumentKind(activeDoc) === 'markdown' && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setLogoMenuOpen(false);
                            onExportHtml(activeDoc);
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                        >
                          <FileCode className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                          <span>导出独立 HTML</span>
                        </button>
                      )}

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setLogoMenuOpen(false);
                          onPrintPdf(activeDoc.id);
                        }}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <Printer className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                          <span>打印 / 导出 PDF</span>
                        </span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setLogoMenuOpen(false);
                          onCopyRichText(activeDoc);
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                        <span>复制为富文本格式</span>
                      </button>

                      {onCopyWeChatHtml &&
                        getDocumentKind(activeDoc) !== 'pdf' &&
                        getDocumentKind(activeDoc) !== 'image' && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setLogoMenuOpen(false);
                            onCopyWeChatHtml(activeDoc);
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                        >
                          <MessageSquareShare
                            className="w-3.5 h-3.5 text-ink-muted"
                            aria-hidden="true"
                          />
                          <span>复制为公众号排版</span>
                        </button>
                      )}

                      {onOpenHistory &&
                        getDocumentKind(activeDoc) !== 'pdf' &&
                        getDocumentKind(activeDoc) !== 'image' && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setLogoMenuOpen(false);
                            onOpenHistory(activeDoc);
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                        >
                          <StyleIcon name="history" className="w-3.5 h-3.5 shrink-0" />
                          <span>本地历史快照</span>
                        </button>
                      )}

                      <div className="my-1 h-px bg-hairline" aria-hidden="true" />
                    </>
                  );
                })()}

                {onOpenCommandPalette && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setLogoMenuOpen(false);
                      onOpenCommandPalette('commands');
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Command className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                      <span>命令面板 / 找文件</span>
                    </span>
                    <span className="text-[10px] text-ink-muted">Ctrl+P</span>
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
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <StyleIcon name="zen" active={zenMode} className="w-3.5 h-3.5 shrink-0" />
                      <span>{zenMode ? '退出禅模式' : '全屏禅模式'}</span>
                    </span>
                    <span className="text-[10px] text-ink-muted">Alt+Z</span>
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onOpenSettings();
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <StyleIcon name="settings" className="w-3.5 h-3.5 shrink-0" />
                    <span>设置</span>
                  </span>
                  <span className="text-[10px] text-ink-muted">Ctrl+,</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onOpenShortcuts();
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Keyboard className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                    <span>快捷键速查</span>
                  </span>
                  <span className="text-[10px] text-ink-muted">Ctrl+/</span>
                </button>

                <div className="my-1 h-px bg-hairline" aria-hidden="true" />

                <div className="px-2.5 py-1 text-[11px] text-ink-muted">
                  Version {APP_VERSION}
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
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                    <span>检查更新</span>
                  </span>
                  {hasUpdateAvailable && (
                    <span className="px-1.5 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-medium">
                      新版本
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
            aria-label="展开或收起侧边栏"
            title="侧边栏 (Ctrl+\)"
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
            aria-label="跨文稿全局搜索"
            title="全局搜索 (Ctrl+Shift+F)"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle/80 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
          >
            <StyleIcon name="search" className="w-4 h-4 shrink-0" />
          </button>

          <div className="w-px h-4 bg-hairline mx-1" aria-hidden="true" />
        </div>

        {/* Left-Center: Multi-Document Tabs + Draggable Window Region */}
        <div className="flex-1 min-w-0 h-full flex items-center gap-1">
          <div
            ref={tabListRef}
            role="tablist"
            aria-label="已打开文档标签页"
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
              const displayTitle = doc.title || '无标题';

              return (
                <div
                  key={doc.id}
                  role="tab"
                  aria-selected={isActive}
                  data-tab-context-target="1"
                  draggable={!isEditing}
                  onDragStart={(e) => {
                    setDraggedTabId(doc.id);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', doc.id);
                  }}
                  onDragOver={(e) => {
                    if (!draggedTabId || draggedTabId === doc.id) return;
                    e.preventDefault();
                    setDragOverTabId(doc.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverTabId === doc.id) setDragOverTabId(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const fromId = draggedTabId || e.dataTransfer.getData('text/plain');
                    setDraggedTabId(null);
                    setDragOverTabId(null);
                    if (fromId && fromId !== doc.id) {
                      onReorderDocs(fromId, doc.id);
                    }
                  }}
                  onDragEnd={() => {
                    setDraggedTabId(null);
                    setDragOverTabId(null);
                  }}
                  title={
                    doc.filePath
                      ? `${displayTitle} (${doc.filePath})\n可拖动排序 · 右键更多操作`
                      : `${displayTitle}（可拖动排序 · 双击重命名）`
                  }
                  onClick={() => {
                    if (!isActive) onSelectDoc(doc.id);
                  }}
                  onDoubleClick={() => startRenameTab(doc)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const menuWidth = 200;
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
                    <span className="truncate min-w-0">{displayTitle}</span>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseDoc(doc.id);
                    }}
                    aria-label={`关闭标签 ${displayTitle}`}
                    title="关闭标签 (Ctrl+W)"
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
              aria-label="新建文件（选择文件类型）"
              title="新建文件（选择文件类型）"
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
                aria-label="选择新建文件类型"
                className="absolute left-0 top-full mt-1.5 w-52 rounded-xl border border-hairline bg-surface p-1 shadow-lg text-xs text-ink z-50"
              >
                <div className="px-2.5 py-1 text-[10px] font-medium text-ink-muted">
                  选择新建文件类型
                </div>
                {CREATABLE_FILE_TYPES.map((item) => (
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
                      } else {
                        onCreateDoc();
                      }
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <FileTypeIcon
                        kind={item.docKind}
                        fileName={item.sampleFileName}
                        className="w-3.5 h-3.5 shrink-0"
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="text-[10px] font-mono text-ink-muted shrink-0">
                      {item.ext}
                    </span>
                  </button>
                ))}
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
                    title="Word 文档操作（保存 .docx、转 Markdown、打印 PDF）"
                    className={`h-7 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                      wordMenuOpen
                        ? 'bg-blue-500/20 text-blue-700 dark:text-blue-300'
                        : 'bg-blue-500/10 text-blue-600 dark:text-blue-400 hover:bg-blue-500/15'
                    }`}
                  >
                    <FileTypeIcon kind="docx" className="w-3.5 h-3.5" />
                    <span>Word 排版</span>
                    <ChevronDown className="w-3 h-3 opacity-75" aria-hidden="true" />
                  </button>

                  {wordMenuOpen && activeDoc && (
                    <div
                      role="menu"
                      aria-label="Word 文档操作菜单"
                      className="absolute right-0 top-full mt-1.5 w-44 rounded-xl border border-hairline bg-surface p-1 shadow-xl text-xs text-ink z-50"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setWordMenuOpen(false);
                          onSaveDoc(activeDoc.id);
                        }}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <FileDown className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                          <span>保存 .docx</span>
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
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                        <span>转为 Markdown</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setWordMenuOpen(false);
                          onPrintPdf(activeDoc.id);
                        }}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <Printer className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                          <span>打印 / 导出 PDF</span>
                        </span>
                        <span className="text-[10px] text-ink-muted">Ctrl+P</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            }
            if (activeKind === 'pdf') {
              return (
                <div
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-medium shrink-0 ${
                    isNativeDesktop ? 'mr-1.5' : 'mr-2.5'
                  }`}
                >
                  <FileTypeIcon kind="pdf" className="w-3.5 h-3.5" />
                  <span>PDF 只读</span>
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
                  <span>图片预览</span>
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
                    title="表格操作（保存表格、转为 Markdown 表格）"
                    className={`h-7 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      wordMenuOpen
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                        : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/15'
                    }`}
                  >
                    <FileTypeIcon kind="sheet" className="w-3.5 h-3.5" />
                    <span>表格编辑</span>
                    <ChevronDown className="w-3 h-3 opacity-75" aria-hidden="true" />
                  </button>

                  {wordMenuOpen && activeDoc && (
                    <div
                      role="menu"
                      aria-label="表格操作菜单"
                      className="absolute right-0 top-full mt-1.5 w-44 rounded-xl border border-hairline bg-surface p-1 shadow-xl text-xs text-ink z-50"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setWordMenuOpen(false);
                          onSaveDoc(activeDoc.id);
                        }}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <FileDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                          <span>保存表格</span>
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
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                          <span>转为 Markdown 表格</span>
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
                  <span>EPUB 阅读</span>
                </div>
              );
            }
            if (activeKind === 'dxf') {
              const dxfActiveMode: 'preview' | 'source' =
                mode === 'source' ? 'source' : 'preview';
              return (
                <div
                  role="tablist"
                  aria-label="DXF 图纸查看模式"
                  className={`flex items-center gap-0.5 p-0.5 rounded-lg bg-subtle border border-hairline shrink-0 ${
                    isNativeDesktop ? 'mr-1.5' : 'mr-2.5'
                  }`}
                >
                  {(
                    [
                      { id: 'preview', label: '2D 图纸', shortcut: 'Ctrl+1', iconName: 'preview' },
                      { id: 'source', label: 'DXF 源码', shortcut: 'Ctrl+2', iconName: 'source' },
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
                  aria-label="安装包查看模式"
                  className={`flex items-center gap-0.5 p-0.5 rounded-lg bg-subtle border border-hairline shrink-0 ${
                    isNativeDesktop ? 'mr-1.5' : 'mr-2.5'
                  }`}
                >
                  {(
                    [
                      { id: 'preview', label: '概览', shortcut: 'Ctrl+1', iconName: 'preview' },
                      { id: 'source', label: '源码模式', shortcut: 'Ctrl+2', iconName: 'source' },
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
                  aria-label="待办卡片视图模式"
                  className={`flex items-center gap-0.5 p-0.5 rounded-lg bg-subtle border border-hairline shrink-0 ${
                    isNativeDesktop ? 'mr-1.5' : 'mr-2.5'
                  }`}
                >
                  {(
                    [
                      { id: 'preview', label: '卡片', shortcut: 'Ctrl+1', iconName: 'preview' },
                      { id: 'source', label: 'JSON', shortcut: 'Ctrl+2', iconName: 'source' },
                      { id: 'split', label: '双屏', shortcut: 'Ctrl+3', iconName: 'split' },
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
                aria-label="编辑模式"
                className={`flex items-center gap-0.5 p-0.5 rounded-lg bg-subtle border border-hairline shrink-0 ${
                  isNativeDesktop ? 'mr-1.5' : 'mr-2.5'
                }`}
              >
                {(
                  [
                    { id: 'preview', label: '直接预览', shortcut: 'Ctrl+1', iconName: 'preview' },
                    { id: 'source', label: '源代码', shortcut: 'Ctrl+2', iconName: 'source' },
                    { id: 'split', label: '双屏', shortcut: 'Ctrl+3', iconName: 'split' },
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
                    aria-label="本地历史快照"
                    title="本地历史快照"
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
                    aria-label="对照分栏"
                    title={
                      secondarySplitOpen
                        ? '关闭双文档对照分栏'
                        : '双文档对照分栏（左看资料 · 右记笔记）'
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
                    aria-label="文档大纲"
                    title="切换右侧大纲 (Ctrl+Shift+O)"
                    className={`w-7 h-7 flex items-center justify-center rounded-md transition-colors cursor-pointer ${
                      outlineOpen
                        ? 'bg-subtle text-accent'
                        : 'text-ink-muted hover:text-ink hover:bg-subtle'
                    }`}
                  >
                    <StyleIcon name="outline" active={outlineOpen} className="w-4 h-4 shrink-0" />
                  </button>
                )}
                {onToggleZenMode && (
                  <button
                    type="button"
                    onClick={onToggleZenMode}
                    aria-pressed={zenMode}
                    aria-label="禅模式"
                    title="全屏禅模式 (Alt+Z)"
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
                aria-label="最小化窗口"
                title="最小化"
                className="w-10 h-full flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={handleToggleMaximize}
                aria-label={isMaximized ? '还原窗口' : '最大化窗口'}
                title={isMaximized ? '还原' : '最大化'}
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
                aria-label="关闭窗口"
                title="关闭"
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
