import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FileCode,
  FileText,
  Folder,
  FolderOpen,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import type {
  HeadingItem,
  MarkdownDocument,
  RecentFileEntry,
} from '../types/editor';
import {
  hasBrowserDirectoryPicker,
  type WorkspaceTreeEntry,
} from '../utils/localFileBridge';

interface SidebarProps {
  open: boolean;
  onClose: () => void;
  documents: MarkdownDocument[];
  activeDocId: string;
  onSelectDoc: (id: string) => void;
  onCreateDoc: () => void;
  onDeleteDoc: (id: string) => void;
  headings: HeadingItem[];
  onJumpToHeading: (heading: HeadingItem) => void;
  onOpenLocalFile: () => void;
  onExportHtml: () => void;
  onPrintPdf: () => void;
  onCopyRichText: () => void;
  recentFiles: RecentFileEntry[];
  onOpenRecentFile: (entry: RecentFileEntry) => void;
  onClearRecentFiles: () => void;
  workspaceFolderName: string | null;
  workspaceEntries: WorkspaceTreeEntry[];
  onPickWorkspaceFolder: () => void;
  onOpenWorkspaceEntry: (entry: WorkspaceTreeEntry) => void;
}

const HEADING_INDENT_CLASSES = ['pl-2.5', 'pl-5', 'pl-8', 'pl-10'] as const;

