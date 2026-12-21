import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  PinOff,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from './ThemedIcons';
import type { MarkdownDocument, RecentFileEntry } from '../types/editor';
import { getDocumentKind, stripDocExtension } from '../utils/docType';
import { isFormattableMarkdownDoc } from '../utils/markdownFormat';
import { extractMarkdownTags } from '../utils/markdown';
import {
  isTauriNativeClient,
  supportsWorkspaceFolderPicker,
  type WorkspaceTreeEntry,
} from '../utils/localFileBridge';
import {
  CREATABLE_FILE_TYPES,
  getCreatableFileTypeOption,
  type CreatableFileTypeId,
} from '../utils/newFileTemplates';
import {
  SIDEBAR_FILTER_CATEGORIES,
  SIDEBAR_TREE_STATE_STORAGE_KEY,
  countTreeFilesBySidebarCategory,
  filterTreeByProjectAllowedTypes,
  filterTreeByQuickCriteria,
  getSubDirPersistKey,
  getWorkspaceFolderPersistKey,
  isProjectTypeRestricted,
  parseSidebarTreeState,
  resolveFolderExpanded,
  serializeSidebarTreeState,
  type ProjectFileTypeId,
  type SidebarFilterCategoryId,
  type SidebarTreeExpansionState,
} from '../utils/projectFilter';
import { safeLocalStorage } from '../utils/safeStorage';
import { DocContextMenu } from './DocContextMenu';
import { FileTypeIcon } from './FileTypeIcon';
import { ProjectSettingsModal } from './ProjectSettingsModal';
import { StyleIcon } from './StyleIcon';

