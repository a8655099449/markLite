import React, { useEffect, useRef, useState } from 'react';
import {
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  PinOff,
  Plus,
  Trash2,
} from 'lucide-react';
import type { MarkdownDocument, RecentFileEntry } from '../types/editor';
import {
  hasBrowserDirectoryPicker,
  isTauriNativeClient,
  type WorkspaceTreeEntry,
} from '../utils/localFileBridge';
import { DocContextMenu } from './DocContextMenu';

export interface WorkspaceFolderState {
  id: string;
  folderName: string;
  rootPath?: string;
  rootDirHandle?: unknown;
  entries: WorkspaceTreeEntry[];
}

interface SidebarProps {
  open: boolean;
  width: number;
  documents: MarkdownDocument[];
  activeDocId: string;
  activeDocFilePath?: string;
  onSelectDoc: (id: string) => void;
  onCloseDoc: (id: string) => void;
  onCloseOtherDocs: (keepId: string) => void;
  onTogglePinDoc: (id: string) => void;
  onRenameDoc: (id: string, nextTitle: string) => void;
  onSaveDoc: (id: string) => void;
  onCopyDocPath: (filePath: string) => void;
  onRevealDoc: (filePath: string) => void;
  onExportHtml: (doc: MarkdownDocument) => void;
  onPrintPdf: (docId: string) => void;
  onCopyRichText: (doc: MarkdownDocument) => void;
  recentFiles: RecentFileEntry[];
  onOpenRecentFile: (
    entry: RecentFileEntry,
    options?: {
      pin?: boolean;
      action?: 'export-html' | 'print-pdf' | 'copy-rich';
    }
  ) => void;
  onClearRecentFiles: () => void;
  workspaceFolders: WorkspaceFolderState[];
  onPickWorkspaceFolder: () => void;
  onRequestRemoveWorkspaceFolder: (folderId: string) => void;
  onCreateFileInFolder: (folderId: string, fileName: string) => Promise<void>;
  onOpenWorkspaceEntry: (
    entry: WorkspaceTreeEntry,
    options?: {
      pin?: boolean;
      action?: 'export-html' | 'print-pdf' | 'copy-rich';
    }
  ) => void;
}

type FileContextState =
  | {
      kind: 'pinned';
      doc: MarkdownDocument;
      x: number;
      y: number;
    }
  | {
      kind: 'workspace';
      entry: WorkspaceTreeEntry;
      matchedDoc?: MarkdownDocument;
      x: number;
      y: number;
    }
  | {
      kind: 'recent';
      entry: RecentFileEntry;
      matchedDoc?: MarkdownDocument;
      x: number;
      y: number;
    };

interface FolderContextState {
  folder: WorkspaceFolderState;
  x: number;
  y: number;
}

function clampMenuPos(clientX: number, clientY: number, menuHeight: number) {
  return {
    x: Math.min(clientX, Math.max(8, window.innerWidth - 208)),
    y: Math.min(clientY, Math.max(8, window.innerHeight - menuHeight - 8)),
  };
}