const WorkspaceTreeList: React.FC<{
  entries: WorkspaceTreeEntry[];
  depth?: number;
  onOpenEntry: (entry: WorkspaceTreeEntry) => void;
}> = ({ entries, depth = 0, onOpenEntry }) => {
  const [collapsedDirs, setCollapsedDirs] = useState<Record<string, boolean>>({});

  return (
    <ul className="space-y-0.5">
      {entries.map((entry) => {
        const padLeft = `${Math.min(depth, 4) * 12 + 8}px`;
        if (entry.isDir) {
          const isCollapsed = Boolean(collapsedDirs[entry.relativePath]);
          return (
            <li key={entry.relativePath}>
              <button
                type="button"
                onClick={() =>
                  setCollapsedDirs((prev) => ({
                    ...prev,
                    [entry.relativePath]: !prev[entry.relativePath],
                  }))
                }
                style={{ paddingLeft: padLeft }}
                className="w-full pr-2 py-1 rounded-md text-left text-xs text-ink-secondary hover:bg-hover/70 flex items-center gap-1.5 cursor-pointer"
              >
                {isCollapsed ? (
                  <ChevronRight className="w-3 h-3 shrink-0 text-ink-muted" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3 h-3 shrink-0 text-ink-muted" aria-hidden="true" />
                )}
                <Folder className="w-3 h-3 shrink-0 text-ink-muted" aria-hidden="true" />
                <span className="truncate">{entry.name}</span>
              </button>
              {!isCollapsed && entry.children && (
                <WorkspaceTreeList
                  entries={entry.children}
                  depth={depth + 1}
                  onOpenEntry={onOpenEntry}
                />
              )}
            </li>
          );
        }

        return (
          <li key={entry.relativePath}>
            <button
              type="button"
              onClick={() => onOpenEntry(entry)}
              title={entry.relativePath}
              style={{ paddingLeft: padLeft }}
              className="w-full pr-2 py-1 rounded-md text-left text-xs text-ink-secondary hover:text-ink hover:bg-hover/70 flex items-center gap-1.5 cursor-pointer"
            >
              <FileText className="w-3 h-3 shrink-0 text-ink-muted/80" aria-hidden="true" />
              <span className="truncate">{entry.name}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
};

export const Sidebar: React.FC<SidebarProps> = ({
  open,
  onClose,
  documents,
  activeDocId,
  onSelectDoc,
  onCreateDoc,
  onDeleteDoc,
  headings,
  onJumpToHeading,
  onOpenLocalFile,
  onExportHtml,
  onPrintPdf,
  onCopyRichText,
  recentFiles,
  onOpenRecentFile,
  onClearRecentFiles,
  workspaceFolderName,
  workspaceEntries,
  onPickWorkspaceFolder,
  onOpenWorkspaceEntry,
}) => {
  const [activeTab, setActiveTab] = useState<'docs' | 'outline'>('docs');
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [recentOpen, setRecentOpen] = useState(true);
  const [workspaceOpen, setWorkspaceOpen] = useState(true);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const supportsFolderPicker = hasBrowserDirectoryPicker();

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        exportMenuRef.current &&
        !exportMenuRef.current.contains(e.target as Node)
      ) {
        setExportMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExportMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [exportMenuOpen]);

  if (!open) return null;

  return (
    <aside
      aria-label="文稿与大纲侧栏"
      className="no-print w-60 border-r border-hairline bg-surface flex flex-col shrink-0 h-full select-none z-20 fixed md:static inset-y-0 left-12 md:left-0"
    >
      {/* Minimalist Drawer Header */}
      <div className="h-11 px-3.5 border-b border-hairline flex items-center justify-between">
        <div role="tablist" aria-label="侧栏切换" className="flex items-center gap-3 text-xs">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'docs'}
            onClick={() => setActiveTab('docs')}
            className={`py-1 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'docs'
                ? 'text-ink font-semibold'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            文稿
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'outline'}
            onClick={() => setActiveTab('outline')}
            className={`py-1 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'outline'
                ? 'text-ink font-semibold'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            大纲
          </button>
        </div>

        <div className="flex items-center gap-1">
          {activeTab === 'docs' && supportsFolderPicker && (
            <button
              type="button"
              onClick={onPickWorkspaceFolder}
              aria-label="打开文件夹"
              title="打开文件夹目录树"
              className="p-1.5 rounded-md text-ink-secondary hover:text-ink hover:bg-hover transition-colors cursor-pointer"
            >
              <Folder className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          {activeTab === 'docs' && (
            <button
              type="button"
              onClick={onCreateDoc}
              aria-label="新建文稿"
              title="新建文稿 (Ctrl+N)"
              className="p-1.5 rounded-md text-ink-secondary hover:text-ink hover:bg-hover transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭侧栏"
            className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer md:hidden"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Body List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-3">
        {activeTab === 'docs' ? (
          <>
            <div className="space-y-0.5">
              {documents.map((doc) => {
                const isActive = doc.id === activeDocId;
                return (
                  <div
                    key={doc.id}
                    title={doc.filePath || doc.title || '无标题'}
                    className={`group flex items-center justify-between gap-1 rounded-md px-2.5 py-1.5 transition-colors ${
                      isActive
                        ? 'bg-subtle text-ink'
                        : 'text-ink-secondary hover:bg-hover/70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectDoc(doc.id)}
                      className="flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-accent rounded"
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-xs truncate ${
                            isActive ? 'font-semibold text-ink' : 'font-normal'
                          }`}
                        >
                          {doc.title || '无标题'}
                        </span>
                        {doc.isDirty && (
                          <span
                            aria-label="未保存"
                            className="w-1.5 h-1.5 rounded-full bg-accent shrink-0"
                          />
                        )}
                      </div>
                      {doc.filePath && (
                        <div className="text-[10px] text-ink-muted truncate mt-0.5">
                          {doc.filePath}
                        </div>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteDoc(doc.id)}
                      aria-label={`关闭文稿 ${doc.title || '无标题'}`}
                      className="opacity-60 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 p-1 rounded text-ink-muted hover:text-ink transition-opacity cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Optional Workspace Directory Tree */}
            {workspaceFolderName && (
              <div className="pt-2 border-t border-hairline/70 space-y-1">
                <div className="flex items-center justify-between px-1.5 text-[11px] text-ink-muted">
                  <button
                    type="button"
                    onClick={() => setWorkspaceOpen((p) => !p)}
                    className="inline-flex items-center gap-1 hover:text-ink cursor-pointer truncate"
                  >
                    {workspaceOpen ? (
                      <ChevronDown className="w-3 h-3 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                    )}
                    <span className="font-medium truncate">{workspaceFolderName}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onPickWorkspaceFolder}
                    className="text-[10px] hover:text-ink cursor-pointer shrink-0"
                  >
                    切换
                  </button>
                </div>
                {workspaceOpen &&
                  (workspaceEntries.length === 0 ? (
                    <p className="px-3 py-2 text-[11px] text-ink-muted">
                      未发现 .md 文档
                    </p>
                  ) : (
                    <WorkspaceTreeList
                      entries={workspaceEntries}
                      onOpenEntry={onOpenWorkspaceEntry}
                    />
                  ))}
              </div>
            )}

            {/* Recent Local Files */}
            {recentFiles.length > 0 && (
              <div className="pt-2 border-t border-hairline/70 space-y-1">
                <div className="flex items-center justify-between px-1.5 text-[11px] text-ink-muted">
                  <button
                    type="button"
                    onClick={() => setRecentOpen((p) => !p)}
                    className="inline-flex items-center gap-1 hover:text-ink cursor-pointer"
                  >
                    <Clock className="w-3 h-3" aria-hidden="true" />
                    <span className="font-medium">最近打开</span>
                  </button>
                  <button
                    type="button"
                    onClick={onClearRecentFiles}
                    className="text-[10px] hover:text-ink cursor-pointer"
                  >
                    清空
                  </button>
                </div>
                {recentOpen && (
                  <ul className="space-y-0.5">
                    {recentFiles.map((entry) => (
                      <li key={entry.filePath}>
                        <button
                          type="button"
                          onClick={() => onOpenRecentFile(entry)}
                          title={entry.filePath}
                          className="w-full px-2.5 py-1 rounded-md text-left hover:bg-hover/70 transition-colors cursor-pointer"
                        >
                          <div className="text-xs text-ink-secondary truncate">
                            {entry.title}
                          </div>
                          <div className="text-[10px] text-ink-muted truncate">
                            {entry.filePath}
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </>
        ) : headings.length === 0 ? (
          <p className="px-3 py-8 text-xs text-ink-muted text-center">
            暂无章节标题
          </p>
        ) : (
          <ul className="space-y-0.5">
            {headings.map((h) => {
              const indentCls = HEADING_INDENT_CLASSES[Math.min(h.level - 1, 3)];
              return (
                <li key={`${h.id}-${h.line}`}>
                  <button
                    type="button"
                    onClick={() => onJumpToHeading(h)}
                    className={`w-full pr-2.5 py-1.5 ${indentCls} rounded-md text-left text-xs truncate hover:bg-hover transition-colors cursor-pointer ${
                      h.level === 1
                        ? 'font-semibold text-ink'
                        : 'font-normal text-ink-secondary'
                    }`}
                  >
                    {h.text}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Quiet Drawer Footer: Open local .md, New doc & Export popover */}
      <div className="p-2 border-t border-hairline flex items-center justify-between gap-1 text-xs relative">
        <button
          type="button"
          onClick={onOpenLocalFile}
          title="打开本地文件 (Ctrl+O)"
          className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-md text-ink-secondary hover:text-ink hover:bg-hover transition-colors whitespace-nowrap cursor-pointer"
        >
          <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
          <span>打开</span>
        </button>
        <button
          type="button"
          onClick={onCreateDoc}
          title="新建文稿 (Ctrl+N)"
          className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-md text-ink-secondary hover:text-ink hover:bg-hover transition-colors whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>新建</span>
        </button>

        <div ref={exportMenuRef} className="relative flex-1">
          <button
            type="button"
            onClick={() => setExportMenuOpen((prev) => !prev)}
            aria-haspopup="menu"
            aria-expanded={exportMenuOpen}
            className={`w-full inline-flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              exportMenuOpen
                ? 'bg-hover text-ink'
                : 'text-ink-secondary hover:text-ink hover:bg-hover'
            }`}
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>导出</span>
          </button>

          {exportMenuOpen && (
            <div
              role="menu"
              aria-label="导出当前文稿"
              className="absolute bottom-full right-0 mb-1.5 w-48 rounded-xl border border-hairline bg-surface p-1 shadow-lg text-xs text-ink z-40"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportHtml();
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
                  setExportMenuOpen(false);
                  onPrintPdf();
                }}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Printer className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                  <span>打印 / 导出 PDF</span>
                </span>
                <span className="text-[10px] text-ink-muted">Ctrl+P</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setExportMenuOpen(false);
                  onCopyRichText();
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                <span>复制为富文本格式</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