export interface WorkspaceFolderState {
  id: string;
  folderName: string;
  rootPath?: string;
  rootDirHandle?: unknown;
  entries: WorkspaceTreeEntry[];
  allowedFileTypes?: ProjectFileTypeId[];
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
  onRenameFileByPath?: (filePath: string, nextTitle: string) => void;
  onSaveDoc: (id: string) => void;
  onCopyDocPath: (filePath: string) => void;
  onRevealDoc: (filePath: string) => void;
  onExportHtml: (doc: MarkdownDocument) => void;
  onConvertWordToMarkdown?: (doc: MarkdownDocument) => void;
  onPrintPdf: (docId: string) => void;
  onFormatMarkdown?: (doc: MarkdownDocument) => void;
  onCopyRichText: (doc: MarkdownDocument) => void;
  onCopyWeChatHtml?: (doc: MarkdownDocument) => void;
  onOpenHistory?: (doc: MarkdownDocument) => void;
  onSearchTag?: (tag: string) => void;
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
  onRefreshWorkspaceFolder?: (folderId: string) => Promise<void>;
  onCreateFileInFolder: (
    folderId: string,
    fileName: string,
    targetDir?: string,
    fileType?: CreatableFileTypeId
  ) => Promise<void>;
  onCreateSubfolderInFolder?: (
    folderId: string,
    folderName: string,
    targetDir?: string
  ) => Promise<void>;
  onTrashWorkspaceFile?: (
    folderId: string | undefined,
    filePath: string,
    displayName: string
  ) => Promise<void>;
  onMoveWorkspaceFile?: (
    folderId: string,
    sourcePath: string,
    targetDir: string
  ) => Promise<void>;
  onOpenWorkspaceEntry: (
    entry: WorkspaceTreeEntry,
    options?: {
      pin?: boolean;
      action?: 'export-html' | 'print-pdf' | 'copy-rich';
    }
  ) => void;
  onUpdateProjectAllowedFileTypes?: (
    folderId: string,
    allowedFileTypes: ProjectFileTypeId[] | undefined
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
      folderId: string;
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
  subDirEntry?: WorkspaceTreeEntry;
  x: number;
  y: number;
}

function clampMenuPos(clientX: number, clientY: number, menuHeight: number) {
  return {
    x: Math.min(clientX, Math.max(8, window.innerWidth - 216)),
    y: Math.min(clientY, Math.max(8, window.innerHeight - menuHeight - 8)),
  };
}

function resolveFolderContextPath(ctx: FolderContextState): string {
  if (ctx.subDirEntry?.fullPath) {
    return ctx.subDirEntry.fullPath;
  }
  if (ctx.folder.rootPath && ctx.subDirEntry?.relativePath) {
    const sep = ctx.folder.rootPath.includes('\\') ? '\\' : '/';
    const base = ctx.folder.rootPath.replace(/[\\/]+$/, '');
    const rel = ctx.subDirEntry.relativePath.replace(/[\\/]+/g, sep);
    return `${base}${sep}${rel}`;
  }
  if (ctx.folder.rootPath) {
    return ctx.folder.rootPath;
  }
  if (ctx.subDirEntry?.relativePath) {
    return `${ctx.folder.folderName}/${ctx.subDirEntry.relativePath}`;
  }
  return ctx.folder.folderName;
}

interface RenameTargetState {
  kind: 'doc' | 'recent' | 'workspace';
  key: string;
  docId?: string;
  filePath?: string;
}

const WORKSPACE_DRAG_MIME = 'application/x-marklite-file-path';

interface WorkspaceTreeListProps {
  folderId: string;
  folderPersistKey: string;
  entries: WorkspaceTreeEntry[];
  depth?: number;
  normActiveFilePath?: string;
  persistedExpandedSubDirs: Record<string, boolean>;
  isFiltering: boolean;
  filterSubDirOverrides: Record<string, boolean>;
  visitedSubDirs: Record<string, boolean>;
  onToggleSubDir: (dirKey: string, currentlyExpanded: boolean) => void;
  renamingPathKey?: string | null;
  renameDraft: string;
  renameInputRef: React.RefObject<HTMLInputElement | null>;
  canDragMove?: boolean;
  onRenameDraftChange: (next: string) => void;
  onCommitRename: () => void;
  onCancelRename: () => void;
  onOpenEntry: (entry: WorkspaceTreeEntry) => void;
  onContextMenuEntry: (
    e: React.MouseEvent,
    folderId: string,
    entry: WorkspaceTreeEntry
  ) => void;
  onContextMenuDir?: (
    e: React.MouseEvent,
    folderId: string,
    entry: WorkspaceTreeEntry
  ) => void;
  onDropFileToDir?: (
    folderId: string,
    sourcePath: string,
    targetDir: string
  ) => void;
}

const WorkspaceTreeList = React.memo<WorkspaceTreeListProps>(
  ({
    folderId,
    folderPersistKey,
    entries,
    depth = 0,
    normActiveFilePath,
    persistedExpandedSubDirs,
    isFiltering,
    filterSubDirOverrides,
    visitedSubDirs,
    onToggleSubDir,
    renamingPathKey,
    renameDraft,
    renameInputRef,
    canDragMove = false,
    onRenameDraftChange,
    onCommitRename,
    onCancelRename,
    onOpenEntry,
    onContextMenuEntry,
    onContextMenuDir,
    onDropFileToDir,
  }) => {
    const [dragOverDirKey, setDragOverDirKey] = useState<string | null>(null);

    return (
      <ul className="space-y-0.5">
        {entries.map((entry) => {
          const padLeft = `${Math.min(depth, 5) * 12 + 12}px`;
          if (entry.isDir) {
            const dirKey = getSubDirPersistKey(folderPersistKey, entry.relativePath);
            const isExpanded = resolveFolderExpanded({
              key: dirKey,
              persistedExpanded: persistedExpandedSubDirs,
              isFiltering,
              hasFilterMatches: Boolean(entry.children && entry.children.length > 0),
              filterOverrides: filterSubDirOverrides,
            });
            const shouldMountChildren =
              Boolean(entry.children && entry.children.length > 0) &&
              (isExpanded || Boolean(visitedSubDirs[dirKey]));
            const isDropTarget = dragOverDirKey === entry.relativePath;

            return (
              <li key={entry.relativePath}>
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => onToggleSubDir(dirKey, isExpanded)}
                  onContextMenu={(e) => {
                    if (onContextMenuDir) {
                      onContextMenuDir(e, folderId, entry);
                    }
                  }}
                  onDragOver={(e) => {
                    if (!canDragMove || !entry.fullPath || !onDropFileToDir) return;
                    if (e.dataTransfer.types.includes(WORKSPACE_DRAG_MIME)) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverDirKey !== entry.relativePath) {
                        setDragOverDirKey(entry.relativePath);
                      }
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverDirKey === entry.relativePath) {
                      setDragOverDirKey(null);
                    }
                  }}
                  onDrop={(e) => {
                    setDragOverDirKey(null);
                    if (!canDragMove || !entry.fullPath || !onDropFileToDir) return;
                    const srcPath = e.dataTransfer.getData(WORKSPACE_DRAG_MIME);
                    if (srcPath) {
                      e.preventDefault();
                      e.stopPropagation();
                      onDropFileToDir(folderId, srcPath, entry.fullPath);
                    }
                  }}
                  style={{ paddingLeft: padLeft }}
                  className={`w-full pr-2 py-1 rounded-md text-left text-xs flex items-center gap-1.5 cursor-pointer transition-colors duration-100 ${
                    isDropTarget
                      ? 'bg-accent/15 text-ink ring-1 ring-accent/40'
                      : 'text-ink-secondary hover:text-ink hover:bg-hover/70'
                  }`}
                >
                  <StyleIcon
                    name={isExpanded ? 'folder-open' : 'folder'}
                    active={isExpanded}
                    className="w-4 h-4 shrink-0"
                  />
                  <span className="truncate">{entry.name}</span>
                </button>

                {shouldMountChildren && entry.children && (
                  <div
                    aria-hidden={!isExpanded}
                    className={`grid transition-[grid-template-rows,opacity] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                      isExpanded
                        ? 'grid-rows-[1fr] opacity-100'
                        : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                    }`}
                  >
                    <div
                      className="overflow-hidden"
                      {...(!isExpanded
                        ? ({ inert: true } as unknown as React.HTMLAttributes<HTMLDivElement>)
                        : {})}
                    >
                      <WorkspaceTreeList
                        folderId={folderId}
                        folderPersistKey={folderPersistKey}
                        entries={entry.children}
                        depth={depth + 1}
                        normActiveFilePath={normActiveFilePath}
                        persistedExpandedSubDirs={persistedExpandedSubDirs}
                        isFiltering={isFiltering}
                        filterSubDirOverrides={filterSubDirOverrides}
                        visitedSubDirs={visitedSubDirs}
                        onToggleSubDir={onToggleSubDir}
                        renamingPathKey={renamingPathKey}
                        renameDraft={renameDraft}
                        renameInputRef={renameInputRef}
                        canDragMove={canDragMove}
                        onRenameDraftChange={onRenameDraftChange}
                        onCommitRename={onCommitRename}
                        onCancelRename={onCancelRename}
                        onOpenEntry={onOpenEntry}
                        onContextMenuEntry={onContextMenuEntry}
                        onContextMenuDir={onContextMenuDir}
                        onDropFileToDir={onDropFileToDir}
                      />
                    </div>
                  </div>
                )}
              </li>
            );
          }

          const entryNorm = (entry.fullPath || entry.relativePath)
            .replace(/\\/g, '/')
            .toLowerCase();
          const isCurrent = Boolean(
            normActiveFilePath && entryNorm === normActiveFilePath
          );
          const isRenamingThis = Boolean(
            renamingPathKey && renamingPathKey === entryNorm
          );
          const filePadLeft = `${Math.min(depth, 5) * 12 + 20}px`;

          return (
            <li key={entry.relativePath}>
              {isRenamingThis ? (
                <div
                  style={{ paddingLeft: filePadLeft }}
                  className="w-full pr-2 py-1 rounded-md bg-subtle flex items-center gap-1.5"
                >
                  <FileTypeIcon
                    fileName={entry.name}
                    className="w-3.5 h-3.5 shrink-0"
                  />
                  <input
                    ref={renameInputRef}
                    type="text"
                    value={renameDraft}
                    onChange={(e) => onRenameDraftChange(e.target.value)}
                    onBlur={onCommitRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        onCommitRename();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        onCancelRename();
                      }
                    }}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                    className="w-full min-w-0 bg-canvas border border-hairline rounded px-1 py-0.5 text-xs text-ink focus:outline-none"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  draggable={Boolean(canDragMove && entry.fullPath)}
                  onDragStart={(e) => {
                    if (!canDragMove || !entry.fullPath) return;
                    e.dataTransfer.setData(WORKSPACE_DRAG_MIME, entry.fullPath);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onClick={() => onOpenEntry(entry)}
                  onContextMenu={(e) => onContextMenuEntry(e, folderId, entry)}
                  title={entry.fullPath || entry.relativePath}
                  style={{ paddingLeft: filePadLeft }}
                  className={`w-full pr-2 py-1 rounded-md text-left text-xs flex items-center gap-1.5 cursor-pointer transition-colors duration-100 ${
                    isCurrent
                      ? 'bg-subtle text-ink font-medium'
                      : 'text-ink-secondary hover:text-ink hover:bg-hover/70'
                  }`}
                >
                  <FileTypeIcon
                    fileName={entry.name}
                    className="w-3.5 h-3.5 shrink-0"
                  />
                  <span className="truncate">{entry.name}</span>
                </button>
              )}
            </li>
          );
        })}
      </ul>
    );
  }
);

WorkspaceTreeList.displayName = 'WorkspaceTreeList';

