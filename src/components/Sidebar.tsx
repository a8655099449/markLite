import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  GitBranch,
  PinOff,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from './ThemedIcons';
import type { DocKind, MarkdownDocument, PinnedFileEntry, RecentFileEntry } from '../types/editor';
import {
  isFilePathPinned,
  mergeSidebarPinnedItems,
  normalizePinnedFilePath,
} from '../utils/pinnedFiles';
import { getDocumentKind, isTodoFileName, stripDocExtension } from '../utils/docType';
import { isFormattableMarkdownDoc } from '../utils/markdownFormat';
import { extractMarkdownTags } from '../utils/markdown';
import {
  isTauriNativeClient,
  readLocalFileContent,
  supportsWorkspaceFolderPicker,
  type WorkspaceTreeEntry,
} from '../utils/localFileBridge';
import {
  resolveDefaultCreatableTypeForFolder,
  type CreatableFileTypeId,
  type WorkspaceCreationPreview,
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
  type ProjectDefaultFileTypeId,
  type ProjectFileTypeId,
  type ProjectGitHubSyncConfig,
  type SidebarFilterCategoryId,
  type SidebarTreeExpansionState,
} from '../utils/projectFilter';
import type {
  GitHubInitCreateRequest,
  GitHubProjectSyncRequest,
  GitHubSyncActionResult,
} from '../utils/githubSync';
import { safeLocalStorage } from '../utils/safeStorage';
import {
  beginSidebarPointerDrag,
  collectSiblingNamesInTree,
  useSidebarPointerDragState,
} from '../utils/workspaceDragDrop';
import { DocContextMenu } from './DocContextMenu';
import { FileTypeIcon } from './FileTypeIcon';
import { InlineWorkspaceCreator } from './InlineWorkspaceCreator';
import {
  ProjectSettingsModal,
  type ProjectSettingsTabId,
  type ProjectSettingsUpdatePayload,
} from './ProjectSettingsModal';
import { StyleIcon } from './StyleIcon';
import { TodoPendingBadge } from './TodoPendingBadge';
import {
  parseTodoFilePendingBadge,
  type TodoFilePendingBadge,
} from '../utils/todoCodec';
import { useI18n } from '../i18n';

export interface WorkspaceFolderState {
  id: string;
  folderName: string;
  rootPath?: string;
  rootDirHandle?: unknown;
  entries: WorkspaceTreeEntry[];
  allowedFileTypes?: ProjectFileTypeId[];
  defaultFileType?: ProjectDefaultFileTypeId;
  githubSync?: ProjectGitHubSyncConfig;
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
  pinnedFiles?: PinnedFileEntry[];
  onTogglePinFilePath?: (filePath: string, title?: string, docKind?: DocKind) => void;
  onOpenPinnedFile?: (entry: PinnedFileEntry) => void;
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
  onUpdateProjectSettings?: (
    folderId: string,
    payload: ProjectSettingsUpdatePayload
  ) => void;
  githubToken?: string;
  onGithubTokenChange?: (token: string) => void;
  onSyncProjectWithGitHub?: (
    req: GitHubProjectSyncRequest
  ) => Promise<GitHubSyncActionResult>;
  onInitAndCreateGitHubRepo?: (
    req: GitHubInitCreateRequest
  ) => Promise<GitHubSyncActionResult>;
  revealFolderTarget?: {
    nonce: number;
    folderId: string;
    relativeSubDir?: string;
  } | null;
}

