import type { WorkspaceTreeEntry } from './localFileBridge';
import type { ProjectFileTypeId } from './projectFilter';

export const WORKSPACE_OPEN_MIME = 'application/x-marklite-open-target';

export type ViewportDropZone = 'primary' | 'secondary';

export type SidebarDragOpenPayload =
  | {
      kind: 'workspace-entry';
      folderId: string;
      relativePath: string;
      fullPath?: string;
      name: string;
    }
  | {
      kind: 'open-doc';
      docId: string;
      title: string;
    }
  | {
      kind: 'recent-file';
      filePath: string;
      title: string;
    };

export interface WorkspaceFolderTargetSource {
  id: string;
  folderName: string;
  rootPath?: string;
  rootDirHandle?: unknown;
  entries: WorkspaceTreeEntry[];
  allowedFileTypes?: ProjectFileTypeId[];
}

export type SmartNewFileTarget =
  | {
      kind: 'workspace-folder';
      folderId: string;
      folderName: string;
      targetDir?: string;
      relativeSubDir?: string;
      allowedFileTypes?: ProjectFileTypeId[];
      siblingNames: string[];
      locationLabel: string;
    }
  | {
      kind: 'default-doc-dir';
      dirPath: string;
      locationLabel: string;
    }
  | {
      kind: 'draft';
    };

let activeSidebarDragPayload: SidebarDragOpenPayload | null = null;

export function setActiveSidebarDragPayload(
  payload: SidebarDragOpenPayload | null
): void {
  activeSidebarDragPayload = payload;
}

export function getActiveSidebarDragPayload(): SidebarDragOpenPayload | null {
  return activeSidebarDragPayload;
}

export function serializeSidebarDragPayload(
  payload: SidebarDragOpenPayload
): string {
  return JSON.stringify(payload);
}