export const Sidebar: React.FC<SidebarProps> = React.memo(({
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
  onRenameFileByPath,
  onSaveDoc,
  onCopyDocPath,
  onRevealDoc,
  onExportHtml,
  onConvertWordToMarkdown,
  onPrintPdf,
  onFormatMarkdown,
  onCopyRichText,
  onCopyWeChatHtml,
  onOpenHistory,
  onSearchTag,
  recentFiles,
  onOpenRecentFile,
  onClearRecentFiles,
  workspaceFolders,
  onPickWorkspaceFolder,
  onRequestRemoveWorkspaceFolder,
  onRefreshWorkspaceFolder,
  onCreateFileInFolder,
  onCreateSubfolderInFolder,
  onTrashWorkspaceFile,
  onMoveWorkspaceFile,
  onOpenWorkspaceEntry,
  onUpdateProjectAllowedFileTypes,
}) => {
  const [treeExpansion, setTreeExpansion] = useState<SidebarTreeExpansionState>(() =>
    parseSidebarTreeState(safeLocalStorage.getItem(SIDEBAR_TREE_STATE_STORAGE_KEY))
  );
  const [visitedRootFolders, setVisitedRootFolders] = useState<Record<string, boolean>>({});
  const [visitedSubDirs, setVisitedSubDirs] = useState<Record<string, boolean>>({});
  const [filterFolderOverrides, setFilterFolderOverrides] = useState<Record<string, boolean>>({});
  const [filterSubDirOverrides, setFilterSubDirOverrides] = useState<Record<string, boolean>>({});
  const [recentExpanded, setRecentExpanded] = useState(false);
  const [tagsExpanded, setTagsExpanded] = useState(false);
  const [fileContext, setFileContext] = useState<FileContextState | null>(null);
  const [folderContext, setFolderContext] = useState<FolderContextState | null>(null);
  const [projectSettingsFolderId, setProjectSettingsFolderId] = useState<string | null>(null);
  const [creatingInFolder, setCreatingInFolder] = useState<{
    folderId: string;
    mode: 'file' | 'dir';
    targetDir?: string;
    label?: string;
  } | null>(null);
  const [newFileNameDraft, setNewFileNameDraft] = useState('');
  const [newFileType, setNewFileType] = useState<CreatableFileTypeId>('md');
  const [renamingTarget, setRenamingTarget] = useState<RenameTargetState | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [dragOverRootFolderId, setDragOverRootFolderId] = useState<string | null>(null);
  const [fileFilterQuery, setFileFilterQuery] = useState('');
  const [selectedFilterCategories, setSelectedFilterCategories] = useState<
    SidebarFilterCategoryId[]
  >([]);
  const [typeFilterOpen, setTypeFilterOpen] = useState(false);

  const folderMenuRef = useRef<HTMLDivElement>(null);
  const newFileInputRef = useRef<HTMLInputElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const workspaceFoldersRef = useRef(workspaceFolders);
  workspaceFoldersRef.current = workspaceFolders;
  const documentsRef = useRef(documents);
  documentsRef.current = documents;

  const isNativeDesktop = isTauriNativeClient();
  const supportsFolderPicker = supportsWorkspaceFolderPicker();

  const normActiveFilePath = useMemo(
    () => activeDocFilePath?.replace(/\\/g, '/').toLowerCase(),
    [activeDocFilePath]
  );

  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of documents) {
      if (getDocumentKind(d) !== 'markdown') continue;
      for (const tag of extractMarkdownTags(d.content)) {
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 24);
  }, [documents]);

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
    if (creatingInFolder) {
      requestAnimationFrame(() => {
        newFileInputRef.current?.focus();
        newFileInputRef.current?.select();
      });
    }
  }, [creatingInFolder]);

  useEffect(() => {
    if (renamingTarget) {
      requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
    }
  }, [renamingTarget]);

  const isQuickFiltering = Boolean(
    fileFilterQuery.trim() || selectedFilterCategories.length > 0
  );
  const isQuickFilteringRef = useRef(isQuickFiltering);
  isQuickFilteringRef.current = isQuickFiltering;

  useEffect(() => {
    safeLocalStorage.setItem(
      SIDEBAR_TREE_STATE_STORAGE_KEY,
      serializeSidebarTreeState(treeExpansion)
    );
  }, [treeExpansion]);

  // Reset temporary filter collapse overrides whenever filter criteria change
  useEffect(() => {
    setFilterFolderOverrides({});
    setFilterSubDirOverrides({});
  }, [fileFilterQuery, selectedFilterCategories]);

  const handleToggleRootFolder = useCallback(
    (folderPersistKey: string, currentlyExpanded: boolean) => {
      setVisitedRootFolders((prev) =>
        prev[folderPersistKey] ? prev : { ...prev, [folderPersistKey]: true }
      );
      if (isQuickFilteringRef.current) {
        setFilterFolderOverrides((prev) => ({
          ...prev,
          [folderPersistKey]: !currentlyExpanded,
        }));
        return;
      }
      setTreeExpansion((prev) => ({
        ...prev,
        expandedFolders: {
          ...prev.expandedFolders,
          [folderPersistKey]: !currentlyExpanded,
        },
      }));
    },
    []
  );

  const handleToggleSubDir = useCallback(
    (dirKey: string, currentlyExpanded: boolean) => {
      setVisitedSubDirs((prev) => (prev[dirKey] ? prev : { ...prev, [dirKey]: true }));
      if (isQuickFilteringRef.current) {
        setFilterSubDirOverrides((prev) => ({
          ...prev,
          [dirKey]: !currentlyExpanded,
        }));
        return;
      }
      setTreeExpansion((prev) => ({
        ...prev,
        expandedSubDirs: {
          ...prev.expandedSubDirs,
          [dirKey]: !currentlyExpanded,
        },
      }));
    },
    []
  );

  const toggleFilterCategory = useCallback((catId: SidebarFilterCategoryId) => {
    setSelectedFilterCategories((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  }, []);

  const resetQuickFilters = useCallback(() => {
    setFileFilterQuery('');
    setSelectedFilterCategories([]);
  }, []);

  const preparedFolders = useMemo(() => {
    return workspaceFolders.map((folder) => {
      const persistKey = getWorkspaceFolderPersistKey(folder);
      const projectEntries = filterTreeByProjectAllowedTypes(
        folder.entries,
        folder.allowedFileTypes
      );
      const quick = filterTreeByQuickCriteria(
        projectEntries,
        fileFilterQuery,
        selectedFilterCategories
      );
      return {
        folder,
        persistKey,
        projectEntries,
        visibleEntries: quick.entries,
        matchedFileCount: quick.matchedFileCount,
      };
    });
  }, [fileFilterQuery, selectedFilterCategories, workspaceFolders]);

  const categoryCounts = useMemo(
    () => countTreeFilesBySidebarCategory(preparedFolders.map((item) => item.projectEntries)),
    [preparedFolders]
  );

  const totalQuickMatchedFiles = useMemo(
    () => preparedFolders.reduce((sum, item) => sum + item.matchedFileCount, 0),
    [preparedFolders]
  );

  const findDocByPath = useCallback((filePath: string): MarkdownDocument | undefined => {
    const norm = filePath.replace(/\\/g, '/').toLowerCase();
    return documentsRef.current.find(
      (d) => d.filePath && d.filePath.replace(/\\/g, '/').toLowerCase() === norm
    );
  }, []);

  const commitSidebarRename = useCallback(() => {
    const target = renamingTarget;
    const trimmed = renameDraft.trim();
    setRenamingTarget(null);
    if (!target || !trimmed) return;
    if (target.docId) {
      onRenameDoc(target.docId, trimmed);
    } else if (target.filePath && onRenameFileByPath) {
      onRenameFileByPath(target.filePath, trimmed);
    }
  }, [onRenameDoc, onRenameFileByPath, renameDraft, renamingTarget]);

  const handleCancelRename = useCallback(() => {
    setRenamingTarget(null);
  }, []);

  const handleContextMenuWorkspaceEntry = useCallback(
    (e: React.MouseEvent, folderId: string, entry: WorkspaceTreeEntry) => {
      e.preventDefault();
      e.stopPropagation();
      setFolderContext(null);
      const matched = findDocByPath(entry.fullPath || entry.relativePath);
      const pos = clampMenuPos(e.clientX, e.clientY, 395);
      setFileContext({
        kind: 'workspace',
        folderId,
        entry,
        matchedDoc: matched,
        ...pos,
      });
    },
    [findDocByPath]
  );

  const handleContextMenuWorkspaceDir = useCallback(
    (e: React.MouseEvent, folderId: string, entry: WorkspaceTreeEntry) => {
      e.preventDefault();
      e.stopPropagation();
      setFileContext(null);
      const folder = workspaceFoldersRef.current.find((f) => f.id === folderId);
      if (!folder) return;
      const pos = clampMenuPos(e.clientX, e.clientY, 240);
      setFolderContext({
        folder,
        subDirEntry: entry,
        ...pos,
      });
    },
    []
  );

  const handleDropFileToDir = useCallback(
    (folderId: string, sourcePath: string, targetDir: string) => {
      if (onMoveWorkspaceFile) {
        void onMoveWorkspaceFile(folderId, sourcePath, targetDir);
      }
    },
    [onMoveWorkspaceFile]
  );

  if (!open) return null;

  const pinnedDocs = documents.filter((d) => d.isPinned);

  const beginCreateInFolder = (
    folderId: string,
    mode: 'file' | 'dir' = 'file',
    targetDir?: string,
    label?: string
  ) => {
    const targetFolder = workspaceFolders.find((f) => f.id === folderId);
    if (targetFolder) {
      const fKey = getWorkspaceFolderPersistKey(targetFolder);
      setVisitedRootFolders((prev) => ({ ...prev, [fKey]: true }));
      if (isQuickFiltering) {
        setFilterFolderOverrides((prev) => ({ ...prev, [fKey]: true }));
      }
      setTreeExpansion((prev) => {
        const nextSubDirs = label
          ? { ...prev.expandedSubDirs, [getSubDirPersistKey(fKey, label)]: true }
          : prev.expandedSubDirs;
        return {
          expandedFolders: { ...prev.expandedFolders, [fKey]: true },
          expandedSubDirs: nextSubDirs,
        };
      });
    }
    setCreatingInFolder({ folderId, mode, targetDir, label });
    setNewFileNameDraft('');
    setNewFileType('md');
  };

  const submitCreateInFolder = async () => {
    const state = creatingInFolder;
    const rawName = newFileNameDraft.trim();
    const chosenType = newFileType;
    setCreatingInFolder(null);
    setNewFileNameDraft('');
    if (!state || !rawName) return;
    if (state.mode === 'dir' && onCreateSubfolderInFolder) {
      await onCreateSubfolderInFolder(state.folderId, rawName, state.targetDir);
    } else {
      await onCreateFileInFolder(state.folderId, rawName, state.targetDir, chosenType);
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
        {/* Main Scrollable Body: Pinned + Projects + Tags */}
        <div className="flex-1 min-h-0 overflow-y-auto px-2 py-2.5 space-y-3">
          {/* Top: Pinned Documents (置顶) */}
          {pinnedDocs.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                置顶
              </div>
              <div className="space-y-0.5">
                {pinnedDocs.map((doc) => {
                  const isActive = doc.id === activeDocId;
                  const isRenaming =
                    renamingTarget?.kind === 'doc' && renamingTarget.key === doc.id;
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
                      {isRenaming ? (
                        <div className="flex-1 min-w-0 flex items-center gap-1.5">
                          <FileTypeIcon
                            kind={doc.docKind}
                            fileName={doc.filePath || doc.title}
                            className="w-3.5 h-3.5 shrink-0"
                          />
                          <input
                            ref={renameInputRef}
                            type="text"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onBlur={commitSidebarRename}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                commitSidebarRename();
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                setRenamingTarget(null);
                              }
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => e.stopPropagation()}
                            className="w-full min-w-0 bg-canvas border border-hairline rounded px-1 py-0.5 text-xs text-ink focus:outline-none"
                          />
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSelectDoc(doc.id)}
                          className="flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-accent rounded flex items-center gap-1.5"
                        >
                          <FileTypeIcon
                            kind={doc.docKind}
                            fileName={doc.filePath || doc.title}
                            className="w-3.5 h-3.5 shrink-0"
                          />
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
                        </button>
                      )}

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
              <span className="font-medium" title="已打开的项目文件夹">
                项目
              </span>
              {supportsFolderPicker && (
                <button
                  type="button"
                  onClick={onPickWorkspaceFolder}
                  aria-label="添加项目文件夹"
                  title="添加项目文件夹"
                  className="p-1 rounded-md text-ink-muted hover:text-ink hover:bg-hover transition-colors cursor-pointer"
                >
                  <StyleIcon name="folder-plus" className="w-4 h-4 shrink-0" />
                </button>
              )}
            </div>

            {workspaceFolders.length > 0 && (
              <div className="px-1.5 space-y-1.5 pb-1">
                <div className="flex items-center gap-1">
                  <div className="relative flex-1 min-w-0 flex items-center">
                    <Search
                      className="w-3 h-3 text-ink-muted absolute left-2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={fileFilterQuery}
                      onChange={(e) => setFileFilterQuery(e.target.value)}
                      aria-label="筛选工作区文件名"
                      placeholder="筛选文件名..."
                      className="w-full h-7 pl-6 pr-6 rounded-md border border-hairline bg-canvas text-[11px] text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                    />
                    {fileFilterQuery && (
                      <button
                        type="button"
                        onClick={() => setFileFilterQuery('')}
                        aria-label="清除文件名筛选"
                        className="absolute right-1.5 text-ink-muted hover:text-ink cursor-pointer"
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    aria-label="按文件类型筛选"
                    aria-expanded={typeFilterOpen}
                    onClick={() => setTypeFilterOpen((prev) => !prev)}
                    title="展开或收起文件类型筛选面板"
                    className={`h-7 px-2 rounded-md border text-[11px] inline-flex items-center gap-1 shrink-0 whitespace-nowrap transition-colors cursor-pointer ${
                      selectedFilterCategories.length > 0
                        ? 'border-accent/45 bg-accent/15 text-accent font-medium'
                        : typeFilterOpen
                          ? 'border-strong/50 bg-subtle text-ink'
                          : 'border-hairline bg-canvas text-ink-secondary hover:text-ink hover:bg-hover/60'
                    }`}
                  >
                    <SlidersHorizontal className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>
                      {selectedFilterCategories.length === 0
                        ? '类型'
                        : selectedFilterCategories.length === 1
                          ? SIDEBAR_FILTER_CATEGORIES.find(
                              (c) => c.id === selectedFilterCategories[0]
                            )?.shortLabel || '1 类'
                          : `${selectedFilterCategories.length} 类`}
                    </span>
                  </button>
                </div>

                {/* Collapsible Multi-Category Type Filter Drawer */}
                <div
                  aria-hidden={!typeFilterOpen}
                  className={`grid transition-[grid-template-rows,opacity] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                    typeFilterOpen
                      ? 'grid-rows-[1fr] opacity-100'
                      : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                  }`}
                >
                  <div
                    className="overflow-hidden"
                    {...(!typeFilterOpen
                      ? ({ inert: true } as unknown as React.HTMLAttributes<HTMLDivElement>)
                      : {})}
                  >
                    <div
                      role="group"
                      aria-label="文件类型多选筛选"
                      className="rounded-lg border border-hairline bg-canvas/80 p-1.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between px-1 text-[10px] text-ink-muted">
                        <span>文件类型（可多选）</span>
                        <button
                          type="button"
                          onClick={() => setSelectedFilterCategories([])}
                          disabled={selectedFilterCategories.length === 0}
                          className="text-accent hover:underline disabled:text-ink-muted/50 disabled:no-underline cursor-pointer tabular-nums"
                        >
                          全部 ({categoryCounts.total})
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-1">
                        {SIDEBAR_FILTER_CATEGORIES.map((cat) => {
                          const active = selectedFilterCategories.includes(cat.id);
                          const count = categoryCounts.byCategory[cat.id] || 0;
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              aria-pressed={active}
                              title={`${cat.label} (${cat.extensionsLabel})`}
                              onClick={() => toggleFilterCategory(cat.id)}
                              className={`flex items-center justify-between gap-1 px-1.5 py-1 rounded-md text-[11px] transition-colors cursor-pointer min-w-0 ${
                                active
                                  ? 'bg-accent/16 text-accent font-medium ring-1 ring-accent/40'
                                  : count > 0
                                    ? 'bg-subtle/60 text-ink-secondary hover:text-ink hover:bg-hover'
                                    : 'bg-subtle/30 text-ink-muted/65 hover:text-ink-secondary'
                              }`}
                            >
                              <span className="flex items-center gap-1 min-w-0">
                                <FileTypeIcon
                                  fileName={cat.sampleFileName}
                                  className="w-3.5 h-3.5 shrink-0"
                                />
                                <span className="truncate">{cat.shortLabel}</span>
                              </span>
                              <span className="text-[10px] tabular-nums shrink-0 opacity-80">
                                {count}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Active Filter Status & Quick Reset Strip */}
                {isQuickFiltering && (
                  <div className="flex items-center justify-between gap-1.5 px-1 text-[11px] text-ink-muted">
                    <span className="truncate tabular-nums">
                      匹配 {totalQuickMatchedFiles} 个文件
                    </span>
                    <button
                      type="button"
                      onClick={resetQuickFilters}
                      className="text-accent hover:underline shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      重置筛选
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1">
              {workspaceFolders.length === 0 && supportsFolderPicker && (
                <button
                  type="button"
                  onClick={onPickWorkspaceFolder}
                  className="w-full px-2 py-1.5 rounded-md text-left text-xs text-ink-muted hover:text-ink hover:bg-hover/70 flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <StyleIcon name="folder-plus" className="w-4 h-4 shrink-0" />
                  <span>打开项目文件夹...</span>
                </button>
              )}

              {preparedFolders.map(({ folder, persistKey, visibleEntries }) => {
                const isExpanded = resolveFolderExpanded({
                  key: persistKey,
                  persistedExpanded: treeExpansion.expandedFolders,
                  isFiltering: isQuickFiltering,
                  hasFilterMatches: visibleEntries.length > 0,
                  filterOverrides: filterFolderOverrides,
                });
                const shouldMountTree =
                  isExpanded || Boolean(visitedRootFolders[persistKey]);
                const isRootDropTarget = dragOverRootFolderId === folder.id;
                const isTypeRestricted = isProjectTypeRestricted(folder.allowedFileTypes);

                return (
                  <div key={folder.id} className="space-y-0.5">
                    <div
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setFileContext(null);
                        const pos = clampMenuPos(e.clientX, e.clientY, 275);
                        setFolderContext({ folder, ...pos });
                      }}
                      onDragOver={(e) => {
                        if (!isNativeDesktop || !folder.rootPath || !onMoveWorkspaceFile)
                          return;
                        if (e.dataTransfer.types.includes(WORKSPACE_DRAG_MIME)) {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (dragOverRootFolderId !== folder.id) {
                            setDragOverRootFolderId(folder.id);
                          }
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverRootFolderId === folder.id) {
                          setDragOverRootFolderId(null);
                        }
                      }}
                      onDrop={(e) => {
                        setDragOverRootFolderId(null);
                        if (!isNativeDesktop || !folder.rootPath || !onMoveWorkspaceFile)
                          return;
                        const srcPath = e.dataTransfer.getData(WORKSPACE_DRAG_MIME);
                        if (srcPath) {
                          e.preventDefault();
                          e.stopPropagation();
                          void onMoveWorkspaceFile(folder.id, srcPath, folder.rootPath);
                        }
                      }}
                      className={`group flex items-center justify-between gap-1 px-1.5 py-1 rounded-md transition-colors duration-100 ${
                        isRootDropTarget
                          ? 'bg-accent/15 ring-1 ring-accent/40'
                          : 'hover:bg-hover/60'
                      }`}
                    >
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => handleToggleRootFolder(persistKey, isExpanded)}
                        className="flex-1 min-w-0 flex items-center gap-1.5 text-left text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
                      >
                        <StyleIcon
                          name={isExpanded ? 'folder-open' : 'folder'}
                          active={isExpanded}
                          className="w-4 h-4 shrink-0"
                        />
                        <span className="truncate">{folder.folderName}</span>
                      </button>

                      <div className="flex items-center gap-0.5 shrink-0">
                        {isTypeRestricted && folder.allowedFileTypes && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setProjectSettingsFolderId(folder.id);
                            }}
                            aria-label={`${folder.folderName} 项目设置（已限制 ${folder.allowedFileTypes.length} 类文件）`}
                            title={`已设置只展示 ${folder.allowedFileTypes.length} 类文件（点击修改项目设置）`}
                            className="px-1 py-0.5 rounded text-[10px] text-accent bg-accent/12 hover:bg-accent/22 transition-colors cursor-pointer tabular-nums whitespace-nowrap"
                          >
                            {folder.allowedFileTypes.length}类
                          </button>
                        )}
                        {onRefreshWorkspaceFolder && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onRefreshWorkspaceFolder(folder.id);
                            }}
                            aria-label={`刷新 ${folder.folderName}`}
                            title="刷新目录树"
                            className="opacity-0 md:group-hover:opacity-100 focus:opacity-100 p-0.5 rounded text-ink-muted hover:text-ink hover:bg-hover cursor-pointer transition-opacity"
                          >
                            <RefreshCw className="w-3 h-3" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            beginCreateInFolder(folder.id, 'file');
                          }}
                          aria-label={`在 ${folder.folderName} 中新增文件`}
                          title="在此文件夹中快速新增文件"
                          className="opacity-60 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 p-0.5 rounded text-ink-muted hover:text-ink hover:bg-hover cursor-pointer shrink-0 transition-opacity"
                        >
                          <StyleIcon name="file-plus" className="w-4 h-4 shrink-0" />
                        </button>
                      </div>
                    </div>

                    {creatingInFolder?.folderId === folder.id && (
                      <div
                        className="pl-3 pr-2 py-1 space-y-1.5"
                        onBlur={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                            if (newFileNameDraft.trim()) {
                              void submitCreateInFolder();
                            } else {
                              setCreatingInFolder(null);
                              setNewFileNameDraft('');
                            }
                          }
                        }}
                      >
                        {creatingInFolder.label && (
                          <div className="text-[10px] text-ink-muted truncate px-1">
                            位置：{creatingInFolder.label}
                          </div>
                        )}
                        {creatingInFolder.mode === 'dir' ? (
                          <input
                            ref={newFileInputRef}
                            type="text"
                            value={newFileNameDraft}
                            onChange={(e) => setNewFileNameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                void submitCreateInFolder();
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                setCreatingInFolder(null);
                                setNewFileNameDraft('');
                              }
                            }}
                            placeholder="输入子文件夹名，回车创建..."
                            className="w-full px-2 py-1 rounded-md border border-accent/50 bg-canvas text-xs text-ink placeholder:text-ink-muted/60 focus:outline-none"
                          />
                        ) : (
                          (() => {
                            const typeOpt = getCreatableFileTypeOption(newFileType);
                            return (
                              <div className="rounded-lg border border-accent/45 bg-canvas p-1.5 space-y-1.5">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <FileTypeIcon
                                    kind={typeOpt.docKind}
                                    fileName={typeOpt.sampleFileName}
                                    className="w-3.5 h-3.5 shrink-0"
                                  />
                                  <input
                                    ref={newFileInputRef}
                                    type="text"
                                    value={newFileNameDraft}
                                    onChange={(e) => setNewFileNameDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                        e.preventDefault();
                                        void submitCreateInFolder();
                                      } else if (e.key === 'Escape') {
                                        e.preventDefault();
                                        setCreatingInFolder(null);
                                        setNewFileNameDraft('');
                                      }
                                    }}
                                    placeholder={`输入文件名（默认 ${typeOpt.ext}）`}
                                    aria-label="新文件名"
                                    className="min-w-0 flex-1 bg-transparent text-xs text-ink placeholder:text-ink-muted/60 focus:outline-none"
                                  />
                                </div>
                                <div className="pt-1 border-t border-hairline/70 space-y-1.5">
                                  <select
                                    aria-label="选择新建文件类型"
                                    value={newFileType}
                                    onChange={(e) => {
                                      setNewFileType(e.target.value as CreatableFileTypeId);
                                      requestAnimationFrame(() =>
                                        newFileInputRef.current?.focus()
                                      );
                                    }}
                                    className="h-6 w-full px-1.5 rounded border border-hairline bg-surface text-[11px] text-ink focus:outline-none focus:border-accent cursor-pointer"
                                  >
                                    {CREATABLE_FILE_TYPES.map((opt) => (
                                      <option key={opt.id} value={opt.id}>
                                        {opt.label} ({opt.ext})
                                      </option>
                                    ))}
                                  </select>
                                  <div className="flex items-center justify-end gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCreatingInFolder(null);
                                        setNewFileNameDraft('');
                                      }}
                                      className="h-6 px-2 rounded text-[11px] text-ink-muted hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
                                    >
                                      取消
                                    </button>
                                    <button
                                      type="button"
                                      disabled={!newFileNameDraft.trim()}
                                      onClick={() => void submitCreateInFolder()}
                                      className="h-6 px-2.5 rounded bg-accent text-white text-[11px] font-medium hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer"
                                    >
                                      创建
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })()
                        )}
                      </div>
                    )}

                    {shouldMountTree && (
                      <div
                        aria-hidden={!isExpanded}
                        className={`grid transition-[grid-template-rows,opacity] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                          isExpanded
                            ? 'grid-rows-[1fr] opacity-100'
                            : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                        }`}
                      >
                        <div
                          className="overflow-hidden"
                          {...(!isExpanded
                            ? ({
                                inert: true,
                              } as unknown as React.HTMLAttributes<HTMLDivElement>)
                            : {})}
                        >
                          {visibleEntries.length === 0 ? (
                            <p className="pl-7 pr-2 py-1 text-[11px] text-ink-muted">
                              {isQuickFiltering || isTypeRestricted
                                ? '无匹配文件'
                                : '暂无支持文档'}
                            </p>
                          ) : (
                            <WorkspaceTreeList
                              folderId={folder.id}
                              folderPersistKey={persistKey}
                              entries={visibleEntries}
                              normActiveFilePath={normActiveFilePath}
                              persistedExpandedSubDirs={treeExpansion.expandedSubDirs}
                              isFiltering={isQuickFiltering}
                              filterSubDirOverrides={filterSubDirOverrides}
                              visitedSubDirs={visitedSubDirs}
                              onToggleSubDir={handleToggleSubDir}
                              renamingPathKey={
                                renamingTarget?.kind === 'workspace'
                                  ? renamingTarget.key
                                  : null
                              }
                              renameDraft={renameDraft}
                              renameInputRef={renameInputRef}
                              canDragMove={Boolean(
                                isNativeDesktop && onMoveWorkspaceFile
                              )}
                              onRenameDraftChange={setRenameDraft}
                              onCommitRename={commitSidebarRename}
                              onCancelRename={handleCancelRename}
                              onOpenEntry={onOpenWorkspaceEntry}
                              onContextMenuEntry={handleContextMenuWorkspaceEntry}
                              onContextMenuDir={handleContextMenuWorkspaceDir}
                              onDropFileToDir={handleDropFileToDir}
                            />
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Lightweight #Tag Index */}
          {tagCounts.length > 0 && onSearchTag && (
            <div className="pt-2 border-t border-hairline/70 space-y-1.5">
              <button
                type="button"
                aria-expanded={tagsExpanded}
                onClick={() => setTagsExpanded((prev) => !prev)}
                className="w-full flex items-center justify-between px-2 py-0.5 text-[11px] text-ink-muted hover:text-ink cursor-pointer"
              >
                <span className="inline-flex items-center gap-1 font-medium">
                  <StyleIcon name="tag" active={tagsExpanded} className="w-3.5 h-3.5 shrink-0" />
                  <span className="tabular-nums">标签 ({tagCounts.length})</span>
                </span>
                <span className="text-[10px]">{tagsExpanded ? '收起' : '展开'}</span>
              </button>
              {tagsExpanded && (
                <div className="flex flex-wrap gap-1 px-2 pb-1">
                  {tagCounts.map(([tag, count]) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onSearchTag(`#${tag}`)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-subtle/80 hover:bg-hover text-[11px] text-ink-secondary hover:text-ink transition-colors cursor-pointer"
                      title={`搜索标签 #${tag}`}
                    >
                      <span>#{tag}</span>
                      <span className="text-[10px] text-ink-muted tabular-nums">
                        {count}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Docked Section: 最近使用 (Single Two-State Time Icon) */}
        <div className="shrink-0 border-t border-hairline bg-surface px-2 py-1.5">
          <div className="group flex items-center justify-between gap-1 px-1.5 py-1 rounded-md hover:bg-hover/60 transition-colors">
            <button
              type="button"
              aria-expanded={recentExpanded}
              onClick={() => setRecentExpanded((prev) => !prev)}
              className={`flex-1 min-w-0 flex items-center gap-1.5 text-left text-xs transition-colors cursor-pointer ${
                recentExpanded
                  ? 'font-semibold text-ink'
                  : 'font-medium text-ink-secondary hover:text-ink'
              }`}
            >
              <StyleIcon
                name={recentExpanded ? 'history' : 'clock'}
                active={recentExpanded}
                className="w-4 h-4 shrink-0"
              />
              <span className="truncate">最近使用</span>
              {recentFiles.length > 0 && (
                <span className="text-[11px] font-normal text-ink-muted tabular-nums ml-0.5">
                  {recentFiles.length}
                </span>
              )}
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
                className="opacity-0 group-hover:opacity-100 focus:opacity-100 px-1.5 py-0.5 rounded text-[10px] text-ink-muted hover:text-ink hover:bg-hover cursor-pointer shrink-0 transition-opacity whitespace-nowrap"
              >
                清空
              </button>
            )}
          </div>

          <div
            aria-hidden={!recentExpanded}
            className={`grid transition-[grid-template-rows,opacity] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] ${
              recentExpanded
                ? 'grid-rows-[1fr] opacity-100'
                : 'grid-rows-[0fr] opacity-0 pointer-events-none'
            }`}
          >
            <div
              className="overflow-hidden"
              {...(!recentExpanded
                ? ({ inert: true } as unknown as React.HTMLAttributes<HTMLDivElement>)
                : {})}
            >
              {recentFiles.length === 0 ? (
                <p className="pl-6 pr-2 py-1.5 text-[11px] text-ink-muted">
                  暂无最近打开的文档
                </p>
              ) : (
                <ul className="mt-0.5 max-h-48 overflow-y-auto space-y-0.5 pb-0.5">
                  {recentFiles.map((entry) => {
                    const normEntry = entry.filePath.replace(/\\/g, '/').toLowerCase();
                    const isCurrent = Boolean(
                      normActiveFilePath && normEntry === normActiveFilePath
                    );
                    const isRenamingThis =
                      renamingTarget?.kind === 'recent' &&
                      renamingTarget.key === normEntry;
                    return (
                      <li key={entry.filePath}>
                        {isRenamingThis ? (
                          <div className="w-full pl-5 pr-2 py-1 rounded-md bg-subtle flex items-center gap-1.5">
                            <FileTypeIcon
                              fileName={entry.filePath}
                              className="w-3.5 h-3.5 shrink-0"
                            />
                            <input
                              ref={renameInputRef}
                              type="text"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onBlur={commitSidebarRename}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                  e.preventDefault();
                                  commitSidebarRename();
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setRenamingTarget(null);
                                }
                              }}
                              onMouseDown={(e) => e.stopPropagation()}
                              onClick={(e) => e.stopPropagation()}
                              className="w-full min-w-0 bg-canvas border border-hairline rounded px-1 py-0.5 text-xs text-ink focus:outline-none"
                            />
                          </div>
                        ) : (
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
                            className={`w-full pl-5 pr-2 py-1 rounded-md text-left text-xs flex items-center gap-1.5 cursor-pointer transition-colors duration-100 ${
                              isCurrent
                                ? 'bg-subtle text-ink font-medium'
                                : 'text-ink-secondary hover:text-ink hover:bg-hover/70'
                            }`}
                          >
                            <FileTypeIcon
                              fileName={entry.filePath}
                              className="w-3.5 h-3.5 shrink-0"
                            />
                            <span className="truncate">
                              {entry.title || '无标题'}
                            </span>
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      </aside>

      {/* Right-Click Context Menu on Pinned / Folder Document File (Unified with Tab Context Menu) */}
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
              ? stripDocExtension(fileContext.entry.name)
              : fileContext.kind === 'recent'
                ? fileContext.entry.title || '无标题'
                : '无标题');

          return (
            <DocContextMenu
              target={{
                docId: doc?.id,
                title,
                filePath,
                docKind: doc ? getDocumentKind(doc) : undefined,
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
                doc || (isNativeDesktop && filePath)
                  ? () => {
                      setRenameDraft(title);
                      if (fileContext.kind === 'pinned' && doc) {
                        setRenamingTarget({ kind: 'doc', key: doc.id, docId: doc.id });
                      } else if (fileContext.kind === 'recent') {
                        setRenamingTarget({
                          kind: 'recent',
                          key: fileContext.entry.filePath
                            .replace(/\\/g, '/')
                            .toLowerCase(),
                          docId: doc?.id,
                          filePath: fileContext.entry.filePath,
                        });
                      } else if (fileContext.kind === 'workspace') {
                        const rawPath =
                          fileContext.entry.fullPath || fileContext.entry.relativePath;
                        setRenamingTarget({
                          kind: 'workspace',
                          key: rawPath.replace(/\\/g, '/').toLowerCase(),
                          docId: doc?.id,
                          filePath: fileContext.entry.fullPath,
                        });
                      }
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
              onConvertToMarkdown={
                doc && getDocumentKind(doc) === 'docx' && onConvertWordToMarkdown
                  ? () => onConvertWordToMarkdown(doc)
                  : undefined
              }
              onPrintPdf={() => {
                if (doc) {
                  onPrintPdf(doc.id);
                } else if (fileContext.kind === 'workspace') {
                  onOpenWorkspaceEntry(fileContext.entry, { action: 'print-pdf' });
                } else if (fileContext.kind === 'recent') {
                  onOpenRecentFile(fileContext.entry, { action: 'print-pdf' });
                }
              }}
              onFormatMarkdown={
                doc &&
                onFormatMarkdown &&
                isFormattableMarkdownDoc(doc) &&
                !doc.readOnly
                  ? () => onFormatMarkdown(doc)
                  : undefined
              }
              onCopyRichText={() => {
                if (doc) {
                  onCopyRichText(doc);
                } else if (fileContext.kind === 'workspace') {
                  onOpenWorkspaceEntry(fileContext.entry, { action: 'copy-rich' });
                } else if (fileContext.kind === 'recent') {
                  onOpenRecentFile(fileContext.entry, { action: 'copy-rich' });
                }
              }}
              onCopyWeChatHtml={
                doc && onCopyWeChatHtml ? () => onCopyWeChatHtml(doc) : undefined
              }
              onOpenHistory={
                doc && onOpenHistory ? () => onOpenHistory(doc) : undefined
              }
              onTrashFile={
                onTrashWorkspaceFile && filePath && isNativeDesktop
                  ? () => {
                      const folderId =
                        fileContext.kind === 'workspace'
                          ? fileContext.folderId
                          : undefined;
                      void onTrashWorkspaceFile(folderId, filePath, title);
                    }
                  : undefined
              }
              onCloseTab={doc ? () => onCloseDoc(doc.id) : undefined}
              onCloseOtherTabs={doc ? () => onCloseOtherDocs(doc.id) : undefined}
            />
          );
        })()}

      {/* Right-Click Context Menu on Project Folder / Subfolder Row */}
      {folderContext &&
        (() => {
          const targetDirPath = resolveFolderContextPath(folderContext);
          return (
            <div
              ref={folderMenuRef}
              role="menu"
              aria-label="项目文件夹菜单"
              onContextMenu={(e) => e.preventDefault()}
              style={{ left: folderContext.x, top: folderContext.y }}
              className="fixed z-50 w-48 rounded-xl border border-hairline bg-surface p-1 shadow-lg text-xs text-ink select-none"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const { folder, subDirEntry } = folderContext;
                  setFolderContext(null);
                  beginCreateInFolder(
                    folder.id,
                    'file',
                    subDirEntry?.fullPath,
                    subDirEntry ? subDirEntry.relativePath : undefined
                  );
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
              >
                <StyleIcon name="file-plus" className="w-3.5 h-3.5 shrink-0" />
                <span>新建文件...</span>
              </button>

              {onCreateSubfolderInFolder &&
                (isNativeDesktop || !folderContext.subDirEntry) && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const { folder, subDirEntry } = folderContext;
                      setFolderContext(null);
                      beginCreateInFolder(
                        folder.id,
                        'dir',
                        subDirEntry?.fullPath,
                        subDirEntry ? subDirEntry.relativePath : undefined
                      );
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                  >
                    <StyleIcon name="folder-plus" className="w-3.5 h-3.5 shrink-0" />
                    <span>新建子文件夹...</span>
                  </button>
                )}

              <div className="my-1 h-px bg-hairline" aria-hidden="true" />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setFolderContext(null);
                  onRevealDoc(targetDirPath);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
              >
                <StyleIcon name="folder-open" className="w-3.5 h-3.5 shrink-0" />
                <span>打开文件位置</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setFolderContext(null);
                  onCopyDocPath(targetDirPath);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                <span>复制目录路径</span>
              </button>

              {!folderContext.subDirEntry && onRefreshWorkspaceFolder && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const fid = folderContext.folder.id;
                    setFolderContext(null);
                    void onRefreshWorkspaceFolder(fid);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                >
                  <RefreshCw
                    className="w-3.5 h-3.5 text-ink-muted"
                    aria-hidden="true"
                  />
                  <span>刷新目录</span>
                </button>
              )}

              {!folderContext.subDirEntry && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const fid = folderContext.folder.id;
                    setFolderContext(null);
                    setProjectSettingsFolderId(fid);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer"
                >
                  <StyleIcon name="settings" className="w-3.5 h-3.5 shrink-0" />
                  <span>项目设置...</span>
                </button>
              )}

              {(folderContext.subDirEntry
                ? Boolean(
                    onTrashWorkspaceFile &&
                      isNativeDesktop &&
                      folderContext.subDirEntry.fullPath
                  )
                : true) && (
                <div className="my-1 h-px bg-hairline" aria-hidden="true" />
              )}

              {folderContext.subDirEntry ? (
                onTrashWorkspaceFile &&
                isNativeDesktop &&
                folderContext.subDirEntry.fullPath && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const { folder, subDirEntry } = folderContext;
                      setFolderContext(null);
                      if (subDirEntry?.fullPath) {
                        void onTrashWorkspaceFile(
                          folder.id,
                          subDirEntry.fullPath,
                          subDirEntry.name
                        );
                      }
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-rose-600 dark:text-rose-400 hover:bg-subtle transition-colors cursor-pointer"
                  >
                    <StyleIcon name="trash" className="w-3.5 h-3.5 shrink-0" />
                    <span>移至回收站</span>
                  </button>
                )
              ) : (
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
                  <StyleIcon name="trash" className="w-3.5 h-3.5 shrink-0" />
                  <span>移除文件夹</span>
                </button>
              )}
            </div>
          );
        })()}

      {/* Per-Project Settings Modal (Allowed File Types Configuration) */}
      <ProjectSettingsModal
        folder={
          projectSettingsFolderId
            ? workspaceFolders.find((f) => f.id === projectSettingsFolderId) || null
            : null
        }
        onClose={() => setProjectSettingsFolderId(null)}
        onSaveAllowedFileTypes={(folderId, allowedFileTypes) => {
          onUpdateProjectAllowedFileTypes?.(folderId, allowedFileTypes);
        }}
      />
    </>
  );
});
Sidebar.displayName = 'Sidebar';