type FileContextState =
  | {
      kind: 'pinned';
      doc: MarkdownDocument;
      x: number;
      y: number;
    }
  | {
      kind: 'pinned-file';
      entry: PinnedFileEntry;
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

interface CreatingInFolderState {
  folderId: string;
  mode: 'file' | 'dir';
  targetDir?: string;
  relativeSubDir?: string;
}

interface WorkspaceTreeListProps {
  folderId: string;
  folderPersistKey: string;
  rootAllEntries: readonly WorkspaceTreeEntry[];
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
  canCreateDir: boolean;
  activeCreation?: CreatingInFolderState | null;
  newFileNameDraft: string;
  newFileType: CreatableFileTypeId;
  onNewFileNameDraftChange: (next: string) => void;
  onSelectNewFileType: (nextType: CreatableFileTypeId) => void;
  onChangeCreationMode: (nextMode: 'file' | 'dir') => void;
  onBeginCreateInSubDir: (entry: WorkspaceTreeEntry) => void;
  onSubmitCreation: (preview: WorkspaceCreationPreview) => void;
  onCancelCreation: () => void;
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
  todoBadgesByNormPath?: Record<string, TodoFilePendingBadge | null>;
}

const WorkspaceTreeList = React.memo<WorkspaceTreeListProps>(
  ({
    folderId,
    folderPersistKey,
    rootAllEntries,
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
    canCreateDir,
    activeCreation,
    newFileNameDraft,
    newFileType,
    onNewFileNameDraftChange,
    onSelectNewFileType,
    onChangeCreationMode,
    onBeginCreateInSubDir,
    onSubmitCreation,
    onCancelCreation,
    onRenameDraftChange,
    onCommitRename,
    onCancelRename,
    onOpenEntry,
    onContextMenuEntry,
    onContextMenuDir,
    onDropFileToDir,
    todoBadgesByNormPath,
  }) => {
    const [dragOverDirKey, setDragOverDirKey] = useState<string | null>(null);
    const pointerDrag = useSidebarPointerDragState();
    const { tr } = useI18n();

    return (
      <ul className="space-y-0.5">
        {entries.map((entry) => {
          const padLeft = `${Math.min(depth, 5) * 12 + 12}px`;
          if (entry.isDir) {
            const dirKey = getSubDirPersistKey(folderPersistKey, entry.relativePath);
            const normEntryRel = entry.relativePath.replace(/\\/g, '/');
            const normActiveCreationRel = activeCreation?.relativeSubDir?.replace(
              /\\/g,
              '/'
            );
            const isCreatingDirectlyHere = Boolean(
              activeCreation &&
                activeCreation.folderId === folderId &&
                normActiveCreationRel === normEntryRel
            );
            const hasCreatorInSubtree = Boolean(
              activeCreation &&
                activeCreation.folderId === folderId &&
                normActiveCreationRel &&
                (normActiveCreationRel === normEntryRel ||
                  normActiveCreationRel.startsWith(`${normEntryRel}/`))
            );
            const baseExpanded = resolveFolderExpanded({
              key: dirKey,
              persistedExpanded: persistedExpandedSubDirs,
              isFiltering,
              hasFilterMatches: Boolean(entry.children && entry.children.length > 0),
              filterOverrides: filterSubDirOverrides,
            });
            const isExpanded = baseExpanded || hasCreatorInSubtree;
            const hasChildren = Boolean(entry.children && entry.children.length > 0);
            const shouldMountChildren =
              hasCreatorInSubtree ||
              (hasChildren && (isExpanded || Boolean(visitedSubDirs[dirKey])));
            const subDirDropKey = `sub:${folderId}:${entry.relativePath}`;
            const canAcceptFolderDrop = Boolean(
              canDragMove && entry.fullPath && onDropFileToDir
            );
            const isPointerDropTarget = Boolean(
              canAcceptFolderDrop &&
                pointerDrag?.hitTarget?.kind === 'folder-move' &&
                pointerDrag.hitTarget.folderKey === subDirDropKey
            );
            const isDropTarget =
              dragOverDirKey === entry.relativePath || isPointerDropTarget;

            return (
              <li key={entry.relativePath}>
                <div
                  data-sidebar-folder-key={canAcceptFolderDrop ? subDirDropKey : undefined}
                  data-sidebar-folder-id={canAcceptFolderDrop ? folderId : undefined}
                  data-sidebar-folder-dir={
                    canAcceptFolderDrop ? entry.fullPath : undefined
                  }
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
                  className={`group w-full pr-1.5 py-1 rounded-md flex items-center justify-between gap-1 cursor-pointer transition-colors duration-100 ${
                    isDropTarget
                      ? 'bg-accent/15 text-ink ring-1 ring-accent/40'
                      : 'text-ink-secondary hover:text-ink hover:bg-hover/70'
                  }`}
                >
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleSubDir(dirKey, isExpanded);
                    }}
                    className="flex-1 min-w-0 flex items-center gap-1.5 text-left text-xs cursor-pointer"
                  >
                    <StyleIcon
                      name={isExpanded ? 'folder-open' : 'folder'}
                      active={isExpanded}
                      className="w-4 h-4 shrink-0"
                    />
                    <span className="truncate">{entry.name}</span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onBeginCreateInSubDir(entry);
                    }}
                    aria-label={tr(
                      `在 ${entry.name} 中新增文件`,
                      `New file in ${entry.name}`
                    )}
                    title={tr(
                      `在 ${entry.name} 中快速新建文件或子目录`,
                      `Quickly create a file or subfolder in ${entry.name}`
                    )}
                    className="opacity-0 md:group-hover:opacity-100 focus:opacity-100 p-0.5 rounded text-ink-muted hover:text-ink hover:bg-hover cursor-pointer shrink-0 transition-opacity"
                  >
                    <StyleIcon name="file-plus" className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </div>

                {shouldMountChildren && (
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
                      {isCreatingDirectlyHere && activeCreation && (
                        <InlineWorkspaceCreator
                          mode={activeCreation.mode}
                          selectedType={newFileType}
                          draft={newFileNameDraft}
                          existingSiblingNames={collectSiblingNamesInTree(
                            rootAllEntries,
                            entry.relativePath
                          )}
                          canCreateDir={canCreateDir}
                          indentPx={Math.min(depth + 1, 3) * 8 + 8}
                          onDraftChange={onNewFileNameDraftChange}
                          onSelectType={onSelectNewFileType}
                          onModeChange={onChangeCreationMode}
                          onSubmit={onSubmitCreation}
                          onCancel={onCancelCreation}
                        />
                      )}
                      {entry.children && entry.children.length > 0 && (
                        <WorkspaceTreeList
                          folderId={folderId}
                          folderPersistKey={folderPersistKey}
                          rootAllEntries={rootAllEntries}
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
                          canCreateDir={canCreateDir}
                          activeCreation={activeCreation}
                          newFileNameDraft={newFileNameDraft}
                          newFileType={newFileType}
                          onNewFileNameDraftChange={onNewFileNameDraftChange}
                          onSelectNewFileType={onSelectNewFileType}
                          onChangeCreationMode={onChangeCreationMode}
                          onBeginCreateInSubDir={onBeginCreateInSubDir}
                          onSubmitCreation={onSubmitCreation}
                          onCancelCreation={onCancelCreation}
                          onRenameDraftChange={onRenameDraftChange}
                          onCommitRename={onCommitRename}
                          onCancelRename={onCancelRename}
                          onOpenEntry={onOpenEntry}
                          onContextMenuEntry={onContextMenuEntry}
                          onContextMenuDir={onContextMenuDir}
                          onDropFileToDir={onDropFileToDir}
                          todoBadgesByNormPath={todoBadgesByNormPath}
                        />
                      )}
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
                  onPointerDown={(e) => {
                    beginSidebarPointerDrag(
                      e,
                      {
                        kind: 'workspace-entry',
                        folderId,
                        relativePath: entry.relativePath,
                        fullPath: entry.fullPath,
                        name: entry.name,
                      },
                      {
                        nativeMoveFilePath:
                          canDragMove && entry.fullPath ? entry.fullPath : undefined,
                      }
                    );
                  }}
                  onClick={() => onOpenEntry(entry)}
                  onContextMenu={(e) => onContextMenuEntry(e, folderId, entry)}
                  title={tr(
                    `${entry.fullPath || entry.relativePath}（可拖入编辑区或右侧分栏打开）`,
                    `${entry.fullPath || entry.relativePath} (Drag into editor or split pane to open)`
                  )}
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
                  <span className="truncate min-w-0 flex-1">{entry.name}</span>
                  {todoBadgesByNormPath && (
                    <TodoPendingBadge badge={todoBadgesByNormPath[entryNorm]} />
                  )}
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
  pinnedFiles = [],
  onTogglePinFilePath,
  onOpenPinnedFile,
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
  onUpdateProjectSettings,
  githubToken,
  onGithubTokenChange,
  onSyncProjectWithGitHub,
  onInitAndCreateGitHubRepo,
  revealFolderTarget,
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
  const [projectSettingsState, setProjectSettingsState] = useState<{
    folderId: string;
    tab: ProjectSettingsTabId;
  } | null>(null);
  const [creatingInFolder, setCreatingInFolder] =
    useState<CreatingInFolderState | null>(null);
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
  const renameInputRef = useRef<HTMLInputElement>(null);
  const workspaceFoldersRef = useRef(workspaceFolders);
  workspaceFoldersRef.current = workspaceFolders;
  const documentsRef = useRef(documents);
  documentsRef.current = documents;

  const isNativeDesktop = isTauriNativeClient();
  const supportsFolderPicker = supportsWorkspaceFolderPicker();
  const pointerDrag = useSidebarPointerDragState();
  const { isEn, tr } = useI18n();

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

  // Expand project folder & subfolder chain when Ctrl+N / TopHeader + creates a file in it
  useEffect(() => {
    if (!revealFolderTarget) return;
    const targetFolder = workspaceFoldersRef.current.find(
      (f) => f.id === revealFolderTarget.folderId
    );
    if (!targetFolder) return;
    const fKey = getWorkspaceFolderPersistKey(targetFolder);
    setVisitedRootFolders((prev) =>
      prev[fKey] ? prev : { ...prev, [fKey]: true }
    );
    if (isQuickFilteringRef.current) {
      setFilterFolderOverrides((prev) => ({ ...prev, [fKey]: true }));
    }
    setTreeExpansion((prev) => {
      const nextSubDirs = { ...prev.expandedSubDirs };
      if (revealFolderTarget.relativeSubDir) {
        const segments = revealFolderTarget.relativeSubDir
          .replace(/\\/g, '/')
          .split('/')
          .filter(Boolean);
        let acc = '';
        for (const seg of segments) {
          acc = acc ? `${acc}/${seg}` : seg;
          const subKey = getSubDirPersistKey(fKey, acc);
          nextSubDirs[subKey] = true;
        }
      }
      return {
        ...prev,
        expandedFolders: { ...prev.expandedFolders, [fKey]: true },
        expandedSubDirs: nextSubDirs,
      };
    });
    if (revealFolderTarget.relativeSubDir) {
      const segments = revealFolderTarget.relativeSubDir
        .replace(/\\/g, '/')
        .split('/')
        .filter(Boolean);
      const subKeys: string[] = [];
      let acc = '';
      for (const seg of segments) {
        acc = acc ? `${acc}/${seg}` : seg;
        subKeys.push(getSubDirPersistKey(fKey, acc));
      }
      if (subKeys.length > 0) {
        setVisitedSubDirs((prev) => {
          const next = { ...prev };
          for (const k of subKeys) next[k] = true;
          return next;
        });
        if (isQuickFilteringRef.current) {
          setFilterSubDirOverrides((prev) => {
            const next = { ...prev };
            for (const k of subKeys) next[k] = true;
            return next;
          });
        }
      }
    }
  }, [revealFolderTarget]);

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

  // Live unfinished-task badges for open `.todo` documents (keyed by docId & normalized path)
  const { openTodoBadgesByDocId, openTodoBadgesByNormPath } = useMemo(() => {
    const byId = new Map<string, TodoFilePendingBadge>();
    const byPath: Record<string, TodoFilePendingBadge | null> = {};
    for (const doc of documents) {
      if (getDocumentKind(doc) !== 'todo') continue;
      const badge = parseTodoFilePendingBadge(doc.content);
      if (badge) {
        byId.set(doc.id, badge);
        if (doc.filePath) {
          byPath[doc.filePath.replace(/\\/g, '/').toLowerCase()] = badge;
        }
      }
    }
    return { openTodoBadgesByDocId: byId, openTodoBadgesByNormPath: byPath };
  }, [documents]);

  // Disk-cached unfinished-task badges for unopened `.todo` files inside workspace folders
  const [diskTodoBadges, setDiskTodoBadges] = useState<
    Record<string, TodoFilePendingBadge | null>
  >({});

  useEffect(() => {
    if (!open || workspaceFolders.length === 0) return;

    const todoEntries: Array<{ key: string; entry: WorkspaceTreeEntry }> = [];
    const walk = (entries: WorkspaceTreeEntry[]) => {
      for (const entry of entries) {
        if (entry.isDir) {
          if (entry.children && entry.children.length > 0) {
            walk(entry.children);
          }
        } else if (isTodoFileName(entry.name)) {
          const key = (entry.fullPath || entry.relativePath)
            .replace(/\\/g, '/')
            .toLowerCase();
          todoEntries.push({ key, entry });
        }
      }
    };
    for (const folder of workspaceFolders) {
      walk(folder.entries);
    }
    if (todoEntries.length === 0) return;

    let cancelled = false;
    const loadTodoBadges = async () => {
      const nextEntries: Array<[string, TodoFilePendingBadge | null]> = [];
      for (const { key, entry } of todoEntries) {
        if (cancelled) return;
        try {
          let rawText: string | null = null;
          if (entry.fullPath && isNativeDesktop) {
            rawText = await readLocalFileContent(entry.fullPath);
          } else if (
            entry.handle &&
            typeof (entry.handle as FileSystemFileHandle).getFile === 'function'
          ) {
            const file = await (entry.handle as FileSystemFileHandle).getFile();
            rawText = await file.text();
          }
          if (rawText !== null) {
            nextEntries.push([key, parseTodoFilePendingBadge(rawText)]);
          }
        } catch {
          // Ignore unreadable or transient disk files
        }
      }
      if (cancelled || nextEntries.length === 0) return;
      setDiskTodoBadges((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const [k, badge] of nextEntries) {
          const prevBadge = prev[k];
          if (
            prevBadge?.badgeCount !== badge?.badgeCount ||
            prevBadge?.showBadge !== badge?.showBadge ||
            prevBadge?.highestPriority !== badge?.highestPriority ||
            prevBadge?.excludedLowCount !== badge?.excludedLowCount
          ) {
            next[k] = badge;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    };
    void loadTodoBadges();
    return () => {
      cancelled = true;
    };
  }, [isNativeDesktop, open, workspaceFolders]);

  const mergedTodoBadgesByNormPath = useMemo(() => {
    return {
      ...diskTodoBadges,
      ...openTodoBadgesByNormPath,
    };
  }, [diskTodoBadges, openTodoBadgesByNormPath]);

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

  const pinnedItems = useMemo(
    () => mergeSidebarPinnedItems(documents, pinnedFiles),
    [documents, pinnedFiles]
  );
  const pinnedPathSet = useMemo(
    () => new Set(pinnedFiles.map((item) => normalizePinnedFilePath(item.filePath))),
    [pinnedFiles]
  );
  const draftDocs = documents.filter((d) => !d.filePath && !d.isPinned);

  const expandRelativeSubDirChain = (
    folderPersistKey: string,
    relPath?: string
  ) => {
    if (!relPath) return;
    const segments = relPath.replace(/\\/g, '/').split('/').filter(Boolean);
    if (segments.length === 0) return;
    const subKeys: string[] = [];
    let acc = '';
    for (const seg of segments) {
      acc = acc ? `${acc}/${seg}` : seg;
      subKeys.push(getSubDirPersistKey(folderPersistKey, acc));
    }
    setVisitedSubDirs((prev) => {
      const next = { ...prev };
      for (const k of subKeys) next[k] = true;
      return next;
    });
    if (isQuickFilteringRef.current) {
      setFilterSubDirOverrides((prev) => {
        const next = { ...prev };
        for (const k of subKeys) next[k] = true;
        return next;
      });
    }
    setTreeExpansion((prev) => {
      const nextSubDirs = { ...prev.expandedSubDirs };
      for (const k of subKeys) nextSubDirs[k] = true;
      return {
        ...prev,
        expandedSubDirs: nextSubDirs,
      };
    });
  };

  const beginCreateInFolder = (
    folderId: string,
    mode: 'file' | 'dir' = 'file',
    targetDir?: string,
    relativeSubDir?: string
  ) => {
    if (
      creatingInFolder &&
      creatingInFolder.folderId === folderId &&
      (creatingInFolder.relativeSubDir || '') === (relativeSubDir || '') &&
      creatingInFolder.mode === mode
    ) {
      setCreatingInFolder(null);
      setNewFileNameDraft('');
      return;
    }

    const targetFolder = workspaceFolders.find((f) => f.id === folderId);
    if (targetFolder) {
      const fKey = getWorkspaceFolderPersistKey(targetFolder);
      setVisitedRootFolders((prev) => ({ ...prev, [fKey]: true }));
      if (isQuickFiltering) {
        setFilterFolderOverrides((prev) => ({ ...prev, [fKey]: true }));
      }
      setTreeExpansion((prev) => ({
        ...prev,
        expandedFolders: { ...prev.expandedFolders, [fKey]: true },
      }));
      expandRelativeSubDirChain(fKey, relativeSubDir);
    }
    setCreatingInFolder({ folderId, mode, targetDir, relativeSubDir });
    setNewFileNameDraft('');
    setNewFileType(
      resolveDefaultCreatableTypeForFolder(
        targetFolder?.allowedFileTypes,
        targetFolder?.defaultFileType
      )
    );
  };

  const cancelCreateInFolder = () => {
    setCreatingInFolder(null);
    setNewFileNameDraft('');
  };

  const submitCreateInFolder = async (preview: WorkspaceCreationPreview) => {
    const state = creatingInFolder;
    if (!state || preview.isDuplicate) return;
    setCreatingInFolder(null);
    setNewFileNameDraft('');

    const targetFolder = workspaceFolders.find((f) => f.id === state.folderId);
    const fKey = targetFolder
      ? getWorkspaceFolderPersistKey(targetFolder)
      : null;

    if (preview.effectiveMode === 'dir' && onCreateSubfolderInFolder) {
      await onCreateSubfolderInFolder(
        state.folderId,
        preview.submitRawName,
        state.targetDir
      );
      if (fKey) {
        const createdRel = [state.relativeSubDir, preview.submitRawName]
          .filter(Boolean)
          .join('/');
        expandRelativeSubDirChain(fKey, createdRel);
      }
    } else {
      await onCreateFileInFolder(
        state.folderId,
        preview.submitRawName,
        state.targetDir,
        preview.effectiveTypeId
      );
      if (fKey && preview.subDir) {
        const createdParentRel = [state.relativeSubDir, preview.subDir]
          .filter(Boolean)
          .join('/');
        expandRelativeSubDirChain(fKey, createdParentRel);
      }
    }
  };

  return (
    <>
      <aside
        aria-label={tr('侧边栏导航', 'Sidebar Navigation')}
        onContextMenu={(e) => e.preventDefault()}
        style={{ '--sidebar-w': `${width}px` } as React.CSSProperties}
        className="no-print w-64 sm:w-[var(--sidebar-w)] border-r border-hairline bg-surface flex flex-col shrink-0 h-full select-none z-20 fixed sm:static inset-y-0 left-0"
      >
        {/* Main Scrollable Body: Pinned + Projects + Tags */}
        <div className="flex-1 min-h-0 overflow-y-auto px-2 py-2.5 space-y-3">
          {/* Top: Pinned Documents & Persisted Pinned Files (置顶) */}
          {pinnedItems.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                {tr('置顶', 'Pinned')}
              </div>
              <div className="space-y-0.5">
                {pinnedItems.map((item) => {
                  if (item.kind === 'closed-file') {
                    const entry = item.entry;
                    const entryTitle = entry.title || tr('无标题', 'Untitled');
                    const isActiveByPath =
                      Boolean(activeDocFilePath) &&
                      normalizePinnedFilePath(activeDocFilePath || '') ===
                        normalizePinnedFilePath(entry.filePath);
                    return (
                      <div
                        key={item.key}
                        title={entry.filePath || entryTitle}
                        onClick={() => onOpenPinnedFile?.(entry)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setFolderContext(null);
                          const pos = clampMenuPos(e.clientX, e.clientY, 325);
                          setFileContext({ kind: 'pinned-file', entry, ...pos });
                        }}
                        className={`group flex items-center justify-between gap-1 rounded-md px-2 py-1.5 transition-colors cursor-pointer ${
                          isActiveByPath
                            ? 'bg-subtle text-ink'
                            : 'text-ink-secondary hover:bg-hover/70 hover:text-ink'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenPinnedFile?.(entry);
                          }}
                          className="flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-accent rounded flex items-center gap-1.5"
                        >
                          <FileTypeIcon
                            kind={entry.docKind}
                            fileName={entry.filePath || entryTitle}
                            className="w-3.5 h-3.5 shrink-0 opacity-80"
                          />
                          <span className="text-xs truncate min-w-0 flex-1 font-normal">
                            {entryTitle}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTogglePinFilePath?.(entry.filePath, entryTitle, entry.docKind);
                          }}
                          aria-label={tr(
                            `取消置顶 ${entryTitle}`,
                            `Unpin ${entryTitle}`
                          )}
                          title={tr('取消置顶', 'Unpin')}
                          className="p-1 rounded text-accent opacity-80 hover:opacity-100 cursor-pointer shrink-0"
                        >
                          <PinOff className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  }

                  const doc = item.doc;
                  const isActive = doc.id === activeDocId;
                  const isRenaming =
                    renamingTarget?.kind === 'doc' && renamingTarget.key === doc.id;
                  const docTitle = doc.title || tr('无标题', 'Untitled');
                  return (
                    <div
                      key={item.key}
                      title={doc.filePath || docTitle}
                      onClick={isRenaming ? undefined : () => onSelectDoc(doc.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setFolderContext(null);
                        const pos = clampMenuPos(e.clientX, e.clientY, 325);
                        setFileContext({ kind: 'pinned', doc, ...pos });
                      }}
                      className={`group flex items-center justify-between gap-1 rounded-md px-2 py-1.5 transition-colors ${
                        isRenaming ? '' : 'cursor-pointer'
                      } ${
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
                          onPointerDown={(e) =>
                            beginSidebarPointerDrag(e, {
                              kind: 'open-doc',
                              docId: doc.id,
                              title: docTitle,
                            })
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectDoc(doc.id);
                          }}
                          className="flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-accent rounded flex items-center gap-1.5"
                        >
                          <FileTypeIcon
                            kind={doc.docKind}
                            fileName={doc.filePath || doc.title}
                            className="w-3.5 h-3.5 shrink-0"
                          />
                          <span
                            className={`text-xs truncate min-w-0 flex-1 ${
                              isActive ? 'font-semibold text-ink' : 'font-normal'
                            }`}
                          >
                            {docTitle}
                          </span>
                          <TodoPendingBadge badge={openTodoBadgesByDocId.get(doc.id)} />
                          {doc.isDirty && (
                            <span
                              aria-label={tr('未保存', 'Unsaved')}
                              className="w-1.5 h-1.5 rounded-full bg-accent shrink-0"
                            />
                          )}
                        </button>
                      )}

                      {!isRenaming && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTogglePinDoc(doc.id);
                          }}
                          aria-label={tr(
                            `取消置顶 ${docTitle}`,
                            `Unpin ${docTitle}`
                          )}
                          title={tr('取消置顶', 'Unpin')}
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

          {/* Unbound Open Drafts (临时文稿 — shown when tabs without disk path exist) */}
          {draftDocs.length > 0 && (
            <div
              className={
                pinnedItems.length > 0
                  ? 'pt-2 border-t border-hairline/70 space-y-1'
                  : 'space-y-1'
              }
            >
              <div className="flex items-center justify-between px-2 py-0.5 text-[11px] text-ink-muted">
                <span
                  className="font-medium"
                  title={tr(
                    '尚未绑定本地路径的临时文稿，按 Ctrl+S 可保存到本地目录',
                    'Temporary drafts not yet saved to disk; press Ctrl+S to save'
                  )}
                >
                  {tr('临时文稿', 'Drafts')}
                </span>
                <span className="text-[10px] tabular-nums">{draftDocs.length}</span>
              </div>
              <div className="space-y-0.5">
                {draftDocs.map((doc) => {
                  const isActive = doc.id === activeDocId;
                  const isRenaming =
                    renamingTarget?.kind === 'doc' && renamingTarget.key === doc.id;
                  const draftTitle = doc.title || tr('无标题', 'Untitled');
                  return (
                    <div
                      key={doc.id}
                      title={tr(
                        `${draftTitle}（未落盘临时文稿 · 按 Ctrl+S 保存到本地 · 可拖入视图或分栏）`,
                        `${draftTitle} (Unsaved draft · Press Ctrl+S to save · Drag to editor or split pane)`
                      )}
                      onClick={isRenaming ? undefined : () => onSelectDoc(doc.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setFolderContext(null);
                        const pos = clampMenuPos(e.clientX, e.clientY, 325);
                        setFileContext({ kind: 'pinned', doc, ...pos });
                      }}
                      className={`group flex items-center justify-between gap-1 rounded-md px-2 py-1 transition-colors ${
                        isRenaming ? '' : 'cursor-pointer'
                      } ${
                        isActive
                          ? 'bg-subtle text-ink'
                          : 'text-ink-secondary hover:bg-hover/70 hover:text-ink'
                      }`}
                    >
                      {isRenaming ? (
                        <div className="flex-1 min-w-0 flex items-center gap-1.5">
                          <FileTypeIcon
                            kind={doc.docKind}
                            fileName={doc.title}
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
                          onPointerDown={(e) =>
                            beginSidebarPointerDrag(e, {
                              kind: 'open-doc',
                              docId: doc.id,
                              title: draftTitle,
                            })
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectDoc(doc.id);
                          }}
                          className="flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-accent rounded flex items-center gap-1.5"
                        >
                          <FileTypeIcon
                            kind={doc.docKind}
                            fileName={doc.title}
                            className="w-3.5 h-3.5 shrink-0"
                          />
                          <span
                            className={`text-xs truncate min-w-0 flex-1 ${
                              isActive ? 'font-medium text-ink' : 'font-normal'
                            }`}
                          >
                            {draftTitle}
                          </span>
                          <TodoPendingBadge badge={openTodoBadgesByDocId.get(doc.id)} />
                          {doc.isDirty && (
                            <span
                              aria-label={tr('未保存', 'Unsaved')}
                              className="w-1.5 h-1.5 rounded-full bg-accent shrink-0"
                            />
                          )}
                        </button>
                      )}

                      {!isRenaming && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onCloseDoc(doc.id);
                          }}
                          aria-label={tr(
                            `关闭临时文稿 ${draftTitle}`,
                            `Close draft ${draftTitle}`
                          )}
                          title={tr('关闭文稿', 'Close Draft')}
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded text-ink-muted hover:text-ink hover:bg-hover cursor-pointer shrink-0 transition-opacity"
                        >
                          <X className="w-3 h-3" aria-hidden="true" />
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
              pinnedItems.length > 0 || draftDocs.length > 0
                ? 'pt-2 border-t border-hairline/70 space-y-1.5'
                : 'space-y-1.5'
            }
          >
            <div className="flex items-center justify-between px-2 text-[11px] text-ink-muted">
              <span
                className="font-medium"
                title={tr('已打开的项目文件夹', 'Opened Project Folders')}
              >
                {tr('项目', 'Projects')}
              </span>
              {supportsFolderPicker && (
                <button
                  type="button"
                  onClick={onPickWorkspaceFolder}
                  aria-label={tr('添加项目文件夹', 'Add Project Folder')}
                  title={tr('添加项目文件夹', 'Add Project Folder')}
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
                      aria-label={tr('筛选工作区文件名', 'Filter workspace files')}
                      placeholder={tr('筛选文件名...', 'Filter files...')}
                      className="w-full h-7 pl-6 pr-6 rounded-md border border-hairline bg-canvas text-[11px] text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-accent"
                    />
                    {fileFilterQuery && (
                      <button
                        type="button"
                        onClick={() => setFileFilterQuery('')}
                        aria-label={tr('清除文件名筛选', 'Clear file filter')}
                        className="absolute right-1.5 text-ink-muted hover:text-ink cursor-pointer"
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    aria-label={tr('按文件类型筛选', 'Filter by file type')}
                    aria-expanded={typeFilterOpen}
                    onClick={() => setTypeFilterOpen((prev) => !prev)}
                    title={tr(
                      '展开或收起文件类型筛选面板',
                      'Toggle file type filter drawer'
                    )}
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
                        ? tr('类型', 'Types')
                        : selectedFilterCategories.length === 1
                          ? (() => {
                              const found = SIDEBAR_FILTER_CATEGORIES.find(
                                (c) => c.id === selectedFilterCategories[0]
                              );
                              return found
                                ? isEn
                                  ? found.shortLabelEn
                                  : found.shortLabel
                                : tr('1 类', '1 type');
                            })()
                          : tr(
                              `${selectedFilterCategories.length} 类`,
                              `${selectedFilterCategories.length} types`
                            )}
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
                      aria-label={tr('文件类型多选筛选', 'File type multi-select filter')}
                      className="rounded-lg border border-hairline bg-canvas/80 p-1.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between px-1 text-[10px] text-ink-muted">
                        <span>{tr('文件类型（可多选）', 'File Types (Multi-select)')}</span>
                        <button
                          type="button"
                          onClick={() => setSelectedFilterCategories([])}
                          disabled={selectedFilterCategories.length === 0}
                          className="text-accent hover:underline disabled:text-ink-muted/50 disabled:no-underline cursor-pointer tabular-nums whitespace-nowrap shrink-0"
                        >
                          {tr(`全部 (${categoryCounts.total})`, `All (${categoryCounts.total})`)}
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-1">
                        {SIDEBAR_FILTER_CATEGORIES.map((cat) => {
                          const active = selectedFilterCategories.includes(cat.id);
                          const count = categoryCounts.byCategory[cat.id] || 0;
                          const displayFull = isEn ? cat.labelEn : cat.label;
                          const displayShort = isEn ? cat.shortLabelEn : cat.shortLabel;
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              aria-pressed={active}
                              title={`${displayFull} (${cat.extensionsLabel})`}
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
                                <span className="truncate">{displayShort}</span>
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
                      {tr(
                        `匹配 ${totalQuickMatchedFiles} 个文件`,
                        `${totalQuickMatchedFiles} matching files`
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={resetQuickFilters}
                      className="text-accent hover:underline shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      {tr('重置筛选', 'Reset')}
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-0.5">
              {workspaceFolders.length === 0 && supportsFolderPicker && (
                <button
                  type="button"
                  onClick={onPickWorkspaceFolder}
                  className="w-full px-2 py-1.5 rounded-md text-left text-xs text-ink-muted hover:text-ink hover:bg-hover/70 flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <StyleIcon name="folder-plus" className="w-4 h-4 shrink-0" />
                  <span>{tr('打开项目文件夹...', 'Open Project Folder...')}</span>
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
                const rootFolderDropKey = `root:${folder.id}`;
                const canAcceptRootFolderDrop = Boolean(
                  isNativeDesktop && folder.rootPath && onMoveWorkspaceFile
                );
                const isPointerRootDropTarget = Boolean(
                  canAcceptRootFolderDrop &&
                    pointerDrag?.hitTarget?.kind === 'folder-move' &&
                    pointerDrag.hitTarget.folderKey === rootFolderDropKey
                );
                const isRootDropTarget =
                  dragOverRootFolderId === folder.id || isPointerRootDropTarget;
                const isTypeRestricted = isProjectTypeRestricted(folder.allowedFileTypes);

                return (
                  <div key={folder.id} className="space-y-0.5">
                    <div
                      data-sidebar-folder-key={
                        canAcceptRootFolderDrop ? rootFolderDropKey : undefined
                      }
                      data-sidebar-folder-id={
                        canAcceptRootFolderDrop ? folder.id : undefined
                      }
                      data-sidebar-folder-dir={
                        canAcceptRootFolderDrop ? folder.rootPath : undefined
                      }
                      onClick={() => handleToggleRootFolder(persistKey, isExpanded)}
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
                      className={`group flex items-center justify-between gap-1 px-1.5 py-1.5 rounded-md cursor-pointer transition-colors duration-100 ${
                        isRootDropTarget
                          ? 'bg-accent/15 ring-1 ring-accent/40'
                          : 'hover:bg-hover/60'
                      }`}
                    >
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleRootFolder(persistKey, isExpanded);
                        }}
                        className="flex-1 min-w-0 flex items-center gap-1.5 text-left text-xs font-medium text-ink-secondary group-hover:text-ink cursor-pointer"
                      >
                        <StyleIcon
                          name={isExpanded ? 'folder-open' : 'folder'}
                          active={isExpanded}
                          className="w-4 h-4 shrink-0"
                        />
                        <span className="truncate">{folder.folderName}</span>
                      </button>

                      <div className="flex items-center gap-0.5 shrink-0">
                        {folder.githubSync?.repo && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setProjectSettingsState({ folderId: folder.id, tab: 'sync' });
                            }}
                            aria-label={tr(
                              `${folder.folderName} 已关联 GitHub 仓库 ${folder.githubSync.repo}`,
                              `${folder.folderName} linked to GitHub repo ${folder.githubSync.repo}`
                            )}
                            title={tr(
                              `已关联 GitHub：${folder.githubSync.repo} (${folder.githubSync.branch || 'main'})，点击同步`,
                              `Linked GitHub: ${folder.githubSync.repo} (${folder.githubSync.branch || 'main'}) — click to sync`
                            )}
                            data-testid={`folder-github-badge-${folder.folderName}`}
                            className="p-0.5 rounded text-accent bg-accent/12 hover:bg-accent/22 transition-colors cursor-pointer"
                          >
                            <GitBranch className="w-3 h-3" aria-hidden="true" />
                          </button>
                        )}
                        {folder.defaultFileType && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setProjectSettingsState({ folderId: folder.id, tab: 'files' });
                            }}
                            aria-label={tr(
                              `${folder.folderName} 默认新建格式 .${folder.defaultFileType}`,
                              `${folder.folderName} default file format .${folder.defaultFileType}`
                            )}
                            title={tr(
                              `默认新建格式：.${folder.defaultFileType}（点击修改项目设置）`,
                              `Default new file format: .${folder.defaultFileType} (click to edit)`
                            )}
                            data-testid={`folder-default-format-badge-${folder.folderName}`}
                            className="px-1 py-0.5 rounded text-[10px] font-mono text-ink-secondary bg-subtle hover:bg-hover transition-colors cursor-pointer whitespace-nowrap"
                          >
                            .{folder.defaultFileType}
                          </button>
                        )}
                        {isTypeRestricted && folder.allowedFileTypes && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setProjectSettingsState({ folderId: folder.id, tab: 'files' });
                            }}
                            aria-label={tr(
                              `${folder.folderName} 项目设置（已限制 ${folder.allowedFileTypes.length} 类文件）`,
                              `${folder.folderName} project settings (${folder.allowedFileTypes.length} allowed types)`
                            )}
                            title={tr(
                              `已设置只展示 ${folder.allowedFileTypes.length} 类文件（点击修改项目设置）`,
                              `Showing ${folder.allowedFileTypes.length} allowed file types (click to edit)`
                            )}
                            className="px-1 py-0.5 rounded text-[10px] text-accent bg-accent/12 hover:bg-accent/22 transition-colors cursor-pointer tabular-nums whitespace-nowrap"
                          >
                            {tr(
                              `${folder.allowedFileTypes.length}类`,
                              `${folder.allowedFileTypes.length}T`
                            )}
                          </button>
                        )}
                        {onRefreshWorkspaceFolder && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onRefreshWorkspaceFolder(folder.id);
                            }}
                            aria-label={tr(`刷新 ${folder.folderName}`, `Refresh ${folder.folderName}`)}
                            title={tr('刷新目录树', 'Refresh Folder')}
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
                          aria-label={tr(
                            `在 ${folder.folderName} 中新增文件`,
                            `New file in ${folder.folderName}`
                          )}
                          title={tr('在此文件夹中快速新增文件', 'New File in Folder')}
                          className="opacity-60 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 p-0.5 rounded text-ink-muted hover:text-ink hover:bg-hover cursor-pointer shrink-0 transition-opacity"
                        >
                          <StyleIcon name="file-plus" className="w-4 h-4 shrink-0" />
                        </button>
                      </div>
                    </div>

                    {creatingInFolder?.folderId === folder.id &&
                      !creatingInFolder.relativeSubDir && (
                        <InlineWorkspaceCreator
                          mode={creatingInFolder.mode}
                          selectedType={newFileType}
                          draft={newFileNameDraft}
                          existingSiblingNames={collectSiblingNamesInTree(
                            folder.entries
                          )}
                          canCreateDir={Boolean(onCreateSubfolderInFolder)}
                          indentPx={12}
                          onDraftChange={setNewFileNameDraft}
                          onSelectType={setNewFileType}
                          onModeChange={(nextMode) =>
                            setCreatingInFolder((prev) =>
                              prev ? { ...prev, mode: nextMode } : prev
                            )
                          }
                          onSubmit={(preview) => void submitCreateInFolder(preview)}
                          onCancel={cancelCreateInFolder}
                        />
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
                                ? tr('无匹配文件', 'No matching files')
                                : tr('暂无支持文档', 'No supported files')}
                            </p>
                          ) : (
                            <WorkspaceTreeList
                              folderId={folder.id}
                              folderPersistKey={persistKey}
                              rootAllEntries={folder.entries}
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
                              canCreateDir={Boolean(onCreateSubfolderInFolder)}
                              activeCreation={
                                creatingInFolder?.folderId === folder.id
                                  ? creatingInFolder
                                  : null
                              }
                              newFileNameDraft={newFileNameDraft}
                              newFileType={newFileType}
                              onNewFileNameDraftChange={setNewFileNameDraft}
                              onSelectNewFileType={setNewFileType}
                              onChangeCreationMode={(nextMode) =>
                                setCreatingInFolder((prev) =>
                                  prev ? { ...prev, mode: nextMode } : prev
                                )
                              }
                              onBeginCreateInSubDir={(subEntry) =>
                                beginCreateInFolder(
                                  folder.id,
                                  'file',
                                  subEntry.fullPath || subEntry.relativePath,
                                  subEntry.relativePath
                                )
                              }
                              onSubmitCreation={(preview) =>
                                void submitCreateInFolder(preview)
                              }
                              onCancelCreation={cancelCreateInFolder}
                              onRenameDraftChange={setRenameDraft}
                              onCommitRename={commitSidebarRename}
                              onCancelRename={handleCancelRename}
                              onOpenEntry={onOpenWorkspaceEntry}
                              onContextMenuEntry={handleContextMenuWorkspaceEntry}
                              onContextMenuDir={handleContextMenuWorkspaceDir}
                              todoBadgesByNormPath={mergedTodoBadgesByNormPath}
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
                  <span className="tabular-nums">
                    {tr(`标签 (${tagCounts.length})`, `Tags (${tagCounts.length})`)}
                  </span>
                </span>
                <span className="text-[10px]">
                  {tagsExpanded ? tr('收起', 'Hide') : tr('展开', 'Show')}
                </span>
              </button>
              {tagsExpanded && (
                <div className="flex flex-wrap gap-1 px-2 pb-1">
                  {tagCounts.map(([tag, count]) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onSearchTag(`#${tag}`)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-subtle/80 hover:bg-hover text-[11px] text-ink-secondary hover:text-ink transition-colors cursor-pointer"
                      title={tr(`搜索标签 #${tag}`, `Search tag #${tag}`)}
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
          <div
            onClick={() => setRecentExpanded((prev) => !prev)}
            className="group flex items-center justify-between gap-1 px-1.5 py-1 rounded-md hover:bg-hover/60 cursor-pointer transition-colors"
          >
            <button
              type="button"
              aria-expanded={recentExpanded}
              onClick={(e) => {
                e.stopPropagation();
                setRecentExpanded((prev) => !prev);
              }}
              className={`flex-1 min-w-0 flex items-center gap-1.5 text-left text-xs transition-colors cursor-pointer ${
                recentExpanded
                  ? 'font-semibold text-ink'
                  : 'font-medium text-ink-secondary group-hover:text-ink'
              }`}
            >
              <StyleIcon
                name={recentExpanded ? 'history' : 'clock'}
                active={recentExpanded}
                className="w-4 h-4 shrink-0"
              />
              <span className="truncate">{tr('最近使用', 'Recent')}</span>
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
                title={tr('清空最近记录', 'Clear recent files')}
                aria-label={tr('清空最近使用的文档记录', 'Clear recent files history')}
                className="opacity-0 group-hover:opacity-100 focus:opacity-100 px-1.5 py-0.5 rounded text-[10px] text-ink-muted hover:text-ink hover:bg-hover cursor-pointer shrink-0 transition-opacity whitespace-nowrap"
              >
                {tr('清空', 'Clear')}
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
                  {tr('暂无最近打开的文档', 'No recent documents')}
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
                    const recentTitle = entry.title || tr('无标题', 'Untitled');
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
                            onPointerDown={(e) =>
                              beginSidebarPointerDrag(e, {
                                kind: 'recent-file',
                                filePath: entry.filePath,
                                title: recentTitle,
                              })
                            }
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
                            title={tr(
                              `${entry.filePath}（可拖入编辑区或右侧分栏打开）`,
                              `${entry.filePath} (Drag into editor or split pane to open)`
                            )}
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
                            <span className="truncate">{recentTitle}</span>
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
              : fileContext.kind === 'pinned-file'
                ? undefined
                : fileContext.matchedDoc;
          const filePath =
            doc?.filePath ||
            (fileContext.kind === 'pinned-file'
              ? fileContext.entry.filePath
              : fileContext.kind === 'workspace'
                ? fileContext.entry.fullPath || fileContext.entry.relativePath
                : fileContext.kind === 'recent'
                  ? fileContext.entry.filePath
                  : undefined);
          const title =
            doc?.title ||
            (fileContext.kind === 'pinned-file'
              ? fileContext.entry.title || tr('无标题', 'Untitled')
              : fileContext.kind === 'workspace'
                ? stripDocExtension(fileContext.entry.name)
                : fileContext.kind === 'recent'
                  ? fileContext.entry.title || tr('无标题', 'Untitled')
                  : tr('无标题', 'Untitled'));
          const isPathPinned = Boolean(
            filePath &&
              (pinnedPathSet.has(normalizePinnedFilePath(filePath)) ||
                isFilePathPinned(pinnedFiles, filePath))
          );
          const effectiveIsPinned = Boolean(doc?.isPinned || isPathPinned);

          return (
            <DocContextMenu
              target={{
                docId: doc?.id,
                title,
                filePath,
                docKind: doc
                  ? getDocumentKind(doc)
                  : fileContext.kind === 'pinned-file'
                    ? fileContext.entry.docKind
                    : undefined,
                isPinned: effectiveIsPinned,
              }}
              position={{ x: fileContext.x, y: fileContext.y }}
              isNativeDesktop={isNativeDesktop}
              canCloseOthers={Boolean(doc && documents.length > 1)}
              onClose={() => setFileContext(null)}
              onTogglePin={() => {
                if (doc) {
                  onTogglePinDoc(doc.id);
                } else if (fileContext.kind === 'pinned-file') {
                  onTogglePinFilePath?.(
                    fileContext.entry.filePath,
                    fileContext.entry.title,
                    fileContext.entry.docKind
                  );
                } else if (isPathPinned && filePath && onTogglePinFilePath) {
                  onTogglePinFilePath(filePath, title);
                } else if (fileContext.kind === 'workspace') {
                  onOpenWorkspaceEntry(fileContext.entry, { pin: true });
                } else if (fileContext.kind === 'recent') {
                  onOpenRecentFile(fileContext.entry, { pin: true });
                }
              }}
              onRename={
                doc || (isNativeDesktop && filePath && fileContext.kind !== 'pinned-file')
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
                } else if (fileContext.kind === 'pinned-file') {
                  onOpenRecentFile(
                    {
                      title: fileContext.entry.title,
                      filePath: fileContext.entry.filePath,
                      openedAt: fileContext.entry.pinnedAt,
                    },
                    { pin: true, action: 'export-html' }
                  );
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
                } else if (fileContext.kind === 'pinned-file') {
                  onOpenRecentFile(
                    {
                      title: fileContext.entry.title,
                      filePath: fileContext.entry.filePath,
                      openedAt: fileContext.entry.pinnedAt,
                    },
                    { pin: true, action: 'print-pdf' }
                  );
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
                } else if (fileContext.kind === 'pinned-file') {
                  onOpenRecentFile(
                    {
                      title: fileContext.entry.title,
                      filePath: fileContext.entry.filePath,
                      openedAt: fileContext.entry.pinnedAt,
                    },
                    { pin: true, action: 'copy-rich' }
                  );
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
              aria-label={tr('项目文件夹菜单', 'Project Folder Menu')}
              onContextMenu={(e) => e.preventDefault()}
              style={{ left: folderContext.x, top: folderContext.y }}
              className="fixed z-50 min-w-[188px] w-max max-w-[240px] rounded-xl border border-hairline bg-surface p-1 shadow-lg text-xs text-ink select-none"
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
                    subDirEntry?.fullPath || subDirEntry?.relativePath,
                    subDirEntry?.relativePath
                  );
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
              >
                <StyleIcon name="file-plus" className="w-3.5 h-3.5 shrink-0" />
                <span>{tr('新建文件...', 'New File...')}</span>
              </button>

              {onCreateSubfolderInFolder && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const { folder, subDirEntry } = folderContext;
                    setFolderContext(null);
                    beginCreateInFolder(
                      folder.id,
                      'dir',
                      subDirEntry?.fullPath || subDirEntry?.relativePath,
                      subDirEntry?.relativePath
                    );
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                >
                  <StyleIcon name="folder-plus" className="w-3.5 h-3.5 shrink-0" />
                  <span>{tr('新建子文件夹...', 'New Subfolder...')}</span>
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
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
              >
                <StyleIcon name="folder-open" className="w-3.5 h-3.5 shrink-0" />
                <span>{tr('打开文件位置', 'Reveal in Explorer')}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setFolderContext(null);
                  onCopyDocPath(targetDirPath);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
                <span>{tr('复制目录路径', 'Copy Folder Path')}</span>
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
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw
                    className="w-3.5 h-3.5 text-ink-muted shrink-0"
                    aria-hidden="true"
                  />
                  <span>{tr('刷新目录', 'Refresh Folder')}</span>
                </button>
              )}

              {!folderContext.subDirEntry && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const fid = folderContext.folder.id;
                      setFolderContext(null);
                      setProjectSettingsState({ folderId: fid, tab: 'files' });
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <StyleIcon name="settings" className="w-3.5 h-3.5 shrink-0" />
                    <span>{tr('项目设置...', 'Project Settings...')}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const fid = folderContext.folder.id;
                      setFolderContext(null);
                      setProjectSettingsState({ folderId: fid, tab: 'sync' });
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <GitBranch className="w-3.5 h-3.5 shrink-0" />
                    <span>{tr('GitHub / Git 同步...', 'GitHub / Git Sync...')}</span>
                  </button>
                </>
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
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-rose-600 dark:text-rose-400 hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <StyleIcon name="trash" className="w-3.5 h-3.5 shrink-0" />
                    <span>{tr('移至回收站', 'Move to Trash')}</span>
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
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-rose-600 dark:text-rose-400 hover:bg-subtle transition-colors cursor-pointer whitespace-nowrap"
                >
                  <StyleIcon name="trash" className="w-3.5 h-3.5 shrink-0" />
                  <span>{tr('移除文件夹', 'Remove from List')}</span>
                </button>
              )}
            </div>
          );
        })()}

      {/* Per-Project Settings Modal (Default Format, File Filter, GitHub / Git Sync) */}
      <ProjectSettingsModal
        folder={
          projectSettingsState
            ? workspaceFolders.find((f) => f.id === projectSettingsState.folderId) || null
            : null
        }
        initialTab={projectSettingsState?.tab || 'files'}
        githubToken={githubToken}
        onGithubTokenChange={onGithubTokenChange}
        onClose={() => setProjectSettingsState(null)}
        onSaveProjectSettings={(folderId, payload) => {
          onUpdateProjectSettings?.(folderId, payload);
        }}
        onSyncProjectWithGitHub={onSyncProjectWithGitHub}
        onInitAndCreateGitHubRepo={onInitAndCreateGitHubRepo}
      />
    </>
  );
});
Sidebar.displayName = 'Sidebar';