const WorkspaceTreeList: React.FC<{
  entries: WorkspaceTreeEntry[];
  depth?: number;
  activeFilePath?: string;
  onOpenEntry: (entry: WorkspaceTreeEntry) => void;
  onContextMenuEntry: (e: React.MouseEvent, entry: WorkspaceTreeEntry) => void;
}> = ({ entries, depth = 0, activeFilePath, onOpenEntry, onContextMenuEntry }) => {
  const [collapsedDirs, setCollapsedDirs] = useState<Record<string, boolean>>({});
  const normActive = activeFilePath?.replace(/\\/g, '/').toLowerCase();

  return (
    <ul className="space-y-0.5">
      {entries.map((entry) => {
        const padLeft = `${Math.min(depth, 4) * 12 + 16}px`;
        if (entry.isDir) {
          const isExpanded = !collapsedDirs[entry.relativePath];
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
                className="w-full pr-2 py-1 rounded-md text-left text-xs text-ink-secondary hover:text-ink hover:bg-hover/70 flex items-center gap-1.5 cursor-pointer"
              >
                {isExpanded ? (
                  <FolderOpen className="w-3.5 h-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
                ) : (
                  <Folder className="w-3.5 h-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
                )}
                <span className="truncate">{entry.name}</span>
              </button>
              {isExpanded && entry.children && (
                <WorkspaceTreeList
                  entries={entry.children}
                  depth={depth + 1}
                  activeFilePath={activeFilePath}
                  onOpenEntry={onOpenEntry}
                  onContextMenuEntry={onContextMenuEntry}
                />
              )}
            </li>
          );
        }

        const entryNorm = (entry.fullPath || entry.relativePath).replace(/\\/g, '/').toLowerCase();
        const isCurrent = Boolean(normActive && entryNorm === normActive);

        return (
          <li key={entry.relativePath}>
            <button
              type="button"
              onClick={() => onOpenEntry(entry)}
              onContextMenu={(e) => onContextMenuEntry(e, entry)}
              title={entry.fullPath || entry.relativePath}
              style={{ paddingLeft: padLeft }}
              className={`w-full pr-2 py-1 rounded-md text-left text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                isCurrent
                  ? 'bg-subtle text-ink font-medium'
                  : 'text-ink-secondary hover:text-ink hover:bg-hover/70'
              }`}
            >
              <FileText
                className={`w-3.5 h-3.5 shrink-0 ${
                  isCurrent ? 'text-accent' : 'text-ink-muted/80'
                }`}
                aria-hidden="true"
              />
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
  width,
  documents,
  activeDocId,
  activeDocFilePath,
  onSelectDoc,
  onCloseDoc,
  onCloseOtherDocs,
  onTogglePinDoc,
  onRenameDoc,
  onSaveDoc,
  onCopyDocPath,
  onRevealDoc,
  onExportHtml,
  onPrintPdf,
  onCopyRichText,
  recentFiles,
  onOpenRecentFile,
  onClearRecentFiles,
  workspaceFolders,
  onPickWorkspaceFolder,
  onRequestRemoveWorkspaceFolder,
  onCreateFileInFolder,
  onOpenWorkspaceEntry,
}) => {
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [recentExpanded, setRecentExpanded] = useState(false);
  const [fileContext, setFileContext] = useState<FileContextState | null>(null);
  const [folderContext, setFolderContext] = useState<FolderContextState | null>(null);
  const [creatingInFolderId, setCreatingInFolderId] = useState<string | null>(null);
  const [newFileNameDraft, setNewFileNameDraft] = useState('');
  const [renamingDocId, setRenamingDocId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const folderMenuRef = useRef<HTMLDivElement>(null);
  const newFileInputRef = useRef<HTMLInputElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  const isNativeDesktop = isTauriNativeClient();
  const supportsFolderPicker = isNativeDesktop || hasBrowserDirectoryPicker();

  useEffect(() => {
    if (!folderContext) return;
    const onDown = (e: MouseEvent) => {
      if (folderMenuRef.current && !folderMenuRef.current.contains(e.target as Node)) {
        setFolderContext(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFolderContext(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [folderContext]);

  useEffect(() => {
    if (creatingInFolderId) {
      requestAnimationFrame(() => {
        newFileInputRef.current?.focus();
        newFileInputRef.current?.select();
      });
    }
  }, [creatingInFolderId]);

  useEffect(() => {
    if (renamingDocId) {
      requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
    }
  }, [renamingDocId]);

  if (!open) return null;

  const pinnedDocs = documents.filter((d) => d.isPinned);

  const findDocByPath = (filePath: string): MarkdownDocument | undefined => {
    const norm = filePath.replace(/\\/g, '/').toLowerCase();
    return documents.find(
      (d) => d.filePath && d.filePath.replace(/\\/g, '/').toLowerCase() === norm
    );
  };

  const findDocForEntry = (entry: WorkspaceTreeEntry): MarkdownDocument | undefined =>
    findDocByPath(entry.fullPath || entry.relativePath);

  const beginCreateFileInFolder = (folderId: string) => {
    setCollapsedFolders((prev) => ({ ...prev, [folderId]: false }));
    setCreatingInFolderId(folderId);
    setNewFileNameDraft('');
  };

  const submitNewFileInFolder = async (folderId: string) => {
    const rawName = newFileNameDraft.trim();
    setCreatingInFolderId(null);
    setNewFileNameDraft('');
    if (!rawName) return;
    await onCreateFileInFolder(folderId, rawName);
  };

  const commitSidebarRename = (docId: string) => {
    const trimmed = renameDraft.trim();
    setRenamingDocId(null);
    if (trimmed) {
      onRenameDoc(docId, trimmed);
    }
  };

  return (
    <>
      <aside
        aria-label="侧边栏导航"
        onContextMenu={(e) => e.preventDefault()}
        style={{ '--sidebar-w': `${width}px` } as React.CSSProperties}
        className="no-print w-64 sm:w-[var(--sidebar-w)] border-r border-hairline bg-surface flex flex-col shrink-0 h-full select-none z-20 fixed sm:static inset-y-0 left-0"
      >
        {/* Pure AGY Body: Pinned + Projects */}
        <div className="flex-1 overflow-y-auto px-2 py-2.5 space-y-3">
          {/* Top: Pinned Documents (置顶) */}
          {pinnedDocs.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                置顶
              </div>
              <div className="space-y-0.5">
                {pinnedDocs.map((doc) => {
                  const isActive = doc.id === activeDocId;
                  const isRenaming = renamingDocId === doc.id;
                  return (
                    <div
                      key={doc.id}
                      title={doc.filePath || doc.title || '无标题'}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setFolderContext(null);
                        const pos = clampMenuPos(e.clientX, e.clientY, 325);
                        setFileContext({ kind: 'pinned', doc, ...pos });
                      }}
                      className={`group flex items-center justify-between gap-1 rounded-md px-2 py-1.5 transition-colors ${
                        isActive
                          ? 'bg-subtle text-ink'
                          : 'text-ink-secondary hover:bg-hover/70 hover:text-ink'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectDoc(doc.id)}
                        className="flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-accent rounded flex items-center gap-1.5"
                      >
                        <FileText
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isActive ? 'text-accent' : 'text-ink-muted/80'
                          }`}
                          aria-hidden="true"
                        />
                        {isRenaming ? (
                          <input
                            ref={renameInputRef}
                            type="text"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onBlur={() => commitSidebarRename(doc.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitSidebarRename(doc.id);
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                setRenamingDocId(null);
                              }
                            }}
                            onClick={(e) => e.stopPropagation()}
                            className="w-full min-w-0 bg-canvas border border-hairline rounded px-1 py-0.5 text-xs text-ink focus:outline-none"
                          />
                        ) : (
                          <span
                            className={`text-xs truncate ${
                              isActive ? 'font-semibold text-ink' : 'font-normal'
                            }`}
                          >
                            {doc.title || '无标题'}
                          </span>
                        )}
                        {!isRenaming && doc.isDirty && (
                          <span
                            aria-label="未保存"
                            className="w-1.5 h-1.5 rounded-full bg-accent shrink-0"
                          />
                        )}
                      </button>

                      {!isRenaming && (
                        <button
                          type="button"
                          onClick={() => onTogglePinDoc(doc.id)}
                          aria-label={`取消置顶 ${doc.title || '无标题'}`}
                          title="取消置顶"
                          className="p-1 rounded text-accent opacity-80 hover:opacity-100 cursor-pointer shrink-0"
                        >
                          <PinOff className="w-3 h-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Main: Workspace Folders / Projects (项目) */}
          <div
            className={
              pinnedDocs.length > 0
                ? 'pt-2 border-t border-hairline/70 space-y-1.5'
                : 'space-y-1.5'
            }
          >
            <div className="flex items-center justify-between px-2 text-[11px] text-ink-muted">
              <span className="font-medium" title="已打开的文件夹">
                项目
              </span>
              {supportsFolderPicker && (
                <button
                  type="button"
                  onClick={onPickWorkspaceFolder}
                  aria-label="添加项目文件夹"
                  title="打开文件夹"
                  className="p-0.5 rounded hover:text-ink hover:bg-hover cursor-pointer"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="space-y-1">
              {/* Built-in Permanent Virtual Folder: 最近使用的文件夹 (collapsed by default) */}
              <div className="space-y-0.5">
                <div className="group flex items-center justify-between gap-1 px-2 py-1 rounded-md hover:bg-hover/60">
                  <button
                    type="button"
                    onClick={() => setRecentExpanded((prev) => !prev)}
                    className="flex-1 min-w-0 flex items-center gap-1.5 text-left text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
                  >
                    {recentExpanded ? (
                      <FolderOpen
                        className="w-3.5 h-3.5 shrink-0 text-ink-muted"
                        aria-hidden="true"
                      />
                    ) : (
                      <Folder
                        className="w-3.5 h-3.5 shrink-0 text-ink-muted"
                        aria-hidden="true"
                      />
                    )}
                    <span className="truncate">最近使用的文件夹</span>
                  </button>

                  {recentFiles.length > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onClearRecentFiles();
                      }}
                      title="清空最近记录"
                      aria-label="清空最近使用的文档记录"
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 px-1 py-0.5 rounded text-[10px] text-ink-muted hover:text-ink hover:bg-hover cursor-pointer shrink-0 transition-opacity"
                    >
                      清空
                    </button>
                  )}
                </div>

                {recentExpanded &&
                  (recentFiles.length === 0 ? (
                    <p className="pl-6 pr-2 py-1 text-[11px] text-ink-muted">
                      暂无最近打开的文档
                    </p>
                  ) : (
                    <ul className="space-y-0.5">
                      {recentFiles.map((entry) => {
                        const normActive = activeDocFilePath?.replace(/\\/g, '/').toLowerCase();
                        const normEntry = entry.filePath.replace(/\\/g, '/').toLowerCase();
                        const isCurrent = Boolean(normActive && normEntry === normActive);
                        return (
                          <li key={entry.filePath}>
                            <button
                              type="button"
                              onClick={() => onOpenRecentFile(entry)}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setFolderContext(null);
                                const pos = clampMenuPos(e.clientX, e.clientY, 325);
                                setFileContext({
                                  kind: 'recent',
                                  entry,
                                  matchedDoc: findDocByPath(entry.filePath),
                                  ...pos,
                                });
                              }}
                              title={entry.filePath}
                              style={{ paddingLeft: '16px' }}
                              className={`w-full pr-2 py-1 rounded-md text-left text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                                isCurrent
                                  ? 'bg-subtle text-ink font-medium'
                                  : 'text-ink-secondary hover:text-ink hover:bg-hover/70'
                              }`}
                            >
                              <FileText
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isCurrent ? 'text-accent' : 'text-ink-muted/80'
                                }`}
                                aria-hidden="true"
                              />
                              <span className="truncate">{entry.title || '无标题'}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  ))}
              </div>

              {workspaceFolders.length === 0 && supportsFolderPicker && (
                <button
                  type="button"
                  onClick={onPickWorkspaceFolder}
                  className="w-full px-2 py-1.5 rounded-md text-left text-xs text-ink-muted hover:text-ink hover:bg-hover/70 flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>打开文件夹...</span>
                </button>
              )}

              {workspaceFolders.map((folder) => {
                  const isExpanded = !collapsedFolders[folder.id];
                  return (
                    <div key={folder.id} className="space-y-0.5">
                      <div
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setFileContext(null);
                          const pos = clampMenuPos(e.clientX, e.clientY, 100);
                          setFolderContext({ folder, ...pos });
                        }}
                        className="group flex items-center justify-between gap-1 px-2 py-1 rounded-md hover:bg-hover/60"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedFolders((prev) => ({
                              ...prev,
                              [folder.id]: !prev[folder.id],
                            }))
                          }
                          className="flex-1 min-w-0 flex items-center gap-1.5 text-left text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
                        >
                          {isExpanded ? (
                            <FolderOpen
                              className="w-3.5 h-3.5 shrink-0 text-ink-muted"
                              aria-hidden="true"
                            />
                          ) : (
                            <Folder
                              className="w-3.5 h-3.5 shrink-0 text-ink-muted"
                              aria-hidden="true"
                            />
                          )}
                          <span className="truncate">{folder.folderName}</span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            beginCreateFileInFolder(folder.id);
                          }}
                          aria-label={`在 ${folder.folderName} 中新增文件`}
                          title="在此文件夹中快速新增文件"
                          className="opacity-60 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 p-0.5 rounded text-ink-muted hover:text-ink hover:bg-hover cursor-pointer shrink-0 transition-opacity"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      {creatingInFolderId === folder.id && (
                        <div className="pl-4 pr-2 py-0.5">
                          <input
                            ref={newFileInputRef}
                            type="text"
                            value={newFileNameDraft}
                            onChange={(e) => setNewFileNameDraft(e.target.value)}
                            onBlur={() => void submitNewFileInFolder(folder.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void submitNewFileInFolder(folder.id);
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                setCreatingInFolderId(null);
                                setNewFileNameDraft('');
                              }
                            }}
                            placeholder="输入文件名，回车创建..."
                            className="w-full px-2 py-1 rounded-md border border-accent/50 bg-canvas text-xs text-ink placeholder:text-ink-muted/60 focus:outline-none"
                          />
                        </div>
                      )}

                      {isExpanded &&
                        (folder.entries.length === 0 ? (
                          <p className="pl-6 pr-2 py-1 text-[11px] text-ink-muted">
                            暂无 Markdown 文档
                          </p>
                        ) : (
                          <WorkspaceTreeList
                            entries={folder.entries}
                            activeFilePath={activeDocFilePath}
                            onOpenEntry={(entry) => onOpenWorkspaceEntry(entry)}
                            onContextMenuEntry={(e, entry) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setFolderContext(null);
                              const matched = findDocForEntry(entry);
                              const pos = clampMenuPos(e.clientX, e.clientY, 325);
                              setFileContext({
                                kind: 'workspace',
                                entry,
                                matchedDoc: matched,
                                ...pos,
                              });
                            }}
                          />
                        ))}
                    </div>
                  );
                })}
            </div>
          </div>
        </div>

      </aside>

      {/* Right-Click Context Menu on Pinned / Folder Markdown File (Unified with Tab Context Menu) */}
      {fileContext &&
        (() => {
          const doc =
            fileContext.kind === 'pinned'
              ? fileContext.doc
              : fileContext.matchedDoc;
          const filePath =
            doc?.filePath ||
            (fileContext.kind === 'workspace'
              ? fileContext.entry.fullPath || fileContext.entry.relativePath
              : fileContext.kind === 'recent'
                ? fileContext.entry.filePath
                : undefined);
          const title =
            doc?.title ||
            (fileContext.kind === 'workspace'
              ? fileContext.entry.name.replace(/\.(md|markdown|txt)$/i, '')
              : fileContext.kind === 'recent'
                ? fileContext.entry.title || '无标题'
                : '无标题');

          return (
            <DocContextMenu
              target={{
                docId: doc?.id,
                title,
                filePath,
                isPinned: Boolean(doc?.isPinned),
              }}
              position={{ x: fileContext.x, y: fileContext.y }}
              isNativeDesktop={isNativeDesktop}
              canCloseOthers={Boolean(doc && documents.length > 1)}
              onClose={() => setFileContext(null)}
              onTogglePin={() => {
                if (doc) {
                  onTogglePinDoc(doc.id);
                } else if (fileContext.kind === 'workspace') {
                  onOpenWorkspaceEntry(fileContext.entry, { pin: true });
                } else if (fileContext.kind === 'recent') {
                  onOpenRecentFile(fileContext.entry, { pin: true });
                }
              }}
              onRename={
                doc
                  ? () => {
                      setRenamingDocId(doc.id);
                      setRenameDraft(doc.title || '');
                    }
                  : undefined
              }
              onCopyPath={() => {
                if (filePath) onCopyDocPath(filePath);
              }}
              onSave={doc ? () => onSaveDoc(doc.id) : undefined}
              onReveal={filePath ? () => onRevealDoc(filePath) : undefined}
              onExportHtml={() => {
                if (doc) {
                  onExportHtml(doc);
                } else if (fileContext.kind === 'workspace') {
                  onOpenWorkspaceEntry(fileContext.entry, { action: 'export-html' });
                } else if (fileContext.kind === 'recent') {
                  onOpenRecentFile(fileContext.entry, { action: 'export-html' });
                }
              }}
              onPrintPdf={() => {
                if (doc) {
                  onPrintPdf(doc.id);
                } else if (fileContext.kind === 'workspace') {
                  onOpenWorkspaceEntry(fileContext.entry, { action: 'print-pdf' });
                } else if (fileContext.kind === 'recent') {
                  onOpenRecentFile(fileContext.entry, { action: 'print-pdf' });
                }
              }}
              onCopyRichText={() => {
                if (doc) {
                  onCopyRichText(doc);
                } else if (fileContext.kind === 'workspace') {
                  onOpenWorkspaceEntry(fileContext.entry, { action: 'copy-rich' });
                } else if (fileContext.kind === 'recent') {
                  onOpenRecentFile(fileContext.entry, { action: 'copy-rich' });
                }
              }}
              onCloseTab={doc ? () => onCloseDoc(doc.id) : undefined}
              onCloseOtherTabs={doc ? () => onCloseOtherDocs(doc.id) : undefined}
            />
          );
        })()}

      {/* Right-Click Context Menu on Project Folder Row */}
      {folderContext && (
        <div
          ref={folderMenuRef}
          role="menu"
          aria-label="项目文件夹菜单"
          onContextMenu={(e) => e.preventDefault()}
          style={{ left: folderContext.x, top: folderContext.y }}
          className="fixed z-50 w-44 rounded-xl border border-hairline bg-surface p-1 shadow-lg text-xs text-ink select-none"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const fid = folderContext.folder.id;
              setFolderContext(null);
              beginCreateFileInFolder(fid);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <span>新建文件...</span>
          </button>

          <div className="my-1 h-px bg-hairline" aria-hidden="true" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const fid = folderContext.folder.id;
              setFolderContext(null);
              onRequestRemoveWorkspaceFolder(fid);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-rose-600 dark:text-rose-400 hover:bg-subtle transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>移除文件夹</span>
          </button>
        </div>
      )}
    </>
  );
};
