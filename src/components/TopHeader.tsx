import React, { useEffect, useRef, useState } from 'react';
import {
  Code2,
  Columns2,
  Copy,
  Eye,
  FileCode,
  FileText,
  FolderOpen,
  Minus,
  Pencil,
  Plus,
  Printer,
  Save,
  Square,
  X,
} from 'lucide-react';
import type { EditorMode, MarkdownDocument } from '../types/editor';
import {
  closeNativeWindow,
  isTauriNativeClient,
  minimizeNativeWindow,
  subscribeNativeWindowMaximized,
  toggleMaximizeNativeWindow,
} from '../utils/localFileBridge';

interface TopHeaderProps {
  documents: MarkdownDocument[];
  activeDocId: string;
  onSelectDoc: (id: string) => void;
  onCreateDoc: () => void;
  onCloseDoc: (id: string) => void;
  onCloseOtherDocs: (keepId: string) => void;
  onRenameDoc: (id: string, nextTitle: string) => void;
  onSaveDoc: (id: string) => void;
  onCopyDocPath: (doc: MarkdownDocument) => void;
  onRevealDoc: (filePath: string) => void;
  onExportHtml: (doc: MarkdownDocument) => void;
  onPrintPdf: (docId: string) => void;
  onCopyRichText: (doc: MarkdownDocument) => void;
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

export const TopHeader: React.FC<TopHeaderProps> = ({
  documents,
  activeDocId,
  onSelectDoc,
  onCreateDoc,
  onCloseDoc,
  onCloseOtherDocs,
  onRenameDoc,
  onSaveDoc,
  onCopyDocPath,
  onRevealDoc,
  onExportHtml,
  onPrintPdf,
  onCopyRichText,
  onReorderDocs,
  onRequestCloseWindow,
  mode,
  onModeChange,
}) => {
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [isMaximized, setIsMaximized] = useState(false);
  const [contextMenu, setContextMenu] = useState<TabContextMenuState | null>(null);
  const [draggedTabId, setDraggedTabId] = useState<string | null>(null);
  const [dragOverTabId, setDragOverTabId] = useState<string | null>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const tabListRef = useRef<HTMLDivElement>(null);
  const isNativeDesktop = isTauriNativeClient();

  useEffect(() => {
    if (!isNativeDesktop) return;
    return subscribeNativeWindowMaximized(setIsMaximized);
  }, [isNativeDesktop]);

  useEffect(() => {
    if (editingTabId) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [editingTabId]);

  useEffect(() => {
    if (!contextMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [contextMenu]);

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

  const contextDoc = contextMenu
    ? documents.find((d) => d.id === contextMenu.docId) || null
    : null;

  return (
    <>
      <header
        onContextMenu={(e) => e.preventDefault()}
        className="no-print h-11 pl-2.5 pr-0 border-b border-hairline bg-canvas flex items-center justify-between gap-2 select-none shrink-0"
      >
        {/* Left: Multi-Document Tabs + Draggable Window Region */}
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
                    setContextMenu({
                      docId: doc.id,
                      x: clampedX,
                      y: clampedY,
                    });
                  }}
                  onMouseDown={(e) => {
                    if (e.button === 1) {
                      e.preventDefault();
                      onCloseDoc(doc.id);
                    }
                  }}
                  className={`group flex items-center gap-1.5 h-8 pl-2.5 pr-1.5 rounded-lg border text-xs max-w-[190px] shrink-0 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-surface border-hairline text-ink font-medium'
                      : 'bg-transparent border-transparent text-ink-muted hover:text-ink hover:bg-subtle/70'
                  } ${isDragTarget ? 'ring-1 ring-accent' : ''}`}
                >
                  <FileText
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isActive ? 'text-accent' : 'text-ink-muted/70'
                    }`}
                    aria-hidden="true"
                  />

                  {isEditing ? (
                    <input
                      ref={renameInputRef}
                      type="text"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      onBlur={() => commitRename(doc.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitRename(doc.id);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setEditingTabId(null);
                        }
                      }}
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

          <button
            type="button"
            onClick={onCreateDoc}
            aria-label="新建标签页"
            title="新建文件 (Ctrl+N)"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-ink-muted hover:text-ink hover:bg-subtle transition-colors shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          {/* Empty Flexible Drag Region for Custom Window Header */}
          <div
            data-tauri-drag-region
            onDoubleClick={handleToggleMaximize}
            className="flex-1 h-full min-w-[20px]"
            aria-hidden="true"
          />
        </div>

        {/* Right: 3 Core Modes + Native Custom Window Controls */}
        <div className="flex items-center h-full shrink-0">
          <div
            role="tablist"
            aria-label="编辑模式"
            className={`flex items-center gap-0.5 p-0.5 rounded-lg bg-subtle border border-hairline shrink-0 ${
              isNativeDesktop ? 'mr-1.5' : 'mr-2.5'
            }`}
          >
            {(
              [
                { id: 'preview', label: '直接预览', shortcut: 'Ctrl+1', Icon: Eye },
                { id: 'source', label: '源代码', shortcut: 'Ctrl+2', Icon: Code2 },
                { id: 'split', label: '双屏', shortcut: 'Ctrl+3', Icon: Columns2 },
              ] as const
            ).map((item) => {
              const active = mode === item.id;
              const Icon = item.Icon;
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
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              );
            })}
          </div>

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

      {/* Custom Tab Context Menu */}
      {contextMenu && contextDoc && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="标签页操作菜单"
          onContextMenu={(e) => e.preventDefault()}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-50 w-48 rounded-xl border border-hairline bg-surface p-1 shadow-lg text-xs text-ink select-none"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setContextMenu(null);
              startRenameTab(contextDoc);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <span>重命名</span>
          </button>

          <button
            type="button"
            role="menuitem"
            disabled={!contextDoc.filePath}
            onClick={() => {
              setContextMenu(null);
              onCopyDocPath(contextDoc);
            }}
            className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors ${
              contextDoc.filePath
                ? 'hover:bg-subtle cursor-pointer'
                : 'text-ink-muted/50 cursor-not-allowed'
            }`}
          >
            <Copy className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <span>{contextDoc.filePath ? '复制路径' : '复制路径（未保存）'}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setContextMenu(null);
              onSaveDoc(contextDoc.id);
            }}
            className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Save className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
              <span>保存</span>
            </span>
            <span className="text-[10px] text-ink-muted">Ctrl+S</span>
          </button>

          {isNativeDesktop && contextDoc.filePath && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setContextMenu(null);
                onRevealDoc(contextDoc.filePath!);
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
              <span>打开所在文件夹</span>
            </button>
          )}

          <div className="my-1 h-px bg-hairline" aria-hidden="true" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setContextMenu(null);
              onExportHtml(contextDoc);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
          >
            <FileCode className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <span>导出独立 HTML</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setContextMenu(null);
              onPrintPdf(contextDoc.id);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <span>打印 / 导出 PDF</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setContextMenu(null);
              onCopyRichText(contextDoc);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <span>复制为富文本格式</span>
          </button>

          <div className="my-1 h-px bg-hairline" aria-hidden="true" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setContextMenu(null);
              onCloseDoc(contextDoc.id);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <span>关闭标签</span>
          </button>

          {documents.length > 1 && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setContextMenu(null);
                onCloseOtherDocs(contextDoc.id);
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
            >
              <span className="w-3.5 h-3.5" aria-hidden="true" />
              <span>关闭其他标签</span>
            </button>
          )}
        </div>
      )}
    </>
  );
};