export function parseSidebarDragPayload(
  raw: string | null | undefined
): SidebarDragOpenPayload | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SidebarDragOpenPayload>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.kind !== 'string') {
      return null;
    }
    if (
      parsed.kind === 'workspace-entry' &&
      typeof parsed.folderId === 'string' &&
      typeof parsed.relativePath === 'string' &&
      typeof parsed.name === 'string'
    ) {
      return {
        kind: 'workspace-entry',
        folderId: parsed.folderId,
        relativePath: parsed.relativePath,
        fullPath: typeof parsed.fullPath === 'string' ? parsed.fullPath : undefined,
        name: parsed.name,
      };
    }
    if (
      parsed.kind === 'open-doc' &&
      typeof parsed.docId === 'string' &&
      typeof parsed.title === 'string'
    ) {
      return {
        kind: 'open-doc',
        docId: parsed.docId,
        title: parsed.title,
      };
    }
    if (
      parsed.kind === 'recent-file' &&
      typeof parsed.filePath === 'string' &&
      typeof parsed.title === 'string'
    ) {
      return {
        kind: 'recent-file',
        filePath: parsed.filePath,
        title: parsed.title,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function hasSidebarOpenDrag(
  dt: Pick<DataTransfer, 'types'> | null | undefined
): boolean {
  if (activeSidebarDragPayload !== null) return true;
  if (!dt || !dt.types) return false;
  return Array.from(dt.types).includes(WORKSPACE_OPEN_MIME);
}

export function extractSidebarDragPayload(
  dt: Pick<DataTransfer, 'getData'> | null | undefined
): SidebarDragOpenPayload | null {
  if (dt && typeof dt.getData === 'function') {
    const raw = dt.getData(WORKSPACE_OPEN_MIME);
    const parsed = parseSidebarDragPayload(raw);
    if (parsed) return parsed;
  }
  return activeSidebarDragPayload;
}

/**
 * Pure predicate deciding whether an HTML5 `dragstart` -> `dragend` sequence on a
 * `draggable` file row or tab was actually an intended click with tiny hand jitter
 * (< thresholdPx movement and no drop target accepted it), which Chromium/WebView2
 * otherwise swallows without firing `click`.
 */
export function shouldRecoverSwallowedDragClick(params: {
  dropped: boolean;
  maxDisplacementPx: number;
  elapsedMs: number;
  thresholdPx?: number;
  maxElapsedMs?: number;
}): boolean {
  const threshold = params.thresholdPx ?? 10;
  const maxElapsed = params.maxElapsedMs ?? 450;
  if (params.dropped) return false;
  if (params.elapsedMs > maxElapsed) return false;
  return params.maxDisplacementPx < threshold;
}

/**
 * Tracks a single HTML5 drag session starting at `(startX, startY)`.
 * Returns a cleanup/finish callback to invoke inside `onDragEnd`: if the drag ended
 * quickly without a drop and the pointer never moved beyond `thresholdPx`, invokes
 * `onRecoverClick()` so micro-drag clicks on `draggable` file rows/tabs always switch files on the first click.
 */
export function startClickSafeDragSession(
  startX: number,
  startY: number,
  onRecoverClick: () => void,
  thresholdPx = 10
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const startedAt = Date.now();
  let maxDisplacementPx = 0;
  let dropped = false;
  let cleaned = false;

  const updatePoint = (clientX: number, clientY: number) => {
    if (clientX === 0 && clientY === 0) return;
    const dist = Math.hypot(clientX - startX, clientY - startY);
    if (dist > maxDisplacementPx) {
      maxDisplacementPx = dist;
    }
  };

  const onWindowDragOver = (ev: DragEvent) => {
    updatePoint(ev.clientX, ev.clientY);
  };
  const onWindowDrop = () => {
    dropped = true;
  };

  window.addEventListener('dragover', onWindowDragOver, true);
  window.addEventListener('drop', onWindowDrop, true);

  return () => {
    if (cleaned) return;
    cleaned = true;
    window.removeEventListener('dragover', onWindowDragOver, true);
    window.removeEventListener('drop', onWindowDrop, true);
    const elapsedMs = Date.now() - startedAt;
    if (
      shouldRecoverSwallowedDragClick({
        dropped,
        maxDisplacementPx,
        elapsedMs,
        thresholdPx,
      })
    ) {
      onRecoverClick();
    }
  };
}

/**
 * Determines whether dropping onto `<main>` should open in the primary editor
 * or open/replace the right-side split comparison pane (`SecondarySplitPane`).
 *
 * When single-pane (`hasSecondarySplit === false`), dragging into the rightmost 28%
 * of `<main>` activates the `'secondary'` split-view drop zone.
 */
export function resolveViewportDropZone(
  rect: { left: number; width: number },
  clientX: number,
  hasSecondarySplit: boolean
): ViewportDropZone {
  if (hasSecondarySplit) return 'primary';
  if (!rect || rect.width <= 0) return 'primary';
  const ratio = (clientX - rect.left) / rect.width;
  return ratio >= 0.72 ? 'secondary' : 'primary';
}

export function collectSiblingNamesInTree(
  rootEntries: readonly WorkspaceTreeEntry[],
  relativeSubDir?: string
): string[] {
  const cleanSub = (relativeSubDir || '')
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');
  if (!cleanSub) {
    return rootEntries.map((e) => e.name);
  }
  const normTarget = cleanSub.toLowerCase();
  const findDir = (
    items: readonly WorkspaceTreeEntry[]
  ): WorkspaceTreeEntry | null => {
    for (const item of items) {
      if (!item.isDir) continue;
      if (item.relativePath.replace(/\\/g, '/').toLowerCase() === normTarget) {
        return item;
      }
      if (item.children && item.children.length > 0) {
        const found = findDir(item.children);
        if (found) return found;
      }
    }
    return null;
  };
  const matchedDir = findDir(rootEntries);
  return matchedDir?.children ? matchedDir.children.map((e) => e.name) : [];
}

export function findWorkspaceEntryInFolders(
  workspaceFolders: readonly WorkspaceFolderTargetSource[],
  payload: Extract<SidebarDragOpenPayload, { kind: 'workspace-entry' }>
): WorkspaceTreeEntry | null {
  const targetRel = payload.relativePath.replace(/\\/g, '/').toLowerCase();
  const targetFull = payload.fullPath?.replace(/\\/g, '/').toLowerCase();

  const searchTree = (
    items: readonly WorkspaceTreeEntry[]
  ): WorkspaceTreeEntry | null => {
    for (const entry of items) {
      if (entry.isDir) {
        if (entry.children && entry.children.length > 0) {
          const found = searchTree(entry.children);
          if (found) return found;
        }
      } else {
        const rel = entry.relativePath.replace(/\\/g, '/').toLowerCase();
        const full = entry.fullPath?.replace(/\\/g, '/').toLowerCase();
        if (rel === targetRel || (targetFull && full === targetFull)) {
          return entry;
        }
      }
    }
    return null;
  };

  const preferredFolder = workspaceFolders.find((f) => f.id === payload.folderId);
  if (preferredFolder) {
    const hit = searchTree(preferredFolder.entries);
    if (hit) return hit;
  }
  for (const folder of workspaceFolders) {
    if (folder.id === payload.folderId) continue;
    const hit = searchTree(folder.entries);
    if (hit) return hit;
  }
  return null;
}

function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function joinNativeSubDir(rootPath: string, relativeSubDir: string): string {
  const sep = rootPath.includes('\\') || /^[a-zA-Z]:/.test(rootPath) ? '\\' : '/';
  const cleanRoot = rootPath.replace(/[\\/]+$/, '');
  const cleanRel = relativeSubDir
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\//g, sep);
  return cleanRel ? `${cleanRoot}${sep}${cleanRel}` : cleanRoot;
}

function matchEntryInTreeByPath(
  entries: readonly WorkspaceTreeEntry[],
  normTargetPath: string
): WorkspaceTreeEntry | null {
  for (const entry of entries) {
    if (entry.isDir) {
      if (entry.children && entry.children.length > 0) {
        const found = matchEntryInTreeByPath(entry.children, normTargetPath);
        if (found) return found;
      }
    } else {
      const fullNorm = entry.fullPath ? normalizePath(entry.fullPath) : '';
      const relNorm = normalizePath(entry.relativePath);
      if (fullNorm === normTargetPath || relNorm === normTargetPath) {
        return entry;
      }
    }
  }
  return null;
}

function extractRelativeParentDir(relativePath: string): string {
  const norm = relativePath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const slashIdx = norm.lastIndexOf('/');
  return slashIdx > 0 ? norm.slice(0, slashIdx) : '';
}

function buildFolderTarget(
  folder: WorkspaceFolderTargetSource,
  relativeSubDir = ''
): Extract<SmartNewFileTarget, { kind: 'workspace-folder' }> {
  const cleanRelSub = relativeSubDir
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');
  const targetDir = cleanRelSub
    ? folder.rootPath
      ? joinNativeSubDir(folder.rootPath, cleanRelSub)
      : cleanRelSub
    : undefined;
  const locationLabel = cleanRelSub
    ? `${folder.folderName}/${cleanRelSub}`
    : folder.folderName;
  return {
    kind: 'workspace-folder',
    folderId: folder.id,
    folderName: folder.folderName,
    targetDir,
    relativeSubDir: cleanRelSub || undefined,
    allowedFileTypes: folder.allowedFileTypes,
    siblingNames: collectSiblingNamesInTree(folder.entries, cleanRelSub),
    locationLabel,
  };
}

/**
 * Intelligently resolves where `Ctrl+N` and TopHeader `+` should create a new file:
 * 1. If the active document lives inside one of the mounted project folders, create in that
 *    exact project folder (and same subfolder if nested).
 * 2. Else if `defaultDocDir` matches one of the mounted project folders, create in that project folder.
 * 3. Else if at least one project folder is mounted in the Sidebar, create in the first mounted project folder.
 * 4. Else if `defaultDocDir` is configured on native desktop (`canWriteDefaultDocDir`), create directly on disk there.
 * 5. Otherwise fallback to a temporary draft tab (visible under Sidebar "临时文稿").
 */
export function resolveSmartNewFileTarget(params: {
  activeDocFilePath?: string;
  workspaceFolders: readonly WorkspaceFolderTargetSource[];
  defaultDocDir?: string;
  canWriteDefaultDocDir?: boolean;
}): SmartNewFileTarget {
  const {
    activeDocFilePath,
    workspaceFolders,
    defaultDocDir,
    canWriteDefaultDocDir = false,
  } = params;

  if (activeDocFilePath && workspaceFolders.length > 0) {
    const normActive = normalizePath(activeDocFilePath);

    // 1a. Exact tree entry match (works for Tauri native, Browser FS API, and Virtual folders)
    for (const folder of workspaceFolders) {
      const matchedEntry = matchEntryInTreeByPath(folder.entries, normActive);
      if (matchedEntry) {
        const relParent = extractRelativeParentDir(matchedEntry.relativePath);
        return buildFolderTarget(folder, relParent);
      }
    }

    // 1b. Native rootPath prefix match (e.g. newly saved file whose folder hasn't been rescanned yet)
    for (const folder of workspaceFolders) {
      if (!folder.rootPath) continue;
      const normRoot = normalizePath(folder.rootPath);
      if (normActive.startsWith(`${normRoot}/`)) {
        const relFile = activeDocFilePath
          .replace(/\\/g, '/')
          .slice(folder.rootPath.replace(/\\/g, '/').replace(/\/+$/, '').length + 1);
        const relParent = extractRelativeParentDir(relFile);
        return buildFolderTarget(folder, relParent);
      }
    }
  }

  const trimmedDefaultDir = defaultDocDir?.trim() || '';
  if (trimmedDefaultDir && workspaceFolders.length > 0) {
    const normDefault = normalizePath(trimmedDefaultDir);
    const matchingFolder = workspaceFolders.find(
      (f) => f.rootPath && normalizePath(f.rootPath) === normDefault
    );
    if (matchingFolder) {
      return buildFolderTarget(matchingFolder, '');
    }
  }

  if (workspaceFolders.length > 0) {
    return buildFolderTarget(workspaceFolders[0], '');
  }

  if (trimmedDefaultDir && canWriteDefaultDocDir) {
    const folderLabel =
      trimmedDefaultDir.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ||
      trimmedDefaultDir;
    return {
      kind: 'default-doc-dir',
      dirPath: trimmedDefaultDir,
      locationLabel: folderLabel,
    };
  }

  return { kind: 'draft' };
}
